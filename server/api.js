import { neon } from '@neondatabase/serverless';

/**
 * Extracts session token from Authorization header or Cookie header.
 * @param {import('node:http').IncomingMessage} req
 * @returns {string | null}
 */
export function extractSessionToken(req) {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const cookieHeader = req.headers['cookie'];
  if (cookieHeader) {
    const cookies = cookieHeader.split(';').map((c) => c.trim());
    for (const cookie of cookies) {
      if (cookie.startsWith('better-auth.session_token=')) {
        return decodeURIComponent(cookie.slice('better-auth.session_token='.length));
      }
      if (cookie.startsWith('neon_auth_session=')) {
        return decodeURIComponent(cookie.slice('neon_auth_session='.length));
      }
    }
  }

  return null;
}

/**
 * Authenticates the request against neon_auth.session in Postgres.
 * Returns the authenticated user record, or null if unauthenticated.
 * @param {ReturnType<typeof neon>} sql
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<{ id: string, email: string, name: string } | null>}
 */
export async function authenticateRequest(sql, req) {
  const token = extractSessionToken(req);
  if (!token) return null;

  try {
    // 1. Check if token matches a session in neon_auth.session
    const sessionRows = await sql.query(
      `SELECT u.id, u.email, u.name 
       FROM neon_auth.session s
       JOIN neon_auth."user" u ON s."userId" = u.id
       WHERE s.token = $1 AND s."expiresAt" > NOW()
       LIMIT 1;`,
      [token]
    );

    if (sessionRows && sessionRows.length > 0) {
      return {
        id: sessionRows[0].id,
        email: sessionRows[0].email,
        name: sessionRows[0].name || sessionRows[0].email.split('@')[0],
      };
    }

    // 2. If it's a JWT (format header.payload.signature)
    if (token.includes('.')) {
      const parts = token.split('.');
      if (parts.length === 3) {
        const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
        const payload = JSON.parse(payloadJson);

        // Check expiration
        if (payload.exp && payload.exp * 1000 < Date.now()) {
          console.warn('JWT token expired');
          return null;
        }

        const userId = payload.sub || payload.userId || payload.id;
        if (userId) {
          const userRows = await sql.query(
            `SELECT id, email, name FROM neon_auth."user" WHERE id = $1 LIMIT 1;`,
            [userId]
          );

          if (userRows && userRows.length > 0) {
            return {
              id: userRows[0].id,
              email: userRows[0].email,
              name: userRows[0].name || userRows[0].email.split('@')[0],
            };
          }
        }
      }
    }

    return null;
  } catch (err) {
    console.error('Session verification query error:', err);
    return null;
  }
}

/**
 * Reads request body as text.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<string>}
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/**
 * Sends a JSON response with status and headers.
 * @param {import('node:http').ServerResponse} res
 * @param {number} statusCode
 * @param {object} data
 */
function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

/**
 * Main API request dispatcher.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} dbUrl
 * @param {string} [branch]
 * @returns {Promise<boolean>} true if handled, false if not an /api route
 */
