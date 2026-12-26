// Usage: npm run db:migrate -- --env <development|production> [--status] [--relabel] [--yes-production]
// The connection comes from DATABASE_URL_UNPOOLED (preferred) or DATABASE_URL.
import { Client } from '@neondatabase/serverless';
import { migrate, migrationStatus } from '../server/lib/migrate.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const environment = args[args.indexOf('--env') + 1];

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!flag('--env') || !environment || environment.startsWith('--')) fail('Say which database this is: --env development or --env production.');
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) fail('Set DATABASE_URL_UNPOOLED or DATABASE_URL.');

const client = new Client(url);
await client.connect();
const conn = {
  exec: (text) => client.query(text),
  query: async (text, params) => (await client.query(text, params)).rows,
};
try {
  const { host, pathname } = new URL(url);
  const status = await migrationStatus(conn);
  console.log(`Database: ${host}${pathname}`);
  console.log(`Marked as: ${status.environment ?? 'not marked yet'}`);
  for (const m of status.migrations) {
    console.log(`  ${m.appliedAt ? 'applied' : 'pending'}  ${m.id}${m.changedSinceApplied ? '  (EDITED SINCE APPLIED)' : ''}`);
  }
  if (!flag('--status')) {
    // A database that already has users, but no marker, may well be production.
    const [{ n }] = await conn.query(
      `SELECT CASE WHEN to_regclass('neon_auth."user"') IS NULL THEN 0
              ELSE (xpath('/row/c/text()', query_to_xml('SELECT COUNT(*) AS c FROM neon_auth."user"', false, true, '')))[1]::text::int END AS n`
    );
    if (environment === 'production' && !flag('--yes-production')) {
      throw new Error('Nothing was changed. Back up first (create a Neon branch), then add --yes-production.');
    }
    if (environment !== 'production' && !status.environment && n > 0 && !flag('--relabel')) {
      throw new Error(`Nothing was changed. This unmarked database has ${n} user account(s). If it is a copy made for development, add --relabel.`);
    }
    const ran = await migrate(conn, { environment, relabel: flag('--relabel'), log: (line) => console.log(line) });
    console.log(ran.length ? `Done. ${ran.length} migration(s) applied.` : 'Already up to date.');
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
