import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();

test('PWA Manifest: valid schema, standalone mode, scope, and all required icon sizes', () => {
  const manifestPath = path.join(root, 'public', 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    id?: string;
    name: string;
    short_name: string;
    start_url: string;
    scope: string;
    display: string;
    theme_color: string;
    background_color: string;
    icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
  };

  assert.equal(manifest.name, 'Repz');
  assert.equal(manifest.short_name, 'Repz');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.theme_color);
  assert.ok(manifest.background_color);

  const has192Any = manifest.icons.some((i) => i.sizes === '192x192' && i.purpose?.includes('any'));
  const has512Any = manifest.icons.some((i) => i.sizes === '512x512' && i.purpose?.includes('any'));
  const has192Mask = manifest.icons.some((i) => i.sizes === '192x192' && i.purpose?.includes('maskable'));
  const has512Mask = manifest.icons.some((i) => i.sizes === '512x512' && i.purpose?.includes('maskable'));
  assert.equal(has192Any, true);
  assert.equal(has512Any, true);
  assert.equal(has192Mask, true);
  assert.equal(has512Mask, true);

  for (const icon of manifest.icons) {
    const filePath = path.join(root, 'public', icon.src.replace(/^\//, ''));
    assert.equal(fs.existsSync(filePath), true, `Missing manifest icon ${icon.src}`);
    const buf = fs.readFileSync(filePath);
    const [w, h] = icon.sizes.split('x').map(Number);
    assert.equal(buf.readUInt32BE(16), w, `${icon.src} width mismatch`);
    assert.equal(buf.readUInt32BE(20), h, `${icon.src} height mismatch`);
  }

  const appleIcon = fs.readFileSync(path.join(root, 'public', 'icons', 'apple-touch-icon.png'));
  assert.equal(appleIcon.readUInt32BE(16), 180);
  assert.equal(appleIcon.readUInt32BE(20), 180);
});

test('Service Worker (public/sw.js): valid syntax & strict security bypass for Supabase/Auth/API', () => {
  const swSource = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
  const listeners: Record<string, (...args: unknown[]) => void> = {};

  const sandbox = {
    URL,
    Request: class {},
    Response: class {},
    Set,
    location: { origin: 'https://repz.example.com' },
    self: {
      location: { origin: 'https://repz.example.com' },
      registration: { active: null },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
      addEventListener: (evt: string, fn: (...args: unknown[]) => void) => {
        listeners[evt] = fn;
      },
    },
    caches: {
      open: async () => ({}),
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async () => ({}),
  };

  vm.runInNewContext(swSource, sandbox);
  assert.ok(listeners.install);
  assert.ok(listeners.activate);
  assert.ok(listeners.fetch);
  assert.ok(listeners.message);

  // Verify sensitive/cross-origin/mutation requests are never intercepted by SW
  const checkSensitive = sandbox as unknown as {
    isSensitiveOrApiRequest: (req: { method: string; headers: { has: (h: string) => boolean } }, url: URL) => boolean;
  };
  const noAuthHeaders = { has: () => false };
  const withAuthHeaders = { has: (h: string) => h.toLowerCase() === 'authorization' };

  assert.equal(
    checkSensitive.isSensitiveOrApiRequest(
      { method: 'GET', headers: noAuthHeaders },
      new URL('https://xyz.supabase.co/rest/v1/students')
    ),
    true
  );
  assert.equal(
    checkSensitive.isSensitiveOrApiRequest(
      { method: 'POST', headers: noAuthHeaders },
      new URL('https://repz.example.com/attendance')
    ),
    true
  );
  assert.equal(
    checkSensitive.isSensitiveOrApiRequest(
      { method: 'GET', headers: withAuthHeaders },
      new URL('https://repz.example.com/data')
    ),
    true
  );
  assert.equal(
    checkSensitive.isSensitiveOrApiRequest(
      { method: 'GET', headers: noAuthHeaders },
      new URL('https://repz.example.com/assets/index.js')
    ),
    false
  );
});

test('Deployment Security & Git Hygiene: vercel.json headers, .gitignore, and zero exposed secrets/filter interpolation', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
    framework?: string;
    buildCommand?: string;
    outputDirectory?: string;
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    rewrites: Array<{ source: string; destination: string }>;
  };

  assert.equal(vercelCfg.framework, 'vite');
  assert.equal(vercelCfg.buildCommand, 'npm run build');
  assert.equal(vercelCfg.outputDirectory, 'dist');

  const globalHeaders = vercelCfg.headers.find((h) => h.source === '/(.*)')?.headers || [];
  const keys = new Set(globalHeaders.map((h) => h.key));
  assert.ok(keys.has('X-Content-Type-Options'));
  assert.ok(keys.has('X-Frame-Options'));
  assert.ok(keys.has('Strict-Transport-Security'));
  assert.ok(keys.has('Content-Security-Policy'));
  assert.ok(keys.has('Referrer-Policy'));
  const csp = globalHeaders.find((h) => h.key === 'Content-Security-Policy')?.value || '';
  assert.match(csp, /wasm-unsafe-eval/);
  assert.match(csp, /cdn\.jsdelivr\.net/);
  assert.match(csp, /supabase\.co/);

  const spaRewrite = vercelCfg.rewrites.find((r) => r.destination === '/index.html');
  assert.ok(spaRewrite);
  assert.match(spaRewrite.source, /assets\//);
  assert.match(spaRewrite.source, /sw\\\.js/);
  assert.match(spaRewrite.source, /api\//);

  const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(gitignore, /^\.env$/m);

  // Scan src/ for forbidden service_role or raw .or(`...`) interpolation
  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(p));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(p);
    }
    return out;
  }
  for (const file of walk(path.join(root, 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(/service_role/i.test(content), false, `Found service_role reference in ${file}`);
    assert.equal(/\.or\(`[^`]*\$\{/.test(content), false, `Found unsafe .or() interpolation in ${file}`);
  }
});

test('Supabase Migrations: RLS enabled on sensitive tables & daily 1:20 PM IST cutoff defined', () => {
  const migrationsDir = path.join(root, 'supabase', 'migrations');
  const allSql = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8'))
    .join('\n');

  const rlsTables = [
    'classes',
    'representatives',
    'class_representatives',
    'students',
    'attendance_sessions',
    'attendance_entries',
    'reminders',
    'admins',
    'admin_secret_passcodes',
    'rep_secret_passcodes',
    'password_reset_tokens',
    'recovery_rate_limits',
    'tracker_activities',
    'tracker_columns',
    'tracker_entries',
  ];
  for (const tbl of rlsTables) {
    assert.match(
      allSql,
      new RegExp(`alter table (?:if exists )?public\\.${tbl} enable row level security`, 'i'),
      `Missing RLS enable for ${tbl}`
    );
  }
  assert.match(allSql, /compute_next_1320_ist_expiry/i);
  assert.match(allSql, /is_session_window_active/i);
});
