-- Baseline: the schema Orbyt already runs in production.
-- Every statement is idempotent, so applying this to the existing database changes nothing.
-- The neon_auth schema is owned by Neon Auth and must exist first.

CREATE TABLE IF NOT EXISTS public.workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Personal Workspace',
  description TEXT DEFAULT 'Private workspace created on Orbyt',
  settings JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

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

ALTER TABLE public.workspace_pages 
ADD COLUMN IF NOT EXISTS parent_page_id UUID REFERENCES public.workspace_pages(id) ON DELETE CASCADE;

ALTER TABLE public.workspace_pages 
ADD COLUMN IF NOT EXISTS pinned BOOLEAN DEFAULT FALSE;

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

ALTER TABLE public.workspace_interface_settings
ADD COLUMN IF NOT EXISTS active_mode TEXT NOT NULL DEFAULT 'Personal';

ALTER TABLE public.workspace_interface_settings
ADD COLUMN IF NOT EXISTS mode_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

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

CREATE INDEX IF NOT EXISTS idx_workspaces_user_id ON public.workspaces(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_pages_user_id ON public.workspace_pages(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_pages_mode ON public.workspace_pages(user_id, mode);

CREATE INDEX IF NOT EXISTS idx_workspace_pages_workspace_id ON public.workspace_pages(workspace_id);

CREATE INDEX IF NOT EXISTS idx_workspace_pages_parent_page_id ON public.workspace_pages(parent_page_id);

CREATE INDEX IF NOT EXISTS idx_workspace_pages_pinned ON public.workspace_pages(pinned);

CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_page_pos ON public.workspace_page_blocks(page_id, position);

CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_user_id ON public.workspace_page_blocks(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_page_links_page_pos ON public.workspace_page_links(page_id, position);

CREATE INDEX IF NOT EXISTS idx_workspace_page_links_user_id ON public.workspace_page_links(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_interface_user_id ON public.workspace_interface_settings(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_deadlines_user_id ON public.workspace_deadlines(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_pages_user_title ON public.workspace_pages(user_id, title);

CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_user_type ON public.workspace_page_blocks(user_id, type);

CREATE INDEX IF NOT EXISTS idx_workspace_deadlines_user_title ON public.workspace_deadlines(user_id, title);

CREATE INDEX IF NOT EXISTS idx_workspace_page_links_user_title ON public.workspace_page_links(user_id, title);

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

CREATE INDEX IF NOT EXISTS idx_workspace_recipes_user_id ON public.workspace_recipes(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_recipes_mode ON public.workspace_recipes(user_id, mode);

CREATE INDEX IF NOT EXISTS idx_workspace_recipe_runs_recipe_id ON public.workspace_recipe_runs(recipe_id);

CREATE INDEX IF NOT EXISTS idx_workspace_recipe_runs_user_id ON public.workspace_recipe_runs(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_recipe_runs_status ON public.workspace_recipe_runs(status);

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

CREATE INDEX IF NOT EXISTS idx_workspace_blueprints_user_id ON public.workspace_blueprints(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_blueprints_mode ON public.workspace_blueprints(target_mode);

CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_blueprint_id ON public.workspace_blueprint_shares(blueprint_id);

CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_email ON public.workspace_blueprint_shares(shared_with_email);

CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_user_id ON public.workspace_blueprint_shares(shared_with_user_id);

CREATE TABLE IF NOT EXISTS public.workspace_page_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  blocks JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_page_revisions_page_id ON public.workspace_page_revisions(page_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_page_revisions_user_id ON public.workspace_page_revisions(user_id);

-- One-time data fixes the server used to repeat on every boot.
UPDATE public.workspace_pages SET mode = 'Projects' WHERE mode = 'Build';

UPDATE public.workspace_pages SET mode = 'Work' WHERE mode = 'Focus';

UPDATE public.workspace_deadlines SET mode = 'Projects' WHERE mode = 'Build';

UPDATE public.workspace_deadlines SET mode = 'Work' WHERE mode = 'Focus';

INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, position)
SELECT p.id, p.user_id, 'paragraph', p.content, 0
FROM public.workspace_pages p
WHERE p.content IS NOT NULL AND p.content != ''
  AND NOT EXISTS (
    SELECT 1 FROM public.workspace_page_blocks b WHERE b.page_id = p.id
  );
