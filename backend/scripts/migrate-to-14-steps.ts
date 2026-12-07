/**
 * Moves existing tenders onto the 14-step flow (rebuild brief, Phase 2).
 *
 *   npm run migrate:14-steps            → dry run: prints what would change, writes nothing
 *   npm run migrate:14-steps -- --apply → makes the changes
 *
 * Safe to run more than once: everything is matched first and only missing records are added.
 * Nothing is deleted; the old columns stay until Phase 3.
 *
 * Per tender:
 *   - currentStep / state / on-hold / no-bid or lost reason, from the approved mapping
 *     (src/migration/map-to-14-steps.ts)
 *   - Customer from the beneficiary name + address; the 2IC and CO become its contacts
 *   - Competitors from the TEC outcome / final prices (one list; "raphe" = "Raphe")
 *   - Pre-bid and TEC dates on the calendar
 *   - An order becomes a supply order (months → days to deliver); its PDF is linked to it
 *   - Each document gets its stage (Bid / TEC / Order)
 */
import { PrismaClient } from '@prisma/client';
import { daysBetween, mapTender, nameKey, STEP_FOR_STATUS } from '../src/migration/map-to-14-steps';

const apply = process.argv.includes('--apply');
const prisma = new PrismaClient();

const STAGE_BY_TYPE = { TEC_DOCUMENT: 'TEC', ORDER_DOCUMENT: 'ORDER' } as const;

