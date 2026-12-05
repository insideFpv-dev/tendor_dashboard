import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { DEFAULT_ROLES, PERMISSIONS } from '../src/auth/permissions';

const prisma = new PrismaClient();

async function main() {
  // 1. Permissions
  for (const key of Object.values(PERMISSIONS)) {
    await prisma.permission.upsert({ where: { key }, update: {}, create: { key } });
  }

  // 2. System roles with their permissions
  for (const [name, keys] of Object.entries(DEFAULT_ROLES)) {
    const role = await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name, isSystem: true },
    });
    const perms = await prisma.permission.findMany({ where: { key: { in: keys } } });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
    });
  }

  // 3. First admin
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

  // 4. Settings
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
