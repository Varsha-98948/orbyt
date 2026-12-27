-- Changes made while a device is offline are sent later, and sent again when the answer is lost.
-- Each carries an id that is kept here once it has been carried out, so that it happens only once.
CREATE TABLE public.workspace_operations (
  user_id UUID NOT NULL REFERENCES public.workspaces(user_id) ON DELETE CASCADE,
  id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);
CREATE INDEX idx_workspace_operations_created ON public.workspace_operations(created_at);
