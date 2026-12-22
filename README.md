# Schoolhouse — school management platform

A multi-tenant school management platform for running a whole school: admissions, learner records, staff, classes, timetables, attendance, gradebook and CBC report cards, fees with M-Pesa, communication, calendar, library, transport, boarding, discipline and health. It also includes a parent and student portal.

Every school gets its own isolated PostgreSQL schema. Schools can sign up themselves from the marketing site, or the platform owner can provision them.

---

## Quick start (development)

```bash
npm install
npm run dev            # http://localhost:3000
```

No `.env` file or database is needed for development. The app runs on an embedded PGlite database and seeds a demo school called **Greenfield Academy**: Grades 7–9 in East/West streams, about 150 learners, staff, a timetable, fees, attendance and results.

Open `/login?demo=1` and pick a role, or sign in with:

| Role | Email | Password |
| --- | --- | --- |
| School admin | admin@greenfield.edu | Admin@2026! |
| Principal | principal@greenfield.edu | Admin@2026! |
| Teacher | e.vance@greenfield.edu | Teacher@2026! |
| Bursar | bursar@greenfield.edu | Finance@2026! |
| Parent (2 children) | carlos.martinez@gmail.com | Parent@2026! |
| Student | s.martinez@greenfield.edu | Student@2026! |
| Board member (view-only) | board@greenfield.edu | Board@2026! |
| Deputy Principal – Administration & Discipline | deputy@greenfield.edu | Deputy@2026! |

To use the platform-owner console at `/platform`, set `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` (copy `.env.example` to `.env`).

Embedded data resets on restart unless you set `PGLITE_DATA_DIR`.

## Production (Docker)

1. `cp .env.example .env`. Set `JWT_SECRET` (32+ characters), `POSTGRES_PASSWORD`, `PLATFORM_ADMIN_*` and `APP_URL`.
2. `docker compose up --build -d`, then open `http://localhost:3000`.

The demo school is **off** in production unless you set `DEMO_SCHOOL=true`. If you run behind a reverse proxy, set `TRUST_PROXY=true` so rate limiting sees real client IPs.

## Deploying on Vercel

Pushing to `main` deploys automatically. `vercel.json` builds the frontend and runs the API as a serverless function (`api/index.ts`).

- **With a database (recommended):** in the Vercel project settings, set `DATABASE_URL` (or connect Supabase or Neon, which provide `POSTGRES_URL`) and `JWT_SECRET` (32+ characters). Add `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` to enable the platform console. Self-service sign-up, admissions and all school data are then persistent.
- **Without a database:** the site runs as a **demo preview**. The Greenfield demo school lives in memory, so it can reset; sign-up, lead capture and the platform console are switched off, and the app shows a preview notice.

### Integrations

