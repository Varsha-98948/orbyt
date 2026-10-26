import { neon } from '@neondatabase/serverless';
import fs from 'node:fs';

const envContent = fs.readFileSync('.env.local', 'utf-8');
const match = envContent.match(/DATABASE_URL="?([^"\n\r]+)"?/);
const dbUrl = process.env.DATABASE_URL || (match ? match[1] : '');

if (!dbUrl) {
  console.error('DATABASE_URL not found');
  process.exit(1);
}

const sql = neon(dbUrl);

async function init() {
  console.log('Initializing Orbyt Postgres schema...');

  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspaces (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL UNIQUE REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT 'Personal Workspace',
      description TEXT DEFAULT 'Private workspace created on Orbyt',
      settings JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_pages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Welcome to Orbyt',
      content TEXT DEFAULT '',
      icon TEXT DEFAULT '📄',
      mode TEXT NOT NULL DEFAULT 'Personal',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspaces_user_id ON public.workspaces(user_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_user_id ON public.workspace_pages(user_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_workspace_id ON public.workspace_pages(workspace_id);`);

  console.log('Schema created successfully!');
}

init().catch((err) => {
  console.error('Failed to initialize schema:', err);
  process.exit(1);
});
