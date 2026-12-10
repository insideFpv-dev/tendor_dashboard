import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { ALL_PERMISSIONS, DEFAULT_ROLES, LEGACY_KEYS, MODULES } from '../src/auth/permissions';
import { daysToOffsets, DEFAULT_RULES } from '../src/reminders/reminder-rules';

const prisma = new PrismaClient();

async function main() {
  // 1. Module permissions (e.g. "costing.view", "costing.edit"); remove any old permission names
  const labels = Object.fromEntries(MODULES.flatMap((m) => [[`${m.key}.view`, `${m.label}: view`], [`${m.key}.edit`, `${m.label}: edit`]]));
  for (const key of ALL_PERMISSIONS) {
    await prisma.permission.upsert({ where: { key }, update: { description: labels[key] }, create: { key, description: labels[key] } });
  }

  // 1b. One-time (Phase 3, rebuild brief Part D): the modules now follow the 14 steps.
  //     Custom roles keep their access under the new names (e.g. "quotation" → "4 · Apply on GeM");
  //     the built-in Sales, Tech and Accounts roles are reset to the Part D defaults.
  //     Must run before the old permission names are removed below.
  // 1a. Rebuild brief v2 (8 Dec): 16 steps. Order steps move up by one (ePBG is the new 12, CRAC and
  //     invoice the new 15), "paid" becomes 17, and the new ePBG module goes to the roles that need it.
  const v2 = 'MIGRATION_16_STEPS';
  if (!(await prisma.setting.findUnique({ where: { key: v2 } }))) {
    await prisma.$executeRaw`UPDATE "Tender" SET "currentStep" = CASE "currentStep" WHEN 15 THEN 17 WHEN 14 THEN 15 WHEN 13 THEN 14 WHEN 12 THEN 13 ELSE "currentStep" END WHERE "currentStep" >= 12`;
    const epbg = await prisma.permission.upsert({ where: { key: 'epbg.view' }, update: {}, create: { key: 'epbg.view' } });
    const epbgEdit = await prisma.permission.upsert({ where: { key: 'epbg.edit' }, update: {}, create: { key: 'epbg.edit' } });
    for (const [roleName, perms] of [['Sales', [epbg]], ['Accounts', [epbg, epbgEdit]]] as const) {
      const role = await prisma.role.findUnique({ where: { name: roleName } });
      if (role) await prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })), skipDuplicates: true });
    }
    await prisma.setting.create({ data: { key: v2, value: new Date().toISOString() } });
  }

  // 1c. Brief v2 part 3: company documents, employee documents, entry-pass IDs. Existing roles get the
  //     new modules once (HR is created with its defaults in step 2 below).
  const part3 = 'MIGRATION_PART3_DOCUMENTS';
  if (!(await prisma.setting.findUnique({ where: { key: part3 } }))) {
    const grants: [string, string[]][] = [['Sales', ['company_docs.view', 'entry_pass.view']], ['Accounts', ['company_docs.view', 'company_docs.edit']]];
    for (const [roleName, keys] of grants) {
      const role = await prisma.role.findUnique({ where: { name: roleName } });
      if (!role) continue;
      for (const key of keys) {
        const p = await prisma.permission.upsert({ where: { key }, update: {}, create: { key, description: labels[key] } });
        await prisma.rolePermission.createMany({ data: [{ roleId: role.id, permissionId: p.id }], skipDuplicates: true });
      }
    }
    await prisma.setting.create({ data: { key: part3, value: new Date().toISOString() } });
  }

  const partD = 'MIGRATION_PART_D_MODULES';
  if (!(await prisma.setting.findUnique({ where: { key: partD } }))) {
    const roles = await prisma.role.findMany({ include: { permissions: { include: { permission: true } } } });
    for (const role of roles) {
      if (role.name === 'Admin') continue; // gets everything below
      let keys: string[];
      if (DEFAULT_ROLES[role.name]) {
        keys = DEFAULT_ROLES[role.name]!;
      } else {
        const old = role.permissions.map((rp) => rp.permission.key);
        keys = old.flatMap((k) => {
          const [mod, action] = k.split('.');
          return LEGACY_KEYS[mod!] ? LEGACY_KEYS[mod!]!.map((m) => `${m}.${action}`) : [k];
        }).filter((k) => ALL_PERMISSIONS.includes(k));
      }
      const perms = await prisma.permission.findMany({ where: { key: { in: keys } } });
      await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
      await prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
    }
    await prisma.setting.create({ data: { key: partD, value: new Date().toISOString() } });
    // The earlier one-time role changes below are part of these defaults now: never run them after this
    for (const key of ['MIGRATION_TECH_BID_DETAILS_HIDDEN', 'MIGRATION_TEC_OUTCOME_MODULE', 'MIGRATION_SALES_NO_COST_VIEW', 'MIGRATION_PHASE2_MODULES']) {
      await prisma.setting.upsert({ where: { key }, update: {}, create: { key, value: 'superseded by Part D' } });
    }
  }

  await prisma.permission.deleteMany({ where: { key: { notIn: ALL_PERMISSIONS } } }); // role links cascade

  // 2. System roles. Admin always gets everything. Sales/Tech get their defaults only when they
  //    have no permissions yet (first run, or after the old names were removed), so changes
  //    Admin made on the Roles page are kept when the seed runs again.
  //    Built-in roles Admin deleted on the Roles page stay deleted (never Admin).
  const deletedRow = await prisma.setting.findUnique({ where: { key: 'DELETED_ROLES' } });
  const deletedRoles = new Set<string>(deletedRow ? (JSON.parse(deletedRow.value) as string[]) : []);
  for (const [name, keys] of Object.entries(DEFAULT_ROLES)) {
    if (name !== 'Admin' && deletedRoles.has(name)) continue;
    const role = await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name, isSystem: true },
    });
    const current = await prisma.rolePermission.count({ where: { roleId: role.id } });
    if (name !== 'Admin' && current > 0) continue;
    const perms = await prisma.permission.findMany({ where: { key: { in: keys } } });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
    });
  }

  // 2a. Brief v2 part 4 (roles and permissions), once: the new special-action switches for the
  //     existing roles as in the permission matrix, and two-step login for Admin, Accounts and HR.
  //     New roles (Management, Sales Manager, Tech Manager, Production, Auditor) got their defaults above.
  const part4 = 'MIGRATION_PART4_ROLES';
  if (!(await prisma.setting.findUnique({ where: { key: part4 } }))) {
    const grants: [string, string[]][] = [
      ['Sales', ['act_owner.view', 'act_cancel.view', 'act_export.view']],
      ['Accounts', ['bid_upload.view', 'costing.view', 'final_prices.view', 'customers.view', 'documents.view', 'reports.view']],
      ['HR', ['users.view', 'users.edit']],
    ];
    for (const [roleName, keys] of grants) {
      const role = await prisma.role.findUnique({ where: { name: roleName } });
      if (!role) continue;
      const perms = await prisma.permission.findMany({ where: { key: { in: keys } } });
      await prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })), skipDuplicates: true });
    }
    await prisma.role.updateMany({ where: { name: { in: ['Admin', 'Accounts', 'HR'] } }, data: { twoFactor: true } });
    await prisma.setting.create({ data: { key: part4, value: new Date().toISOString() } });
  }

  // 2a2. Brief v2 part 5, once: reminder rules. Day settings someone changed carry over (as "Nd").
  const part5 = 'MIGRATION_PART5_REMINDER_RULES';
  if (!(await prisma.setting.findUnique({ where: { key: part5 } }))) {
    const carry: [string, string, string][] = [['BID_END_REMINDER_DAYS', 'BID_CLOSE', ',6h'], ['PREBID_REMINDER_DAYS', 'PREBID', ''], ['TEC_REMINDER_DAYS', 'TEC', ''], ['ATP_REMINDER_DAYS', 'ATP', ''], ['DELIVER_BY_REMINDER_DAYS', 'DELIVER_BY', '']];
    for (const [key, event, extra] of carry) {
      const row = await prisma.setting.findUnique({ where: { key } });
      const d = DEFAULT_RULES.find((r) => r.event === event)!;
      if (row?.value) await prisma.reminderRule.upsert({ where: { event }, update: {}, create: { event, offsets: daysToOffsets(row.value) + extra, recipients: d.recipients, escalateAfterHours: d.escalateAfterHours, escalateTo: d.escalateTo } });
    }
    await prisma.setting.create({ data: { key: part5, value: new Date().toISOString() } });
  }

  // 2a2b. Once: Final BOM became its own module (Dec 2026). Sales and Sales Manager enter it; the
  //       roles that read supply orders can see it. Admin gets every permission anyway.
  const fb = 'MIGRATION_FINAL_BOM_MODULE';
  if (!(await prisma.setting.findUnique({ where: { key: fb } }))) {
    const grants: [string, string[]][] = [
      ['Sales', ['final_bom.view', 'final_bom.edit']], ['Sales Manager', ['final_bom.view', 'final_bom.edit']],
      ['Management', ['final_bom.view']], ['Tech Manager', ['final_bom.view']], ['Accounts', ['final_bom.view']],
      ['Production', ['final_bom.view']], ['Auditor', ['final_bom.view']],
    ];
    for (const [roleName, keys] of grants) {
      const role = await prisma.role.findUnique({ where: { name: roleName } });
      if (!role) continue;
      const perms = await prisma.permission.findMany({ where: { key: { in: keys } } });
      await prisma.rolePermission.createMany({ data: perms.map((x) => ({ roleId: role.id, permissionId: x.id })), skipDuplicates: true });
    }
    await prisma.setting.create({ data: { key: fb, value: new Date().toISOString() } });
  }

  // 2a3. Once: "Download files" became its own switch. Roles that saved files before keep it;
  //      Tech, Tech Manager, Production and Auditor can only preview (Admin can tick it on the Roles page).
  const dl = 'MIGRATION_DOWNLOAD_SWITCH';
  if (!(await prisma.setting.findUnique({ where: { key: dl } }))) {
    const p = await prisma.permission.upsert({ where: { key: 'act_download.view' }, update: {}, create: { key: 'act_download.view', description: 'Download files' } });
    const roles = await prisma.role.findMany({ where: { name: { in: ['Admin', 'Management', 'Sales Manager', 'Sales', 'Accounts', 'HR'] } } });
    await prisma.rolePermission.createMany({ data: roles.map((r) => ({ roleId: r.id, permissionId: p.id })), skipDuplicates: true });
    await prisma.setting.create({ data: { key: dl, value: new Date().toISOString() } });
  }

  // 2b. One-time change (Dec 2026): Tech no longer sees the full bid details or the bid PDF,
  //     only bid no, item category, quantity and the tech spec. Runs once, so if Admin ticks
  //     Bid upload View for Tech again on the Roles page, that choice is kept.
  const once = 'MIGRATION_TECH_BID_DETAILS_HIDDEN';
  if (!(await prisma.setting.findUnique({ where: { key: once } }))) {
    await prisma.rolePermission.deleteMany({
      where: { role: { name: 'Tech' }, permission: { key: 'bid_upload.view' } },
    });
    await prisma.setting.create({ data: { key: once, value: new Date().toISOString() } });
  }

  // 2c. One-time change (Dec 2026): TEC outcome became its own module (step 8).
  //     Existing Sales gets View+Edit, Tech gets View, like the new defaults.
  const once2 = 'MIGRATION_TEC_OUTCOME_MODULE';
  if (!(await prisma.setting.findUnique({ where: { key: once2 } }))) {
    const grant = async (roleName: string, keys: string[]) => {
      const role = await prisma.role.findUnique({ where: { name: roleName } });
      if (!role) return;
      const perms = await prisma.permission.findMany({ where: { key: { in: keys } } });
      await prisma.rolePermission.createMany({
        data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })), skipDuplicates: true,
      });
    };
    await grant('Sales', ['tec_outcome.view', 'tec_outcome.edit']);
    await grant('Tech', ['tec_outcome.view']);
    await prisma.setting.create({ data: { key: once2, value: new Date().toISOString() } });
  }

  // 2d. One-time change (Dec 2026, audit A4): Sales must not see cost price, BOM or margin.
  const once3 = 'MIGRATION_SALES_NO_COST_VIEW';
  if (!(await prisma.setting.findUnique({ where: { key: once3 } }))) {
    await prisma.rolePermission.deleteMany({
      where: { role: { name: 'Sales' }, permission: { key: { in: ['costing.view', 'costing.edit'] } } },
    });
    await prisma.setting.create({ data: { key: once3, value: new Date().toISOString() } });
  }

  // 2e. One-time change (Phase 2): give existing Sales and Tech the new modules
  //     (supply orders, delivery, ATP, payment, customers, competitors) as in the defaults.
  const once4 = 'MIGRATION_PHASE2_MODULES';
  if (!(await prisma.setting.findUnique({ where: { key: once4 } }))) {
    const NEW = ['supply_orders', 'delivery', 'atp', 'payment', 'customers', 'competitors'];
    for (const roleName of ['Sales', 'Tech']) {
      const role = await prisma.role.findUnique({ where: { name: roleName } });
      if (!role) continue;
      const keys = DEFAULT_ROLES[roleName]!.filter((k) => NEW.includes(k.split('.')[0]!));
      const perms = await prisma.permission.findMany({ where: { key: { in: keys } } });
      await prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })), skipDuplicates: true });
    }
    await prisma.setting.create({ data: { key: once4, value: new Date().toISOString() } });
  }

  // 2f. Settings for the integrations (Part F); values can be changed later in the database / settings page
  for (const [key, value] of [
    ['CALENDAR_SENDER', 'bids@insidefpv.com'],
    ['CALENDAR_GROUP', 'trials@insidefpv.com'],
    ['CANVA_ACCEPTANCE_TEMPLATE_URL', ''],
  ]) {
    await prisma.setting.upsert({ where: { key: key! }, update: {}, create: { key: key!, value: value! } });
  }
  // The InsideFPV row in the competitor list (it takes part in every TEC and price comparison)
  const ourName = (await prisma.setting.findUnique({ where: { key: 'OUR_COMPANY_NAME' } }))?.value ?? 'Inside FPV';
  await prisma.competitor.upsert({
    where: { nameKey: ourName.toLowerCase().replace(/\s+/g, ' ').trim() },
    update: { isOurCompany: true },
    create: { name: ourName, nameKey: ourName.toLowerCase().replace(/\s+/g, ' ').trim(), isOurCompany: true, type: 'OEM', class1: true },
  });

  // 3. Every tender needs an owner: older tenders get their uploader
  await prisma.$executeRaw`UPDATE "Tender" SET "ownerId" = "createdById" WHERE "ownerId" IS NULL`;

  // 4. First admin
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'Admin' } });
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@insidefpv.com';
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      name: 'Admin',
      email,
      passwordHash: await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD ?? 'change-me', 10),
      roleId: adminRole.id,
    },
  });

  // 5. Settings
  const settings: Record<string, string> = {
    OUR_COMPANY_NAME: 'Inside FPV',
    ON_HOLD_DEFAULT_REMINDER_DAYS: '3',
    BID_END_REMINDER_DAYS: '3,1',
    PREBID_REMINDER_DAYS: '1',
    TEC_REMINDER_DAYS: '1',
    DELIVERY_REMINDER_DAYS: '15',
  };
  for (const [key, value] of Object.entries(settings)) {
    await prisma.setting.upsert({ where: { key }, update: {}, create: { key, value } });
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
