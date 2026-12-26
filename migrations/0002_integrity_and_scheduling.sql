-- Page versions, trash, database rules, automation scheduling, time zones and history retention.

-- Page versions: lets the server refuse a save based on out-of-date content.
ALTER TABLE public.workspace_pages ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;

-- Trash.
ALTER TABLE public.workspace_pages ADD COLUMN deleted_at TIMESTAMPTZ;
CREATE INDEX idx_workspace_pages_active ON public.workspace_pages(user_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_workspace_pages_trash ON public.workspace_pages(deleted_at) WHERE deleted_at IS NOT NULL;

-- Workspace preferences.
ALTER TABLE public.workspaces ADD COLUMN timezone TEXT;
ALTER TABLE public.workspaces ADD COLUMN onboarded_at TIMESTAMPTZ;
-- Everyone who already has a workspace has seen the product.
UPDATE public.workspaces SET onboarded_at = NOW();

-- Previous interface settings, so that applying a blueprint can be undone.
ALTER TABLE public.workspace_interface_settings ADD COLUMN previous_settings JSONB;

-- History: tell automatic snapshots from ones the user named.
ALTER TABLE public.workspace_page_revisions ADD COLUMN kind TEXT NOT NULL DEFAULT 'auto';
UPDATE public.workspace_page_revisions SET kind = 'manual' WHERE summary IS DISTINCT FROM 'Autosave checkpoint';
ALTER TABLE public.workspace_page_revisions
  ADD CONSTRAINT workspace_page_revisions_kind_check CHECK (kind IN ('auto', 'manual', 'backup'));

-- Scheduling. The database, not process memory, decides what is due.
ALTER TABLE public.workspace_recipes ADD COLUMN next_run_at TIMESTAMPTZ;
CREATE INDEX idx_workspace_recipes_due ON public.workspace_recipes(next_run_at)
  WHERE enabled AND trigger_type = 'scheduled' AND next_run_at IS NOT NULL;

ALTER TABLE public.workspace_recipe_runs ADD COLUMN scheduled_for TIMESTAMPTZ;
ALTER TABLE public.workspace_recipe_runs ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.workspace_recipe_runs ADD COLUMN retry_at TIMESTAMPTZ;
ALTER TABLE public.workspace_recipe_runs ADD COLUMN heartbeat_at TIMESTAMPTZ;
UPDATE public.workspace_recipe_runs
  SET status = 'failed', finished_at = NOW(), error_message = 'Interrupted before it finished.'
  WHERE status = 'running';
-- One run per recipe at a time, and one run per scheduled occurrence.
CREATE UNIQUE INDEX uq_workspace_recipe_runs_active ON public.workspace_recipe_runs(recipe_id) WHERE status = 'running';
CREATE UNIQUE INDEX uq_workspace_recipe_runs_occurrence ON public.workspace_recipe_runs(recipe_id, scheduled_for)
  WHERE scheduled_for IS NOT NULL;
CREATE INDEX idx_workspace_recipe_runs_retry ON public.workspace_recipe_runs(retry_at) WHERE retry_at IS NOT NULL;

-- Allowed values. Unknown modes are not visible anywhere in the app, so move them to Personal.
UPDATE public.workspace_pages SET mode = 'Personal' WHERE mode NOT IN ('Work', 'Personal', 'Study', 'Projects');
UPDATE public.workspace_deadlines SET mode = 'Personal' WHERE mode NOT IN ('Work', 'Personal', 'Study', 'Projects');
UPDATE public.workspace_recipes SET mode = 'Personal' WHERE mode NOT IN ('Work', 'Personal', 'Study', 'Projects');
UPDATE public.workspace_blueprints SET target_mode = 'Personal' WHERE target_mode NOT IN ('Work', 'Personal', 'Study', 'Projects');
UPDATE public.workspace_interface_settings SET active_mode = 'Personal' WHERE active_mode NOT IN ('Work', 'Personal', 'Study', 'Projects');

ALTER TABLE public.workspace_pages ADD CONSTRAINT workspace_pages_mode_check CHECK (mode IN ('Work', 'Personal', 'Study', 'Projects'));
ALTER TABLE public.workspace_deadlines ADD CONSTRAINT workspace_deadlines_mode_check CHECK (mode IN ('Work', 'Personal', 'Study', 'Projects'));
ALTER TABLE public.workspace_deadlines ADD CONSTRAINT workspace_deadlines_status_check CHECK (status IN ('pending', 'completed'));
ALTER TABLE public.workspace_recipes ADD CONSTRAINT workspace_recipes_mode_check CHECK (mode IN ('Work', 'Personal', 'Study', 'Projects'));
ALTER TABLE public.workspace_recipes ADD CONSTRAINT workspace_recipes_trigger_check CHECK (trigger_type IN ('manual', 'scheduled'));
ALTER TABLE public.workspace_recipes ADD CONSTRAINT workspace_recipes_policy_check CHECK (failure_policy IN ('stop', 'continue'));
ALTER TABLE public.workspace_recipe_runs ADD CONSTRAINT workspace_recipe_runs_status_check CHECK (status IN ('running', 'success', 'failed', 'stopped'));
ALTER TABLE public.workspace_blueprints ADD CONSTRAINT workspace_blueprints_mode_check CHECK (target_mode IN ('Work', 'Personal', 'Study', 'Projects'));
ALTER TABLE public.workspace_blueprint_shares ADD CONSTRAINT workspace_blueprint_shares_permission_check CHECK (permission IN ('view', 'edit'));
ALTER TABLE public.workspace_page_blocks ADD CONSTRAINT workspace_page_blocks_type_check
  CHECK (type IN ('paragraph', 'heading', 'bulleted_list', 'numbered_list', 'checklist', 'code'));

-- Block order is unique within a page. Renumber first in case any page has duplicates.
UPDATE public.workspace_page_blocks b SET position = o.rn
  FROM (SELECT id, (ROW_NUMBER() OVER (PARTITION BY page_id ORDER BY position, created_at, id) - 1)::int AS rn
        FROM public.workspace_page_blocks) o
  WHERE o.id = b.id AND b.position <> o.rn;
ALTER TABLE public.workspace_page_blocks ADD CONSTRAINT workspace_page_blocks_page_position_key
  UNIQUE (page_id, position) DEFERRABLE INITIALLY DEFERRED;

-- These repeat indexes that already back UNIQUE constraints.
DROP INDEX IF EXISTS public.idx_workspaces_user_id;
DROP INDEX IF EXISTS public.idx_workspace_interface_user_id;
DROP INDEX IF EXISTS public.idx_workspace_page_blocks_page_pos;
