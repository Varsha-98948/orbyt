-- Notifications, more kinds of blocks, and connections to other websites.

-- New blocks. Nesting and whether a toggle is open live in the block's properties.
ALTER TABLE public.workspace_page_blocks DROP CONSTRAINT workspace_page_blocks_type_check;
ALTER TABLE public.workspace_page_blocks ADD CONSTRAINT workspace_page_blocks_type_check
  CHECK (type IN ('paragraph', 'heading', 'bulleted_list', 'numbered_list', 'checklist', 'code', 'toggle', 'quote', 'callout', 'divider', 'table'));

-- What a person should hear about. The words are written by the app, so only facts are kept here.
CREATE TABLE public.workspace_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.workspaces(user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('invite', 'opened', 'edited', 'deadline', 'run_failed')),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Says the same thing only once.
  once TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  -- Taken off the list. The row stays for a while, so that the same thing is not announced again.
  cleared BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (user_id, once)
);
CREATE INDEX idx_workspace_notifications_user ON public.workspace_notifications(user_id, created_at DESC);

-- When the invited person was told, and when they first opened the page.
ALTER TABLE public.workspace_page_members ADD COLUMN notified_at TIMESTAMPTZ;
ALTER TABLE public.workspace_page_members ADD COLUMN opened_at TIMESTAMPTZ;

-- Websites a recipe can send to. The address is a secret: whoever has it can post there.
CREATE TABLE public.workspace_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.workspaces(user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('discord', 'slack', 'zapier', 'make', 'n8n', 'ifttt', 'custom')),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  last_error TEXT
);
CREATE INDEX idx_workspace_connections_user ON public.workspace_connections(user_id, created_at);

-- Recipes that another website starts. The token in the address is the only key.
ALTER TABLE public.workspace_recipes DROP CONSTRAINT workspace_recipes_trigger_check;
ALTER TABLE public.workspace_recipes ADD CONSTRAINT workspace_recipes_trigger_check CHECK (trigger_type IN ('manual', 'scheduled', 'webhook'));
CREATE TABLE public.workspace_recipe_hooks (
  recipe_id UUID PRIMARY KEY REFERENCES public.workspace_recipes(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Calls wait their turn, because a recipe runs once at a time.
ALTER TABLE public.workspace_recipe_runs ADD COLUMN input JSONB;
ALTER TABLE public.workspace_recipe_runs DROP CONSTRAINT workspace_recipe_runs_status_check;
ALTER TABLE public.workspace_recipe_runs ADD CONSTRAINT workspace_recipe_runs_status_check
  CHECK (status IN ('queued', 'running', 'success', 'failed', 'stopped'));
CREATE INDEX idx_workspace_recipe_runs_queued ON public.workspace_recipe_runs(created_at) WHERE status = 'queued';

-- One private address per person where a calendar can read their deadlines.
CREATE TABLE public.workspace_calendar_feeds (
  user_id UUID PRIMARY KEY REFERENCES public.workspaces(user_id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
