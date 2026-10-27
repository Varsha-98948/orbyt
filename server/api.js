import { neon } from '@neondatabase/serverless';
import fs from 'node:fs';
import path from 'node:path';

import { fileURLToPath } from 'node:url';

/**
 * Robust fallback resolution for database connection URL.
 * Ensures the API never fails if DATABASE_URL is present in process.env, .env.local,
 * or parent/child project directories.
 * @param {string} [providedUrl]
 * @returns {string}
 */
export function getEffectiveDbUrl(providedUrl) {
  if (providedUrl && typeof providedUrl === 'string' && providedUrl.trim()) {
    return providedUrl.trim();
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) {
    return process.env.DATABASE_URL.trim();
  }
  if (process.env.DATABASE_URL_UNPOOLED && process.env.DATABASE_URL_UNPOOLED.trim()) {
    return process.env.DATABASE_URL_UNPOOLED.trim();
  }
  try {
    const cwd = process.cwd();
    const candidatePaths = [
      path.resolve(cwd, '.env.local'),
      path.resolve(cwd, '.env'),
      path.resolve(cwd, 'orbyt', '.env.local'),
      path.resolve(cwd, 'orbyt', '.env'),
      path.resolve(cwd, '..', '.env.local'),
      path.resolve(cwd, '..', '.env'),
    ];
    try {
      const fileDir = path.dirname(fileURLToPath(import.meta.url));
      candidatePaths.push(path.resolve(fileDir, '..', '.env.local'));
      candidatePaths.push(path.resolve(fileDir, '..', '.env'));
      candidatePaths.push(path.resolve(fileDir, '..', '..', '.env.local'));
    } catch {
      // ignore
    }

    for (const f of candidatePaths) {
      if (fs.existsSync(f)) {
        const text = fs.readFileSync(f, 'utf-8');
        const lines = text.split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith('DATABASE_URL=')) {
            const val = trimmed.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
            if (val) return val;
          }
        }
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith('DATABASE_URL_UNPOOLED=')) {
            const val = trimmed.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
            if (val) return val;
          }
        }
      }
    }
  } catch {
    // Ignore read errors
  }
  return '';
}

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
 * Validates and normalizes URL for resource links.
 * @param {string} rawUrl
 * @returns {string | null}
 */
function validateAndSanitizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) {
    if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
      trimmed = 'https://' + trimmed;
    } else {
      return null;
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export const DEFAULT_INTERFACE_SETTINGS = {
  active_mode: 'Personal',
  mode_preferences: {},
  dashboard_layout: {
    widgets: [
      {
        id: 'w-recent-pages',
        type: 'recent_pages',
        title: 'Recent Pages',
        enabled: true,
        settings: { limit: 6, mode: 'all' },
      },
      {
        id: 'w-pinned-pages',
        type: 'pinned_pages',
        title: 'Pinned Pages',
        enabled: true,
        settings: { limit: 6 },
      },
      {
        id: 'w-tasks',
        type: 'tasks',
        title: 'Active Workspace Tasks',
        enabled: true,
        settings: { showCompleted: true, limit: 6 },
      },
      {
        id: 'w-shortcuts',
        type: 'project_shortcuts',
        title: 'Project Shortcuts',
        enabled: true,
        settings: { mode: 'all' },
      },
      {
        id: 'w-deadlines',
        type: 'deadlines',
        title: 'Target Milestones',
        enabled: true,
        settings: {},
      },
    ],
  },
  sidebar_preferences: {
    sections: [
      { id: 'nav_home', label: 'Home', visible: true, locked: true },
      { id: 'nav_pages', label: 'Pages Explorer', visible: true },
      { id: 'pages_tree', label: 'Workspace Pages Tree', visible: true },
      { id: 'quick_pinned', label: 'Pinned Shortcuts', visible: true },
      { id: 'nav_automations', label: 'Automations', visible: true },
      { id: 'nav_settings', label: 'Settings', visible: true },
    ],
  },
  custom_shortcuts: [],
};

let schemaChecked = false;
/**
 * Idempotently ensures all Phase 1, Phase 2, Phase 3, and Phase 4 schema, columns, and indexes exist.
 * @param {ReturnType<typeof neon>} sql
 */
async function ensureSchema(sql) {
  if (schemaChecked) return;
  try {
    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspaces (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL UNIQUE REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT 'Personal Workspace',
        description TEXT DEFAULT 'Private workspace created on Orbyt',
        settings JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_pages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT 'Welcome to Orbyt',
        content TEXT DEFAULT '',
        icon TEXT DEFAULT '📄',
        mode TEXT NOT NULL DEFAULT 'Personal',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await sql.query(`
      ALTER TABLE public.workspace_pages 
      ADD COLUMN IF NOT EXISTS parent_page_id UUID REFERENCES public.workspace_pages(id) ON DELETE CASCADE;
    `);

    await sql.query(`
      ALTER TABLE public.workspace_pages 
      ADD COLUMN IF NOT EXISTS pinned BOOLEAN DEFAULT FALSE;
    `);

    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_page_blocks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        page_id UUID NOT NULL REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        type TEXT NOT NULL DEFAULT 'paragraph',
        content TEXT NOT NULL DEFAULT '',
        properties JSONB NOT NULL DEFAULT '{}'::jsonb,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_page_links (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        page_id UUID NOT NULL REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Phase 3 & 4: Interface Builder layout, active mode & mode-specific preferences
    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_interface_settings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
        user_id UUID NOT NULL UNIQUE REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        active_mode TEXT NOT NULL DEFAULT 'Personal',
        dashboard_layout JSONB NOT NULL DEFAULT '{"widgets": []}'::jsonb,
        sidebar_preferences JSONB NOT NULL DEFAULT '{"sections": []}'::jsonb,
        custom_shortcuts JSONB NOT NULL DEFAULT '[]'::jsonb,
        mode_preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await sql.query(`
      ALTER TABLE public.workspace_interface_settings
      ADD COLUMN IF NOT EXISTS active_mode TEXT NOT NULL DEFAULT 'Personal';
    `);

    await sql.query(`
      ALTER TABLE public.workspace_interface_settings
      ADD COLUMN IF NOT EXISTS mode_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;
    `);

    // Phase 3: Deadlines & Milestones tracking
    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_deadlines (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        due_date DATE NOT NULL,
        mode TEXT NOT NULL DEFAULT 'Personal',
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspaces_user_id ON public.workspaces(user_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_user_id ON public.workspace_pages(user_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_mode ON public.workspace_pages(user_id, mode);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_workspace_id ON public.workspace_pages(workspace_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_parent_page_id ON public.workspace_pages(parent_page_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_pinned ON public.workspace_pages(pinned);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_page_pos ON public.workspace_page_blocks(page_id, position);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_user_id ON public.workspace_page_blocks(user_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_links_page_pos ON public.workspace_page_links(page_id, position);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_links_user_id ON public.workspace_page_links(user_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_interface_user_id ON public.workspace_interface_settings(user_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_deadlines_user_id ON public.workspace_deadlines(user_id);`);

    // Phase 5: Search optimization indexes
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_pages_user_title ON public.workspace_pages(user_id, title);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_blocks_user_type ON public.workspace_page_blocks(user_id, type);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_deadlines_user_title ON public.workspace_deadlines(user_id, title);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_links_user_title ON public.workspace_page_links(user_id, title);`);

    // Phase 4 Non-destructive migration: map legacy starter modes Build -> Projects and Focus -> Work
    await sql.query(`UPDATE public.workspace_pages SET mode = 'Projects' WHERE mode = 'Build';`);
    await sql.query(`UPDATE public.workspace_pages SET mode = 'Work' WHERE mode = 'Focus';`);
    await sql.query(`UPDATE public.workspace_deadlines SET mode = 'Projects' WHERE mode = 'Build';`);
    await sql.query(`UPDATE public.workspace_deadlines SET mode = 'Work' WHERE mode = 'Focus';`);

    // Safely migrate existing legacy pages with non-empty content to have an initial paragraph block
    await sql.query(`
      INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, position)
      SELECT p.id, p.user_id, 'paragraph', p.content, 0
      FROM public.workspace_pages p
      WHERE p.content IS NOT NULL AND p.content != ''
        AND NOT EXISTS (
          SELECT 1 FROM public.workspace_page_blocks b WHERE b.page_id = p.id
        );
    `);

    schemaChecked = true;
  } catch (err) {
    console.error('ensureSchema execution error:', err);
  }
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

  // Sanitized Health check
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

  // Robust database resolution: handles direct argument, process.env, or .env.local
  const resolvedDbUrl = getEffectiveDbUrl(dbUrl);
  if (!resolvedDbUrl) {
    sendJson(res, 500, { ok: false, error: 'Database service configuration missing' });
    return true;
  }

  const sql = neon(resolvedDbUrl);

  // Authenticate user for all protected workspace routes
  const user = await authenticateRequest(sql, req);
  if (!user) {
    sendJson(res, 401, {
      ok: false,
      error: 'Authentication required. Please sign in to access your workspace.',
    });
    return true;
  }

  // Ensure DB schema is in place
  await ensureSchema(sql);

  try {
    // ----------------------------------------------------
    // GET /api/workspace: Fetch or auto-initialize private user workspace
    // ----------------------------------------------------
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
          `INSERT INTO public.workspaces (user_id, name, description, settings)
           VALUES ($1, $2, 'Private workspace created on Orbyt', $3)
           RETURNING id, user_id, name, description, settings, created_at, updated_at;`,
          [user.id, `${user.name}'s Workspace`, JSON.stringify(DEFAULT_INTERFACE_SETTINGS)]
        );

        const wsId = workspaceRows[0].id        // Auto-initialize interface settings for new user
        await sql.query(
          `INSERT INTO public.workspace_interface_settings (workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (user_id) DO NOTHING;`,
          [
            wsId,
            user.id,
            DEFAULT_INTERFACE_SETTINGS.active_mode,
            JSON.stringify(DEFAULT_INTERFACE_SETTINGS.dashboard_layout),
            JSON.stringify(DEFAULT_INTERFACE_SETTINGS.sidebar_preferences),
            JSON.stringify(DEFAULT_INTERFACE_SETTINGS.custom_shortcuts),
            JSON.stringify(DEFAULT_INTERFACE_SETTINGS.mode_preferences),
          ]
        );

        const starterPages = [
          {
            title: 'Welcome to Orbyt',
            content: 'Welcome to your private Orbyt workspace. Orbyt helps you manage pages, notes, and workflows across Personal, Work, Study, and Projects modes.',
            icon: '🪐',
            mode: 'Personal',
            pinned: true,
            blocks: [
              { type: 'heading', content: 'Welcome to Orbyt', properties: { level: 1 } },
              { type: 'paragraph', content: 'Orbyt is your private content engine designed for deep work, structured systems, and personalized interface building.' },
              { type: 'checklist', content: 'Explore personal dashboard widget builder', properties: { checked: true } },
              { type: 'checklist', content: 'Customize sidebar visibility and section order', properties: { checked: false } },
              { type: 'checklist', content: 'Switch between Personal, Work, Study, and Projects modes', properties: { checked: false } },
              { type: 'checklist', content: 'Pin essential pages to your sidebar and dashboard', properties: { checked: false } },
            ],
          },
          {
            title: 'Operations & Sprint Goals',
            content: 'Track work priorities, deliverables, meetings, and team initiatives.',
            icon: '💼',
            mode: 'Work',
            pinned: true,
            blocks: [
              { type: 'heading', content: 'Weekly Priorities & Objectives', properties: { level: 1 } },
              { type: 'paragraph', content: 'Manage professional deliverables, sprint milestones, and meeting syncs.' },
              { type: 'checklist', content: 'Review sprint backlog and current deliverables', properties: { checked: true } },
              { type: 'checklist', content: 'Align team priorities for the upcoming cycle', properties: { checked: false } },
              { type: 'code', content: '// Sprint deployment configuration\nconst release = {\n  version: "4.0.0",\n  mode: "Work",\n  status: "ready"\n};', properties: { language: 'typescript' } },
            ],
          },
          {
            title: 'Knowledge Base & Research',
            content: 'Capture literature notes, study materials, and technical references.',
            icon: '📚',
            mode: 'Study',
            pinned: false,
            blocks: [
              { type: 'heading', content: 'Research Repository', properties: { level: 1 } },
              { type: 'paragraph', content: 'Capture literature notes, study materials, and technical references.' },
              { type: 'checklist', content: 'Synthesize research papers on distributed systems', properties: { checked: false } },
            ],
          },
          {
            title: 'System Architecture & Roadmaps',
            content: 'Define architecture, systems design, and technical milestones here.',
            icon: '🛠️',
            mode: 'Projects',
            pinned: true,
            blocks: [
              { type: 'heading', content: 'System Architecture & Goals', properties: { level: 1 } },
              { type: 'paragraph', content: 'Define technical milestones, schemas, and subsystem boundaries.' },
              { type: 'checklist', content: 'Finalize personal interface builder schemas', properties: { checked: true } },
              { type: 'checklist', content: 'Configure widget registry with clean isolation', properties: { checked: false } },
            ],
          },
        ];

        for (const p of starterPages) {
          const insertedPage = await sql.query(
            `INSERT INTO public.workspace_pages (workspace_id, user_id, title, content, icon, mode, pinned)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id;`,
            [wsId, user.id, p.title, p.content, p.icon, p.mode, p.pinned]
          );

          const pageId = insertedPage[0].id;
          for (let i = 0; i < p.blocks.length; i++) {
            const b = p.blocks[i];
            await sql.query(
              `INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, properties, position)
               VALUES ($1, $2, $3, $4, $5, $6);`,
              [pageId, user.id, b.type, b.content, JSON.stringify(b.properties || {}), i]
            );
          }
        }
      }

      sendJson(res, 200, {
        ok: true,
        workspace: workspaceRows[0],
        user,
      });
      return true;
    }

    // ----------------------------------------------------
    // PATCH /api/workspace: Update workspace settings
    // ----------------------------------------------------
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

    // ----------------------------------------------------
    // PATCH /api/workspace/mode: Quick active mode persistence
    // ----------------------------------------------------
    if (pathname === '/api/workspace/mode' && req.method === 'PATCH') {
      const bodyStr = await readBody(req);
      const { active_mode } = JSON.parse(bodyStr || '{}');

      if (!active_mode || typeof active_mode !== 'string' || !active_mode.trim()) {
        sendJson(res, 400, { ok: false, error: 'A valid active_mode is required' });
        return true;
      }

      const trimmedMode = active_mode.trim().slice(0, 50);

      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!wsRows || wsRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Workspace not found' });
        return true;
      }
      const wsId = wsRows[0].id;

      const updated = await sql.query(
        `INSERT INTO public.workspace_interface_settings (workspace_id, user_id, active_mode, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (user_id) DO UPDATE
         SET active_mode = EXCLUDED.active_mode,
             updated_at = NOW()
         RETURNING id, workspace_id, user_id, active_mode, updated_at;`,
        [wsId, user.id, trimmedMode]
      );

      sendJson(res, 200, { ok: true, active_mode: updated[0].active_mode });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/interface: Fetch user's interface builder settings
    // ----------------------------------------------------
    if (pathname === '/api/workspace/interface' && req.method === 'GET') {
      let rows = await sql.query(
        `SELECT id, workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences, updated_at
         FROM public.workspace_interface_settings
         WHERE user_id = $1
         LIMIT 1;`,
        [user.id]
      );

      if (!rows || rows.length === 0) {
        // Auto-seed default interface settings for this user
        const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
        const wsId = wsRows && wsRows.length > 0 ? wsRows[0].id : null;

        if (wsId) {
          rows = await sql.query(
            `INSERT INTO public.workspace_interface_settings (workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (user_id) DO UPDATE
             SET updated_at = NOW()
             RETURNING id, workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences, updated_at;`,
            [
              wsId,
              user.id,
              DEFAULT_INTERFACE_SETTINGS.active_mode,
              JSON.stringify(DEFAULT_INTERFACE_SETTINGS.dashboard_layout),
              JSON.stringify(DEFAULT_INTERFACE_SETTINGS.sidebar_preferences),
              JSON.stringify(DEFAULT_INTERFACE_SETTINGS.custom_shortcuts),
              JSON.stringify(DEFAULT_INTERFACE_SETTINGS.mode_preferences),
            ]
          );
        }
      }

      const settings = rows && rows.length > 0 ? rows[0] : {
        active_mode: DEFAULT_INTERFACE_SETTINGS.active_mode,
        dashboard_layout: DEFAULT_INTERFACE_SETTINGS.dashboard_layout,
        sidebar_preferences: DEFAULT_INTERFACE_SETTINGS.sidebar_preferences,
        custom_shortcuts: DEFAULT_INTERFACE_SETTINGS.custom_shortcuts,
        mode_preferences: DEFAULT_INTERFACE_SETTINGS.mode_preferences,
      };

      sendJson(res, 200, { ok: true, settings });
      return true;
    }

    // ----------------------------------------------------
    // PUT /api/workspace/interface: Save user's interface builder settings
    // ----------------------------------------------------
    if (pathname === '/api/workspace/interface' && req.method === 'PUT') {
      const bodyStr = await readBody(req);
      const { active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences, mode } = JSON.parse(bodyStr || '{}');

      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!wsRows || wsRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'User workspace not found' });
        return true;
      }
      const wsId = wsRows[0].id;

      // Fetch existing row to merge mode-specific preferences safely
      const existingRows = await sql.query(
        `SELECT active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences
         FROM public.workspace_interface_settings
         WHERE user_id = $1
         LIMIT 1;`,
        [user.id]
      );
      const existing = existingRows && existingRows.length > 0 ? existingRows[0] : {};

      const safeActiveMode = active_mode && typeof active_mode === 'string' && active_mode.trim()
        ? active_mode.trim().slice(0, 50)
        : (existing.active_mode || DEFAULT_INTERFACE_SETTINGS.active_mode);

      let mergedModePrefs = mode_preferences && typeof mode_preferences === 'object'
        ? mode_preferences
        : (existing.mode_preferences || {});

      // If a specific mode was targeted in the request along with dashboard_layout or sidebar_preferences
      if (mode && typeof mode === 'string' && mode.trim()) {
        const targetMode = mode.trim();
        const existingTargetModePrefs = mergedModePrefs[targetMode] || {};
        mergedModePrefs = {
          ...mergedModePrefs,
          [targetMode]: {
            ...existingTargetModePrefs,
            ...(dashboard_layout ? { dashboard_layout } : {}),
            ...(sidebar_preferences ? { sidebar_preferences } : {}),
          },
        };
      }

      const safeDashboard = dashboard_layout && typeof dashboard_layout === 'object'
        ? dashboard_layout
        : (existing.dashboard_layout || DEFAULT_INTERFACE_SETTINGS.dashboard_layout);
      const safeSidebar = sidebar_preferences && typeof sidebar_preferences === 'object'
        ? sidebar_preferences
        : (existing.sidebar_preferences || DEFAULT_INTERFACE_SETTINGS.sidebar_preferences);
      const safeShortcuts = Array.isArray(custom_shortcuts)
        ? custom_shortcuts
        : (existing.custom_shortcuts || []);

      const updated = await sql.query(
        `INSERT INTO public.workspace_interface_settings (
           workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
         ON CONFLICT (user_id) DO UPDATE
         SET active_mode = EXCLUDED.active_mode,
             dashboard_layout = EXCLUDED.dashboard_layout,
             sidebar_preferences = EXCLUDED.sidebar_preferences,
             custom_shortcuts = EXCLUDED.custom_shortcuts,
             mode_preferences = EXCLUDED.mode_preferences,
             updated_at = NOW()
         RETURNING id, workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences, updated_at;`,
        [
          wsId,
          user.id,
          safeActiveMode,
          JSON.stringify(safeDashboard),
          JSON.stringify(safeSidebar),
          JSON.stringify(safeShortcuts),
          JSON.stringify(mergedModePrefs),
        ]
      );

      // Also sync global dashboard/sidebar to workspace.settings
      await sql.query(
        `UPDATE public.workspaces
         SET settings = jsonb_set(
           jsonb_set(COALESCE(settings, '{}'::jsonb), '{dashboard}', $1::jsonb),
           '{sidebar}', $2::jsonb
         ),
         updated_at = NOW()
         WHERE user_id = $3;`,
        [JSON.stringify(safeDashboard), JSON.stringify(safeSidebar), user.id]
      );

      sendJson(res, 200, {
        ok: true,
        settings: updated[0],
        savedAt: new Date().toISOString(),
      });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/interface/reset: Reset to default interface configuration
    // ----------------------------------------------------
    if (pathname === '/api/workspace/interface/reset' && req.method === 'POST') {
      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!wsRows || wsRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'User workspace not found' });
        return true;
      }
      const wsId = wsRows[0].id;
      const bodyStr = await readBody(req);
      const { mode } = JSON.parse(bodyStr || '{}');

      let resetRows;
      if (mode && typeof mode === 'string' && mode.trim()) {
        // Reset only preferences for the specified mode
        const existingRows = await sql.query(
          `SELECT mode_preferences FROM public.workspace_interface_settings WHERE user_id = $1 LIMIT 1;`,
          [user.id]
        );
        const currentPrefs = (existingRows && existingRows[0]?.mode_preferences) || {};
        delete currentPrefs[mode.trim()];

        resetRows = await sql.query(
          `UPDATE public.workspace_interface_settings
           SET mode_preferences = $1, updated_at = NOW()
           WHERE user_id = $2
           RETURNING id, workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences, updated_at;`,
          [JSON.stringify(currentPrefs), user.id]
        );
      } else {
        resetRows = await sql.query(
          `INSERT INTO public.workspace_interface_settings (workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, '{}'::jsonb, NOW())
           ON CONFLICT (user_id) DO UPDATE
           SET dashboard_layout = EXCLUDED.dashboard_layout,
               sidebar_preferences = EXCLUDED.sidebar_preferences,
               custom_shortcuts = EXCLUDED.custom_shortcuts,
               mode_preferences = '{}'::jsonb,
               updated_at = NOW()
           RETURNING id, workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, custom_shortcuts, mode_preferences, updated_at;`,
          [
            wsId,
            user.id,
            DEFAULT_INTERFACE_SETTINGS.active_mode,
            JSON.stringify(DEFAULT_INTERFACE_SETTINGS.dashboard_layout),
            JSON.stringify(DEFAULT_INTERFACE_SETTINGS.sidebar_preferences),
            JSON.stringify(DEFAULT_INTERFACE_SETTINGS.custom_shortcuts),
          ]
        );
      }

      sendJson(res, 200, { ok: true, settings: resetRows[0] });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/search: Global search across pages, blocks, tasks, deadlines, links
    // ----------------------------------------------------
    if (pathname === '/api/workspace/search' && req.method === 'GET') {
      const params = new URLSearchParams(queryString || '');
      const rawQuery = params.get('q') || '';
      const queryTrimmed = rawQuery.trim();
      const modeFilter = params.get('mode');

      if (!queryTrimmed) {
        sendJson(res, 200, { ok: true, results: [], total: 0 });
        return true;
      }

      // Sanitize LIKE query: escape %, _, and \
      const escapedLike = `%${queryTrimmed.replace(/[%_\\]/g, '\\$&')}%`;

      const results = [];

      // 1. Search Pages (by title)
      let pagesSql = `
        SELECT id, workspace_id, title, icon, mode, COALESCE(pinned, FALSE) as pinned, updated_at
        FROM public.workspace_pages
        WHERE user_id = $1 AND title ILIKE $2
      `;
      const pagesParams = [user.id, escapedLike];
      if (modeFilter && typeof modeFilter === 'string' && modeFilter.trim() && modeFilter.trim() !== 'all') {
        pagesSql += ` AND mode = $3`;
        pagesParams.push(modeFilter.trim());
      }
      pagesSql += ` ORDER BY updated_at DESC LIMIT 12;`;

      const pageRows = await sql.query(pagesSql, pagesParams);
      for (const row of pageRows) {
        results.push({
          id: `page-${row.id}`,
          rawId: row.id,
          type: 'page',
          title: row.title,
          subtitle: `Page in ${row.mode}${row.pinned ? ' • Pinned' : ''}`,
          mode: row.mode,
          pageId: row.id,
          icon: row.icon || '📄',
          updatedAt: row.updated_at,
        });
      }

      // 2. Search Page Content & Checklists/Tasks (by block content)
      let blocksSql = `
        SELECT b.id, b.page_id, b.type, b.content, b.properties, b.updated_at,
               p.title as page_title, p.icon as page_icon, p.mode as page_mode
        FROM public.workspace_page_blocks b
        JOIN public.workspace_pages p ON b.page_id = p.id
        WHERE b.user_id = $1 AND p.user_id = $1 AND b.content ILIKE $2
      `;
      const blocksParams = [user.id, escapedLike];
      if (modeFilter && typeof modeFilter === 'string' && modeFilter.trim() && modeFilter.trim() !== 'all') {
        blocksSql += ` AND p.mode = $3`;
        blocksParams.push(modeFilter.trim());
      }
      blocksSql += ` ORDER BY b.updated_at DESC LIMIT 20;`;

      const blockRows = await sql.query(blocksSql, blocksParams);
      for (const b of blockRows) {
        const isChecklist = b.type === 'checklist';
        const checked = b.properties?.checked === true;

        // Extract a clean snippet around matching text
        const contentStr = b.content || '';
        const matchIdx = contentStr.toLowerCase().indexOf(queryTrimmed.toLowerCase());
        let snippet = contentStr;
        if (contentStr.length > 90) {
          const start = Math.max(0, matchIdx - 25);
          const end = Math.min(contentStr.length, matchIdx + queryTrimmed.length + 45);
          snippet = (start > 0 ? '…' : '') + contentStr.slice(start, end) + (end < contentStr.length ? '…' : '');
        }

        results.push({
          id: `block-${b.id}`,
          rawId: b.id,
          type: isChecklist ? 'task' : 'content',
          title: isChecklist ? (b.content || 'Untitled checklist task') : (b.page_title || 'Note'),
          subtitle: isChecklist
            ? `${checked ? 'Completed task' : 'Task'} on "${b.page_title}" (${b.page_mode})`
            : `Content match in "${b.page_title}" (${b.page_mode})`,
          snippet: isChecklist ? undefined : snippet,
          mode: b.page_mode,
          pageId: b.page_id,
          icon: isChecklist ? (checked ? '☑' : '☐') : (b.page_icon || '📝'),
          checked: isChecklist ? checked : undefined,
          updatedAt: b.updated_at,
        });
      }

      // 3. Search Deadlines & Milestones (by title)
      let deadlinesSql = `
        SELECT id, workspace_id, title, due_date, mode, status, updated_at
        FROM public.workspace_deadlines
        WHERE user_id = $1 AND title ILIKE $2
      `;
      const deadlinesParams = [user.id, escapedLike];
      if (modeFilter && typeof modeFilter === 'string' && modeFilter.trim() && modeFilter.trim() !== 'all') {
        deadlinesSql += ` AND mode = $3`;
        deadlinesParams.push(modeFilter.trim());
      }
      deadlinesSql += ` ORDER BY due_date ASC LIMIT 10;`;

      const deadlineRows = await sql.query(deadlinesSql, deadlinesParams);
      for (const d of deadlineRows) {
        results.push({
          id: `deadline-${d.id}`,
          rawId: d.id,
          type: 'deadline',
          title: d.title,
          subtitle: `Target milestone • Due ${d.due_date} • ${d.status} (${d.mode})`,
          mode: d.mode,
          icon: '🎯',
          dueDate: d.due_date,
          status: d.status,
          updatedAt: d.updated_at,
        });
      }

      // 4. Search Resource Links (by title or url)
      let linksSql = `
        SELECT l.id, l.page_id, l.title, l.url, l.updated_at,
               p.title as page_title, p.icon as page_icon, p.mode as page_mode
        FROM public.workspace_page_links l
        JOIN public.workspace_pages p ON l.page_id = p.id
        WHERE l.user_id = $1 AND p.user_id = $1 AND (l.title ILIKE $2 OR l.url ILIKE $2)
      `;
      const linksParams = [user.id, escapedLike];
      if (modeFilter && typeof modeFilter === 'string' && modeFilter.trim() && modeFilter.trim() !== 'all') {
        linksSql += ` AND p.mode = $3`;
        linksParams.push(modeFilter.trim());
      }
      linksSql += ` ORDER BY l.updated_at DESC LIMIT 10;`;

      const linkRows = await sql.query(linksSql, linksParams);
      for (const l of linkRows) {
        results.push({
          id: `link-${l.id}`,
          rawId: l.id,
          type: 'link',
          title: l.title,
          subtitle: `Resource link on "${l.page_title}" (${l.page_mode})`,
          snippet: l.url,
          mode: l.page_mode,
          pageId: l.page_id,
          url: l.url,
          icon: '🔗',
          updatedAt: l.updated_at,
        });
      }

      sendJson(res, 200, {
        ok: true,
        query: queryTrimmed,
        results,
        total: results.length,
      });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/pages: Fetch user's hierarchical pages (including pinned flag)
    // ----------------------------------------------------
    if (pathname === '/api/workspace/pages' && req.method === 'GET') {
      const params = new URLSearchParams(queryString || '');
      const modeFilter = params.get('mode');

      let query = `
        SELECT id, workspace_id, title, content, icon, mode, parent_page_id, COALESCE(pinned, FALSE) as pinned, created_at, updated_at
        FROM public.workspace_pages
        WHERE user_id = $1
      `;
      const queryParams = [user.id];

      if (modeFilter && typeof modeFilter === 'string' && modeFilter.trim()) {
        query += ` AND mode = $2`;
        queryParams.push(modeFilter.trim());
      }

      query += ` ORDER BY created_at ASC;`;

      const pages = await sql.query(query, queryParams);
      sendJson(res, 200, { ok: true, pages });
      return true;
    }

    // ----------------------------------------------------
    // PATCH /api/workspace/pages/:id/pin: Toggle or set pinned status
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/pin$/) && req.method === 'PATCH') {
      const id = pathname.split('/')[4];
      const bodyStr = await readBody(req);
      const { pinned } = JSON.parse(bodyStr || '{}');

      const updated = await sql.query(
        `UPDATE public.workspace_pages
         SET pinned = CASE WHEN $1::boolean IS NOT NULL THEN $1::boolean ELSE NOT COALESCE(pinned, FALSE) END,
             updated_at = NOW()
         WHERE id = $2 AND user_id = $3
         RETURNING id, workspace_id, title, content, icon, mode, parent_page_id, COALESCE(pinned, FALSE) as pinned, created_at, updated_at;`,
        [pinned !== undefined ? !!pinned : null, id, user.id]
      );

      if (!updated || updated.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      sendJson(res, 200, { ok: true, page: updated[0] });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/tasks: Fetch actionable checklist tasks across user pages
    // ----------------------------------------------------
    if (pathname === '/api/workspace/tasks' && req.method === 'GET') {
      const tasks = await sql.query(
        `SELECT b.id, b.page_id, b.content, b.properties, b.position, b.updated_at,
                p.title as page_title, p.icon as page_icon, p.mode as page_mode
         FROM public.workspace_page_blocks b
         JOIN public.workspace_pages p ON b.page_id = p.id
         WHERE b.user_id = $1 AND b.type = 'checklist'
         ORDER BY (COALESCE(b.properties->>'checked', 'false'))::boolean ASC, b.updated_at DESC
         LIMIT 50;`,
        [user.id]
      );

      sendJson(res, 200, { ok: true, tasks });
      return true;
    }

    // ----------------------------------------------------
    // PATCH /api/workspace/tasks/:id: Toggle checklist item status
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/tasks/') && req.method === 'PATCH') {
      const blockId = pathname.replace('/api/workspace/tasks/', '').trim();
      const bodyStr = await readBody(req);
      const { checked } = JSON.parse(bodyStr || '{}');

      const updated = await sql.query(
        `UPDATE public.workspace_page_blocks
         SET properties = jsonb_set(COALESCE(properties, '{}'::jsonb), '{checked}', to_jsonb($1::boolean)),
             updated_at = NOW()
         WHERE id = $2 AND user_id = $3
         RETURNING id, page_id, content, properties, updated_at;`,
        [checked !== undefined ? !!checked : true, blockId, user.id]
      );

      if (!updated || updated.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Task not found or access denied' });
        return true;
      }

      sendJson(res, 200, { ok: true, task: updated[0] });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/deadlines: Fetch user's milestones & deadlines
    // ----------------------------------------------------
    if (pathname === '/api/workspace/deadlines' && req.method === 'GET') {
      const deadlines = await sql.query(
        `SELECT id, workspace_id, title, to_char(due_date, 'YYYY-MM-DD') as due_date, mode, status, created_at, updated_at
         FROM public.workspace_deadlines
         WHERE user_id = $1
         ORDER BY due_date ASC, created_at ASC;`,
        [user.id]
      );

      sendJson(res, 200, { ok: true, deadlines });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/deadlines: Create deadline
    // ----------------------------------------------------
    if (pathname === '/api/workspace/deadlines' && req.method === 'POST') {
      const bodyStr = await readBody(req);
      const { title, due_date, mode } = JSON.parse(bodyStr || '{}');

      const trimmedTitle = (title || '').trim();
      if (!trimmedTitle) {
        sendJson(res, 400, { ok: false, error: 'Deadline title is required' });
        return true;
      }

      const safeDueDate = due_date && /^\d{4}-\d{2}-\d{2}$/.test(due_date)
        ? due_date
        : new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
      const safeMode = (mode && typeof mode === 'string' && mode.trim()) ? mode.trim().slice(0, 50) : 'Personal';

      const created = await sql.query(
        `INSERT INTO public.workspace_deadlines (workspace_id, user_id, title, due_date, mode, status)
         SELECT w.id, $1, $2, $3::date, $4, 'pending'
         FROM public.workspaces w
         WHERE w.user_id = $1
         RETURNING id, workspace_id, title, to_char(due_date, 'YYYY-MM-DD') as due_date, mode, status, created_at, updated_at;`,
        [user.id, trimmedTitle, safeDueDate, safeMode]
      );

      if (!created || created.length === 0) {
        sendJson(res, 400, { ok: false, error: 'Workspace not found' });
        return true;
      }

      sendJson(res, 201, { ok: true, deadline: created[0] });
      return true;
    }

    // ----------------------------------------------------
    // PATCH /api/workspace/deadlines/:id: Update deadline
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/deadlines/') && req.method === 'PATCH') {
      const id = pathname.replace('/api/workspace/deadlines/', '').trim();
      const bodyStr = await readBody(req);
      const { title, due_date, status, mode } = JSON.parse(bodyStr || '{}');

      const updated = await sql.query(
        `UPDATE public.workspace_deadlines
         SET title = COALESCE($1, title),
             due_date = CASE WHEN $2::text IS NOT NULL THEN $2::date ELSE due_date END,
             status = COALESCE($3, status),
             mode = COALESCE($4, mode),
             updated_at = NOW()
         WHERE id = $5 AND user_id = $6
         RETURNING id, workspace_id, title, to_char(due_date, 'YYYY-MM-DD') as due_date, mode, status, created_at, updated_at;`,
        [
          title !== undefined ? title.trim() : null,
          due_date !== undefined ? due_date : null,
          status !== undefined ? status : null,
          mode !== undefined && typeof mode === 'string' && mode.trim() ? mode.trim().slice(0, 50) : null,
          id,
          user.id,
        ]
      );

      if (!updated || updated.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Deadline not found or access denied' });
        return true;
      }

      sendJson(res, 200, { ok: true, deadline: updated[0] });
      return true;
    }

    // ----------------------------------------------------
    // DELETE /api/workspace/deadlines/:id: Delete deadline
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/deadlines/') && req.method === 'DELETE') {
      const id = pathname.replace('/api/workspace/deadlines/', '').trim();

      const deleted = await sql.query(
        `DELETE FROM public.workspace_deadlines
         WHERE id = $1 AND user_id = $2
         RETURNING id;`,
        [id, user.id]
      );

      if (!deleted || deleted.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Deadline not found or access denied' });
        return true;
      }

      sendJson(res, 200, { ok: true, deletedId: id });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/pages: Create a new page (with optional parent_page_id)
    // ----------------------------------------------------
    if (pathname === '/api/workspace/pages' && req.method === 'POST') {
      const bodyStr = await readBody(req);
      const { title, content, icon, mode, parent_page_id, initialBlocks, pinned } = JSON.parse(bodyStr || '{}');

      const trimmedTitle = (title || '').trim() || 'Untitled Page';
      const safeIcon = (icon || '📄').slice(0, 4);
      const safeMode = (mode && typeof mode === 'string' && mode.trim()) ? mode.trim().slice(0, 50) : 'Personal';

      let targetParentId = null;
      if (parent_page_id) {
        const parentCheck = await sql.query(
          `SELECT id FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
          [parent_page_id, user.id]
        );
        if (!parentCheck || parentCheck.length === 0) {
          sendJson(res, 400, {
            ok: false,
            error: 'Parent page does not exist or does not belong to your workspace.',
          });
          return true;
        }
        targetParentId = parent_page_id;
      }

      const created = await sql.query(
        `INSERT INTO public.workspace_pages (workspace_id, user_id, title, content, icon, mode, parent_page_id, pinned)
         SELECT w.id, $1, $2, $3, $4, $5, $6, $7
         FROM public.workspaces w
         WHERE w.user_id = $1
         RETURNING id, workspace_id, title, content, icon, mode, parent_page_id, COALESCE(pinned, FALSE) as pinned, created_at, updated_at;`,
        [user.id, trimmedTitle, content || '', safeIcon, safeMode, targetParentId, !!pinned]
      );

      if (!created || created.length === 0) {
        sendJson(res, 400, { ok: false, error: 'User workspace not found' });
        return true;
      }

      const newPage = created[0];

      const blocksToInsert = Array.isArray(initialBlocks) && initialBlocks.length > 0
        ? initialBlocks
        : [{ type: 'paragraph', content: content || '', properties: {}, position: 0 }];

      for (let i = 0; i < blocksToInsert.length; i++) {
        const b = blocksToInsert[i];
        await sql.query(
          `INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, properties, position)
           VALUES ($1, $2, $3, $4, $5, $6);`,
          [newPage.id, user.id, b.type || 'paragraph', b.content || '', JSON.stringify(b.properties || {}), i]
        );
      }

      sendJson(res, 201, { ok: true, page: newPage });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/pages/:id/blocks: Fetch blocks for a page
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/blocks$/) && req.method === 'GET') {
      const pageId = pathname.split('/')[4];

      const pageCheck = await sql.query(
        `SELECT id, content FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );
      if (!pageCheck || pageCheck.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      const blocks = await sql.query(
        `SELECT id, page_id, type, content, properties, position, created_at, updated_at
         FROM public.workspace_page_blocks
         WHERE page_id = $1 AND user_id = $2
         ORDER BY position ASC, created_at ASC;`,
        [pageId, user.id]
      );

      if (blocks.length === 0) {
        const initialText = pageCheck[0].content || '';
        const seeded = await sql.query(
          `INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, properties, position)
           VALUES ($1, $2, 'paragraph', $3, '{}'::jsonb, 0)
           RETURNING id, page_id, type, content, properties, position, created_at, updated_at;`,
          [pageId, user.id, initialText]
        );
        sendJson(res, 200, { ok: true, blocks: seeded });
        return true;
      }

      sendJson(res, 200, { ok: true, blocks });
      return true;
    }

    // ----------------------------------------------------
    // PUT /api/workspace/pages/:id/blocks: Atomic Autosave of all page blocks
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/blocks$/) && req.method === 'PUT') {
      const pageId = pathname.split('/')[4];
      const bodyStr = await readBody(req);
      const { blocks } = JSON.parse(bodyStr || '{}');

      if (!Array.isArray(blocks)) {
        sendJson(res, 400, { ok: false, error: 'Blocks array is required' });
        return true;
      }

      const pageCheck = await sql.query(
        `SELECT id FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );
      if (!pageCheck || pageCheck.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      await sql.query(
        `DELETE FROM public.workspace_page_blocks WHERE page_id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );

      const insertedBlocks = [];
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const blockType = ['paragraph', 'heading', 'bulleted_list', 'numbered_list', 'checklist', 'code'].includes(b.type)
          ? b.type
          : 'paragraph';
        const blockContent = typeof b.content === 'string' ? b.content : '';
        const blockProps = typeof b.properties === 'object' && b.properties !== null ? b.properties : {};

        const inserted = await sql.query(
          `INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, properties, position)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, page_id, type, content, properties, position, created_at, updated_at;`,
          [pageId, user.id, blockType, blockContent, JSON.stringify(blockProps), i]
        );
        insertedBlocks.push(inserted[0]);
      }

      const textSnippet = blocks
        .map((b) => (b.content || '').trim())
        .filter(Boolean)
        .join(' ')
        .slice(0, 1000);

      await sql.query(
        `UPDATE public.workspace_pages
         SET content = $1, updated_at = NOW()
         WHERE id = $2 AND user_id = $3;`,
        [textSnippet, pageId, user.id]
      );

      sendJson(res, 200, {
        ok: true,
        blocks: insertedBlocks,
        savedAt: new Date().toISOString(),
      });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/pages/:id/links: Fetch resource links for a page
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/links$/) && req.method === 'GET') {
      const pageId = pathname.split('/')[4];

      const pageCheck = await sql.query(
        `SELECT id FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );
      if (!pageCheck || pageCheck.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      const links = await sql.query(
        `SELECT id, page_id, title, url, position, created_at, updated_at
         FROM public.workspace_page_links
         WHERE page_id = $1 AND user_id = $2
         ORDER BY position ASC, created_at ASC;`,
        [pageId, user.id]
      );

      sendJson(res, 200, { ok: true, links });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/pages/:id/links: Add resource link to a page
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/links$/) && req.method === 'POST') {
      const pageId = pathname.split('/')[4];
      const bodyStr = await readBody(req);
      const { title, url } = JSON.parse(bodyStr || '{}');

      const trimmedTitle = (title || '').trim();
      const sanitizedUrl = validateAndSanitizeUrl(url);

      if (!trimmedTitle) {
        sendJson(res, 400, { ok: false, error: 'Link title/label is required' });
        return true;
      }
      if (!sanitizedUrl) {
        sendJson(res, 400, { ok: false, error: 'A valid http:// or https:// URL is required' });
        return true;
      }

      const pageCheck = await sql.query(
        `SELECT id FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );
      if (!pageCheck || pageCheck.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      const created = await sql.query(
        `INSERT INTO public.workspace_page_links (page_id, user_id, title, url, position)
         VALUES (
           $1,
           $2,
           $3,
           $4,
           (SELECT COALESCE(MAX(position), -1) + 1 FROM public.workspace_page_links WHERE page_id = $1)
         )
         RETURNING id, page_id, title, url, position, created_at, updated_at;`,
        [pageId, user.id, trimmedTitle, sanitizedUrl]
      );

      sendJson(res, 201, { ok: true, link: created[0] });
      return true;
    }

    // ----------------------------------------------------
    // PATCH /api/workspace/links/:id: Edit resource link
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/links/') && req.method === 'PATCH') {
      const linkId = pathname.replace('/api/workspace/links/', '').trim();
      const bodyStr = await readBody(req);
      const { title, url } = JSON.parse(bodyStr || '{}');

      let sanitizedUrl = null;
      if (url !== undefined) {
        sanitizedUrl = validateAndSanitizeUrl(url);
        if (!sanitizedUrl) {
          sendJson(res, 400, { ok: false, error: 'A valid http:// or https:// URL is required' });
          return true;
        }
      }

      const updated = await sql.query(
        `UPDATE public.workspace_page_links
         SET title = COALESCE($1, title),
             url = COALESCE($2, url),
             updated_at = NOW()
         WHERE id = $3 AND user_id = $4
         RETURNING id, page_id, title, url, position, created_at, updated_at;`,
        [title !== undefined ? title.trim() : null, sanitizedUrl, linkId, user.id]
      );

      if (!updated || updated.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Link not found or access denied' });
        return true;
      }

      sendJson(res, 200, { ok: true, link: updated[0] });
      return true;
    }

    // ----------------------------------------------------
    // DELETE /api/workspace/links/:id: Delete resource link
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/links/') && req.method === 'DELETE') {
      const linkId = pathname.replace('/api/workspace/links/', '').trim();

      const deleted = await sql.query(
        `DELETE FROM public.workspace_page_links
         WHERE id = $1 AND user_id = $2
         RETURNING id;`,
        [linkId, user.id]
      );

      if (!deleted || deleted.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Link not found or access denied' });
        return true;
      }

      sendJson(res, 200, { ok: true, deletedId: linkId });
      return true;
    }

    // ----------------------------------------------------
    // DELETE /api/workspace/pages/:id: Delete page & cascade descendants safely
    // ----------------------------------------------------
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

    // ----------------------------------------------------
    // PATCH /api/workspace/pages/:id: Update page (title, icon, mode, parent_page_id, pinned)
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/pages/') && req.method === 'PATCH') {
      const id = pathname.replace('/api/workspace/pages/', '').trim();
      const bodyStr = await readBody(req);
      const { title, content, icon, mode, parent_page_id, pinned } = JSON.parse(bodyStr || '{}');

      const existing = await sql.query(
        `SELECT id, parent_page_id FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [id, user.id]
      );
      if (!existing || existing.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      let updateParent = false;
      let targetParentId = null;

      if (parent_page_id !== undefined) {
        updateParent = true;
        if (parent_page_id === null || parent_page_id === '') {
          targetParentId = null;
        } else {
          if (parent_page_id === id) {
            sendJson(res, 400, { ok: false, error: 'A page cannot be its own parent.' });
            return true;
          }

          const parentCheck = await sql.query(
            `SELECT id FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
            [parent_page_id, user.id]
          );
          if (!parentCheck || parentCheck.length === 0) {
            sendJson(res, 400, {
              ok: false,
              error: 'Target parent page does not exist or does not belong to your workspace.',
            });
            return true;
          }

          const cycleCheck = await sql.query(
            `WITH RECURSIVE descendants AS (
               SELECT id FROM public.workspace_pages WHERE parent_page_id = $1 AND user_id = $2
               UNION ALL
               SELECT p.id FROM public.workspace_pages p
               JOIN descendants d ON p.parent_page_id = d.id
               WHERE p.user_id = $2
             )
             SELECT 1 FROM descendants WHERE id = $3 LIMIT 1;`,
            [id, user.id, parent_page_id]
          );

          if (cycleCheck && cycleCheck.length > 0) {
            sendJson(res, 400, {
              ok: false,
              error: 'Cannot set parent page: cyclic nesting detected (target is a descendant of this page).',
            });
            return true;
          }

          targetParentId = parent_page_id;
        }
      }

      const updated = await sql.query(
        `UPDATE public.workspace_pages
         SET title = COALESCE($1, title),
             content = COALESCE($2, content),
             icon = COALESCE($3, icon),
             mode = COALESCE($4, mode),
             parent_page_id = CASE WHEN $5::boolean THEN $6::uuid ELSE parent_page_id END,
             pinned = COALESCE($7, pinned),
             updated_at = NOW()
         WHERE id = $8 AND user_id = $9
         RETURNING id, workspace_id, title, content, icon, mode, parent_page_id, COALESCE(pinned, FALSE) as pinned, created_at, updated_at;`,
        [
          title !== undefined ? title : null,
          content !== undefined ? content : null,
          icon !== undefined ? icon : null,
          mode !== undefined && typeof mode === 'string' && mode.trim() ? mode.trim().slice(0, 50) : null,
          updateParent,
          targetParentId,
          pinned !== undefined ? !!pinned : null,
          id,
          user.id,
        ]
      );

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
