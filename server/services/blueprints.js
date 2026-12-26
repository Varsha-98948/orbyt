import { HttpError, badRequest, forbidden, isUuid, notFound } from '../lib/http.js';
import { BLOCK_TYPES, blockProperties, icon, isPlainObject, mode, optionalText, text } from '../lib/validate.js';
import { cleanDashboard, cleanModePreferences, cleanShortcuts, cleanSidebar } from './interface.js';

export const MAX_BUNDLE_PAGES = 5;
const MAX_BUNDLE_BLOCKS = 300;
const MAX_BUNDLE_CHARS = 400_000;

/** Whitelists a blueprint's setup, including one that arrives from a file or another user. */
export function cleanConfig(raw) {
  const c = isPlainObject(raw) ? raw : {};
  return {
    dashboard_layout: cleanDashboard(c.dashboard_layout),
    sidebar_preferences: isPlainObject(c.sidebar_preferences) ? cleanSidebar(c.sidebar_preferences) : null,
    mode_preferences: cleanModePreferences(c.mode_preferences),
    custom_shortcuts: cleanShortcuts(c.custom_shortcuts),
  };
}

export function cleanBundle(raw) {
  const pages = isPlainObject(raw) && Array.isArray(raw.pages) ? raw.pages : [];
  const out = pages.slice(0, MAX_BUNDLE_PAGES).filter((p) => isPlainObject(p) && typeof p.title === 'string').map((p) => ({
    title: p.title.trim().slice(0, 150) || 'Untitled',
    icon: icon(p.icon),
    blocks: (Array.isArray(p.blocks) ? p.blocks : []).slice(0, MAX_BUNDLE_BLOCKS).filter(isPlainObject).map((b) => {
      const type = BLOCK_TYPES.includes(b.type) ? b.type : 'paragraph';
      const content = typeof b.content === 'string' ? b.content.replaceAll('\u0000', '').slice(0, 20_000) : '';
      return { type, content, properties: blockProperties(type, b.properties) };
    }),
  }));
  if (JSON.stringify(out).length > MAX_BUNDLE_CHARS) throw badRequest('The included pages are too large. Choose fewer or shorter pages.');
  return { pages: out };
}

/** Copies the chosen pages, with their full structure, at the moment of saving. */
export async function bundleFromPages(db, userId, pageIds) {
  if (!Array.isArray(pageIds) || pageIds.some((id) => !isUuid(id))) throw badRequest('Choose pages from the list.');
  if (pageIds.length > MAX_BUNDLE_PAGES) throw badRequest(`Choose up to ${MAX_BUNDLE_PAGES} pages.`);
  if (!pageIds.length) return { pages: [] };
  const rows = await db.query(
    `SELECT p.id, p.title, p.icon, COALESCE((
       SELECT jsonb_agg(jsonb_build_object('type', b.type, 'content', b.content, 'properties', b.properties) ORDER BY b.position)
       FROM public.workspace_page_blocks b WHERE b.page_id = p.id), '[]'::jsonb) AS blocks
     FROM public.workspace_pages p WHERE p.user_id = $1 AND p.id = ANY($2::uuid[]) AND p.deleted_at IS NULL`,
    [userId, pageIds]
  );
  if (rows.length !== new Set(pageIds).size) throw badRequest('One of the chosen pages no longer exists.');
  const tooLong = rows.find((r) => r.blocks.length > MAX_BUNDLE_BLOCKS);
  if (tooLong) throw badRequest(`“${tooLong.title}” is too long to include (over ${MAX_BUNDLE_BLOCKS} blocks).`);
  return cleanBundle({ pages: pageIds.map((id) => rows.find((r) => r.id === id)) });
}

/** The user's setup for one mode, exactly as they see it. */
export async function captureSetup(db, userId, targetMode) {
  const [row] = await db.query(
    `SELECT COALESCE(mode_preferences->$2->'dashboard_layout', dashboard_layout) AS dashboard, sidebar_preferences
     FROM public.workspace_interface_settings WHERE user_id = $1`,
    [userId, targetMode]
  );
  if (!row) throw notFound('Workspace');
  return cleanConfig({ dashboard_layout: row.dashboard, sidebar_preferences: row.sidebar_preferences });
}

/** The dashboard a blueprint gives its mode. Older blueprints may carry one per mode. */
export const layoutOf = (blueprint) =>
  cleanDashboard(blueprint.config?.mode_preferences?.[blueprint.target_mode]?.dashboard_layout ?? blueprint.config?.dashboard_layout);

/**
 * Who can see a blueprint: its owner, a user the share was tied to, or the holder of the invited
 * address once that address is verified. An unverified address proves nothing.
 * Parameters: $1 user id, $2 email, $3 whether the email is verified.
 */