async function main() {
  const tenders = await prisma.tender.findMany({
    orderBy: { createdAt: 'asc' },
    include: {
      techDecisions: { select: { decision: true, reason: true, createdAt: true } },
      bidResults: true,
      order: true,
      supplyOrder: true,
      calendarEvents: true,
      documents: { select: { id: true, type: true, stage: true } },
    },
  });
  const ourName = (await prisma.setting.findUnique({ where: { key: 'OUR_COMPANY_NAME' } }))?.value ?? 'Inside FPV';

  console.log(`${apply ? 'APPLYING' : 'DRY RUN (nothing is written; add -- --apply to make the changes)'}: ${tenders.length} tender(s)\n`);
  const rows: string[][] = [['Bid No', 'Old status', 'New step', 'State', 'Notes']];
  const counts = { customers: 0, contacts: 0, competitors: 0, bidders: 0, events: 0, supplyOrders: 0, documents: 0 };
  const knownCustomers = new Set((await prisma.customer.findMany({ select: { nameKey: true } })).map((c) => c.nameKey));
  const knownCompetitors = new Set((await prisma.competitor.findMany({ select: { nameKey: true } })).map((c) => c.nameKey));

  for (const t of tenders) {
    const m = mapTender(t);
    const notes: string[] = [STEP_FOR_STATUS[t.status].note];
    if (m.noBidReason) notes.push(`no-bid: ${m.noBidReason}`);
    if (m.lostReason) notes.push(m.lostReason);

    // Customer + contacts
    let customerId = t.customerId;
    const ck = t.customerName ? nameKey(t.customerName) : '';
    if (ck && !customerId) {
      if (!knownCustomers.has(ck)) { counts.customers++; knownCustomers.add(ck); notes.push(`new customer "${t.customerName}"`); }
      if (apply) {
        const c = await prisma.customer.upsert({
          where: { nameKey: ck },
          update: {},
          create: { unitName: t.customerName!.trim(), nameKey: ck, address: t.customerAddress, organisation: t.organisation ?? null },
        });
        customerId = c.id;
      }
    }
    const contacts = [
      { role: 'TWO_IC' as const, name: t.secondInChargeName, phone: t.secondInChargePhone },
      { role: 'CO' as const, name: t.coName, phone: t.coPhone },
    ].filter((c) => c.name?.trim());
    for (const c of contacts) {
      if (!apply) { counts.contacts++; continue; }
      if (!customerId) continue;
      const exists = await prisma.contact.findFirst({ where: { customerId, role: c.role, name: c.name!.trim() } });
      if (!exists) {
        await prisma.contact.create({ data: { customerId, role: c.role, name: c.name!.trim(), phone: c.phone ?? null } });
        counts.contacts++;
      }
    }

    // Competitors (incl. our own row) from the TEC outcome / final prices
    for (const b of t.bidResults) {
      const key = b.isOurCompany ? nameKey(ourName) : nameKey(b.bidderName);
      if (!knownCompetitors.has(key)) { counts.competitors++; knownCompetitors.add(key); }
      counts.bidders++;
      if (!apply) continue;
      const comp = await prisma.competitor.upsert({
        where: { nameKey: key },
        update: {},
        create: { name: b.isOurCompany ? ourName : b.bidderName.trim(), nameKey: key, isOurCompany: b.isOurCompany },
      });
      // a different spelling of a known competitor is kept as an alias
      if (!b.isOurCompany && comp.name !== b.bidderName.trim() && !comp.aliases.includes(b.bidderName.trim())) {
        await prisma.competitor.update({ where: { id: comp.id }, data: { aliases: { push: b.bidderName.trim() } } });
      }
      await prisma.tenderCompetitor.upsert({
        where: { tenderId_competitorId: { tenderId: t.id, competitorId: comp.id } },
        update: {},
        create: {
          tenderId: t.id, competitorId: comp.id, attendedTec: b.attendedTec, qualified: b.qualified,
          finalPrice: b.finalPrice ?? null, rank: b.rank ?? null,
        },
      });
    }

    // Calendar: pre-bid and TEC
    const events = [
      ...(t.prebidDateTime && !t.calendarEvents.some((e) => e.kind === 'PREBID')
        ? [{ kind: 'PREBID' as const, start: t.prebidDateTime, location: t.prebidVenue }] : []),
      ...(t.tecDateTime && !t.calendarEvents.some((e) => e.kind === 'TEC')
        ? [{ kind: 'TEC' as const, start: t.tecDateTime, location: t.tecVenue }] : []),
    ];
    counts.events += events.length;
    if (apply && events.length) {
      await prisma.calendarEvent.createMany({ data: events.map((e) => ({ ...e, tenderId: t.id })) });
    }

    // Order → supply order
    let supplyOrderId = t.supplyOrder?.id ?? null;
    if (t.order && !t.supplyOrder) {
      const days = daysBetween(t.order.orderDate, t.order.deliveryDate);
      counts.supplyOrders++;
      notes.push(`supply order: ${days} days to deliver`);
      if (apply) {
        const so = await prisma.supplyOrder.create({
          data: {
            tenderId: t.id, orderNo: t.order.orderNo, orderDate: t.order.orderDate, daysToDeliver: days,
            deliverBy: t.order.deliveryDate, stage: t.status === 'ORDER_RECEIVED' ? 'DELIVERY' : 'SUPPLY_ORDER',
            createdById: t.ownerId ?? t.createdById,
          },
        });
        supplyOrderId = so.id;
      }
    }

    // Document stages
    for (const d of t.documents) {
      const stage = (STAGE_BY_TYPE as Record<string, 'TEC' | 'ORDER'>)[d.type] ?? 'BID';
      if (d.stage === stage && !(stage === 'ORDER' && supplyOrderId)) continue;
      counts.documents++;
      if (apply) {
        await prisma.tenderDocument.update({
          where: { id: d.id },
          data: { stage, ...(stage === 'ORDER' && supplyOrderId ? { supplyOrderId } : {}) },
        });
      }
    }

    if (apply) {
      await prisma.tender.update({
        where: { id: t.id },
        data: {
          currentStep: m.currentStep, state: m.state, onHold: m.onHold, noBidReason: m.noBidReason, lostReason: m.lostReason,
          ...(m.applied && !t.appliedAt ? { appliedAt: t.updatedAt } : {}),
          ...(customerId && !t.customerId ? { customerId } : {}),
        },
      });
    }
    rows.push([t.bidNo, t.status, `${m.currentStep}`, m.state, notes.join('; ')]);
  }

  // Print the mapping as a table
  const widths = rows[0]!.map((_, i) => Math.min(40, Math.max(...rows.map((r) => r[i]!.length))));
  for (const [i, r] of rows.entries()) {
    console.log(r.map((c, j) => (j === r.length - 1 ? c : c.padEnd(widths[j]!))).join('  '));
    if (i === 0) console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  }
  console.log(`\n${apply ? 'Added' : 'Would add'}: ${counts.customers} customer(s), ${counts.contacts} contact(s), ` +
    `${counts.competitors} competitor(s) (${counts.bidders} bidder row(s)), ${counts.events} calendar event(s), ` +
    `${counts.supplyOrders} supply order(s); ${counts.documents} document stage(s) set.`);
  if (!apply) console.log('\nIf this looks right: npm run migrate:14-steps -- --apply');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
