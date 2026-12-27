-- Sharing a whole mode.

-- Everyone here can open every page of the mode, including pages added later. It follows a rename, and ends
-- when the mode is deleted.
CREATE TABLE public.workspace_mode_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  mode TEXT NOT NULL,
  email TEXT NOT NULL CHECK (email = lower(email)),
  role TEXT NOT NULL CHECK (role IN ('view', 'edit')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notified_at TIMESTAMPTZ,
  opened_at TIMESTAMPTZ,
  UNIQUE (user_id, mode, email),
  FOREIGN KEY (user_id, mode) REFERENCES public.workspace_modes(user_id, name) ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE INDEX idx_workspace_mode_members_email ON public.workspace_mode_members(email);

ALTER TABLE public.workspace_notifications DROP CONSTRAINT workspace_notifications_kind_check;
ALTER TABLE public.workspace_notifications ADD CONSTRAINT workspace_notifications_kind_check
  CHECK (kind IN ('invite', 'opened', 'edited', 'deadline', 'run_failed', 'mode_invite', 'mode_opened'));
