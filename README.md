# Adda

A messaging app: accounts, friend requests, one-to-one and group chat, photos, and an admin panel.
Built with React, TypeScript, Tailwind and Supabase (Postgres, Auth, Realtime, Storage).

## Set up

1. Create a project at [supabase.com](https://supabase.com/dashboard).
2. Open **SQL Editor** and run each file in `supabase/migrations/` once, in order.
3. Copy `.env.example` to `.env` and fill in the project URL and publishable key (Project Settings > API Keys).
   Never put the secret or service_role key here.
4. Start it (Node 22 or newer):

   ```bash
   npm install
   npm run dev
   ```

5. In **Authentication > URL Configuration**, set the Site URL to your app's address
   (`http://localhost:5173` while developing) and add it to the redirect URLs.
6. In **Realtime > Settings**, turn off "Allow public access".

## Welcome email

When someone confirms their account, the `welcome` Edge Function sends them "Welcome to Adda, <name>!" with Nodemailer.

1. Deploy it: `npx supabase functions deploy welcome --no-verify-jwt --project-ref YOUR-PROJECT`
2. In **Edge Functions > Secrets**, add `GMAIL_USER` (your Gmail address) and `GMAIL_APP_PASSWORD`
   (a Google app password, not your normal password).
3. In the SQL Editor, tell the database where the function is:

   ```sql
   select vault.create_secret('https://YOUR-PROJECT.supabase.co', 'project_url');
   ```

## Notifications

New messages are announced by the `push` Edge Function, to people who turned notifications on in their profile.

1. Make a key pair: `npx web-push generate-vapid-keys`
2. In **Edge Functions > Secrets**, add both as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Never share the private one.
3. Put the public key in `.env` as `VITE_VAPID_PUBLIC_KEY`, then restart the app.
4. Deploy the function: `npx supabase functions deploy push --no-verify-jwt --project-ref YOUR-PROJECT`
5. If you skipped the welcome email, run its step 3 (`project_url`) now.

They need `https`, or `localhost` while developing. On iPhone, people first add Adda to their home screen.

## Make yourself admin

Sign up in the app, then run this in the SQL Editor with your username and reload the app:

```sql
insert into public.admins select id from public.profiles where username = 'your_username';
```

A shield icon appears at the top. Nobody can become admin through the app itself.

## Before real people use it

- **Email:** Supabase's built-in email is for testing only. Add your own SMTP provider under
  Authentication > Emails, or sign-up and password-reset emails will not reach most people.
- **Pausing:** free Supabase projects pause after about a week of low activity.

## Deploy

Run `npm run build` and host `dist/` on Vercel, Netlify or Cloudflare Pages, with the two
values from `.env` set as environment variables. Routing files for Vercel and Netlify are included.
Then update the Site URL from step 5.

## Security

Tables are closed to the API. The app can only call database functions, and each one checks who is
calling. `npm run test:db` proves the rules against a local Postgres (15 or newer):

```bash
PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:db
```

The design and its reasoning are in `docs/design.md`.
