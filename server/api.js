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
      { id: 'nav_blueprints', label: 'Blueprints', visible: true },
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

    // Phase 6: Automation Recipes table
    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_recipes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        mode TEXT NOT NULL DEFAULT 'Personal',
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        trigger_type TEXT NOT NULL DEFAULT 'manual',
        trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
        conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
        actions JSONB NOT NULL DEFAULT '[]'::jsonb,
        failure_policy TEXT NOT NULL DEFAULT 'stop',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Phase 6: Automation Recipe Runs (Execution History) table
    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_recipe_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        recipe_id UUID NOT NULL REFERENCES public.workspace_recipes(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'running',
        trigger_type TEXT NOT NULL DEFAULT 'manual',
        mode TEXT NOT NULL DEFAULT 'Personal',
        started_at TIMESTAMPTZ DEFAULT NOW(),
        finished_at TIMESTAMPTZ,
        duration_ms INTEGER DEFAULT 0,
        step_results JSONB NOT NULL DEFAULT '[]'::jsonb,
        error_message TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_recipes_user_id ON public.workspace_recipes(user_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_recipes_mode ON public.workspace_recipes(user_id, mode);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_recipe_runs_recipe_id ON public.workspace_recipe_runs(recipe_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_recipe_runs_user_id ON public.workspace_recipe_runs(user_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_recipe_runs_status ON public.workspace_recipe_runs(status);`);

    // Phase 7: Blueprints table
    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_blueprints (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1,
        target_mode TEXT NOT NULL DEFAULT 'Personal',
        config JSONB NOT NULL DEFAULT '{}'::jsonb,
        include_content BOOLEAN NOT NULL DEFAULT FALSE,
        content_bundle JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Phase 7: Blueprint shares table
    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_blueprint_shares (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        blueprint_id UUID NOT NULL REFERENCES public.workspace_blueprints(id) ON DELETE CASCADE,
        shared_by_user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        shared_with_email TEXT NOT NULL,
        shared_with_user_id UUID REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        permission TEXT NOT NULL DEFAULT 'view',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(blueprint_id, shared_with_email)
      );
    `);

    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprints_user_id ON public.workspace_blueprints(user_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprints_mode ON public.workspace_blueprints(target_mode);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_blueprint_id ON public.workspace_blueprint_shares(blueprint_id);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_email ON public.workspace_blueprint_shares(shared_with_email);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_blueprint_shares_user_id ON public.workspace_blueprint_shares(shared_with_user_id);`);

    // Phase 9: Page Revisions & Point-in-time Snapshot History
    await sql.query(`
      CREATE TABLE IF NOT EXISTS public.workspace_page_revisions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        page_id UUID NOT NULL REFERENCES public.workspace_pages(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        blocks JSONB NOT NULL DEFAULT '[]'::jsonb,
        summary TEXT DEFAULT '',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_revisions_page_id ON public.workspace_page_revisions(page_id, created_at DESC);`);
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_workspace_page_revisions_user_id ON public.workspace_page_revisions(user_id);`);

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
        `SELECT id, title FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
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

      // Phase 9: Periodically snapshot page revision if 60s passed or none exists
      try {
        const recentRevs = await sql.query(
          `SELECT id, created_at FROM public.workspace_page_revisions
           WHERE page_id = $1 AND user_id = $2
           ORDER BY created_at DESC LIMIT 1;`,
          [pageId, user.id]
        );
        const shouldSnapshot = !recentRevs || recentRevs.length === 0 ||
          (Date.now() - new Date(recentRevs[0].created_at).getTime() > 60000);
        if (shouldSnapshot) {
          const pageTitle = pageCheck[0].title || 'Untitled Page';
          await sql.query(
            `INSERT INTO public.workspace_page_revisions (page_id, user_id, title, blocks, summary)
             VALUES ($1, $2, $3, $4, $5);`,
            [pageId, user.id, pageTitle, JSON.stringify(insertedBlocks), 'Autosave checkpoint']
          );
        }
      } catch (revErr) {
        console.error('Error recording page revision:', revErr);
      }

      sendJson(res, 200, {
        ok: true,
        blocks: insertedBlocks,
        savedAt: new Date().toISOString(),
      });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/pages/:id/revisions: List page revisions
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/revisions$/) && req.method === 'GET') {
      const pageId = pathname.split('/')[4];
      const pageCheck = await sql.query(
        `SELECT id, title FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );
      if (!pageCheck || pageCheck.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      const revisions = await sql.query(
        `SELECT id, page_id, title, summary, jsonb_array_length(blocks) AS block_count, created_at
         FROM public.workspace_page_revisions
         WHERE page_id = $1 AND user_id = $2
         ORDER BY created_at DESC
         LIMIT 50;`,
        [pageId, user.id]
      );
      sendJson(res, 200, { ok: true, revisions });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/pages/:id/revisions: Create manual snapshot checkpoint
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/revisions$/) && req.method === 'POST') {
      const pageId = pathname.split('/')[4];
      const pageCheck = await sql.query(
        `SELECT id, title FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );
      if (!pageCheck || pageCheck.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      const body = JSON.parse((await readBody(req)) || '{}');
      const summary = (typeof body.summary === 'string' && body.summary.trim())
        ? body.summary.trim().slice(0, 200)
        : 'Manual checkpoint';

      const currentBlocks = await sql.query(
        `SELECT id, page_id, type, content, properties, position, created_at, updated_at
         FROM public.workspace_page_blocks
         WHERE page_id = $1 AND user_id = $2
         ORDER BY position ASC;`,
        [pageId, user.id]
      );

      const newRev = await sql.query(
        `INSERT INTO public.workspace_page_revisions (page_id, user_id, title, blocks, summary)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, page_id, title, summary, jsonb_array_length(blocks) AS block_count, created_at;`,
        [pageId, user.id, pageCheck[0].title, JSON.stringify(currentBlocks), summary]
      );

      sendJson(res, 201, { ok: true, revision: newRev[0] });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/pages/:id/revisions/:revId: Get full revision details
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/revisions\/[^/]+$/) && req.method === 'GET') {
      const parts = pathname.split('/');
      const pageId = parts[4];
      const revId = parts[6];

      const rev = await sql.query(
        `SELECT id, page_id, title, summary, blocks, jsonb_array_length(blocks) AS block_count, created_at
         FROM public.workspace_page_revisions
         WHERE id = $1 AND page_id = $2 AND user_id = $3;`,
        [revId, pageId, user.id]
      );
      if (!rev || rev.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Revision not found' });
        return true;
      }

      sendJson(res, 200, { ok: true, revision: rev[0] });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/pages/:id/revisions/:revId/restore: Restore revision
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/revisions\/[^/]+\/restore$/) && req.method === 'POST') {
      const parts = pathname.split('/');
      const pageId = parts[4];
      const revId = parts[6];

      const pageCheck = await sql.query(
        `SELECT id, title FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );
      if (!pageCheck || pageCheck.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      const targetRev = await sql.query(
        `SELECT id, title, blocks, created_at
         FROM public.workspace_page_revisions
         WHERE id = $1 AND page_id = $2 AND user_id = $3;`,
        [revId, pageId, user.id]
      );
      if (!targetRev || targetRev.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Revision to restore not found' });
        return true;
      }

      // 1. Fetch current blocks to create a safety backup before overwrite
      const currentBlocks = await sql.query(
        `SELECT id, page_id, type, content, properties, position
         FROM public.workspace_page_blocks
         WHERE page_id = $1 AND user_id = $2
         ORDER BY position ASC;`,
        [pageId, user.id]
      );
      if (currentBlocks && currentBlocks.length > 0) {
        await sql.query(
          `INSERT INTO public.workspace_page_revisions (page_id, user_id, title, blocks, summary)
           VALUES ($1, $2, $3, $4, $5);`,
          [pageId, user.id, pageCheck[0].title, JSON.stringify(currentBlocks), 'Pre-restore safety backup']
        );
      }

      // 2. Wipe current blocks for page
      await sql.query(
        `DELETE FROM public.workspace_page_blocks WHERE page_id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );

      // 3. Restore blocks from target revision
      const blocksToRestore = Array.isArray(targetRev[0].blocks) ? targetRev[0].blocks : [];
      const restoredBlocks = [];
      for (let i = 0; i < blocksToRestore.length; i++) {
        const b = blocksToRestore[i];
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
        restoredBlocks.push(inserted[0]);
      }

      // 4. Update page snippet and updated_at
      const textSnippet = blocksToRestore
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
        restoredRevisionId: revId,
        blocks: restoredBlocks,
        restoredAt: new Date().toISOString()
      });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/pages/:id/backlinks: Find cross-page references
    // ----------------------------------------------------
    if (pathname.match(/^\/api\/workspace\/pages\/[^/]+\/backlinks$/) && req.method === 'GET') {
      const pageId = pathname.split('/')[4];
      const pageRows = await sql.query(
        `SELECT id, title, icon, mode FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
        [pageId, user.id]
      );
      if (!pageRows || pageRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Page not found or access denied' });
        return true;
      }

      const currentTitle = pageRows[0].title.trim();
      if (!currentTitle) {
        sendJson(res, 200, { ok: true, pageId, backlinks: [] });
        return true;
      }

      const searchPattern = `%${currentTitle.toLowerCase()}%`;
      const referencingBlocks = await sql.query(
        `SELECT b.id AS block_id, b.page_id, b.content, b.type,
                p.title AS page_title, p.icon AS page_icon, p.mode AS page_mode, p.updated_at
         FROM public.workspace_page_blocks b
         JOIN public.workspace_pages p ON p.id = b.page_id
         WHERE b.user_id = $1
           AND b.page_id != $2
           AND LOWER(b.content) LIKE $3
         ORDER BY p.updated_at DESC
         LIMIT 100;`,
        [user.id, pageId, searchPattern]
      );

      const pageMap = new Map();
      for (const row of referencingBlocks) {
        if (!pageMap.has(row.page_id)) {
          pageMap.set(row.page_id, {
            pageId: row.page_id,
            title: row.page_title,
            icon: row.page_icon || '📄',
            mode: row.page_mode,
            updatedAt: row.updated_at,
            snippets: [],
            mentionCount: 0
          });
        }
        const entry = pageMap.get(row.page_id);
        entry.mentionCount++;
        if (entry.snippets.length < 3) {
          entry.snippets.push(row.content);
        }
      }

      const backlinks = Array.from(pageMap.values());
      sendJson(res, 200, {
        ok: true,
        pageId,
        targetTitle: currentTitle,
        backlinks
      });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/graph: Knowledge graph connections across modes
    // ----------------------------------------------------
    if (pathname === '/api/workspace/graph' && req.method === 'GET') {
      const pages = await sql.query(
        `SELECT id, title, icon, mode, updated_at
         FROM public.workspace_pages
         WHERE user_id = $1
         ORDER BY updated_at DESC;`,
        [user.id]
      );

      const blocks = await sql.query(
        `SELECT page_id, content
         FROM public.workspace_page_blocks
         WHERE user_id = $1;`,
        [user.id]
      );

      const pageBlocksMap = new Map();
      for (const b of blocks) {
        if (!pageBlocksMap.has(b.page_id)) pageBlocksMap.set(b.page_id, []);
        pageBlocksMap.get(b.page_id).push(b.content || '');
      }

      const nodes = pages.map((p) => ({
        id: p.id,
        title: p.title,
        icon: p.icon || '📄',
        mode: p.mode,
        blockCount: (pageBlocksMap.get(p.id) || []).length
      }));

      const links = [];
      for (const pA of pages) {
        const aTexts = pageBlocksMap.get(pA.id) || [];
        const joinedContent = aTexts.join(' ').toLowerCase();

        for (const pB of pages) {
          if (pA.id === pB.id) continue;
          const titleB = (pB.title || '').trim().toLowerCase();
          if (titleB.length >= 3 && joinedContent.includes(titleB)) {
            links.push({
              source: pA.id,
              target: pB.id,
              label: `Mentions "${pB.title}"`
            });
          }
        }
      }

      sendJson(res, 200, { ok: true, nodes, links });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/analytics: Aggregated productivity metrics
    // ----------------------------------------------------
    if (pathname === '/api/workspace/analytics' && req.method === 'GET') {
      const [
        pagesStats,
        blocksStats,
        checklistsStats,
        deadlinesStats,
        recipesStats,
        runsStats,
        blueprintsStats
      ] = await Promise.all([
        sql.query(
          `SELECT 
             COUNT(*)::int AS total_pages,
             COUNT(*) FILTER (WHERE pinned = true)::int AS pinned_pages,
             COUNT(*) FILTER (WHERE mode = 'Work')::int AS work_pages,
             COUNT(*) FILTER (WHERE mode = 'Personal')::int AS personal_pages,
             COUNT(*) FILTER (WHERE mode = 'Study')::int AS study_pages,
             COUNT(*) FILTER (WHERE mode = 'Projects')::int AS projects_pages
           FROM public.workspace_pages
           WHERE user_id = $1;`,
          [user.id]
        ),
        sql.query(
          `SELECT 
             COUNT(*)::int AS total_blocks,
             COUNT(*) FILTER (WHERE type = 'paragraph')::int AS paragraphs,
             COUNT(*) FILTER (WHERE type = 'heading')::int AS headings,
             COUNT(*) FILTER (WHERE type = 'checklist')::int AS checklists,
             COUNT(*) FILTER (WHERE type = 'code')::int AS code_blocks,
             COUNT(*) FILTER (WHERE type IN ('bulleted_list', 'numbered_list'))::int AS lists
           FROM public.workspace_page_blocks
           WHERE user_id = $1;`,
          [user.id]
        ),
        sql.query(
          `SELECT 
             COUNT(*)::int AS total_items,
             COUNT(*) FILTER (WHERE properties->>'checked' = 'true')::int AS completed_items
           FROM public.workspace_page_blocks
           WHERE user_id = $1 AND type = 'checklist';`,
          [user.id]
        ),
        sql.query(
          `SELECT 
             COUNT(*)::int AS total_deadlines,
             COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_deadlines,
             COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_deadlines,
             COUNT(*) FILTER (WHERE status = 'pending' AND due_date < CURRENT_DATE)::int AS overdue_deadlines,
             COUNT(*) FILTER (WHERE status = 'pending' AND due_date >= CURRENT_DATE AND due_date <= CURRENT_DATE + INTERVAL '7 days')::int AS due_soon_deadlines
           FROM public.workspace_deadlines
           WHERE user_id = $1;`,
          [user.id]
        ),
        sql.query(
          `SELECT 
             COUNT(*)::int AS total_recipes,
             COUNT(*) FILTER (WHERE enabled = true)::int AS active_recipes
           FROM public.workspace_recipes
           WHERE user_id = $1;`,
          [user.id]
        ),
        sql.query(
          `SELECT 
             COUNT(*)::int AS total_runs,
             COUNT(*) FILTER (WHERE status = 'completed')::int AS successful_runs,
             COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_runs
           FROM public.workspace_recipe_runs
           WHERE user_id = $1;`,
          [user.id]
        ),
        sql.query(
          `SELECT 
             COUNT(*)::int AS total_blueprints
           FROM public.workspace_blueprints
           WHERE user_id = $1;`,
          [user.id]
        )
      ]);

      const pRow = pagesStats[0] || {};
      const bRow = blocksStats[0] || {};
      const cRow = checklistsStats[0] || {};
      const dRow = deadlinesStats[0] || {};
      const rRow = recipesStats[0] || {};
      const runRow = runsStats[0] || {};
      const bpRow = blueprintsStats[0] || {};

      const totalChecklists = cRow.total_items || 0;
      const completedChecklists = cRow.completed_items || 0;
      const checklistCompletionRate = totalChecklists > 0
        ? Math.round((completedChecklists / totalChecklists) * 100)
        : 100;

      const totalRuns = runRow.total_runs || 0;
      const successfulRuns = runRow.successful_runs || 0;
      const automationSuccessRate = totalRuns > 0
        ? Math.round((successfulRuns / totalRuns) * 100)
        : 100;

      sendJson(res, 200, {
        ok: true,
        analytics: {
          pages: {
            total: pRow.total_pages || 0,
            pinned: pRow.pinned_pages || 0,
            byMode: {
              Work: pRow.work_pages || 0,
              Personal: pRow.personal_pages || 0,
              Study: pRow.study_pages || 0,
              Projects: pRow.projects_pages || 0
            }
          },
          content: {
            totalBlocks: bRow.total_blocks || 0,
            paragraphs: bRow.paragraphs || 0,
            headings: bRow.headings || 0,
            codeBlocks: bRow.code_blocks || 0,
            lists: bRow.lists || 0,
            checklists: totalChecklists,
            completedChecklists,
            checklistCompletionRate
          },
          deadlines: {
            total: dRow.total_deadlines || 0,
            completed: dRow.completed_deadlines || 0,
            pending: dRow.pending_deadlines || 0,
            overdue: dRow.overdue_deadlines || 0,
            dueSoon: dRow.due_soon_deadlines || 0
          },
          automations: {
            totalRecipes: rRow.total_recipes || 0,
            activeRecipes: rRow.active_recipes || 0,
            totalRuns,
            successfulRuns,
            failedRuns: runRow.failed_runs || 0,
            successRate: automationSuccessRate
          },
          blueprints: {
            total: bpRow.total_blueprints || 0
          },
          generatedAt: new Date().toISOString()
        }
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

    // ========================================================================
    // PHASE 6: AUTOMATION RECIPES & EXECUTION ENGINE
    // ========================================================================

    const ALLOWED_EXTERNAL_TOOLS = new Set([
      'tool:github',
      'tool:neon-console',
      'tool:google-calendar',
      'tool:documentation'
    ]);

    const ALLOWED_ACTION_IDS = new Set([
      'page:create',
      'page:pin',
      'task:create-deadline',
      'task:add-checklist-item',
      'task:toggle-status',
      'mode:switch',
      'tool:open'
    ]);

    // ----------------------------------------------------
    // GET /api/workspace/recipes: List user recipes
    // ----------------------------------------------------
    if (pathname === '/api/workspace/recipes' && req.method === 'GET') {
      const parsedParams = new URLSearchParams(queryString || '');
      const filterMode = parsedParams.get('mode');

      let query = `
        SELECT r.id, r.workspace_id, r.user_id, r.name, r.description, r.mode, r.enabled,
               r.trigger_type, r.trigger_config, r.conditions, r.actions, r.failure_policy,
               r.created_at, r.updated_at,
               run.id AS last_run_id, run.status AS last_run_status, run.started_at AS last_run_started_at,
               run.finished_at AS last_run_finished_at, run.duration_ms AS last_run_duration_ms,
               run.error_message AS last_run_error
        FROM public.workspace_recipes r
        LEFT JOIN LATERAL (
          SELECT id, status, started_at, finished_at, duration_ms, error_message
          FROM public.workspace_recipe_runs
          WHERE recipe_id = r.id
          ORDER BY started_at DESC
          LIMIT 1
        ) run ON true
        WHERE r.user_id = $1
      `;
      const queryParams = [user.id];

      if (filterMode && filterMode !== 'all') {
        query += ` AND r.mode = $2`;
        queryParams.push(filterMode);
      }

      query += ` ORDER BY r.created_at DESC;`;

      const rows = await sql.query(query, queryParams);
      sendJson(res, 200, { ok: true, recipes: rows || [] });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/recipes: Create recipe
    // ----------------------------------------------------
    if (pathname === '/api/workspace/recipes' && req.method === 'POST') {
      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!wsRows || wsRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'User workspace not found' });
        return true;
      }
      const workspaceId = wsRows[0].id;

      const bodyStr = await readBody(req);
      const {
        name,
        description = '',
        mode = 'Personal',
        enabled = true,
        trigger_type = 'manual',
        trigger_config = {},
        conditions = [],
        actions = [],
        failure_policy = 'stop'
      } = JSON.parse(bodyStr || '{}');

      if (!name || typeof name !== 'string' || !name.trim()) {
        sendJson(res, 400, { ok: false, error: 'Recipe name is required and cannot be empty.' });
        return true;
      }
      const trimmedName = name.trim().slice(0, 100);
      const safeDesc = typeof description === 'string' ? description.trim().slice(0, 500) : '';
      const safeMode = typeof mode === 'string' && mode.trim() ? mode.trim().slice(0, 50) : 'Personal';
      const safeTrigger = trigger_type === 'scheduled' ? 'scheduled' : 'manual';
      const safePolicy = failure_policy === 'continue' ? 'continue' : 'stop';

      if (!Array.isArray(actions) || actions.length === 0) {
        sendJson(res, 400, { ok: false, error: 'Recipe must include at least one action step.' });
        return true;
      }
      if (actions.length > 10) {
        sendJson(res, 400, { ok: false, error: 'Recipes are limited to a maximum of 10 action steps.' });
        return true;
      }

      // Validate each action step
      for (let i = 0; i < actions.length; i++) {
        const act = actions[i];
        const actId = act.action_id || act.id;
        if (!actId || !ALLOWED_ACTION_IDS.has(actId)) {
          sendJson(res, 400, {
            ok: false,
            error: `Invalid action step ${i + 1}: unknown or unauthorized action '${actId}'.`
          });
          return true;
        }
        if (actId === 'tool:open') {
          const toolId = act.params?.tool_id;
          if (!ALLOWED_EXTERNAL_TOOLS.has(toolId)) {
            sendJson(res, 400, {
              ok: false,
              error: `Invalid action step ${i + 1}: unapproved tool '${toolId}'.`
            });
            return true;
          }
        }
      }

      // Validate conditions
      const safeConditions = Array.isArray(conditions) ? conditions.slice(0, 5) : [];

      const inserted = await sql.query(
        `INSERT INTO public.workspace_recipes
         (workspace_id, user_id, name, description, mode, enabled, trigger_type, trigger_config, conditions, actions, failure_policy)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11)
         RETURNING *;`,
        [
          workspaceId,
          user.id,
          trimmedName,
          safeDesc,
          safeMode,
          !!enabled,
          safeTrigger,
          JSON.stringify(trigger_config || {}),
          JSON.stringify(safeConditions),
          JSON.stringify(actions),
          safePolicy
        ]
      );

      sendJson(res, 201, { ok: true, recipe: inserted[0] });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/recipes/:id/duplicate: Duplicate recipe
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/recipes/') && pathname.endsWith('/duplicate') && req.method === 'POST') {
      const recipeId = pathname.replace('/api/workspace/recipes/', '').replace('/duplicate', '').trim();

      const existingRows = await sql.query(
        `SELECT * FROM public.workspace_recipes WHERE id = $1 AND user_id = $2 LIMIT 1;`,
        [recipeId, user.id]
      );
      if (!existingRows || existingRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Recipe not found or access denied.' });
        return true;
      }
      const orig = existingRows[0];
      const dupName = `Copy of ${orig.name}`.slice(0, 100);

      const duplicated = await sql.query(
        `INSERT INTO public.workspace_recipes
         (workspace_id, user_id, name, description, mode, enabled, trigger_type, trigger_config, conditions, actions, failure_policy)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11)
         RETURNING *;`,
        [
          orig.workspace_id,
          user.id,
          dupName,
          orig.description,
          orig.mode,
          false, // Disabled by default on duplicate so user can review
          orig.trigger_type,
          JSON.stringify(orig.trigger_config || {}),
          JSON.stringify(orig.conditions || []),
          JSON.stringify(orig.actions || []),
          orig.failure_policy
        ]
      );

      sendJson(res, 201, { ok: true, recipe: duplicated[0] });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/recipes/:id/runs: History for specific recipe
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/recipes/') && pathname.endsWith('/runs') && req.method === 'GET') {
      const recipeId = pathname.replace('/api/workspace/recipes/', '').replace('/runs', '').trim();

      const runs = await sql.query(
        `SELECT run.* FROM public.workspace_recipe_runs run
         JOIN public.workspace_recipes r ON run.recipe_id = r.id
         WHERE run.recipe_id = $1 AND run.user_id = $2
         ORDER BY run.started_at DESC
         LIMIT 50;`,
        [recipeId, user.id]
      );

      sendJson(res, 200, { ok: true, runs: runs || [] });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/recipe-runs: Global recent history across recipes
    // ----------------------------------------------------
    if (pathname === '/api/workspace/recipe-runs' && req.method === 'GET') {
      const runs = await sql.query(
        `SELECT run.*, r.name AS recipe_name
         FROM public.workspace_recipe_runs run
         JOIN public.workspace_recipes r ON run.recipe_id = r.id
         WHERE run.user_id = $1
         ORDER BY run.started_at DESC
         LIMIT 50;`,
        [user.id]
      );

      sendJson(res, 200, { ok: true, runs: runs || [] });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/recipes/:id/run: Execute Recipe
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/recipes/') && pathname.endsWith('/run') && req.method === 'POST') {
      const recipeId = pathname.replace('/api/workspace/recipes/', '').replace('/run', '').trim();

      // 1. Fetch recipe and verify ownership
      const recipeRows = await sql.query(
        `SELECT * FROM public.workspace_recipes WHERE id = $1 AND user_id = $2 LIMIT 1;`,
        [recipeId, user.id]
      );
      if (!recipeRows || recipeRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Recipe not found or access denied.' });
        return true;
      }
      const recipe = recipeRows[0];

      // 2. Check enabled state
      if (!recipe.enabled) {
        sendJson(res, 400, {
          ok: false,
          error: 'Cannot execute disabled recipe. Enable the recipe before running.'
        });
        return true;
      }

      // 3. Concurrency guard: reject duplicate active executions
      const activeRuns = await sql.query(
        `SELECT id FROM public.workspace_recipe_runs
         WHERE recipe_id = $1 AND user_id = $2 AND status = 'running' AND started_at > NOW() - INTERVAL '30 seconds'
         LIMIT 1;`,
        [recipeId, user.id]
      );
      if (activeRuns && activeRuns.length > 0) {
        sendJson(res, 409, {
          ok: false,
          error: 'Recipe is already currently executing. Please wait for the current execution to finish.'
        });
        return true;
      }

      // 4. Fetch user workspace
      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!wsRows || wsRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'User workspace not found.' });
        return true;
      }
      const workspace = wsRows[0];

      // 5. Initialize run record in Neon Postgres
      const startTimestamp = Date.now();
      const runInsert = await sql.query(
        `INSERT INTO public.workspace_recipe_runs
         (recipe_id, workspace_id, user_id, status, trigger_type, mode, started_at)
         VALUES ($1, $2, $3, 'running', $4, $5, NOW())
         RETURNING id, started_at;`,
        [recipe.id, workspace.id, user.id, recipe.trigger_type || 'manual', recipe.mode]
      );
      const runId = runInsert[0].id;

      // 6. Evaluate Conditions
      const conditions = Array.isArray(recipe.conditions) ? recipe.conditions : [];
      let conditionFailedReason = null;

      for (const cond of conditions) {
        if (!cond || !cond.field || cond.field === 'always') continue;

        if (cond.field === 'mode') {
          const currentMode = recipe.mode || 'Personal';
          if (cond.operator === 'equals' && currentMode.toLowerCase() !== String(cond.value || '').toLowerCase()) {
            conditionFailedReason = `Mode check failed: Recipe mode is '${currentMode}', expected '${cond.value}'`;
            break;
          }
        } else if (cond.field === 'page_count') {
          const pRows = await sql.query(
            `SELECT COUNT(*)::int AS cnt FROM public.workspace_pages WHERE user_id = $1 AND mode = $2;`,
            [user.id, recipe.mode]
          );
          const count = pRows[0]?.cnt || 0;
          const threshold = parseInt(cond.value, 10) || 0;
          if (count <= threshold) {
            conditionFailedReason = `Page count condition not met: Total pages in ${recipe.mode} is ${count}, required > ${threshold}`;
            break;
          }
        } else if (cond.field === 'pending_deadlines') {
          const dRows = await sql.query(
            `SELECT COUNT(*)::int AS cnt FROM public.workspace_deadlines WHERE user_id = $1 AND mode = $2 AND status = 'pending';`,
            [user.id, recipe.mode]
          );
          const count = dRows[0]?.cnt || 0;
          const threshold = parseInt(cond.value, 10) || 0;
          if (count <= threshold) {
            conditionFailedReason = `Pending deadlines condition not met: Count in ${recipe.mode} is ${count}, required > ${threshold}`;
            break;
          }
        } else if (cond.field === 'day_of_week') {
          const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
          const currentDay = days[new Date().getDay()];
          if (currentDay.toLowerCase() !== String(cond.value || '').toLowerCase()) {
            conditionFailedReason = `Day condition not met: Today is ${currentDay}, required ${cond.value}`;
            break;
          }
        }
      }

      if (conditionFailedReason) {
        const durationMs = Date.now() - startTimestamp;
        const updatedRun = await sql.query(
          `UPDATE public.workspace_recipe_runs
           SET status = 'stopped',
               finished_at = NOW(),
               duration_ms = $1,
               error_message = $2,
               step_results = '[]'::jsonb
           WHERE id = $3
           RETURNING *;`,
          [durationMs, conditionFailedReason, runId]
        );

        sendJson(res, 200, {
          ok: true,
          stopped: true,
          message: conditionFailedReason,
          run: updatedRun[0]
        });
        return true;
      }

      // 7. Execute Ordered Action Steps
      const actions = Array.isArray(recipe.actions) ? recipe.actions : [];
      const stepResults = [];
      let executionHalted = false;
      let runErrorMessage = null;

      for (let idx = 0; idx < actions.length; idx++) {
        const action = actions[idx];
        const stepIndex = idx + 1;
        const stepStart = Date.now();
        const actionId = action.action_id || action.id;
        const params = action.params || {};

        try {
          if (!ALLOWED_ACTION_IDS.has(actionId)) {
            throw new Error(`Rejected execution of unauthorized or unknown action '${actionId}'`);
          }

          let stepOutput = null;

          if (actionId === 'page:create') {
            const title = typeof params.title === 'string' && params.title.trim()
              ? params.title.trim().slice(0, 200)
              : `Automation Note - ${new Date().toLocaleDateString()}`;
            const targetMode = typeof params.mode === 'string' && params.mode.trim()
              ? params.mode.trim().slice(0, 50)
              : (recipe.mode || 'Personal');
            const icon = typeof params.icon === 'string' && params.icon.trim() ? params.icon.trim().slice(0, 10) : '📄';

            let parentId = null;
            if (params.parent_page_id) {
              const pCheck = await sql.query(
                `SELECT id FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
                [params.parent_page_id, user.id]
              );
              if (pCheck && pCheck.length > 0) {
                parentId = params.parent_page_id;
              }
            }

            const pInsert = await sql.query(
              `INSERT INTO public.workspace_pages (workspace_id, user_id, title, content, icon, mode, parent_page_id)
               VALUES ($1, $2, $3, $4, $5, $6, $7)
               RETURNING id, title, mode, icon;`,
              [workspace.id, user.id, title, '', icon, targetMode, parentId]
            );
            const createdPage = pInsert[0];

            if (params.initial_content && typeof params.initial_content === 'string') {
              await sql.query(
                `INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, position)
                 VALUES ($1, $2, 'paragraph', $3, 0);`,
                [createdPage.id, user.id, params.initial_content.slice(0, 5000)]
              );
            }

            stepOutput = {
              message: `Created page "${createdPage.title}" in ${createdPage.mode}`,
              pageId: createdPage.id,
              title: createdPage.title
            };
          } else if (actionId === 'page:pin') {
            if (!params.page_id) {
              throw new Error('Action page:pin missing required parameter page_id');
            }
            const pinned = params.pinned !== undefined ? !!params.pinned : true;
            const updatedPage = await sql.query(
              `UPDATE public.workspace_pages
               SET pinned = $1, updated_at = NOW()
               WHERE id = $2 AND user_id = $3
               RETURNING id, title, pinned;`,
              [pinned, params.page_id, user.id]
            );
            if (!updatedPage || updatedPage.length === 0) {
              throw new Error(`Target page not found or unauthorized: ${params.page_id}`);
            }
            stepOutput = {
              message: `${pinned ? 'Pinned' : 'Unpinned'} page "${updatedPage[0].title}"`,
              pageId: updatedPage[0].id,
              pinned: updatedPage[0].pinned
            };
          } else if (actionId === 'task:create-deadline') {
            const title = typeof params.title === 'string' && params.title.trim()
              ? params.title.trim().slice(0, 200)
              : 'Target Milestone';
            const targetMode = typeof params.mode === 'string' && params.mode.trim()
              ? params.mode.trim().slice(0, 50)
              : (recipe.mode || 'Personal');

            let dueDate = params.due_date;
            if (!dueDate || dueDate === 'today' || dueDate === '+0d') {
              dueDate = new Date().toISOString().split('T')[0];
            } else if (dueDate === '+1d' || dueDate === 'tomorrow') {
              const d = new Date();
              d.setDate(d.getDate() + 1);
              dueDate = d.toISOString().split('T')[0];
            } else if (dueDate === '+7d' || dueDate === 'next_week') {
              const d = new Date();
              d.setDate(d.getDate() + 7);
              dueDate = d.toISOString().split('T')[0];
            } else {
              const parsed = new Date(dueDate);
              if (isNaN(parsed.getTime())) {
                const d = new Date();
                d.setDate(d.getDate() + 1);
                dueDate = d.toISOString().split('T')[0];
              } else {
                dueDate = parsed.toISOString().split('T')[0];
              }
            }

            const dInsert = await sql.query(
              `INSERT INTO public.workspace_deadlines (workspace_id, user_id, title, due_date, mode, status)
               VALUES ($1, $2, $3, $4, $5, 'pending')
               RETURNING id, title, due_date, mode;`,
              [workspace.id, user.id, title, dueDate, targetMode]
            );
            stepOutput = {
              message: `Created deadline "${title}" due on ${dueDate} in ${targetMode}`,
              deadlineId: dInsert[0].id,
              dueDate
            };
          } else if (actionId === 'task:add-checklist-item') {
            if (!params.page_id) {
              throw new Error('Action task:add-checklist-item missing required parameter page_id');
            }
            const content = typeof params.content === 'string' && params.content.trim()
              ? params.content.trim().slice(0, 500)
              : 'New task item';

            const pCheck = await sql.query(
              `SELECT id, title FROM public.workspace_pages WHERE id = $1 AND user_id = $2;`,
              [params.page_id, user.id]
            );
            if (!pCheck || pCheck.length === 0) {
              throw new Error(`Target page not found or unauthorized: ${params.page_id}`);
            }

            const maxPosRows = await sql.query(
              `SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM public.workspace_page_blocks WHERE page_id = $1;`,
              [params.page_id]
            );
            const nextPos = maxPosRows[0]?.next_pos ?? 0;

            const bInsert = await sql.query(
              `INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, properties, position)
               VALUES ($1, $2, 'checklist', $3, '{"checked": false}'::jsonb, $4)
               RETURNING id, type, content;`,
              [params.page_id, user.id, content, nextPos]
            );
            stepOutput = {
              message: `Added checklist task "${content}" to page "${pCheck[0].title}"`,
              blockId: bInsert[0].id,
              pageId: params.page_id
            };
          } else if (actionId === 'task:toggle-status') {
            if (!params.deadline_id) {
              throw new Error('Action task:toggle-status missing required parameter deadline_id');
            }
            const status = params.status === 'completed' ? 'completed' : 'pending';
            const updated = await sql.query(
              `UPDATE public.workspace_deadlines
               SET status = $1, updated_at = NOW()
               WHERE id = $2 AND user_id = $3
               RETURNING id, title, status;`,
              [status, params.deadline_id, user.id]
            );
            if (!updated || updated.length === 0) {
              throw new Error(`Target milestone not found or unauthorized: ${params.deadline_id}`);
            }
            stepOutput = {
              message: `Updated milestone "${updated[0].title}" status to ${status}`,
              deadlineId: updated[0].id,
              status
            };
          } else if (actionId === 'mode:switch') {
            const targetMode = typeof params.target_mode === 'string' && params.target_mode.trim()
              ? params.target_mode.trim().slice(0, 50)
              : 'Personal';

            await sql.query(
              `UPDATE public.workspace_interface_settings
               SET active_mode = $1, updated_at = NOW()
               WHERE user_id = $2;`,
              [targetMode, user.id]
            );
            stepOutput = {
              message: `Switched active mode to ${targetMode}`,
              activeMode: targetMode
            };
          } else if (actionId === 'tool:open') {
            const toolId = params.tool_id;
            if (!ALLOWED_EXTERNAL_TOOLS.has(toolId)) {
              throw new Error(`Security policy rejected unregistered external tool: ${toolId}`);
            }
            stepOutput = {
              message: `Executed external tool dispatch: ${toolId}`,
              toolId,
              clientDispatch: 'open_external_tool'
            };
          }

          const stepDuration = Date.now() - stepStart;
          stepResults.push({
            stepIndex,
            actionId,
            status: 'success',
            durationMs: stepDuration,
            result: stepOutput
          });
        } catch (stepErr) {
          const stepDuration = Date.now() - stepStart;
          const errMsg = stepErr?.message || 'Action step execution failed';
          stepResults.push({
            stepIndex,
            actionId,
            status: 'failed',
            durationMs: stepDuration,
            error: errMsg
          });

          // Check failure policy
          const continueOnError = !!action.continue_on_error || recipe.failure_policy === 'continue';
          if (!continueOnError) {
            executionHalted = true;
            runErrorMessage = `Step ${stepIndex} (${actionId}) failed: ${errMsg}`;
            break;
          }
        }
      }

      // 8. Determine final run status
      const totalDuration = Date.now() - startTimestamp;
      const hasFailedStep = stepResults.some((s) => s.status === 'failed');
      const finalStatus = executionHalted || hasFailedStep ? 'failed' : 'success';
      const finalErrorMessage = runErrorMessage || (hasFailedStep ? 'One or more steps completed with errors' : null);

      const finalRun = await sql.query(
        `UPDATE public.workspace_recipe_runs
         SET status = $1,
             finished_at = NOW(),
             duration_ms = $2,
             step_results = $3::jsonb,
             error_message = $4
         WHERE id = $5
         RETURNING *;`,
        [finalStatus, totalDuration, JSON.stringify(stepResults), finalErrorMessage, runId]
      );

      sendJson(res, 200, {
        ok: true,
        run: finalRun[0],
        success: finalStatus === 'success',
        stepResults
      });
      return true;
    }

    // ----------------------------------------------------
    // PATCH /api/workspace/recipes/:id: Update recipe
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/recipes/') && req.method === 'PATCH') {
      const recipeId = pathname.replace('/api/workspace/recipes/', '').trim();
      const bodyStr = await readBody(req);
      const {
        name,
        description,
        mode,
        enabled,
        trigger_type,
        trigger_config,
        conditions,
        actions,
        failure_policy
      } = JSON.parse(bodyStr || '{}');

      // Verify ownership
      const existing = await sql.query(
        `SELECT * FROM public.workspace_recipes WHERE id = $1 AND user_id = $2 LIMIT 1;`,
        [recipeId, user.id]
      );
      if (!existing || existing.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Recipe not found or access denied.' });
        return true;
      }

      if (name !== undefined && (!name || typeof name !== 'string' || !name.trim())) {
        sendJson(res, 400, { ok: false, error: 'Recipe name cannot be empty.' });
        return true;
      }

      if (actions !== undefined) {
        if (!Array.isArray(actions) || actions.length === 0) {
          sendJson(res, 400, { ok: false, error: 'Recipe must include at least one action step.' });
          return true;
        }
        if (actions.length > 10) {
          sendJson(res, 400, { ok: false, error: 'Recipes are limited to a maximum of 10 action steps.' });
          return true;
        }
        for (let i = 0; i < actions.length; i++) {
          const act = actions[i];
          const actId = act.action_id || act.id;
          if (!actId || !ALLOWED_ACTION_IDS.has(actId)) {
            sendJson(res, 400, {
              ok: false,
              error: `Invalid action step ${i + 1}: unknown action '${actId}'.`
            });
            return true;
          }
        }
      }

      const updated = await sql.query(
        `UPDATE public.workspace_recipes
         SET name = COALESCE($1, name),
             description = COALESCE($2, description),
             mode = COALESCE($3, mode),
             enabled = COALESCE($4, enabled),
             trigger_type = COALESCE($5, trigger_type),
             trigger_config = CASE WHEN $6::jsonb IS NOT NULL THEN $6::jsonb ELSE trigger_config END,
             conditions = CASE WHEN $7::jsonb IS NOT NULL THEN $7::jsonb ELSE conditions END,
             actions = CASE WHEN $8::jsonb IS NOT NULL THEN $8::jsonb ELSE actions END,
             failure_policy = COALESCE($9, failure_policy),
             updated_at = NOW()
         WHERE id = $10 AND user_id = $11
         RETURNING *;`,
        [
          name !== undefined ? name.trim().slice(0, 100) : null,
          description !== undefined ? description.trim().slice(0, 500) : null,
          mode !== undefined && typeof mode === 'string' ? mode.trim().slice(0, 50) : null,
          enabled !== undefined ? !!enabled : null,
          trigger_type !== undefined ? (trigger_type === 'scheduled' ? 'scheduled' : 'manual') : null,
          trigger_config !== undefined ? JSON.stringify(trigger_config) : null,
          conditions !== undefined ? JSON.stringify(conditions.slice(0, 5)) : null,
          actions !== undefined ? JSON.stringify(actions) : null,
          failure_policy !== undefined ? (failure_policy === 'continue' ? 'continue' : 'stop') : null,
          recipeId,
          user.id
        ]
      );

      sendJson(res, 200, { ok: true, recipe: updated[0] });
      return true;
    }

    // ----------------------------------------------------
    // DELETE /api/workspace/recipes/:id: Delete recipe
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/recipes/') && req.method === 'DELETE') {
      const recipeId = pathname.replace('/api/workspace/recipes/', '').trim();

      const deleted = await sql.query(
        `DELETE FROM public.workspace_recipes
         WHERE id = $1 AND user_id = $2
         RETURNING id;`,
        [recipeId, user.id]
      );

      if (!deleted || deleted.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Recipe not found or access denied.' });
        return true;
      }

      sendJson(res, 200, { ok: true, deletedId: recipeId });
      return true;
    }

    // ========================================================================
    // PHASE 7: BLUEPRINTS, SHARING & WORKSPACE TEMPLATES
    // ========================================================================

    const ALLOWED_WIDGET_TYPES = new Set([
      'recent_pages',
      'pinned_pages',
      'tasks',
      'project_shortcuts',
      'deadlines'
    ]);

    /**
     * Strictly sanitizes and validates blueprint configuration payload.
     * Prevents arbitrary code, executable scripts, or malicious keys.
     */
    function sanitizeBlueprintConfig(rawConfig) {
      if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
        return {
          dashboard_layout: { widgets: [] },
          sidebar_preferences: { sections: [] },
          mode_preferences: {},
          custom_shortcuts: []
        };
      }

      const safeConfig = {};

      // 1. Dashboard layout
      if (rawConfig.dashboard_layout && typeof rawConfig.dashboard_layout === 'object') {
        const rawWidgets = Array.isArray(rawConfig.dashboard_layout.widgets)
          ? rawConfig.dashboard_layout.widgets
          : [];
        const safeWidgets = [];
        for (const w of rawWidgets.slice(0, 20)) {
          if (w && typeof w === 'object' && ALLOWED_WIDGET_TYPES.has(w.type)) {
            safeWidgets.push({
              id: typeof w.id === 'string' ? w.id.slice(0, 50) : `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              type: w.type,
              title: typeof w.title === 'string' ? w.title.slice(0, 100) : 'Widget',
              enabled: !!w.enabled,
              settings: w.settings && typeof w.settings === 'object' && !Array.isArray(w.settings) ? w.settings : {}
            });
          }
        }
        safeConfig.dashboard_layout = { widgets: safeWidgets };
      } else {
        safeConfig.dashboard_layout = { widgets: [] };
      }

      // 2. Sidebar preferences
      if (rawConfig.sidebar_preferences && typeof rawConfig.sidebar_preferences === 'object') {
        const rawSections = Array.isArray(rawConfig.sidebar_preferences.sections)
          ? rawConfig.sidebar_preferences.sections
          : [];
        const safeSections = [];
        for (const s of rawSections.slice(0, 20)) {
          if (s && typeof s === 'object' && typeof s.id === 'string') {
            safeSections.push({
              id: s.id.slice(0, 50),
              label: typeof s.label === 'string' ? s.label.slice(0, 50) : s.id,
              visible: s.visible !== false,
              locked: !!s.locked
            });
          }
        }
        safeConfig.sidebar_preferences = { sections: safeSections };
      } else {
        safeConfig.sidebar_preferences = { sections: [] };
      }

      // 3. Mode preferences
      if (rawConfig.mode_preferences && typeof rawConfig.mode_preferences === 'object' && !Array.isArray(rawConfig.mode_preferences)) {
        safeConfig.mode_preferences = rawConfig.mode_preferences;
      } else {
        safeConfig.mode_preferences = {};
      }

      // 4. Custom shortcuts
      if (Array.isArray(rawConfig.custom_shortcuts)) {
        const safeShortcuts = [];
        for (const sc of rawConfig.custom_shortcuts.slice(0, 20)) {
          if (sc && typeof sc === 'object' && typeof sc.title === 'string' && typeof sc.url === 'string') {
            // Only allow http/https or relative paths
            if (/^(https?:\/\/|\/)/.test(sc.url.trim())) {
              safeShortcuts.push({
                title: sc.title.slice(0, 100),
                url: sc.url.trim().slice(0, 500),
                mode: typeof sc.mode === 'string' ? sc.mode.slice(0, 50) : undefined
              });
            }
          }
        }
        safeConfig.custom_shortcuts = safeShortcuts;
      } else {
        safeConfig.custom_shortcuts = [];
      }

      return safeConfig;
    }

    /**
     * Sanitizes optional content bundle (sample template pages).
     */
    function sanitizeContentBundle(rawBundle) {
      if (!rawBundle || typeof rawBundle !== 'object' || Array.isArray(rawBundle)) {
        return { pages: [] };
      }
      const rawPages = Array.isArray(rawBundle.pages) ? rawBundle.pages : [];
      const safePages = [];
      for (const p of rawPages.slice(0, 5)) {
        if (p && typeof p === 'object' && typeof p.title === 'string') {
          safePages.push({
            title: p.title.slice(0, 150),
            icon: typeof p.icon === 'string' ? p.icon.slice(0, 10) : '📄',
            blocks: Array.isArray(p.blocks)
              ? p.blocks.slice(0, 20).map((b) => ({
                  type: typeof b.type === 'string' ? b.type.slice(0, 30) : 'paragraph',
                  content: typeof b.content === 'string' ? b.content.slice(0, 5000) : '',
                  properties: b.properties && typeof b.properties === 'object' ? b.properties : {}
                }))
              : []
          });
        }
      }
      return { pages: safePages };
    }

    // ----------------------------------------------------
    // GET /api/workspace/blueprints: List user & shared blueprints
    // ----------------------------------------------------
    if (pathname === '/api/workspace/blueprints' && req.method === 'GET') {
      const parsedParams = new URLSearchParams(queryString || '');
      const filterMode = parsedParams.get('mode');

      let query = `
        SELECT b.id, b.workspace_id, b.user_id, b.name, b.description, b.version,
               b.target_mode, b.config, b.include_content, b.content_bundle,
               b.created_at, b.updated_at,
               u.email AS owner_email, u.name AS owner_name,
               CASE
                 WHEN b.user_id = $1 THEN 'owner'
                 ELSE COALESCE(s.permission, 'view')
               END AS user_permission,
               (
                 SELECT COUNT(*)::int
                 FROM public.workspace_blueprint_shares
                 WHERE blueprint_id = b.id
               ) AS share_count
        FROM public.workspace_blueprints b
        JOIN neon_auth."user" u ON b.user_id = u.id
        LEFT JOIN public.workspace_blueprint_shares s
          ON s.blueprint_id = b.id AND (s.shared_with_email = $2 OR s.shared_with_user_id = $1)
        WHERE (b.user_id = $1 OR s.id IS NOT NULL)
      `;
      const params = [user.id, user.email];

      if (filterMode && filterMode !== 'all') {
        query += ` AND b.target_mode = $3`;
        params.push(filterMode);
      }

      query += ` ORDER BY b.updated_at DESC;`;

      const rows = await sql.query(query, params);
      sendJson(res, 200, { ok: true, blueprints: rows || [] });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/blueprints: Create new blueprint
    // ----------------------------------------------------
    if (pathname === '/api/workspace/blueprints' && req.method === 'POST') {
      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!wsRows || wsRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'User workspace not found' });
        return true;
      }
      const workspaceId = wsRows[0].id;

      const bodyStr = await readBody(req);
      const {
        name,
        description = '',
        target_mode = 'Personal',
        config = {},
        include_content = false,
        content_bundle = {}
      } = JSON.parse(bodyStr || '{}');

      if (!name || typeof name !== 'string' || !name.trim()) {
        sendJson(res, 400, { ok: false, error: 'Blueprint name is required.' });
        return true;
      }

      const safeName = name.trim().slice(0, 100);
      const safeDesc = typeof description === 'string' ? description.trim().slice(0, 500) : '';
      const safeMode = typeof target_mode === 'string' && target_mode.trim() ? target_mode.trim().slice(0, 50) : 'Personal';
      const safeConfig = sanitizeBlueprintConfig(config);
      const safeIncludeContent = !!include_content;
      const safeContentBundle = safeIncludeContent ? sanitizeContentBundle(content_bundle) : { pages: [] };

      const inserted = await sql.query(
        `INSERT INTO public.workspace_blueprints
         (workspace_id, user_id, name, description, version, target_mode, config, include_content, content_bundle)
         VALUES ($1, $2, $3, $4, 1, $5, $6::jsonb, $7, $8::jsonb)
         RETURNING *, 'owner' AS user_permission;`,
        [
          workspaceId,
          user.id,
          safeName,
          safeDesc,
          safeMode,
          JSON.stringify(safeConfig),
          safeIncludeContent,
          JSON.stringify(safeContentBundle)
        ]
      );

      sendJson(res, 201, { ok: true, blueprint: inserted[0] });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/blueprints/import: Import portable JSON blueprint
    // ----------------------------------------------------
    if (pathname === '/api/workspace/blueprints/import' && req.method === 'POST') {
      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!wsRows || wsRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'User workspace not found' });
        return true;
      }
      const workspaceId = wsRows[0].id;

      const bodyStr = await readBody(req);
      if (!bodyStr || bodyStr.length > 500000) {
        sendJson(res, 400, { ok: false, error: 'Blueprint import payload exceeds size limit (500KB max).' });
        return true;
      }

      let parsedImport;
      try {
        parsedImport = JSON.parse(bodyStr);
      } catch {
        sendJson(res, 400, { ok: false, error: 'Malformed JSON payload in blueprint import file.' });
        return true;
      }

      if (parsedImport.format !== 'orbyt-blueprint') {
        sendJson(res, 400, { ok: false, error: 'Invalid blueprint format. Expected format "orbyt-blueprint".' });
        return true;
      }

      const bpData = parsedImport.blueprint || parsedImport;
      if (!bpData.name || typeof bpData.name !== 'string') {
        sendJson(res, 400, { ok: false, error: 'Blueprint must include a valid name.' });
        return true;
      }

      const safeName = `Imported: ${bpData.name.trim()}`.slice(0, 100);
      const safeDesc = typeof bpData.description === 'string' ? bpData.description.trim().slice(0, 500) : '';
      const safeMode = typeof bpData.target_mode === 'string' ? bpData.target_mode.trim().slice(0, 50) : 'Personal';
      const safeConfig = sanitizeBlueprintConfig(bpData.config);
      const safeIncludeContent = !!bpData.include_content;
      const safeContentBundle = safeIncludeContent ? sanitizeContentBundle(bpData.content_bundle) : { pages: [] };

      // Strictly discard any imported user_id, workspace_id, or share permissions
      const imported = await sql.query(
        `INSERT INTO public.workspace_blueprints
         (workspace_id, user_id, name, description, version, target_mode, config, include_content, content_bundle)
         VALUES ($1, $2, $3, $4, 1, $5, $6::jsonb, $7, $8::jsonb)
         RETURNING *, 'owner' AS user_permission;`,
        [
          workspaceId,
          user.id,
          safeName,
          safeDesc,
          safeMode,
          JSON.stringify(safeConfig),
          safeIncludeContent,
          JSON.stringify(safeContentBundle)
        ]
      );

      sendJson(res, 201, { ok: true, blueprint: imported[0], message: 'Blueprint imported successfully' });
      return true;
    }

    // ----------------------------------------------------
    // GET /api/workspace/blueprints/:id: Get single blueprint & shares
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/blueprints/') && !pathname.includes('/shares') && !pathname.endsWith('/apply') && !pathname.endsWith('/duplicate') && req.method === 'GET') {
      const blueprintId = pathname.replace('/api/workspace/blueprints/', '').trim();

      const rows = await sql.query(
        `SELECT b.*, u.email AS owner_email, u.name AS owner_name,
                CASE
                  WHEN b.user_id = $1 THEN 'owner'
                  ELSE COALESCE(s.permission, 'view')
                END AS user_permission
         FROM public.workspace_blueprints b
         JOIN neon_auth."user" u ON b.user_id = u.id
         LEFT JOIN public.workspace_blueprint_shares s
           ON s.blueprint_id = b.id AND (s.shared_with_email = $2 OR s.shared_with_user_id = $1)
         WHERE b.id = $3 AND (b.user_id = $1 OR s.id IS NOT NULL)
         LIMIT 1;`,
        [user.id, user.email, blueprintId]
      );

      if (!rows || rows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Blueprint not found or access denied.' });
        return true;
      }

      const blueprint = rows[0];
      let shares = [];
      if (blueprint.user_permission === 'owner') {
        shares = await sql.query(
          `SELECT id, blueprint_id, shared_with_email, permission, created_at
           FROM public.workspace_blueprint_shares
           WHERE blueprint_id = $1
           ORDER BY created_at DESC;`,
          [blueprintId]
        );
      }

      sendJson(res, 200, { ok: true, blueprint, shares });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/blueprints/:id/duplicate: Duplicate blueprint
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/blueprints/') && pathname.endsWith('/duplicate') && req.method === 'POST') {
      const blueprintId = pathname.replace('/api/workspace/blueprints/', '').replace('/duplicate', '').trim();

      const existingRows = await sql.query(
        `SELECT b.* FROM public.workspace_blueprints b
         LEFT JOIN public.workspace_blueprint_shares s
           ON s.blueprint_id = b.id AND (s.shared_with_email = $2 OR s.shared_with_user_id = $1)
         WHERE b.id = $3 AND (b.user_id = $1 OR s.id IS NOT NULL)
         LIMIT 1;`,
        [user.id, user.email, blueprintId]
      );

      if (!existingRows || existingRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Blueprint not found or access denied.' });
        return true;
      }
      const orig = existingRows[0];

      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      const workspaceId = wsRows[0]?.id || orig.workspace_id;

      const dupName = `Copy of ${orig.name}`.slice(0, 100);

      const duplicated = await sql.query(
        `INSERT INTO public.workspace_blueprints
         (workspace_id, user_id, name, description, version, target_mode, config, include_content, content_bundle)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb)
         RETURNING *, 'owner' AS user_permission;`,
        [
          workspaceId,
          user.id,
          dupName,
          orig.description,
          orig.version,
          orig.target_mode,
          JSON.stringify(orig.config || {}),
          orig.include_content,
          JSON.stringify(orig.content_bundle || {})
        ]
      );

      sendJson(res, 201, { ok: true, blueprint: duplicated[0] });
      return true;
    }

    // ----------------------------------------------------
    // PATCH /api/workspace/blueprints/:id: Update blueprint
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/blueprints/') && !pathname.includes('/shares') && !pathname.endsWith('/apply') && req.method === 'PATCH') {
      const blueprintId = pathname.replace('/api/workspace/blueprints/', '').trim();

      // Check edit authorization
      const authCheck = await sql.query(
        `SELECT b.id, b.user_id,
                CASE WHEN b.user_id = $1 THEN 'owner' ELSE s.permission END AS perm
         FROM public.workspace_blueprints b
         LEFT JOIN public.workspace_blueprint_shares s
           ON s.blueprint_id = b.id AND (s.shared_with_email = $2 OR s.shared_with_user_id = $1)
         WHERE b.id = $3 AND (b.user_id = $1 OR (s.id IS NOT NULL AND s.permission = 'edit'))
         LIMIT 1;`,
        [user.id, user.email, blueprintId]
      );

      if (!authCheck || authCheck.length === 0) {
        sendJson(res, 403, { ok: false, error: 'You do not have permission to edit this blueprint.' });
        return true;
      }

      const bodyStr = await readBody(req);
      const {
        name,
        description,
        target_mode,
        config,
        include_content,
        content_bundle
      } = JSON.parse(bodyStr || '{}');

      if (name !== undefined && (!name || typeof name !== 'string' || !name.trim())) {
        sendJson(res, 400, { ok: false, error: 'Blueprint name cannot be empty.' });
        return true;
      }

      const safeConfig = config !== undefined ? sanitizeBlueprintConfig(config) : null;
      const safeContent = content_bundle !== undefined ? sanitizeContentBundle(content_bundle) : null;

      const updated = await sql.query(
        `UPDATE public.workspace_blueprints
         SET name = COALESCE($1, name),
             description = COALESCE($2, description),
             target_mode = COALESCE($3, target_mode),
             config = CASE WHEN $4::jsonb IS NOT NULL THEN $4::jsonb ELSE config END,
             include_content = COALESCE($5, include_content),
             content_bundle = CASE WHEN $6::jsonb IS NOT NULL THEN $6::jsonb ELSE content_bundle END,
             updated_at = NOW()
         WHERE id = $7
         RETURNING *;`,
        [
          name !== undefined ? name.trim().slice(0, 100) : null,
          description !== undefined ? description.trim().slice(0, 500) : null,
          target_mode !== undefined ? target_mode.trim().slice(0, 50) : null,
          safeConfig ? JSON.stringify(safeConfig) : null,
          include_content !== undefined ? !!include_content : null,
          safeContent ? JSON.stringify(safeContent) : null,
          blueprintId
        ]
      );

      sendJson(res, 200, { ok: true, blueprint: updated[0] });
      return true;
    }

    // ----------------------------------------------------
    // DELETE /api/workspace/blueprints/:id: Delete blueprint (Owner only)
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/blueprints/') && !pathname.includes('/shares') && req.method === 'DELETE') {
      const blueprintId = pathname.replace('/api/workspace/blueprints/', '').trim();

      // Only owner can delete
      const deleted = await sql.query(
        `DELETE FROM public.workspace_blueprints
         WHERE id = $1 AND user_id = $2
         RETURNING id;`,
        [blueprintId, user.id]
      );

      if (!deleted || deleted.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Blueprint not found or unauthorized to delete (owner required).' });
        return true;
      }

      sendJson(res, 200, { ok: true, deletedId: blueprintId });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/blueprints/:id/shares: Add / update share
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/blueprints/') && pathname.endsWith('/shares') && req.method === 'POST') {
      const blueprintId = pathname.replace('/api/workspace/blueprints/', '').replace('/shares', '').trim();

      // Verify owner
      const bpCheck = await sql.query(
        `SELECT id, name FROM public.workspace_blueprints WHERE id = $1 AND user_id = $2;`,
        [blueprintId, user.id]
      );
      if (!bpCheck || bpCheck.length === 0) {
        sendJson(res, 403, { ok: false, error: 'Only the blueprint owner can manage sharing permissions.' });
        return true;
      }

      const bodyStr = await readBody(req);
      const { email, permission = 'view' } = JSON.parse(bodyStr || '{}');

      if (!email || typeof email !== 'string' || !email.includes('@')) {
        sendJson(res, 400, { ok: false, error: 'A valid email address is required.' });
        return true;
      }
      const trimmedEmail = email.trim().toLowerCase();

      if (trimmedEmail === user.email.toLowerCase()) {
        sendJson(res, 400, { ok: false, error: 'You are already the owner of this blueprint.' });
        return true;
      }

      const safePerm = permission === 'edit' ? 'edit' : 'view';

      // Check if target email corresponds to registered neon_auth user
      const targetUserRows = await sql.query(
        `SELECT id FROM neon_auth."user" WHERE LOWER(email) = $1 LIMIT 1;`,
        [trimmedEmail]
      );
      const targetUserId = targetUserRows && targetUserRows.length > 0 ? targetUserRows[0].id : null;

      const shareResult = await sql.query(
        `INSERT INTO public.workspace_blueprint_shares
         (blueprint_id, shared_by_user_id, shared_with_email, shared_with_user_id, permission)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (blueprint_id, shared_with_email)
         DO UPDATE SET permission = EXCLUDED.permission,
                       shared_with_user_id = EXCLUDED.shared_with_user_id
         RETURNING *;`,
        [blueprintId, user.id, trimmedEmail, targetUserId, safePerm]
      );

      sendJson(res, 200, { ok: true, share: shareResult[0] });
      return true;
    }

    // ----------------------------------------------------
    // DELETE /api/workspace/blueprints/:id/shares/:shareId: Revoke share
    // ----------------------------------------------------
    if (pathname.includes('/api/workspace/blueprints/') && pathname.includes('/shares/') && req.method === 'DELETE') {
      const parts = pathname.split('/shares/');
      const blueprintId = parts[0].replace('/api/workspace/blueprints/', '').trim();
      const shareId = parts[1].trim();

      // Verify owner
      const bpCheck = await sql.query(
        `SELECT id FROM public.workspace_blueprints WHERE id = $1 AND user_id = $2;`,
        [blueprintId, user.id]
      );
      if (!bpCheck || bpCheck.length === 0) {
        sendJson(res, 403, { ok: false, error: 'Only the blueprint owner can revoke sharing permissions.' });
        return true;
      }

      await sql.query(
        `DELETE FROM public.workspace_blueprint_shares
         WHERE id = $1 AND blueprint_id = $2;`,
        [shareId, blueprintId]
      );

      sendJson(res, 200, { ok: true, deletedShareId: shareId });
      return true;
    }

    // ----------------------------------------------------
    // POST /api/workspace/blueprints/:id/apply: Apply blueprint to interface
    // ----------------------------------------------------
    if (pathname.startsWith('/api/workspace/blueprints/') && pathname.endsWith('/apply') && req.method === 'POST') {
      const blueprintId = pathname.replace('/api/workspace/blueprints/', '').replace('/apply', '').trim();

      // Verify view/use permission
      const bpRows = await sql.query(
        `SELECT b.* FROM public.workspace_blueprints b
         LEFT JOIN public.workspace_blueprint_shares s
           ON s.blueprint_id = b.id AND (s.shared_with_email = $2 OR s.shared_with_user_id = $1)
         WHERE b.id = $3 AND (b.user_id = $1 OR s.id IS NOT NULL)
         LIMIT 1;`,
        [user.id, user.email, blueprintId]
      );

      if (!bpRows || bpRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Blueprint not found or access denied.' });
        return true;
      }
      const blueprint = bpRows[0];

      const bodyStr = await readBody(req);
      const {
        apply_mode = true,
        apply_dashboard = true,
        apply_sidebar = true,
        apply_mode_prefs = true,
        apply_content = false
      } = JSON.parse(bodyStr || '{}');

      // Fetch user workspace
      const wsRows = await sql.query(`SELECT id FROM public.workspaces WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!wsRows || wsRows.length === 0) {
        sendJson(res, 404, { ok: false, error: 'Workspace not found.' });
        return true;
      }
      const workspaceId = wsRows[0].id;

      // Ensure user interface settings record exists
      let ifRows = await sql.query(
        `SELECT * FROM public.workspace_interface_settings WHERE user_id = $1 LIMIT 1;`,
        [user.id]
      );
      if (!ifRows || ifRows.length === 0) {
        ifRows = await sql.query(
          `INSERT INTO public.workspace_interface_settings
           (workspace_id, user_id, active_mode, dashboard_layout, sidebar_preferences, mode_preferences)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb)
           RETURNING *;`,
          [
            workspaceId,
            user.id,
            blueprint.target_mode || 'Personal',
            JSON.stringify(blueprint.config?.dashboard_layout || { widgets: [] }),
            JSON.stringify(blueprint.config?.sidebar_preferences || { sections: [] }),
            JSON.stringify(blueprint.config?.mode_preferences || {})
          ]
        );
      }
      const currentIf = ifRows[0];

      const newActiveMode = apply_mode && blueprint.target_mode ? blueprint.target_mode : currentIf.active_mode;
      const newDashboard = apply_dashboard && blueprint.config?.dashboard_layout
        ? blueprint.config.dashboard_layout
        : currentIf.dashboard_layout;
      const newSidebar = apply_sidebar && blueprint.config?.sidebar_preferences
        ? blueprint.config.sidebar_preferences
        : currentIf.sidebar_preferences;

      let newModePrefs = currentIf.mode_preferences || {};
      if (apply_mode_prefs && blueprint.config?.mode_preferences) {
        newModePrefs = {
          ...newModePrefs,
          ...blueprint.config.mode_preferences
        };
      }

      const updatedIf = await sql.query(
        `UPDATE public.workspace_interface_settings
         SET active_mode = $1,
             dashboard_layout = $2::jsonb,
             sidebar_preferences = $3::jsonb,
             mode_preferences = $4::jsonb,
             updated_at = NOW()
         WHERE user_id = $5
         RETURNING *;`,
        [
          newActiveMode,
          JSON.stringify(newDashboard),
          JSON.stringify(newSidebar),
          JSON.stringify(newModePrefs),
          user.id
        ]
      );

      // If apply_content is explicitly requested and blueprint has content_bundle
      let createdPagesCount = 0;
      if (apply_content && blueprint.include_content && blueprint.content_bundle?.pages) {
        const pagesToCreate = Array.isArray(blueprint.content_bundle.pages) ? blueprint.content_bundle.pages : [];
        for (const p of pagesToCreate) {
          const pInsert = await sql.query(
            `INSERT INTO public.workspace_pages (workspace_id, user_id, title, content, icon, mode)
             VALUES ($1, $2, $3, '', $4, $5)
             RETURNING id;`,
            [
              workspaceId,
              user.id,
              `${p.title} (from ${blueprint.name})`.slice(0, 200),
              p.icon || '📄',
              blueprint.target_mode || 'Personal'
            ]
          );
          const pageId = pInsert[0].id;
          createdPagesCount++;

          if (Array.isArray(p.blocks)) {
            for (let bIdx = 0; bIdx < p.blocks.length; bIdx++) {
              const b = p.blocks[bIdx];
              await sql.query(
                `INSERT INTO public.workspace_page_blocks (page_id, user_id, type, content, properties, position)
                 VALUES ($1, $2, $3, $4, $5::jsonb, $6);`,
                [
                  pageId,
                  user.id,
                  b.type || 'paragraph',
                  b.content || '',
                  JSON.stringify(b.properties || {}),
                  bIdx
                ]
              );
            }
          }
        }
      }

      sendJson(res, 200, {
        ok: true,
        message: `Blueprint "${blueprint.name}" applied successfully!`,
        interfaceSettings: updatedIf[0],
        appliedMode: newActiveMode,
        createdPagesCount
      });
      return true;
    }

    // ========================================================================
    // PHASE 8: NATURAL LANGUAGE & VOICE COMMAND INTERPRETER
    // ========================================================================

    /**
     * Parses a relative or absolute date expression into a YYYY-MM-DD string.
     */
    function parseNaturalDateExpression(rawText) {
      if (!rawText) return null;
      const lower = rawText.toLowerCase().trim();

      const now = new Date();

      if (lower === 'today') {
        return now.toISOString().split('T')[0];
      }
      if (lower === 'tomorrow') {
        const d = new Date(now.getTime() + 86400000);
        return d.toISOString().split('T')[0];
      }
      if (lower === 'next week') {
        const d = new Date(now.getTime() + 7 * 86400000);
        return d.toISOString().split('T')[0];
      }

      // "in X days"
      const inDaysMatch = lower.match(/in\s+(\d+)\s+days?/i);
      if (inDaysMatch) {
        const days = parseInt(inDaysMatch[1], 10);
        if (!isNaN(days) && days > 0 && days < 3650) {
          const d = new Date(now.getTime() + days * 86400000);
          return d.toISOString().split('T')[0];
        }
      }

      // Weekdays: "monday", "tuesday", etc.
      const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      for (let dayIdx = 0; dayIdx < weekdays.length; dayIdx++) {
        const dayName = weekdays[dayIdx];
        if (lower.includes(dayName)) {
          const currentDay = now.getDay();
          let diff = dayIdx - currentDay;
          if (diff <= 0) {
            diff += 7; // next occurrence
          }
          if (lower.includes('next ' + dayName)) {
            diff += 7;
          }
          const targetDate = new Date(now.getTime() + diff * 86400000);
          return targetDate.toISOString().split('T')[0];
        }
      }

      // Standard ISO date (YYYY-MM-DD)
      const isoMatch = lower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
      if (isoMatch) {
        return isoMatch[0];
      }

      return null;
    }

    /**
     * Maps user natural language requests into structured, validated intents.
     */
    function interpretNaturalLanguageCommand(text, context) {
      const clean = (text || '').trim();
      const lower = clean.toLowerCase();
      const activeMode = context.activeMode || 'Personal';

      if (!clean) {
        return {
          ok: false,
          intent: 'unsupported',
          error: 'Please enter or speak a command (e.g. "Create a page called Sprint Planning" or "Switch to Study mode").'
        };
      }

      // Check for supported modes in text
      let explicitMode = null;
      if (/\bwork\b/i.test(clean) && !/\bworkflow\b/i.test(clean)) explicitMode = 'Work';
      else if (/\bpersonal\b/i.test(clean)) explicitMode = 'Personal';
      else if (/\bstudy\b/i.test(clean)) explicitMode = 'Study';
      else if (/\bprojects?\b/i.test(clean)) explicitMode = 'Projects';

      // 1. SWITCH MODE
      if (/^(switch\s+to|change\s+mode\s+to|go\s+to\s+mode|activate\s+mode|switch\s+mode|mode)\b/i.test(clean) ||
          /^(work|personal|study|projects)\s+mode$/i.test(clean)) {
        if (!explicitMode) {
          return {
            ok: true,
            intent: 'switch_mode',
            actionId: 'mode:switch',
            clarificationNeeded: true,
            clarificationPrompt: 'Which mode would you like to switch to? (Work, Personal, Study, or Projects)',
            interpretedText: 'Switch Mode (mode unspecified)',
            parameters: {},
            requiresConfirmation: false,
            destructive: false
          };
        }
        return {
          ok: true,
          intent: 'switch_mode',
          actionId: `mode:switch-${explicitMode.toLowerCase()}`,
          clarificationNeeded: false,
          interpretedText: `Switch workspace mode to ${explicitMode}`,
          parameters: { mode: explicitMode },
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 2. CREATE PAGE
      if (/^(create|make|new|add)\s+(a\s+)?(page|note|document|doc)\b/i.test(clean) ||
          /^(page|note|document)\s+(called|named|titled)\b/i.test(clean)) {
        // Extract title
        let title = '';
        const titleMatch = clean.match(/(?:called|named|titled|for|about|with\s+title)\s+["']?([^"'.\n]+)["']?/i) ||
                           clean.match(/(?:create|make|new|add)\s+(?:a\s+)?(?:page|note|document|doc)\s+["']?([^"'.\n]+)["']?/i);
        if (titleMatch && titleMatch[1]) {
          title = titleMatch[1].trim();
          // Strip out mode mention if it was appended like "in study mode"
          title = title.replace(/\s+in\s+(work|personal|study|projects)\s+mode/i, '').trim();
        }

        if (!title || title.length < 1) {
          return {
            ok: true,
            intent: 'create_page',
            actionId: 'page:create',
            clarificationNeeded: true,
            clarificationPrompt: 'What title would you like for this new page?',
            interpretedText: `Create page in ${explicitMode || activeMode} mode (missing title)`,
            parameters: { mode: explicitMode || activeMode },
            requiresConfirmation: false,
            destructive: false
          };
        }

        const targetMode = explicitMode || activeMode;
        return {
          ok: true,
          intent: 'create_page',
          actionId: 'page:create',
          clarificationNeeded: false,
          interpretedText: `Create page "${title}" in ${targetMode} mode`,
          parameters: { title, mode: targetMode },
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 3. SEARCH CONTENT
      if (/^(search|find|look\s*up|query|show\s+me)\s+(?:my\s+|the\s+)?(?:project\s+)?(?:notes|pages|items|content|tasks)?\s*(?:about|for|on)?\b/i.test(clean) ||
          clean.startsWith('find ') || clean.startsWith('search ')) {
        let searchQuery = clean
          .replace(/^(search|find|look\s*up|query|show\s+me)\s+(?:my\s+|the\s+)?(?:project\s+)?(?:notes|pages|items|content|tasks)?\s*(?:about|for|on)?\s*/i, '')
          .replace(/["']/g, '')
          .trim();

        if (!searchQuery) {
          return {
            ok: true,
            intent: 'search_content',
            actionId: 'nav:search-pages',
            clarificationNeeded: true,
            clarificationPrompt: 'What keywords or topics would you like to search for?',
            interpretedText: 'Search workspace (query missing)',
            parameters: {},
            requiresConfirmation: false,
            destructive: false
          };
        }

        return {
          ok: true,
          intent: 'search_content',
          actionId: 'nav:search-pages',
          clarificationNeeded: false,
          interpretedText: `Search workspace for "${searchQuery}"`,
          parameters: { query: searchQuery },
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 4. CREATE DEADLINE / TARGET MILESTONE
      if (/^(create|add|new|set)\s+(?:a\s+)?(?:deadline|milestone|target|due\s+date)\b/i.test(clean) ||
          /^(deadline|milestone)\s+(?:for|due)\b/i.test(clean)) {
        // Extract title
        let deadlineTitle = '';
        let extractedDateStr = '';

        // Patterns like "create a deadline for Friday called Launch" or "create a deadline called Launch due on Friday"
        const forMatch = clean.match(/(?:called|named|titled)\s+["']?([^"'.\n,]+)["']?/i);
        if (forMatch && forMatch[1]) {
          deadlineTitle = forMatch[1].trim();
        }

        // Try extracting date
        const dateExprMatch = clean.match(/(?:for|due|on|by)\s+(tomorrow|today|next\s+week|next\s+[a-z]+|[a-z]+day|\d{4}-\d{2}-\d{2}|in\s+\d+\s+days?)/i);
        if (dateExprMatch && dateExprMatch[1]) {
          extractedDateStr = parseNaturalDateExpression(dateExprMatch[1]);
        }

        // If title still empty, check between "deadline for" and date
        if (!deadlineTitle) {
          const directTitleMatch = clean.match(/(?:create|add|new|set)\s+(?:a\s+)?(?:deadline|milestone)\s+(?:for\s+)?([^,.]+)/i);
          if (directTitleMatch && directTitleMatch[1]) {
            const candidate = directTitleMatch[1].trim();
            // If it's just a date expression, title is generic or needs clarification
            const candDate = parseNaturalDateExpression(candidate);
            if (candDate) {
              extractedDateStr = candDate;
              deadlineTitle = `Milestone (${candidate})`;
            } else {
              // Strip "due Friday", etc.
              const cleanCand = candidate.replace(/(?:due|on|by)\s+.*$/i, '').trim();
              if (cleanCand) {
                deadlineTitle = cleanCand;
              }
            }
          }
        }

        if (!extractedDateStr) {
          // Default to 7 days from now if not specified
          const defaultDate = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
          extractedDateStr = defaultDate;
        }

        if (!deadlineTitle) {
          return {
            ok: true,
            intent: 'create_deadline',
            actionId: 'task:create-deadline',
            clarificationNeeded: true,
            clarificationPrompt: 'What should this target milestone or deadline be called?',
            interpretedText: `Create deadline for ${extractedDateStr} (missing title)`,
            parameters: { due_date: extractedDateStr, mode: explicitMode || activeMode },
            requiresConfirmation: false,
            destructive: false
          };
        }

        const targetMode = explicitMode || activeMode;
        return {
          ok: true,
          intent: 'create_deadline',
          actionId: 'task:create-deadline',
          clarificationNeeded: false,
          interpretedText: `Create deadline "${deadlineTitle}" due on ${extractedDateStr} in ${targetMode} mode`,
          parameters: { title: deadlineTitle, due_date: extractedDateStr, mode: targetMode },
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 5. BLUEPRINTS: SHOW / OPEN / LIST
      if (/^(show|open|view|list|display)\s+(?:my\s+|the\s+)?(?:available\s+)?blueprints?\b/i.test(clean) ||
          /^(blueprints|browse\s+blueprints)\b/i.test(clean)) {
        return {
          ok: true,
          intent: 'open_blueprints',
          actionId: 'blueprint:open-view',
          clarificationNeeded: false,
          interpretedText: 'Open Blueprints gallery',
          parameters: {},
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 6. BLUEPRINTS: APPLY BLUEPRINT
      if (/^(apply|use|load)\s+(?:blueprint|workspace\s+blueprint)\b/i.test(clean)) {
        const bpNameMatch = clean.match(/(?:apply|use|load)\s+(?:blueprint|workspace\s+blueprint)\s+["']?([^"'.\n]+)["']?/i);
        const requestedBpName = bpNameMatch && bpNameMatch[1] ? bpNameMatch[1].trim() : '';

        if (!requestedBpName) {
          return {
            ok: true,
            intent: 'apply_blueprint',
            actionId: 'blueprint:open-view',
            clarificationNeeded: true,
            clarificationPrompt: 'Which blueprint would you like to apply? (e.g. "Executive Work Dashboard", "Research & Knowledge Lab")',
            interpretedText: 'Apply Blueprint (blueprint unspecified)',
            parameters: {},
            requiresConfirmation: true,
            destructive: false
          };
        }

        // Fuzzy match against user's blueprints
        const availableBps = context.blueprints || [];
        const matchedBp = availableBps.find((b) =>
          b.name.toLowerCase().includes(requestedBpName.toLowerCase()) ||
          requestedBpName.toLowerCase().includes(b.name.toLowerCase())
        );

        if (matchedBp) {
          return {
            ok: true,
            intent: 'apply_blueprint',
            actionId: `blueprint:apply-${matchedBp.id}`,
            blueprintId: matchedBp.id,
            clarificationNeeded: false,
            interpretedText: `Apply blueprint "${matchedBp.name}" to workspace layout`,
            parameters: { blueprint_id: matchedBp.id, blueprint_name: matchedBp.name },
            requiresConfirmation: true, // Consequential: replaces user interface layout!
            destructive: false
          };
        }

        return {
          ok: false,
          intent: 'apply_blueprint',
          error: `Could not find a blueprint named "${requestedBpName}". Open Blueprints (Alt+B) to see available templates.`
        };
      }

      // 7. RUN AUTOMATION RECIPE
      if (/^(run|execute|trigger|start)\s+(?:my\s+|the\s+)?(?:recipe|automation|workflow)\b/i.test(clean) ||
          /^(run|execute)\s+["']?([^"'.\n]+)["']?\s+recipe\b/i.test(clean)) {
        let recipeName = '';
        const recMatch = clean.match(/(?:run|execute|trigger|start)\s+(?:my\s+|the\s+)?(?:recipe|automation|workflow)\s+["']?([^"'.\n]+)["']?/i) ||
                         clean.match(/(?:run|execute)\s+["']?([^"'.\n]+)["']?\s+recipe/i);
        if (recMatch && recMatch[1]) {
          recipeName = recMatch[1].trim();
        }

        if (!recipeName) {
          return {
            ok: true,
            intent: 'run_recipe',
            actionId: 'automation:open-view',
            clarificationNeeded: true,
            clarificationPrompt: 'Which automation recipe would you like to run?',
            interpretedText: 'Run automation recipe (recipe unspecified)',
            parameters: {},
            requiresConfirmation: false,
            destructive: false
          };
        }

        // Match against user's recipes
        const availableRecipes = context.recipes || [];
        const matchedRecipe = availableRecipes.find((r) =>
          r.name.toLowerCase().includes(recipeName.toLowerCase()) ||
          recipeName.toLowerCase().includes(r.name.toLowerCase())
        );

        if (matchedRecipe) {
          return {
            ok: true,
            intent: 'run_recipe',
            actionId: `automation:recipe-${matchedRecipe.id}`,
            recipeId: matchedRecipe.id,
            clarificationNeeded: false,
            interpretedText: `Execute automation recipe "${matchedRecipe.name}" (${matchedRecipe.mode} mode)`,
            parameters: { recipe_id: matchedRecipe.id, recipe_name: matchedRecipe.name },
            requiresConfirmation: true, // Consequential: executes configured recipe actions
            destructive: false
          };
        }

        return {
          ok: false,
          intent: 'run_recipe',
          error: `Could not find an automation recipe named "${recipeName}". Open Automations (Alt+A) to verify your recipes.`
        };
      }

      // 8. ADD CHECKLIST / TASK ITEM
      if (/^(add|create|new)\s+(?:task|todo|checklist\s+item)\b/i.test(clean)) {
        let taskText = clean.replace(/^(add|create|new)\s+(?:task|todo|checklist\s+item)\s*(?:called|named|to|for)?\s*/i, '').trim();
        if (!taskText) {
          return {
            ok: true,
            intent: 'add_task',
            actionId: 'task:add-checklist-item',
            clarificationNeeded: true,
            clarificationPrompt: 'What task or checklist item would you like to add?',
            interpretedText: 'Add checklist task (text unspecified)',
            parameters: {},
            requiresConfirmation: false,
            destructive: false
          };
        }
        return {
          ok: true,
          intent: 'add_task',
          actionId: 'task:add-checklist-item',
          clarificationNeeded: false,
          interpretedText: `Add checklist item: "${taskText}"`,
          parameters: { content: taskText },
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 9. NAVIGATION
      if (/^(go\s+to|open|view|show)\s+(?:the\s+)?(dashboard|home)\b/i.test(clean)) {
        return {
          ok: true,
          intent: 'navigate_dashboard',
          actionId: 'nav:go-dashboard',
          clarificationNeeded: false,
          interpretedText: 'Navigate to Home Dashboard',
          parameters: {},
          requiresConfirmation: false,
          destructive: false
        };
      }
      if (/^(go\s+to|open|view|show)\s+(?:the\s+)?(automations|recipes)\b/i.test(clean)) {
        return {
          ok: true,
          intent: 'navigate_automations',
          actionId: 'automation:open-view',
          clarificationNeeded: false,
          interpretedText: 'Navigate to Automations Manager',
          parameters: {},
          requiresConfirmation: false,
          destructive: false
        };
      }
      if (/^(go\s+to|open|view|show)\s+(?:the\s+)?(settings|account)\b/i.test(clean)) {
        return {
          ok: true,
          intent: 'navigate_settings',
          actionId: 'nav:open-settings',
          clarificationNeeded: false,
          interpretedText: 'Navigate to Settings',
          parameters: {},
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 10. DESTRUCTIVE ACTIONS: DELETE PAGE
      if (/^(delete|remove|erase)\s+(?:page|document|note)\b/i.test(clean)) {
        const pageTitleMatch = clean.match(/(?:delete|remove|erase)\s+(?:page|document|note)\s+["']?([^"'.\n]+)["']?/i);
        const targetTitle = pageTitleMatch && pageTitleMatch[1] ? pageTitleMatch[1].trim() : '';

        if (!targetTitle) {
          return {
            ok: true,
            intent: 'delete_page',
            actionId: 'page:delete',
            clarificationNeeded: true,
            clarificationPrompt: 'Which page would you like to delete?',
            interpretedText: 'Delete page (unspecified)',
            parameters: {},
            requiresConfirmation: true,
            destructive: true
          };
        }

        const pages = context.pages || [];
        const matchedPage = pages.find((p) =>
          p.title.toLowerCase() === targetTitle.toLowerCase() ||
          p.title.toLowerCase().includes(targetTitle.toLowerCase())
        );

        if (matchedPage) {
          return {
            ok: true,
            intent: 'delete_page',
            actionId: `page:delete-${matchedPage.id}`,
            pageId: matchedPage.id,
            clarificationNeeded: false,
            interpretedText: `Permanently delete page "${matchedPage.title}" and its sub-pages`,
            parameters: { page_id: matchedPage.id, page_title: matchedPage.title },
            requiresConfirmation: true,
            destructive: true // Strict safety confirmation required!
          };
        }

        return {
          ok: false,
          intent: 'delete_page',
          error: `Could not find a page matching "${targetTitle}". No pages were deleted.`
        };
      }

      // 11. DESTRUCTIVE ACTIONS: DELETE DEADLINE
      if (/^(delete|remove|erase)\s+(?:deadline|milestone)\b/i.test(clean)) {
        const dlMatch = clean.match(/(?:delete|remove|erase)\s+(?:deadline|milestone)\s+["']?([^"'.\n]+)["']?/i);
        const targetDl = dlMatch && dlMatch[1] ? dlMatch[1].trim() : '';

        if (!targetDl) {
          return {
            ok: true,
            intent: 'delete_deadline',
            clarificationNeeded: true,
            clarificationPrompt: 'Which deadline or milestone would you like to delete?',
            interpretedText: 'Delete deadline (unspecified)',
            parameters: {},
            requiresConfirmation: true,
            destructive: true
          };
        }

        const deadlines = context.deadlines || [];
        const matchedDl = deadlines.find((d) =>
          d.title.toLowerCase().includes(targetDl.toLowerCase())
        );

        if (matchedDl) {
          return {
            ok: true,
            intent: 'delete_deadline',
            deadlineId: matchedDl.id,
            clarificationNeeded: false,
            interpretedText: `Delete milestone "${matchedDl.title}" (due ${matchedDl.due_date})`,
            parameters: { deadline_id: matchedDl.id, deadline_title: matchedDl.title },
            requiresConfirmation: true,
            destructive: true
          };
        }

        return {
          ok: false,
          intent: 'delete_deadline',
          error: `Could not find a milestone matching "${targetDl}".`
        };
      }

      // 12. ADVANCED CAPABILITIES: WORKSPACE ANALYTICS
      if (/(?:show|view|open|display)\s+(?:workspace\s+)?(?:analytics|stats|statistics|metrics|momentum|dashboard\s+analytics)\b/i.test(clean) ||
          /^(?:analytics|metrics|stats|momentum)$/i.test(clean)) {
        return {
          ok: true,
          intent: 'view_analytics',
          actionId: 'workspace:view-analytics',
          clarificationNeeded: false,
          interpretedText: 'Open workspace analytics and productivity metrics',
          parameters: {},
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 13. ADVANCED CAPABILITIES: PAGE REVISION HISTORY
      if (/(?:show|view|open)\s+(?:page\s+)?(?:revision|version|history|revisions)\b/i.test(clean) ||
          /^(?:revisions|history|versions)$/i.test(clean)) {
        return {
          ok: true,
          intent: 'view_revisions',
          actionId: 'page:view-history',
          clarificationNeeded: false,
          interpretedText: 'Open page revision history',
          parameters: {},
          requiresConfirmation: false,
          destructive: false
        };
      }

      // 14. ADVANCED CAPABILITIES: BACKLINKS & PAGE REFERENCES
      if (/(?:show|view|find)\s+(?:page\s+)?(?:backlinks|linked\s+references|connections|links|references)\b/i.test(clean) ||
          /^(?:backlinks|references)$/i.test(clean)) {
        return {
          ok: true,
          intent: 'view_backlinks',
          actionId: 'page:view-backlinks',
          clarificationNeeded: false,
          interpretedText: 'View linked references and backlinks for the current page',
          parameters: {},
          requiresConfirmation: false,
          destructive: false
        };
      }

      // Fallback: Honestly reject unsupported queries
      return {
        ok: false,
        intent: 'unsupported',
        error: `I don't know how to execute "${clean}". Try commands like: "Create a page called Sprint Planning", "Switch to Study mode", "Show workspace analytics", "Show revision history", "Find my notes about authentication", "Create a deadline for Friday", "Show my available blueprints", or "Run my morning setup recipe".`
      };
    }

    // POST /api/workspace/nlp/interpret: Parse natural language commands into validated intents
    if (pathname === '/api/workspace/nlp/interpret' && req.method === 'POST') {
      const bodyStr = await readBody(req);
      let body = {};
      if (bodyStr && bodyStr.trim()) {
        try {
          body = JSON.parse(bodyStr);
        } catch {
          sendJson(res, 400, { ok: false, error: 'Malformed JSON payload in request body' });
          return true;
        }
      }

      const text = typeof body.text === 'string' ? body.text.slice(0, 500) : '';
      const activeMode = typeof body.activeMode === 'string' ? body.activeMode : 'Personal';

      // Load contextual metadata for user's workspace safely
      const [recipes, blueprints, pages, deadlines] = await Promise.all([
        sql.query(
          `SELECT id, name, mode FROM public.workspace_recipes WHERE user_id = $1 AND enabled = true ORDER BY name ASC;`,
          [user.id]
        ).catch(() => []),
        sql.query(
          `SELECT DISTINCT b.id, b.name, b.target_mode
           FROM public.workspace_blueprints b
           LEFT JOIN public.workspace_blueprint_shares s ON s.blueprint_id = b.id
           WHERE b.user_id = $1 OR lower(s.shared_with_email) = lower($2)
           ORDER BY b.name ASC;`,
          [user.id, user.email]
        ).catch(() => []),
        sql.query(
          `SELECT id, title, mode FROM public.workspace_pages WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 50;`,
          [user.id]
        ).catch(() => []),
        sql.query(
          `SELECT id, title, due_date, mode FROM public.workspace_deadlines WHERE user_id = $1 ORDER BY due_date ASC;`,
          [user.id]
        ).catch(() => [])
      ]);

      const interpretation = interpretNaturalLanguageCommand(text, {
        activeMode,
        recipes: Array.isArray(recipes) ? recipes : [],
        blueprints: Array.isArray(blueprints) ? blueprints : [],
        pages: Array.isArray(pages) ? pages : [],
        deadlines: Array.isArray(deadlines) ? deadlines : []
      });

      sendJson(res, 200, interpretation);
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
