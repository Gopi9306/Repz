import { execSync } from 'child_process';
import { readFileSync, existsSync } from 'fs';

// Read .env if present
let dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl && existsSync('.env')) {
  const envContent = readFileSync('.env', 'utf-8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('SUPABASE_DB_URL=')) {
      dbUrl = trimmed.substring('SUPABASE_DB_URL='.length).trim();
      break;
    }
  }
}

if (!dbUrl) {
  console.error('Error: SUPABASE_DB_URL is not configured in .env');
  process.exit(1);
}

const action = process.argv[2] || 'status';

if (action === 'status') {
  execSync(`npx supabase migration list --remote="${dbUrl}"`, { stdio: 'inherit' });
} else if (action === 'push') {
  execSync(`npx supabase db push --yes --include-all --remote="${dbUrl}"`, { stdio: 'inherit' });
} else if (action === 'dry-run') {
  execSync(`npx supabase db push --dry-run --remote="${dbUrl}"`, { stdio: 'inherit' });
} else {
  console.error(`Unknown action: ${action}. Supported: "status", "push", "dry-run"`);
  process.exit(1);
}
