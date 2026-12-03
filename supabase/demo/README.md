# Demo Environment Setup

This lets a client explore the full portal (including save/edit) against **sample data**, without touching production payroll. The demo build talks to a **separate Supabase project** and uses real email/password sessions, so RLS and role checks behave exactly like production.

> Do **not** enable demo login on the production deployment. Keep the demo project and production project completely separate.

## 1. Create a separate demo Supabase project

Use a new project (for example `topclues-hr-demo`). Do not reuse the production project.

## 2. Apply the schema migrations

From this repository, point the Supabase CLI at the demo project and push the migrations:

```bash
npx supabase link --project-ref <demo-project-ref>
npx supabase db push --db-url "<demo-session-pooler-connection-string>"
```

## 3. Enable email/password authentication (demo only)

In the demo project dashboard: **Authentication → Providers → Email** → enable it.

For a frictionless demo, you may also disable **Confirm email** so demo users can sign in immediately.

## 4. Create the demo auth users

In **Authentication → Users → Add user**, create these three users (email + password):

| Role | Email |
| --- | --- |
| Super Admin | `demo.superadmin@topclues.in` |
| HR | `demo.hr@topclues.in` |
| Staff | `demo.staff@topclues.in` |

Use the passwords you will put in the demo environment variables.

## 5. Seed demo roles and sample staff

Run `demo_seed.sql` in the demo project's SQL editor. It adds:

- Management roles for the demo Super Admin and HR emails.
- Six sample staff (total salary `₹1,33,000`) including the `demo.staff@topclues.in` self-service login.

## 6. Configure the demo deployment

Set these environment variables on the **demo** build only (for example a separate Vercel project):

```env
VITE_SUPABASE_URL="https://<demo-project-ref>.supabase.co"
VITE_SUPABASE_ANON_KEY="<demo-anon-key>"

VITE_ENABLE_DEMO_LOGIN="true"
VITE_DEMO_SUPER_ADMIN_EMAIL="demo.superadmin@topclues.in"
VITE_DEMO_SUPER_ADMIN_PASSWORD="<demo-password>"
VITE_DEMO_HR_EMAIL="demo.hr@topclues.in"
VITE_DEMO_HR_PASSWORD="<demo-password>"
VITE_DEMO_STAFF_EMAIL="demo.staff@topclues.in"
VITE_DEMO_STAFF_PASSWORD="<demo-password>"
```

The login page then shows a **Demo Access** section with one-click Super Admin, HR, and Staff entry. The navbar shows a **Demo Mode** badge so it is always obvious this is not production.

## 7. Production safety

On the production deployment:

- Leave `VITE_ENABLE_DEMO_LOGIN` unset (or `false`).
- Leave all `VITE_DEMO_*` variables unset.
- Keep Google OAuth as the only sign-in method.

With those variables absent, the demo buttons and the Demo Mode badge do not render at all.
