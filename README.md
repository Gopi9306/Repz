# Repz — Class Management & Attendance Portal

[![React](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-7-646CFF.svg)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-38B2AC.svg)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E.svg)](https://supabase.com/)

Repz is a responsive, installable Progressive Web App (PWA) built with React, TypeScript, Vite, Tailwind CSS, and Supabase for **Class Representatives** and **Administrators** to manage daily period attendance, student rosters, customizable activity tracking sheets, semester timetables, academic calendars, and class reminders.

Multiple representatives assigned to the same class share live, class-scoped records through Supabase PostgreSQL, Row Level Security (RLS), and Supabase Realtime.

---

## Visual Identity & Responsive Design

- **Theme Palette:** Azure Blue (`#0878D1` / `#0866D6`), Deep Navy (`#0B2249` / `#192B4D`), Golden accent (`#EAB34B`), Light surface (`#F3F6FA`), Dark surface (`#0B111A` / `#111B27`).
- **Light & Dark Modes:** Full theme support across all modules. In Light Mode, imported tables use neutral headers (`#F6F8FB`) with subtle row separators (`.repz-table*`), and the mobile bottom navigation bar uses `#0B2249` with white active icons and `#CBD5E1` inactive icons.
- **Navigation Shell:**
  - **Desktop & Laptop (`lg+`):** Collapsible left sidebar (`ArrowLeft` / `ArrowRight` toggle persisted in `localStorage`) with tooltips when collapsed, plus top bar with co-rep sync status, notifications bell, and user profile menu.
  - **Tablet & Mobile (`< lg`):** Compact top header with mobile quick actions (Theme Mode, Profile Avatar, Sign Out) and a 5-item bottom navigation bar (**Home**, **Mark**, **Reminders**, **History**, **More**), with secondary routes (**Student Details**, **Student Tracker**, **Academic Schedule**, **Settings**) cleanly accessible from **More**.
- **Official Branding:** Uses a single official logo asset (`public/repz-logo.png` / `src/assets/repz-logo.png`) across Login, Sidebar, Header, Splash Loader, Favicon, Apple Touch Icon (`180x180`), and PWA icons (`192x192` & `512x512`, `any` and `maskable`).
- **Multi-Device Layouts:** Tested across mobile (`360px`, `375px`, `390px`, `430px`), tablet portrait & landscape (`768px`, `820px`, `1024px`, `1180px`), laptop (`1280x720`, `1366x768`, `1440x900`), and desktop (`1920x1080`).

---

## Key Features & Modules

### 1. Login, Security & Daily Session Expiry (`/login`)
- **Responsive Split-Screen & Mobile Layout:** Classroom illustration with golden curved divider on tablet/desktop (`md+`); clean deep navy centered login card on mobile (`< 768px`) with the quote *"Great leaders bring everyone together."*
- **Unified Login with Hidden Admin Mode:** Clicking the **Repz logo** on `/login` toggles between **Representative Login** and **Administrator Login** (no separate Admin link or button).
- **Username Authentication:** Self-registration is disabled. Usernames are resolved safely via Supabase RPC (`resolve_username_email` / `resolve_admin_email`), with no plain-text passwords stored in PostgreSQL or browser storage.
- **4-Digit Secret Passcode Recovery:** Both Representatives and Administrators use a username + 4-digit Secret Passcode verification flow (`verify_and_create_password_reset_token`, `complete_password_reset_with_token`) backed by salted hashes and server-side rate limiting / lockout.
- **Daily 1:20 PM IST Automatic Session Expiry:**
  - Users can sign in 24 hours a day.
  - Each authenticated session expires automatically at the **next 1:20 PM IST (`Asia/Kolkata`, UTC+05:30)**.
  - Enforced via client boot checks, route guards, Supabase storage token wrappers, cross-tab `localStorage` broadcast, and PostgreSQL RLS (`public.is_session_window_active()`).
  - Expired sessions are purged across browser restarts and silently redirected to `/login` without a session-expired banner.
- **Logout Confirmation:** Clicking Sign Out / Logout across both Representative and Administrator portals opens a responsive `"Are you sure you want to log out?"` confirmation dialog before ending the session.

### 2. Administrator Dashboard (`/admin`)
Accessible via `/admin` using Administrator credentials:
1. **Class Management:**
   - Create classes with customizable class names, department, semester, section, and academic year (`admin_create_class`).
   - Rename classes (`admin_rename_class`) without affecting linked students, timetables, calendars, attendance, tracker sheets, or reminders (all linked via immutable UUID `class_id`).
   - Delete classes (`admin_delete_class`) with confirmation.
   - Assign multiple existing representatives or create new representative accounts per class, and unassign representatives without deleting their account or class records.
2. **Rep Users Management (CRUD):**
   - Create, view, edit, and delete representative accounts, configure/reset their 4-digit Secret Passcode, and assign classes/slots (`Primary Rep` / `Co-Rep`).
3. **Today's Absentees:**
   - Automatically displays absentees from the **latest submitted period today** as color-coded **Register Number** cards (no student names) along with the period badge and absentee count.
4. **Admin Account Security:**
   - **Change Password** (`New Password` & `Confirm New Password`).
   - Hidden **Secret Passcode** configuration panel (revealed after 5 taps on the Secret Passcode button).

### 3. Representative Dashboard (`/dashboard`)
- **Welcome Bar & Quick Access:** Displays class metadata, current IST date, and a compact **Student Tracker** icon button (`ClipboardList`) on the right side of the welcome header.
- **Primary Action:** Prominent **Mark Attendance** card showing today's day order and remaining period count.
- **Summary Cards:**
  - **Desktop (`xl+`)**: 4 cards in one row (**Total Students**, **Today's Periods**, **Today's Attendance** showing Present/Absent from the latest submitted period only, and **High Priority Reminders** showing active pending high-priority reminder titles and due dates/times with a **Manage** link).
  - **Tablet (`lg`)**: Balanced 2x2 grid.
  - **Mobile (`< lg`)**: Dark navy 2x2 overview container; reminder card displays a simple **High Priority Reminder** label and **Manage** link.
- **Today's Timetable & Upcoming Reminders:** Side-by-side layout displaying today's schedule strictly as `Subject Name - Faculty Name` rows alongside upcoming pending reminders and a quick-add reminder modal.
- **Recent Attendance Activity:** Latest submitted sessions within the active 7-day retention window.

### 4. Attendance Register (`/attendance`)
- **Automatic Date & Day Order:** Uses today's date in `Asia/Kolkata` and resolves the Day Order automatically from active College Calendar entries or Date Overrides (manual date picker and manual Day Order tabs removed).
- **Holiday & Missing Calendar Handling:** Disables subject/period buttons and attendance submission on declared holidays or when no valid Day Order exists.
- **In-Context Date Override & Deletion:** Representatives can apply a Date Override (Holiday, Day Order Change, Rescheduled Working Day, Special Event) or delete an incorrect Date Override via `delete_date_override_with_attendance` (deletes attendance linked to that overridden date and restores the original calendar day order).
- **Compact Period & Register Grid:**
  - Simplified `P1`–`P5` period selector buttons with subject, course code, session type, timing, and faculty details displayed below.
  - Responsive register-number-only tap grid (**Blue = Present** by default, **Red = Absent**), plus **All Present** and **All Absent** buttons.
  - Live `TOTAL`, `PRESENT`, and `ABSENT` summary strip placed directly below the grid, followed by the **Save Attendance** / **Update Attendance** confirmation modal.
  - Re-opening an already marked period enters Editing Mode rather than creating duplicate records.

### 5. Attendance History & 7-Day Automatic Retention (`/history`)
- Filters by date, subject, scope (`7 Days`, `Today`, `With Absentees`, `Marked by Me / Co-Rep`), and search query (subject, rep, register number, or student name).
- **Detailed Session Modal:** Displays `Present`, `Absent`, and `Total` summary cards. Clicking **View** on either the **Present** or **Absent** card opens a **zero-scroll, single-screen adaptive grid** optimized for screenshots with a toggle between:
  - **With Names** (Register Number + Student Name)
  - **Without Names** (Register Numbers only)
- **Server-Side 7-Day Retention Cleanup:** A PostgreSQL `pg_cron` job runs daily at `00:05 IST` (`18:35 UTC`) to permanently delete `attendance_sessions` (and cascading `attendance_entries`) older than 7 IST days while keeping students, classes, timetables, calendars, tracker data, and reminders intact.

### 6. Student Details & Excel Import/Export (`/students`)
- **Fixed Roster Columns:** `S.No. | Register Number | Student Name | Roll Number | Email | Phone | UMIS | EMIS | Hostel / Day Scholar` (enforces unique Register Number per class and validates Email and Phone).
- **Responsive Views:** 1-column cards on mobile, 2-column card grid on tablet (`md`), 10-column table on laptop/desktop (`xl+`), plus inline **Quick Edit** spreadsheet mode.
- **Excel Import, Batch Deletion & Export:**
  - Parses `.xlsx`, `.xls`, and `.csv` with SheetJS (`xlsx`), prototype-pollution key sanitization, file/row size limits, and preview before saving.
  - Tracks Excel import batches (`student_import_batches`), includes **Delete Imported** in the toolbar (supporting tracked batches as well as admin/legacy batch tagging without touching manually added students or attendance history), and supports roster export + sample template download.

### 7. Customizable Student Tracker (`/tracker`)
- **Independent Multi-Activity Worksheets:** Create, edit, and delete multiple activities (e.g., *Assignment 1*, *Department Collection*, *Event Registration*) stored separately from attendance (`tracker_activities`, `tracker_columns`, `tracker_entries`).
- **Dynamic Custom Columns (`Add Column` / `Edit Column` / `Delete Column` / `Manage Columns`):**
  - **7 Column Types:** `Status Buttons`, `Amount Input`, `Number Input`, `Text Input`, `Date Picker`, `Dropdown`, and `Checkbox`.
  - **Custom Status Buttons & Dropdowns:** Add, rename inline, reorder, pick badge color tones, or remove options without hardcoded defaults.
  - **Width & Validation Controls:** Mandatory/optional toggle, column position selector, width presets (`Auto`, `Compact`, `Standard`, `Wide`), and optional `Expected Total` on Amount columns.
  - **Edit Compatibility Guard:** Renaming options updates existing entries seamlessly; incompatible type or option removals warn before clearing affected cells.
- **Full-Width No-Scroll Spreadsheet UX:**
  - Renders at 100% available container width with zero horizontal or nested vertical scrollbars.
  - **Desktop & Tablet (`md+`)**: Displays `Register No.`, `Student Name`, and all custom columns with proportional content-based widths and inline left-aligned controls.
  - **Mobile (`< md`)**: Hides `Student Name` visually and reallocates full mobile width across `Register No.` and all configured custom columns with compact rounded status pills (`rounded-full`) and a `⋮` column action sheet.
- **Clean Automatic Summary, Filtering & Export:**
  - Shows **Total Students** count and relevant per-column metrics (custom option counts, collected/remaining amounts, numeric totals/averages, checked/recorded counts) without redundant percentages or extra badges.
  - Search by name/register number, filter by custom column values, and export any activity worksheet to Excel (`.xlsx`).

### 8. Academic Schedule (`/schedule`, `/timetable`, `/calendar`)
- **Academic Schedule Overview (`/schedule`):** Single-level sidebar item leading to two overview cards (**Timetable** and **College Calendar**).
- **Timetable Setup (`/timetable`):**
  - Fixed 5-period daily structure (`8:30 AM – 1:00 PM`) across Day Orders `A`–`F` supporting multiple faculty/batch/elective allocations per slot.
  - Universal 4-sheet Excel template & parser (`Timetable` with 13 columns including `Timing`, `Course Master`, `Faculty Master`, `Instructions`), preview before activation, manual Delete/Replace lifecycle (retained indefinitely until manually deleted), and timetable export.
- **College Calendar (`/calendar`):**
  - Multi-academic-year support with versioned calendar history and single active calendar enforcement.
  - Multi-format import: Digital PDF (`pdfjs-dist`), Scanned PDF/Images (`tesseract.js` OCR), and Excel (`.xlsx`/`.xls`).
  - Automatic Day Order (`A`–`F`) and `*` Holiday detection; flags uncertain rows for manual review before activation; supports Date Overrides and manual Delete/Replace lifecycle.

### 9. Reminders (`/reminders`)
- Shared class reminders categorized into `Assignments`, `Examinations`, `Submissions`, and `College Events` with `normal` / `high` priority, Upcoming/Completed/All tabs, search/category filters, and one-click Google Calendar template links (`google_calendar_event_id` deduplication).

### 10. Representative Settings (`/settings`)
- Clean 3-section layout: **Class Information**, **Assigned Representatives**, and independent **Change Password** (`New Password` & `Confirm New Password`), plus the 5-tap **Secret Passcode** configuration panel.

### 11. PWA, Offline Guard & Realtime Sync
- Installable web app (`public/manifest.webmanifest` + `public/sw.js`).
- Service worker caches static shell assets (`repz-shell-v1`) and strictly bypasses Supabase, Auth, and mutation requests.
- `useOnlineStatus` + `PwaStatusBar` show an offline indicator and `assertOnlineForServerAction` blocks offline mutations from silently failing.
- Sensitive PII `localStorage` keys are purged on logout/expiry via `purgeSensitiveLocalDataCaches()`.
- Shared `useClassRealtimeSync` subscribes to live PostgreSQL changes across all class tables so representatives stay synchronized.

---

## Technology Stack

| Layer | Technologies Used |
|---|---|
| **Frontend** | React 19, TypeScript ~5.7, Vite 7, React Router DOM v7 |
| **State & Data Caching** | TanStack Query (`@tanstack/react-query` v5) |
| **Styling & Icons** | Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React |
| **Backend & Auth** | Supabase (`@supabase/supabase-js` v2, PostgreSQL, Auth, RLS, Storage, Realtime, `pg_cron`) |
| **Document & Excel Processing** | SheetJS (`xlsx`), ExcelJS (`exceljs`), PDF.js (`pdfjs-dist`), Tesseract.js (`tesseract.js`) |
| **Testing & Tooling** | Node.js Test Runner (`node --test`), `esbuild`, `pg` (migration runner) |

---

## Project Structure

```text
repz/
├── public/
│   ├── icons/                    # PWA icons (192, 512, maskable, apple-touch-icon 180)
│   ├── _redirects                # SPA fallback for Netlify / Cloudflare
│   ├── manifest.webmanifest      # Standalone PWA manifest
│   ├── repz-logo.png             # Official Repz logo
│   └── sw.js                     # Security-hardened Service Worker
├── scripts/
│   ├── inspect-db.js             # Database inspection helper
│   └── supabase-db.js            # Migration status, dry-run, and push CLI wrapper
├── src/
│   ├── assets/                   # Official logo & login classroom illustration
│   ├── components/
│   │   ├── layout/               # AppShell, DesktopSidebar, MobileBottomNav, TopAppBar, navConfig
│   │   ├── tracker/              # TrackerCell, TrackerColumnModal, TrackerActivityModal, ColumnManagerModals
│   │   └── ui/                   # Avatar, Badge, Button, Card, Modal, PwaStatusBar, SearchBar, SecretPasscodeSection, StatTile, Toast, etc.
│   ├── context/                  # AuthContext, ThemeContext
│   ├── hooks/                    # useOnlineStatus, useRepzQueries (TanStack Query + Realtime)
│   ├── lib/                      # queryClient, supabase
│   ├── pages/                    # LoginPage, AdminDashboardPage, DashboardPage, AttendancePage, AttendanceHistoryPage, StudentDetailsPage, StudentTrackerPage, AcademicSchedulePage, TimetableSetupPage, AcademicCalendarPage, RemindersPage, SettingsPage
│   ├── services/                 # adminService, attendanceService, authService, calendarParserService, calendarService, googleCalendarService, remindersService, secretPasscodeService, storageService, studentService, timetableParserService, timetableService, timetableTemplateBuilder, trackerService
│   ├── types/                    # Domain TypeScript interfaces
│   └── utils/                    # excelUtils, networkGuard, passwordValidation, pwa, retentionUtils, sessionWindow, studentValidation, trackerUtils
├── supabase/
│   ├── migrations/               # Sequential SQL schema, RLS, RPC, and cron migrations (25 files)
│   ├── config.jsonc              # Supabase project CLI configuration
│   └── NEW_PROJECT_SETUP.sql     # Consolidated initial setup script
├── tests/
│   ├── e2e-browser.mjs           # Headless Chrome PWA/security end-to-end verification
│   ├── pwa-and-security-config.test.ts
│   ├── run-tests.mjs             # Builds and runs Node unit & config tests
│   ├── tracker.test.ts           # Student Tracker domain tests
│   └── unit.test.ts              # Session window, validation, retention, Excel, and network guard tests
├── .env.example
├── DEPLOYMENT.md
├── package.json
├── vercel.json                   # Vite preset, security headers, CSP, cache rules, SPA rewrites
└── vite.config.ts
```

---

## Local Setup & Installation

### 1. Prerequisites
- Node.js **>= 20** (`engines.node: ">=20"` in `package.json`)
- A Supabase project (PostgreSQL + Auth + Storage)

### 2. Clone & Install Dependencies

```bash
git clone <repository-url>
cd repz
npm install
```

### 3. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Set your Supabase credentials in `.env`:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
# Optional legacy alias supported as fallback:
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key

# Optional direct DB connection for scripts/supabase-db.js:
SUPABASE_DB_URL=postgresql://postgres:your-database-password@db.your-project-id.supabase.co:5432/postgres
```

*(Running `npm run dev` without Supabase keys launches in local development preview mode; production builds require valid Supabase environment variables and fail closed otherwise.)*

### 4. Start Development Server

```bash
npm run dev
```

Open `http://localhost:5173`.

---

## Supabase Database Setup & Migrations

Apply all SQL migrations in `supabase/migrations/` in chronological filename order via the **Supabase SQL Editor** (or via `npm run db:push` after configuring `SUPABASE_DB_URL`):

1. `20261125000000_repz_auth_schema.sql` — Classes, representatives, `class_representatives`, `current_assigned_class_id()`.
2. `20261125000001_students_schema.sql` — `students` table, indexes, RLS, student count trigger.
3. `20261125000002_timetable_schema.sql` — `semesters`, `day_orders`, `subjects`, `timetable_periods`, `daily_day_order_logs`.
4. `20261125000003_attendance_schema.sql` — `attendance_sessions` & `attendance_entries`.
5. `20261125000004_retention_cleanup_schema.sql` — `cleanup_expired_attendance_records()` & daily `pg_cron` schedule (`00:05 IST`).
6. `20261125000005_reminders_schema.sql` — `reminders` table & RLS.
7. `20261125000006_username_auth_schema.sql` — Username login resolution & provisioning RPCs.
8. `20261127000000_academic_calendar_schema.sql` — `academic_years`, `academic_calendars`, `calendar_date_entries`, `calendar_overrides`.
9. `20261127000001_storage_bucket_schema.sql` — `class-files` storage bucket & policies.
10. `20261130000000_remove_demo_seed_data.sql` — Removes demo seed records.
11. `20261219000000_realtime_and_rls_hardening.sql` — Storage path isolation & Realtime publication.
12. `20261219000001_configuration_management_metadata.sql` — Timetable/calendar file metadata for manual Delete & Replace.
13. `20261219000002_performance_indexes.sql` — Query performance indexes.
14. `20261220000001_admin_module.sql` — `admins` table, admin email lookup, `is_current_user_admin()`.
15. `20261220000002_admin_rep_users_crud.sql` — Admin Rep user CRUD & absentee view support.
16. `20261224000000_daily_session_window.sql` — Server-side IST `13:20` cutoff helpers (`compute_next_1320_ist_expiry`, `is_session_window_active`).
17. `20261224000003_student_details_structure.sql` — Adds `umis`, `emis`, `hostel_or_day_scholar` to `students`.
18. `20261224000004_student_import_batches_and_legacy_tag.sql` — `student_import_batches` & legacy batch tagging.
19. `20261224000005_delete_date_override_rpc.sql` — Atomic date-override + attendance removal RPC.
20. `20261224000006_admin_custom_assigned_class.sql` — Custom class names on admin rep creation.
21. `20261226000000_admin_class_management.sql` — Multi-rep assignment per class & Admin Class CRUD RPCs.
22. `20261227000000_secret_passcode_recovery.sql` — `admin_secret_passcodes`, `rep_secret_passcodes`, `password_reset_tokens`, `recovery_rate_limits`.
23. `20261227000001_fix_passcode_recovery_auth_link.sql` — Auth linkage fixes for passcode recovery.
24. `20261227000002_rep_self_passcode_setup.sql` — Representative self-service Secret Passcode setup/update RPCs.
25. `20261230000000_student_tracker_schema.sql` — `tracker_activities`, `tracker_columns`, `tracker_entries` with RLS, integrity triggers, and Realtime publication.

---

## Testing & Verification

```bash
# TypeScript check
npx tsc -b --noEmit

# Unit, PWA, security & Student Tracker tests
npm test

# Production build
npm run build
```

*(Note: `npm run lint` in `package.json` invokes `eslint .`, which requires `eslint` to be installed separately if you wish to run it.)*

---

## Vercel Deployment

The repository includes [vercel.json](./vercel.json) configured for Vite:

- **Framework / Build / Output:** `vite`, `npm ci`, `npm run build`, `dist`.
- **Environment Variables on Vercel:** Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (and/or `VITE_SUPABASE_ANON_KEY`) for Preview and Production environments.
- **SPA Routing & PWA Headers:** Scoped SPA rewrite (`"/((?!api/|assets/|icons/|sw\\.js$|manifest\\.webmanifest$|repz-logo\\.png$|robots\\.txt$|favicon\\.ico$).*)" -> "/index.html"`), `no-cache` headers on `/sw.js` (`Service-Worker-Allowed: /`) and `/manifest.webmanifest`, immutable caching on `/assets/*`, and strict security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, `Referrer-Policy`, `Permissions-Policy`).
- **Supabase Redirect URLs:** Add your Vercel deployment domain (e.g. `https://<your-app>.vercel.app/**`) under Supabase Dashboard → **Authentication → URL Configuration**.

See [DEPLOYMENT.md](./DEPLOYMENT.md) for additional production verification details.

---

## License

Proprietary software built for college class administration.
