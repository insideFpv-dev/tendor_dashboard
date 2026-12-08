/**
 * Deletes ALL tenders and their uploaded files, to start again from an empty dashboard.
 * Keeps users, roles, permissions and settings.
 *
 *   npm run reset:tenders -- --yes          tenders, orders and files
 *   npm run reset:tenders -- --yes --all    also customers (with contacts) and competitors
 *                                           (insideFPV's own competitor row is kept)
 *
 * Everything linked to a tender (documents, decisions, BOM, team, TEC, results, orders,
 * notifications, reminders, activity log) is removed with it. This cannot be undone.
 */
import { PrismaClient } from '@prisma/client';
import { existsSync, readdirSync, rmSync } from 'fs';
import { join, resolve } from 'path';

async function main() {
  if (!process.argv.includes('--yes')) {
    console.log('This deletes ALL tenders and uploaded files (users and roles are kept).');
    console.log('Run again with --yes to do it:  npm run reset:tenders -- --yes');
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const { count } = await prisma.tender.deleteMany({}); // linked rows go with it (onDelete: Cascade)
    await prisma.notification.deleteMany({ where: { tenderId: null } }).catch(() => undefined);
    console.log(`Deleted ${count} tender(s) and everything linked to them.`);
    if (process.argv.includes('--all')) {
      const customers = await prisma.customer.deleteMany({}); // contacts go with them
      const competitors = await prisma.competitor.deleteMany({ where: { isOurCompany: false } });
      console.log(`Deleted ${customers.count} customer(s) and ${competitors.count} competitor(s).`);
    }
  } finally {
    await prisma.$disconnect();
  }

  const dir = resolve(process.env.UPLOAD_DIR || 'uploads');
  if (existsSync(dir)) {
    const entries = readdirSync(dir);
    for (const name of entries) rmSync(join(dir, name), { recursive: true, force: true });
    console.log(`Removed ${entries.length} item(s) from ${dir}.`);
  } else {
    console.log(`No upload folder at ${dir}; nothing to remove.`);
  }
  if (process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID) {
    console.log('Note: files in the S3 bucket were not touched.');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