- **M-Pesa (Daraja STK push):** set `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY` and `MPESA_ENVIRONMENT`. Safaricom calls back to `APP_URL/api/payments/mpesa/callback`, which must be reachable over HTTPS. Without keys, payments run in a clearly labelled test mode (development only). With keys, failures are reported and never faked.
- **Email (Resend):** set `RESEND_API_KEY` and `EMAIL_FROM` to send invitations, password resets and welcome emails. Without them, the app shows each link with one-tap WhatsApp/SMS/email sharing.
- **SMS (Africa's Talking):** set `AT_USERNAME`, `AT_API_KEY` and optionally `AT_SENDER_ID`. Without them, messages are kept in the outbox as *queued*.

## What's included

| Area | Highlights |
| --- | --- |
| **Marketing & onboarding** | Landing page, pricing, FAQ, walkthrough requests, two-step school sign-up with a 30-day trial, and a setup checklist on the dashboard. |
| **Admissions** | A public application page per school (`/apply/<school>`), a review pipeline (submitted → reviewing → interview → accepted), and one-click enrolment that creates the learner and guardian. |
| **Learners** | Full profiles (UPI/NEMIS, medical, boarding, transport), guardians with sibling linking, CSV import, promotion and graduation, CSV export. |
| **School verification** | Registration collects the school’s official record — MoE registration number (or “in progress”), KNEC code, ownership, head teacher, county, physical address and the school’s own phone and email. Self-registered schools start *pending*; the platform owner reviews and verifies them. Online admissions and bulk SMS/email unlock after verification. |
| **Administration handover** | The account belongs to the school. An administrator can hand administration to another active staff member and choose to stay on, change role or leave; the school’s records are untouched and the change is audited. Role changes take effect immediately. |
| **Departments & responsibilities** | Departments with a Head of Department, their teachers and subjects, and a department performance overview. Leadership and staff responsibilities — Principal, Deputy Principal (Academics), Deputy Principal (Administration & Discipline), Director of Studies, Exams officer, Senior teacher, Discipline master, Guidance & counselling, Boarding master/matron, Games master, School secretary — each grant the access the job needs (e.g. HODs mark every assessment in their department; the Director of Studies runs the timetable; the secretary handles admissions). Appointed by the administrator or principal. |
| **Board of Management** | A *Board member* role with view-only access to the whole school: dashboard, School profile, learners, staff, academics, finance and the audit log. All writes are refused on the server. |
| **Invitations** | The admin signs up, then invites staff with a personal, expiring link (by email, SMS or one-tap WhatsApp). Each person sets their own password and sees only what their role allows. Enrolling a learner invites the parent automatically, and parents can sign in with their phone number. Includes bulk parent invitations, resends, reset links and self-service forgot-password. |
| **Staff & access** | Staff register (TSC numbers, contracts, salary visible to finance only) and logins with roles: admin, principal, deputy, teacher, bursar, librarian, nurse, staff. Temporary passwords must be changed at first sign-in. |
| **Academics** | Academic years and terms, classes and streams (bulk creation), subjects, teacher–subject assignments, a timetable with teacher and room clash detection, and an editable bell schedule. |
| **Attendance** | One-tap class registers (present/late/absent/excused), a school-wide register-completion view, and trends. |
| **Assessment** | Weighted assessments, numeric or CBC (EE/ME/AE/BE) grading, a configurable grading scale, printable report cards with class position and comments, class broadsheets, and homework submission. |
| **Finance** | Fee structures, bulk termly billing (never double-bills), one-off invoices and discounts, receipts for cash/bank/cheque/M-Pesa, duplicate-reference protection, reversals with reasons, statements, defaulters with SMS reminders, expenses, and a collections dashboard. |
| **Parent & student portal** | Children's balances, M-Pesa payments, statements, report cards, attendance, homework, timetable, announcements and calendar. |
| **School life** | Announcements by audience, bulk SMS/email, calendar, library loans with fines, transport routes, dormitories, discipline and clinic records. |
| **Platform console** | All schools with usage, plan and trial management, suspend/reactivate, manual provisioning, and a sales-leads inbox. |
| **Governance** | An audit log of sign-ins, edits, payments and reversals, and role checks enforced on the server. |

## Architecture

- `server.ts`: Express app. Public routes, then JWT authentication, then the tenant schema is pinned for the request.
- `server/database.ts`: PostgreSQL pool (production) or PGlite with a request mutex (development). Each authenticated request runs with `search_path` set to its school's schema.
- `server/schema.ts`: platform tables (`public`) and the idempotent tenant schema migration, which runs for every school on startup.
- `server/auth.ts`: login through a global `user_directory` (one email can belong to several schools), sessions, and parent/student ownership checks.
- `server/platform.ts`: self-service sign-up and provisioning, the public admissions API, leads, and the platform console API.
- `server/modules/*`: people, academics, finance (including M-Pesa), and operations.
- `src/`: React + React Router + Tailwind. `marketing/` holds the public site, `app/` the school workspace (pages load on demand), and `platform/` the owner console. `ui/` is the shared component kit.

## Commands

- `npm run dev`: development server with the demo school.
- `npm run typecheck`: TypeScript validation.
- `npm run build`: type-check, then a production frontend build.
- `npm run test:api`: end-to-end API checks against a running server: roles, ownership, finance, M-Pesa replay protection, admissions, and tenant isolation. Set `API_URL`, `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD`. The suite signs in more than 10 times, so start the server with `LOGIN_RATE_LIMIT=1000` for test runs.

## Upgrading from the previous version

Startup migrations upgrade existing schemas in place: they add columns and tables and relax old constraints. An existing Greenfield database in `public` is registered as a tenant automatically. Logins from earlier provisioned schools are added to the login directory on first start. Back up your database before upgrading.
