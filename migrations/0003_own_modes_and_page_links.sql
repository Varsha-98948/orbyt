-- Modes become each user's own, and pages can be shared: with people by email address, or with a private link.
-- Sharing pages replaces blueprints. Their tables are no longer used, and are left exactly as they are.

CREATE TABLE public.workspace_modes (
  user_id UUID NOT NULL REFERENCES public.workspaces(user_id) ON DELETE CASCADE,
  -- The name is the key: pages and deadlines store it, and follow when it changes.
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 24),
  tone TEXT NOT NULL,
  symbol TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, name)
);
CREATE UNIQUE INDEX uq_workspace_modes_name ON public.workspace_modes(user_id, lower(name));

-- Everyone who already uses Orbyt keeps the four modes they have.
INSERT INTO public.workspace_modes (user_id, name, tone, symbol, position)
SELECT w.user_id, m.name, m.tone, m.symbol, m.position
FROM public.workspaces w
CROSS JOIN (VALUES ('Work', 'indigo', 'bands', 0), ('Personal', 'rose', 'crescent', 1), ('Study', 'amber', 'ring', 2), ('Projects', 'green', 'moon', 3))
  AS m(name, tone, symbol, position);

-- From here the database makes sure that nothing points at a mode that is not there.
ALTER TABLE public.workspace_pages DROP CONSTRAINT workspace_pages_mode_check;
ALTER TABLE public.workspace_deadlines DROP CONSTRAINT workspace_deadlines_mode_check;
ALTER TABLE public.workspace_recipes DROP CONSTRAINT workspace_recipes_mode_check;
ALTER TABLE public.workspace_pages ADD CONSTRAINT workspace_pages_mode_fkey
  FOREIGN KEY (user_id, mode) REFERENCES public.workspace_modes(user_id, name) ON UPDATE CASCADE;
ALTER TABLE public.workspace_deadlines ADD CONSTRAINT workspace_deadlines_mode_fkey
  FOREIGN KEY (user_id, mode) REFERENCES public.workspace_modes(user_id, name) ON UPDATE CASCADE;
ALTER TABLE public.workspace_recipes ADD CONSTRAINT workspace_recipes_mode_fkey
  FOREIGN KEY (user_id, mode) REFERENCES public.workspace_modes(user_id, name) ON UPDATE CASCADE;
ALTER TABLE public.workspace_interface_settings ADD CONSTRAINT workspace_interface_settings_mode_fkey
  FOREIGN KEY (user_id, active_mode) REFERENCES public.workspace_modes(user_id, name) ON UPDATE CASCADE;

-- One private link per page. Whoever has the link can read the page, and nothing else.
CREATE TABLE public.workspace_page_shares (
  page_id UUID PRIMARY KEY REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_workspace_page_shares_user_id ON public.workspace_page_shares(user_id);

-- People a page is shared with. The address does not need an account yet.
CREATE TABLE public.workspace_page_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email = lower(email)),
  role TEXT NOT NULL CHECK (role IN ('view', 'edit')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (page_id, email)
);
CREATE INDEX idx_workspace_page_members_email ON public.workspace_page_members(email);
