import pg from 'pg';
import { readFileSync, existsSync } from 'fs';

const env = existsSync('.env') ? readFileSync('.env', 'utf-8') : '';
const connectionString =
  process.env.SUPABASE_DB_URL ||
  env.match(/^SUPABASE_DB_URL=(.*)$/m)?.[1]?.trim();

if (!connectionString) {
  console.error('Error: SUPABASE_DB_URL is not configured in .env');
  process.exit(1);
}

const client = new pg.Client({
  connectionString,
  ssl: { rejectUnauthorized: false }
});

async function run() {
  await client.connect();
  console.log('Connected to Supabase PostgreSQL database.');

  const tables = [
    'classes',
    'representatives',
    'class_representatives',
    'students',
    'class_custom_columns',
    'semesters',
    'day_orders',
    'subjects',
    'timetable_periods',
    'daily_day_order_logs',
    'attendance_sessions',
    'attendance_entries',
    'reminders',
    'academic_years',
    'academic_calendars',
    'calendar_versions',
    'calendar_date_entries',
    'calendar_overrides',
    'active_calendar_settings'
  ];

  for (const t of tables) {
    try {
      const res = await client.query(`SELECT count(*) as count FROM public.${t}`);
      console.log(`Table ${t}: ${res.rows[0].count} rows`);
      if (parseInt(res.rows[0].count) > 0 && parseInt(res.rows[0].count) <= 10) {
        const sample = await client.query(`SELECT * FROM public.${t} LIMIT 5`);
        console.log(`  Sample data in ${t}:`, JSON.stringify(sample.rows, null, 2));
      }
    } catch (err) {
      console.log(`Table ${t}: Error - ${err.message}`);
    }
  }

  // Check auth.users
  try {
    const authRes = await client.query(`SELECT id, email, created_at, raw_user_meta_data FROM auth.users`);
    console.log(`auth.users count: ${authRes.rows.length}`);
    for (const u of authRes.rows) {
      console.log(`  User: ${u.email} (id: ${u.id})`);
    }
  } catch (err) {
    console.log(`auth.users: Error - ${err.message}`);
  }

  await client.end();
}

run().catch(console.error);
