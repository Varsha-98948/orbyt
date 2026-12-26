import { badRequest, forbidden, notFound } from '../lib/http.js';
import { isPlainObject, mode, oneOf, optionalText, text } from '../lib/validate.js';
import { blocks as validBlocks } from '../lib/validate.js';
import { bundleFromPages, captureSetup, cleanBundle, cleanConfig, getBlueprint, insertBlueprint, layoutOf, listBlueprints, updateBlueprint } from '../services/blueprints.js';
import { updateInterface } from '../services/interface.js';
import { createPage } from '../services/pages.js';

const SHARE_COLUMNS = 'id, blueprint_id, shared_with_email, permission, created_at';

async function requireOwned(db, user, id) {
  const blueprint = await getBlueprint(db, user, id);
  if (blueprint.user_permission !== 'owner') throw forbidden('Only the owner can do this.');
  return blueprint;
}

export function blueprintRoutes(router) {
  router.add('GET', '/api/workspace/blueprints', async ({ db, user }) => ({ blueprints: await listBlueprints(db, user) }));

  // Without `config`, saves the caller's current setup for the target mode.
  router.add('POST', '/api/workspace/blueprints', async ({ db, user, body }) => {
    const b = await body();
    const target_mode = mode(b.target_mode, 'Personal');
    const blueprint = await insertBlueprint(db, user, {
      name: text(b.name, 'Name', 100),
      description: optionalText(b.description, 'Description', 500) ?? '',
      target_mode,
      config: b.config === undefined ? await captureSetup(db, user.id, target_mode) : cleanConfig(b.config),
      bundle: await bundleFromPages(db, user.id, b.content_page_ids ?? []),
    });
    return { status: 201, blueprint };
  });

  router.add('POST', '/api/workspace/blueprints/import', async ({ db, user, body }) => {
    const b = await body();
    if (b.format !== 'orbyt-blueprint') throw badRequest('This file is not an Orbyt blueprint.');
    const data = isPlainObject(b.blueprint) ? b.blueprint : b;
    const config = cleanConfig(data.config);
    const target_mode = mode(data.target_mode, 'Personal');
    if (!layoutOf({ config, target_mode }).widgets.length && !data.content_bundle?.pages?.length) throw badRequest('This blueprint is empty.');
    const blueprint = await insertBlueprint(db, user, {
      name: text(typeof data.name === 'string' ? data.name.slice(0, 100) : data.name, 'Name', 100),
      description: typeof data.description === 'string' ? data.description.trim().slice(0, 500) : '',
      target_mode, config, bundle: cleanBundle(data.include_content === false ? null : data.content_bundle),
    });
    return { status: 201, blueprint };
  });

  router.add('GET', '/api/workspace/blueprints/:id', async ({ db, user, params }) => {
    const blueprint = await getBlueprint(db, user, params.id);
    const shares = blueprint.user_permission === 'owner'
      ? await db.query(`SELECT ${SHARE_COLUMNS} FROM public.workspace_blueprint_shares WHERE blueprint_id = $1 ORDER BY created_at DESC`, [params.id])
      : [];
    return { blueprint, shares };
  });

  router.add('PATCH', '/api/workspace/blueprints/:id', async ({ db, user, params, body }) => ({
    blueprint: await updateBlueprint(db, user, params.id, await body()),
  }));

  router.add('DELETE', '/api/workspace/blueprints/:id', async ({ db, user, params }) => {
    await requireOwned(db, user, params.id);
    await db.query('DELETE FROM public.workspace_blueprints WHERE id = $1 AND user_id = $2', [params.id, user.id]);
    return { deletedId: params.id };
  });

  router.add('POST', '/api/workspace/blueprints/:id/duplicate', async ({ db, user, params }) => {
    const b = await getBlueprint(db, user, params.id);
    return {
      status: 201,
      blueprint: await insertBlueprint(db, user, {
        name: `Copy of ${b.name}`.slice(0, 100), description: b.description ?? '', target_mode: b.target_mode, config: b.config, bundle: cleanBundle(b.content_bundle),
      }),
    };
  });

  router.add('POST', '/api/workspace/blueprints/:id/shares', async ({ db, user, params, body }) => {
    await requireOwned(db, user, params.id);
    const b = await body();
    const email = text(b.email, 'Email address', 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Enter a valid email address.');
    if (email === user.email.toLowerCase()) throw badRequest('You already own this blueprint.');
    const permission = oneOf(b.permission ?? 'view', ['view', 'edit'], 'Permission');
    const [{ n }] = await db.query('SELECT COUNT(*)::int AS n FROM public.workspace_blueprint_shares WHERE blueprint_id = $1', [params.id]);
    if (n >= 50) throw badRequest('A blueprint can be shared with up to 50 people.');
    // The response is the same whether or not the address has an account.
    const [share] = await db.query(
      `INSERT INTO public.workspace_blueprint_shares (blueprint_id, shared_by_user_id, shared_with_email, shared_with_user_id, permission)
       VALUES ($1, $2, $3, (SELECT id FROM neon_auth."user" WHERE lower(email) = $3 AND "emailVerified" LIMIT 1), $4)
       ON CONFLICT (blueprint_id, shared_with_email) DO UPDATE SET permission = EXCLUDED.permission, shared_with_user_id = EXCLUDED.shared_with_user_id
       RETURNING ${SHARE_COLUMNS}`,
      [params.id, user.id, email, permission]
    );
    return { share };
  });

  router.add('DELETE', '/api/workspace/blueprints/:id/shares/:shareId', async ({ db, user, params }) => {
    await requireOwned(db, user, params.id);
    const rows = await db.query('DELETE FROM public.workspace_blueprint_shares WHERE id = $1 AND blueprint_id = $2 RETURNING id', [params.shareId, params.id]);
    if (!rows.length) throw notFound('Share');
    return { deletedShareId: params.shareId };
  });

  // Applies to the blueprint's own mode only. The previous setup is kept for one undo.
  const apply = async ({ db, user }, blueprint, b) => {
    const settings = await updateInterface(db, user.id, {
      activeMode: blueprint.target_mode,
      keepPrevious: true,
      dashboard: { mode: blueprint.target_mode, layout: layoutOf(blueprint) },
      ...(b.apply_sidebar !== false && blueprint.config.sidebar_preferences ? { sidebar: blueprint.config.sidebar_preferences } : {}),
    });
    const pages = [];
    if (b.apply_content === true) {
      for (const p of cleanBundle(blueprint.content_bundle).pages) {
        pages.push(await createPage(db, { userId: user.id, title: p.title, icon: p.icon, mode: blueprint.target_mode, blocks: validBlocks(p.blocks) }));
      }
    }
    return { settings, interfaceSettings: settings, appliedMode: blueprint.target_mode, pages, createdPagesCount: pages.length };
  };
  router.add('POST', '/api/workspace/blueprints/:id/apply', async (ctx) => apply(ctx, await getBlueprint(ctx.db, ctx.user, ctx.params.id), await ctx.body()));

  // A ready-made setup that is not stored as a blueprint.
  router.add('POST', '/api/workspace/blueprints/apply', async (ctx) => {
    const b = await ctx.body();
    const setup = { config: cleanConfig(b.config), target_mode: mode(b.target_mode) };
    if (!layoutOf(setup).widgets.length) throw badRequest('This setup is empty.');
    return apply(ctx, setup, b);
  });
}
