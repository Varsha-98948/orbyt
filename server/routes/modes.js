import { readInterface } from '../services/interface.js';
import { createMode, deleteMode, listModes, orderModes, updateMode } from '../services/modes.js';

export function modeRoutes(router) {
  router.add('GET', '/api/workspace/modes', async ({ db, user }) => ({ modes: await listModes(db, user.id) }));
  router.add('POST', '/api/workspace/modes', async ({ db, user, body }) => ({ status: 201, modes: await createMode(db, user.id, await body()) }));
  router.add('PUT', '/api/workspace/modes', async ({ db, user, body }) => ({ modes: await orderModes(db, user.id, (await body()).order) }));
  // Both can change the active mode and saved home screens, so those are sent back too.
  router.add('PATCH', '/api/workspace/modes/:name', async ({ db, user, params, body }) => {
    const modes = await updateMode(db, user.id, params.name, await body());
    return { modes, settings: await readInterface(db, user.id) };
  });
  router.add('DELETE', '/api/workspace/modes/:name', async ({ db, user, params }) => {
    const modes = await deleteMode(db, user.id, params.name);
    return { modes, settings: await readInterface(db, user.id) };
  });
}
