-- A database role for the running server: it can read and write Orbyt's rows, but cannot change
-- tables, sign-in data or migrations. Migrations keep using the owner.
--
-- Run once as the owner, after the migrations, then give the role a password:
--   ALTER ROLE orbyt_app LOGIN PASSWORD '...';
-- and use that role in the server's DATABASE_URL. Safe to run again. A migration that adds a table
-- needs a line here; tests/server/role.test.js fails without it.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orbyt_app') THEN CREATE ROLE orbyt_app NOLOGIN; END IF;
END $$;

-- Start from nothing, so that running this again also takes away what is no longer listed.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM orbyt_app;
REVOKE ALL ON neon_auth."user", neon_auth.session FROM orbyt_app;

GRANT USAGE ON SCHEMA public, neon_auth TO orbyt_app;

-- Who is signed in. Passwords and keys are in other tables, which stay closed.
GRANT SELECT ON neon_auth."user" TO orbyt_app;
GRANT SELECT ("userId", token, "expiresAt") ON neon_auth.session TO orbyt_app;

-- Which migrations have run.
GRANT SELECT ON public.orbyt_migrations, public.orbyt_meta TO orbyt_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.workspaces, public.workspace_modes, public.workspace_pages, public.workspace_page_blocks, public.workspace_page_links,
  public.workspace_page_members, public.workspace_mode_members, public.workspace_page_shares, public.workspace_deadlines,
  public.workspace_recipes, public.workspace_recipe_runs, public.workspace_notifications, public.workspace_connections,
  public.workspace_calendar_feeds
  TO orbyt_app;
-- Removed only together with what they belong to, which the database does by itself.
GRANT SELECT, INSERT, UPDATE ON public.workspace_interface_settings, public.workspace_recipe_hooks TO orbyt_app;
-- Written once and never changed.
GRANT SELECT, INSERT, DELETE ON public.workspace_page_revisions, public.workspace_operations TO orbyt_app;
-- No longer used. Still part of the data export and of deleting an account.
GRANT SELECT ON public.workspace_blueprints TO orbyt_app;
GRANT SELECT, DELETE ON public.workspace_blueprint_shares TO orbyt_app;
