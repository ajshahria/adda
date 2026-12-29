# Adda: messaging app design (27 Dec 2026)

"Adda" is a working name. Change it in `src/config.ts` and `index.html`.

## Intent
A real, portfolio-quality messaging app. People create accounts, become friends, then chat.
Friends can form groups. All chats are stored in a database. One admin controls the platform.

## Goals
- Friends first: a direct chat only accepts messages while two people are friends.
- Every rule is enforced in the database, not only hidden in the interface.
- The admin can pick any account (or several) and restrict, suspend, restore or delete it.

## Not in version 1
Voice/video calls, native apps, end-to-end encryption.

## Must not happen
- A non-friend, blocked or restricted user gets a message through by calling the API directly.
- The admin silently reads private chats that nobody reported.

## Approaches considered
1. **React + Supabase (picked by Omor).** Login, Postgres, realtime and storage in one free service.
2. Laravel + Reverb + React. Strong fit with existing PHP skill, but needs an always-on server.
3. Next.js + Socket.io. Same server need, and no built-in login or storage.

## Rules
| Area | Rule |
|---|---|
| Friends | Request, then accept or decline. Unfriending or blocking stops messages, history stays. |
| Groups | You can add only your own friends. The owner renames, adds and removes. If the owner leaves, the longest-standing member becomes owner. New members see messages from when they joined. |
| Replies, reactions | Only on messages you can see, in chats you can write in. A quote is hidden from members who joined after the original. One reaction per person per message. |
| Notifications | Off until turned on, per device. They show who wrote and in which chat, never the text. None for muted chats, suspended people or your own messages. Logging out turns them off on that device. |
| Restricted | Can log in, read, leave groups, block and report. Cannot send, edit, add friends or make groups. Optional end date. |
| Suspended | Locked out of everything until restored. Optional end date. |
| Deleted | By an admin, or by the person themselves after typing their username. Account is removed. Their messages remain as "Deleted user". Admin accounts cannot be deleted in the app. |
| Admin | Sees only reported messages plus 10 messages either side. Opening one is logged. Admins cannot act on admins. |

## Build decisions (Claude's calls)
- Tables have RLS on, no policies and no grants. The app reaches data only through database
  functions that check the caller. One door is easier to audit and test than many.
- Realtime carries signals ("chat X changed"), never message text. The app then fetches through the functions.
- "Online" means active in the last 2 minutes, visible to friends only.
- The admin flag is set with one SQL command, so nobody can become admin through the app.

## Build plan
1. Migration: tables, helpers, functions, storage and realtime rules.
2. Database tests: each rule above, including refused attempts.
3. React app: login, friends, chat, groups, profile.
4. Admin panel: users, reports, groups, activity log.
5. Browser test with several users, then package.
