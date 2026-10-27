import { neon } from '@neondatabase/serverless';
import fs from 'node:fs';

let dbUrl = process.env.DATABASE_URL || '';
if (!dbUrl && fs.existsSync('.env.local')) {
  const envContent = fs.readFileSync('.env.local', 'utf-8');
  const match = envContent.match(/DATABASE_URL="?([^"\n\r]+)"?/);
  if (match) dbUrl = match[1];
}

if (!dbUrl) {
  console.error('DATABASE_URL not found');
  process.exit(1);
}

const sql = neon(dbUrl);

async function init() {
  console.log('Initializing Orbyt Postgres schema (Phase 1 & Phase 2 Content Engine)...');

  // Workspaces table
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

  // Workspace pages table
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

  // Hierarchical parent_page_id column
  await sql.query(`
    ALTER TABLE public.workspace_pages 
    ADD COLUMN IF NOT EXISTS parent_page_id UUID REFERENCES public.workspace_pages(id) ON DELETE CASCADE;
  `);

  // Block editor storage table
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_page_blocks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      page_id UUID NOT NULL REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'paragraph',
      content TEXT NOT NULL DEFAULT '',
      properties JSONB NOT NULL DEFAULT '{}'::jsonb,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Resource links table
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_page_links (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      page_id UUID NOT NULL REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Phase 3: Page pinning column
  await sql.query(`
    ALTER TABLE public.workspace_pages 
    ADD COLUMN IF NOT EXISTS pinned BOOLEAN DEFAULT FALSE;
  `);

  // Phase 3 & 4: Interface Settings table (Dashboard layouts, sidebar preferences, active mode, mode preferences)
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_interface_settings (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
      user_id UUID NOT NULL UNIQUE REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      active_mode TEXT NOT NULL DEFAULT 'Personal',
      dashboard_layout JSONB NOT NULL DEFAULT '{"widgets": []}'::jsonb,
      sidebar_preferences JSONB NOT NULL DEFAULT '{"sections": []}'::jsonb,
      custom_shortcuts JSONB NOT NULL DEFAULT '[]'::jsonb,
      mode_preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await sql.query(`
    ALTER TABLE public.workspace_interface_settings
    ADD COLUMN IF NOT EXISTS active_mode TEXT NOT NULL DEFAULT 'Personal';
  `);

  await sql.query(`
    ALTER TABLE public.workspace_interface_settings
    ADD COLUMN IF NOT EXISTS mode_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;
  `);

  // Phase 3: Deadlines & Milestones table
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_deadlines (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      due_date DATE NOT NULL,
      mode TEXT NOT NULL DEFAULT 'Personal',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Indexes
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspaces_user_id ON public.workspaces(user_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_user_id ON public.workspace_pages(user_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_mode ON public.workspace_pages(user_id, mode);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_workspace_id ON public.workspace_pages(workspace_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_parent_page_id ON public.workspace_pages(parent_page_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_pinned ON public.workspace_pages(pinned);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_page_pos ON public.workspace_page_blocks(page_id, position);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_user_id ON public.workspace_page_blocks(user_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_links_page_pos ON public.workspace_page_links(page_id, position);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_links_user_id ON public.workspace_page_links(user_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_interface_user_id ON public.workspace_interface_settings(user_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_deadlines_user_id ON public.workspace_deadlines(user_id);`);

  // Phase 5: Search optimization indexes
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_user_title ON public.workspace_pages(user_id, title);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_user_type ON public.workspace_page_blocks(user_id, type);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_deadlines_user_title ON public.workspace_deadlines(user_id, title);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_links_user_title ON public.workspace_page_links(user_id, title);`);

  // Phase 4 Non-destructive migration: map legacy starter modes Build -> Projects and Focus -> Work
  await sql.query(`UPDATE public.workspace_pages SET mode = 'Projects' WHERE mode = 'Build';`);
  await sql.query(`UPDATE public.workspace_pages SET mode = 'Work' WHERE mode = 'Focus';`);
  await sql.query(`UPDATE public.workspace_deadlines SET mode = 'Projects' WHERE mode = 'Build';`);
  await sql.query(`UPDATE public.workspace_deadlines SET mode = 'Work' WHERE mode = 'Focus';`);

  // Data migration: ensure existing pages with non-empty text content have an initial paragraph block
  await sql.query(`
    INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, position)
    SELECT p.id, p.user_id, 'paragraph', p.content, 0
    FROM public.workspace_pages p
    WHERE p.content IS NOT NULL AND p.content != ''
      AND NOT EXISTS (
        SELECT 1 FROM public.workspace_page_blocks b WHERE b.page_id = p.id
      );
  `);

  // Phase 6: Automation Recipes table
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_recipes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'Personal',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      trigger_type TEXT NOT NULL DEFAULT 'manual',
      trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
      conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
      actions JSONB NOT NULL DEFAULT '[]'::jsonb,
      failure_policy TEXT NOT NULL DEFAULT 'stop',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Phase 6: Automation Recipe Runs (Execution History) table
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_recipe_runs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      recipe_id UUID NOT NULL REFERENCES public.workspace_recipes(id) ON DELETE CASCADE,
      workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'running',
      trigger_type TEXT NOT NULL DEFAULT 'manual',
      mode TEXT NOT NULL DEFAULT 'Personal',
      started_at TIMESTAMPTZ DEFAULT NOW(),
      finished_at TIMESTAMPTZ,
      duration_ms INTEGER DEFAULT 0,
      step_results JSONB NOT NULL DEFAULT '[]'::jsonb,
      error_message TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Phase 7: Blueprints table
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_blueprints (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      target_mode TEXT NOT NULL DEFAULT 'Personal',
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      include_content BOOLEAN NOT NULL DEFAULT FALSE,
      content_bundle JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Phase 7: Blueprint shares table
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_blueprint_shares (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      blueprint_id UUID NOT NULL REFERENCES public.workspace_blueprints(id) ON DELETE CASCADE,
      shared_by_user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      shared_with_email TEXT NOT NULL,
      shared_with_user_id UUID REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      permission TEXT NOT NULL DEFAULT 'view',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(blueprint_id, shared_with_email)
    );
  `);

  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprints_user_id ON public.workspace_blueprints(user_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprints_mode ON public.workspace_blueprints(target_mode);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_blueprint_id ON public.workspace_blueprint_shares(blueprint_id);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_email ON public.workspace_blueprint_shares(shared_with_email);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_user_id ON public.workspace_blueprint_shares(shared_with_user_id);`);

  // Phase 9: Page Revisions & Point-in-time Snapshot History
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.workspace_page_revisions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      page_id UUID NOT NULL REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      blocks JSONB NOT NULL DEFAULT '[]'::jsonb,
      summary TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_revisions_page_id ON public.workspace_page_revisions(page_id, created_at DESC);`);
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_revisions_user_id ON public.workspace_page_revisions(user_id);`);

  console.log('Schema created and migrated successfully for Phase 1 - Phase 9 (Advanced Capabilities)!');
}

init().catch((err) => {
  console.error('Failed to initialize schema:', err);
  process.exit(1);
});

