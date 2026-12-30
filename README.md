# Adda

A messaging app: accounts, friend requests, one-to-one and group chat, photos, and an admin panel.
Built with React, TypeScript, Tailwind and Supabase (Postgres, Auth, Realtime, Storage).

**Live: [adda-roan-sigma.vercel.app](https://adda-roan-sigma.vercel.app)**

![A group chat with replies and reactions](docs/screenshots/chat.png)

| On a phone | Admin panel |
|---|---|
| <img src="docs/screenshots/phone.png" alt="Friends as circles on a phone" width="260"> | <img src="docs/screenshots/admin.png" alt="Admin panel with the list of users" width="560"> |

## What it does

- Friends first: you can only message people who accepted your request.
- Friends and groups as circles, with search, unread counts, pinned chats and drafts.
- Groups, replies, reactions, photos, links, search, typing and "seen".
- Notifications that show who wrote, never the message. Any chat can be muted. Installs on a phone,
  and tells people once when a new version is out.
- Admins can restrict, suspend or delete accounts, but can read a message only after someone reports it.
- Anyone can delete their own account.

## How it works

- **The database enforces the rules, not the screens.** Every table is closed. The app can only call Postgres
  functions, and each one checks who is calling, so skipping the interface gains nothing.
- **Live updates carry no private data.** Realtime only says "this chat changed". The app then fetches the
  messages through the same checked functions.
- **Emails and notifications can't be abused.** Two small Edge Functions send them. Their addresses are public, so
  they ask the database who should get what, and the database answers once per account,
  message or app version.
- **Every push is tested** on GitHub: the build, the database rules including refused attempts, and two people
  signing up, becoming friends and chatting in real browsers on a temporary Supabase.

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
7. In the **Authentication** settings for email, turn on "Require current password when changing password".
   Reset links from "Forgot password?" still work.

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

1. Push the project to GitHub and import it in Vercel (Netlify and Cloudflare Pages work too).
2. Add the values from `.env` as environment variables, then deploy.
3. Set the Site URL from step 5 to the live address, and add it to the redirect URLs.

## Releasing

1. Raise `version` in `package.json` and `package-lock.json`, and describe the update for users at the top of `src/releases.json`:
   `summary` is the notification, `changes` the list on the "What's new" page.
2. Push to `main`.

When the tests pass and the new version is live, GitHub Actions tells everyone who turned notifications on, once per
version. Tapping the notification loads the new version and opens "What's new". Open apps also offer an "Update" button. For your own copy, change the two addresses at the end of
`.github/workflows/tests.yml`, and set `APP_URL` to your app's address in the Edge Function secrets.

## Security

Tables are closed to the API. The app can only call database functions, and each one checks who is
calling. `npm run test:db` proves the rules against a local Postgres (15 or newer):

```bash
PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:db
```

The two-person browser test needs Docker. It refuses to run against a real project:

```bash
npx supabase start
npx supabase status -o env --override-name api.url=VITE_SUPABASE_URL --override-name auth.publishable_key=VITE_SUPABASE_PUBLISHABLE_KEY > .env.production.local
npx playwright install chromium
npm run test:e2e
```

Delete `.env.production.local` afterwards, or your next build will point at the test Supabase.

The design and its reasoning are in `docs/design.md`.
