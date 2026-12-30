import { build } from 'esbuild';
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const outDir = path.join(process.cwd(), '.cache', 'test-dist');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: ['tests/unit.test.ts', 'tests/pwa-and-security-config.test.ts', 'tests/tracker.test.ts'],
  outdir: outDir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outExtension: { '.js': '.mjs' },
  define: {
    'import.meta.env.PROD': 'false',
    'import.meta.env.DEV': 'true',
    'import.meta.env.VITE_SUPABASE_URL': '""',
    'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': '""',
  },
});

const result = spawnSync(
  process.execPath,
  [
    '--test',
    path.join(outDir, 'unit.test.mjs'),
    path.join(outDir, 'pwa-and-security-config.test.mjs'),
    path.join(outDir, 'tracker.test.mjs'),
  ],
  { stdio: 'inherit' }
);

process.exit(result.status ?? 1);