export const VISIBLE_BLUEPRINTS = `
  SELECT b.id, b.workspace_id, b.user_id, b.name, b.description, b.version, b.target_mode, b.config,
         b.include_content, b.content_bundle, b.created_at, b.updated_at,
         u.name AS owner_name, CASE WHEN b.user_id = $1 THEN NULL ELSE u.email END AS owner_email,
         CASE WHEN b.user_id = $1 THEN 'owner' ELSE s.permission END AS user_permission,
         CASE WHEN b.user_id = $1 THEN (
           SELECT COUNT(*)::int FROM public.workspace_blueprint_shares c WHERE c.blueprint_id = b.id) ELSE 0 END AS share_count
  FROM public.workspace_blueprints b
  JOIN neon_auth."user" u ON u.id = b.user_id
  LEFT JOIN LATERAL (
    SELECT permission FROM public.workspace_blueprint_shares x
    WHERE x.blueprint_id = b.id AND b.user_id <> $1
      AND (x.shared_with_user_id = $1 OR ($3::boolean AND lower(x.shared_with_email) = lower($2)))
    ORDER BY (permission = 'edit') DESC LIMIT 1
  ) s ON TRUE
  WHERE (b.user_id = $1 OR s.permission IS NOT NULL)`;

const present = (row) => ({ ...row, config: { ...cleanConfig(row.config), dashboard_layout: layoutOf(row), mode_preferences: {} } });

export async function listBlueprints(db, user) {
  return (await db.query(`${VISIBLE_BLUEPRINTS} ORDER BY b.updated_at DESC LIMIT 200`, [user.id, user.email, user.emailVerified])).map(present);
}

export async function getBlueprint(db, user, id) {
  const [row] = await db.query(`${VISIBLE_BLUEPRINTS} AND b.id = $4`, [user.id, user.email, user.emailVerified, id]);
  if (!row) throw notFound('Blueprint');
  return present(row);
}

export async function insertBlueprint(db, user, { name, description, target_mode, config, bundle }) {
  const [row] = await db.query(
    `INSERT INTO public.workspace_blueprints
       (workspace_id, user_id, name, description, version, target_mode, config, include_content, content_bundle)
     SELECT w.id, $1, $2, $3, 1, $4, $5::jsonb, $6, $7::jsonb FROM public.workspaces w WHERE w.user_id = $1 RETURNING id`,
    [user.id, name, description, target_mode, JSON.stringify(config), bundle.pages.length > 0, JSON.stringify(bundle)]
  );
  if (!row) throw notFound('Workspace');
  return getBlueprint(db, user, row.id);
}

/**
 * Edits a blueprint's details. Its saved setup and included pages change only when the caller
 * explicitly asks for that, so renaming a blueprint can never replace what is in it.
 */
export async function updateBlueprint(db, user, id, body) {
  const current = await getBlueprint(db, user, id);
  if (current.user_permission === 'view') throw forbidden('You can view this blueprint but not edit it. Duplicate it to make your own.');
  const next = {
    name: body.name === undefined ? current.name : text(body.name, 'Name', 100),
    description: optionalText(body.description, 'Description', 500) ?? current.description,
    target_mode: mode(body.target_mode, current.target_mode),
  };
  let config = null;
  if (body.replace_setup === true) {
    config = await captureSetup(db, user.id, next.target_mode);
  } else if (next.target_mode !== current.target_mode) {
    // The saved dashboard moves with the blueprint to its new mode.
    config = { ...current.config, dashboard_layout: layoutOf(current), mode_preferences: {} };
  }
  const bundle = body.content_page_ids === undefined ? null : await bundleFromPages(db, user.id, body.content_page_ids);
  const baseVersion = body.base_version ?? current.version;

  const [row] = await db.query(
    `UPDATE public.workspace_blueprints
     SET name = $3, description = $4, target_mode = $5, config = COALESCE($6::jsonb, config),
         content_bundle = COALESCE($7::jsonb, content_bundle), include_content = COALESCE($8, include_content),
         version = version + 1, updated_at = NOW()
     WHERE id = $1 AND version = $2 RETURNING id`,
    [
      id, baseVersion, next.name, next.description, next.target_mode, config ? JSON.stringify(config) : null,
      bundle ? JSON.stringify(bundle) : null, bundle ? bundle.pages.length > 0 : null,
    ]
  );
  if (!row) throw new HttpError(409, 'blueprint_conflict', 'This blueprint was changed somewhere else. Reload it and try again.');
  return getBlueprint(db, user, id);
}
