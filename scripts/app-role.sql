-- A database role for the running server: it can read and write Orbyt's rows, but cannot change
-- tables, sign-in data or migrations. Migrations keep using the owner.
--
-- Run once as the owner, after the migrations, then give the role a password:
--   ALTER ROLE orbyt_app LOGIN PASSWORD '...';
-- and use that role in the server's DATABASE_URL. Safe to run again, and needed again only if a
-- migration adds a table.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orbyt_app') THEN CREATE ROLE orbyt_app NOLOGIN; END IF;
END $$;

GRANT USAGE ON SCHEMA public, neon_auth TO orbyt_app;
GRANT SELECT ON neon_auth."user", neon_auth.session TO orbyt_app;
GRANT SELECT ON public.orbyt_migrations, public.orbyt_meta TO orbyt_app;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND (tablename = 'workspaces' OR tablename LIKE 'workspace\_%') LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO orbyt_app', t);
  END LOOP;
END $$;