export async function handleApiRequest(req, res, dbUrl, branch = 'production') {
  const rawUrl = req.url || '';
  const [pathname, queryString] = rawUrl.split('?');

  if (!pathname.startsWith('/api/')) {
    return false;
  }

  // Sanitized Health check (No internal credentials, user secrets, or engine banners leaked)
  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      status: 'healthy',
      branch,
      authProvider: 'neon_auth',
      timestamp: new Date().toISOString(),
    });
    return true;
  }

  if (!dbUrl) {
    sendJson(res, 500, { ok: false, error: 'Database service configuration missing' });
    return true;
  }

  const sql = neon(dbUrl);

  // Authenticate user for all protected workspace routes
  const user = await authenticateRequest(sql, req);
  if (!user) {
    sendJson(res, 401, {
      ok: false,
      error: 'Authentication required. Please sign in to access your workspace.',
    });
    return true;
  }

  try {
    // GET /api/workspace: Fetch or auto-initialize private user workspace
    if (pathname === '/api/workspace' && req.method === 'GET') {
      let workspaceRows = await sql.query(
        `SELECT id, user_id, name, description, settings, created_at, updated_at
         FROM public.workspaces
         WHERE user_id = $1
         LIMIT 1;`,
        [user.id]
      );

      // Auto-initialize workspace on first access
      if (!workspaceRows || workspaceRows.length === 0) {
        workspaceRows = await sql.query(
          `INSERT INTO public.workspaces (user_id, name, description)
           VALUES ($1, $2, 'Private workspace created on Orbyt')
           RETURNING id, user_id, name, description, settings, created_at, updated_at;`,
          [user.id, `${user.name}'s Workspace`]
        );

        // Seed default starter pages for each mode
        const wsId = workspaceRows[0].id;
        const starterPages = [
          {
            title: 'Welcome to Orbyt',
            content: 'Welcome to your private Orbyt workspace. Orbyt helps you manage pages, notes, and workflows across Study, Build, Focus, and Personal modes.',
            icon: '🪐',
            mode: 'Personal',
          },
          {
            title: 'Project Roadmap & Ideas',
            content: 'Define architecture, systems design, and technical milestones here.',
            icon: '🛠️',
            mode: 'Build',
          },
          {
            title: 'Deep Work Session Notes',
            content: 'Use this page for distraction-free execution and focus milestones.',
            icon: '🎯',
            mode: 'Focus',
          },
          {
            title: 'Knowledge Base & Research',
            content: 'Capture literature notes, study materials, and technical references.',
            icon: '📚',
            mode: 'Study',
          },
        ];

        for (const p of starterPages) {
          await sql.query(
            `INSERT INTO public.workspace_pages (workspace_id, user_id, title, content, icon, mode)
             VALUES ($1, $2, $3, $4, $5, $6);`,
            [wsId, user.id, p.title, p.content, p.icon, p.mode]
          );
        }
      }

      sendJson(res, 200, {
        ok: true,
        workspace: workspaceRows[0],
        user,
      });
      return true;
    }

    // PATCH /api/workspace: Update workspace settings
    if (pathname === '/api/workspace' && req.method === 'PATCH') {
      const bodyStr = await readBody(req);
      const { name, description, settings } = JSON.parse(bodyStr || '{}');

      const updated = await sql.query(
        `UPDATE public.workspaces
         SET name = COALESCE($1, name),
             description = COALESCE($2, description),
             settings = COALESCE($3, settings),
             updated_at = NOW()
         WHERE user_id = $4
         RETURNING id, user_id, name, description, settings, created_at, updated_at;`,
        [name ?? null, description ?? null, settings ? JSON.stringify(settings) : null, user.id]
      );

      sendJson(res, 200, { ok: true, workspace: updated[0] });
      return true;
    }

    // GET /api/workspace/pages: Fetch user's pages
    if (pathname === '/api/workspace/pages' && req.method === 'GET') {
      const params = new URLSearchParams(queryString || '');
      const modeFilter = params.get('mode');

      let query = `
        SELECT id, workspace_id, title, content, icon, mode, created_at, updated_at
        FROM public.workspace_pages
        WHERE user_id = $1
      `;
      const queryParams = [user.id];

      if (modeFilter && ['Study', 'Build', 'Focus', 'Personal'].includes(modeFilter)) {
        query += ` AND mode = $2`;
        queryParams.push(modeFilter);
      }

      query += ` ORDER BY updated_at DESC;`;

      const pages = await sql.query(query, queryParams);
      sendJson(res, 200, { ok: true, pages });
      return true;
    }

    // POST /api/workspace/pages: Create a new page
    if (pathname === '/api/workspace/pages' && req.method === 'POST') {
      const bodyStr = await readBody(req);
      const { title, content, icon, mode } = JSON.parse(bodyStr || '{}');

      const trimmedTitle = (title || '').trim() || 'Untitled Page';
      const safeIcon = (icon || '📄').slice(0, 4);
      const safeMode = ['Study', 'Build', 'Focus', 'Personal'].includes(mode) ? mode : 'Personal';

      // Insert ensuring workspace belongs to user
      const created = await sql.query(
        `INSERT INTO public.workspace_pages (workspace_id, user_id, title, content, icon, mode)
         SELECT w.id, $1, $2, $3, $4, $5
         FROM public.workspaces w
         WHERE w.user_id = $1
         RETURNING id, workspace_id, title, content, icon, mode, created_at, updated_at;`,
        [user.id, trimmedTitle, content || '', safeIcon, safeMode]
      );

      if (!created || created.length === 0) {
        sendJson(res, 400, { ok: false, error: 'User workspace not found' });
        return true;
      }

      sendJson(res, 201, { ok: true, page: created[0] });
      return true;
    }

    // DELETE /api/workspace/pages/:id: Delete page owned by authenticated user
    if (pathname.startsWith('/api/workspace/pages/') && req.method === 'DELETE') {
      const id = pathname.replace('/api/workspace/pages/', '').trim();
      if (!id) {
        sendJson(res, 400, { ok: false, error: 'Page ID is required' });
        return true;
      }

      const deleted = await sql.query(
        `DELETE FROM public.workspace_pages
         WHERE id = $1 AND user_id = $2
         RETURNING id;`,
        [id, user.id]
      );

      if (!deleted || deleted.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      sendJson(res, 200, { ok: true, deletedId: id });
      return true;
    }

    // PATCH /api/workspace/pages/:id: Update page
    if (pathname.startsWith('/api/workspace/pages/') && req.method === 'PATCH') {
      const id = pathname.replace('/api/workspace/pages/', '').trim();
      const bodyStr = await readBody(req);
      const { title, content, icon, mode } = JSON.parse(bodyStr || '{}');

      const updated = await sql.query(
        `UPDATE public.workspace_pages
         SET title = COALESCE($1, title),
             content = COALESCE($2, content),
             icon = COALESCE($3, icon),
             mode = COALESCE($4, mode),
             updated_at = NOW()
         WHERE id = $5 AND user_id = $6
         RETURNING id, workspace_id, title, content, icon, mode, created_at, updated_at;`,
        [
          title !== undefined ? title : null,
          content !== undefined ? content : null,
          icon !== undefined ? icon : null,
          mode !== undefined ? mode : null,
          id,
          user.id,
        ]
      );

      if (!updated || updated.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      sendJson(res, 200, { ok: true, page: updated[0] });
      return true;
    }

    sendJson(res, 404, { ok: false, error: 'API route not found' });
    return true;
  } catch (err) {
    console.error('API execution error:', err);
    sendJson(res, 500, { ok: false, error: 'Internal server error processing request' });
    return true;
  }
}
