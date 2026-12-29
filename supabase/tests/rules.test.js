// Proves the rules inside the database. Creates and drops its own test database.
// Run: PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:db
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import pg from 'pg'

const name = 'adda_test_' + process.pid
const here = new URL('.', import.meta.url)
let root, db
const ids = {}

before(async () => {
  root = new pg.Client({ database: 'postgres' }); await root.connect()
  await root.query(`create database ${name}`)
  db = new pg.Client({ database: name }); await db.connect()
  await db.query(readFileSync(new URL('stubs.sql', here), 'utf8'))
  const dir = new URL('../migrations/', here)
  for (const f of readdirSync(dir).sort()) await db.query(readFileSync(new URL(f, dir), 'utf8'))
  for (const u of ['ana', 'ben', 'cat', 'dan', 'boss']) {
    const r = await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
      [u + '@x.test', { username: u, display_name: u.toUpperCase() }])
    ids[u] = r.rows[0].id
  }
  await db.query('insert into admins values ($1)', [ids.boss])
})
after(async () => { await db.end(); await root.query(`drop database ${name}`); await root.end() })

// Runs SQL exactly as a logged-in user's API call would. who = null means logged out.
async function as(who, sql, args = [], topic = '') {
  await db.query('begin')
  try {
    await db.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('realtime.topic', $2, true)`,
      [who ? ids[who] : '', topic])
    await db.query(`set local role ${who ? 'authenticated' : 'anon'}`)
    const r = await db.query(sql, args)
    await db.query('commit')
    return r.rows
  } catch (e) { await db.query('rollback'); throw e }
}
const call = async (who, fn, ...a) => (await as(who, `select * from ${fn}(${a.map((_, i) => '$' + (i + 1))})`, a))
const val = async (...a) => Object.values((await call(...a))[0])[0]
const refused = (p, re) => assert.rejects(p, re)
const befriend = async (a, b) => {
  await call(a, 'send_friend_request', ids[b]); await call(b, 'respond_friend_request', ids[a], true)
}
let dm, group

test('tables are closed to direct access', async () => {
  const { rows } = await db.query(`select tablename from pg_tables where schemaname = 'public'`)
  assert.equal(rows.length, 13)
  for (const { tablename } of rows) for (const who of [null, 'ana', 'boss']) {
    await refused(as(who, `select * from ${tablename}`), /permission denied/)
    await refused(as(who, `delete from ${tablename}`), /permission denied/)
  }
  await refused(as('ana', `insert into admins values ($1)`, [ids.ana]), /permission denied/)
})

test('logged-out visitors can only check a username', async () => {
  assert.equal(await val(null, 'username_available', 'ana'), false)
  assert.equal(await val(null, 'username_available', 'newone'), true)
  const { rows } = await db.query(`select p.oid::regprocedure::text f from pg_proc p
    where pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')`)
  assert.deepEqual(rows.map(r => r.f), ['username_available(text)'])
})

test('private helpers cannot be called to fake things', async () => {
  await refused(as('ana', `select private.log('x','y')`), /permission denied/)
  await refused(as('ana', `select private.signal($1,'x')`, [ids.ben]), /permission denied/)
})

test('chat opens only after the friend request is accepted', async () => {
  await refused(call('ana', 'open_direct', ids.ben), /accept your friend request/)
  await call('ana', 'send_friend_request', ids.ben)
  await refused(call('ana', 'open_direct', ids.ben), /accept your friend request/)
  await refused(call('ana', 'respond_friend_request', ids.ben, true), /no longer exists/) // cannot accept own request
  await call('ben', 'respond_friend_request', ids.ana, true)
  dm = await val('ana', 'open_direct', ids.ben)
  assert.equal(await val('ben', 'open_direct', ids.ana), dm)
  await call('ana', 'send_message', dm, 'hello ben')
  const [c] = await call('ben', 'my_conversations')
  assert.equal(c.last_text, 'hello ben'); assert.equal(Number(c.unread), 1)
  await call('ben', 'mark_read', dm)
  assert.equal(Number((await call('ben', 'my_conversations'))[0].unread), 0)
})

test('declining removes the request', async () => {
  await call('dan', 'send_friend_request', ids.ana)
  await call('ana', 'respond_friend_request', ids.dan, false)
  assert.equal((await call('ana', 'my_people')).length, 1)
})

test('requests sent both ways become a friendship', async () => {
  await call('cat', 'send_friend_request', ids.ana); await call('ana', 'send_friend_request', ids.cat)
  assert.equal((await call('ana', 'my_people')).find(p => p.id === ids.cat).relation, 'friend')
})

test('outsiders, including the admin, cannot read or write a private chat', async () => {
  for (const who of ['cat', 'boss']) {
    assert.equal((await call(who, 'get_messages', dm)).length, 0)
    assert.equal((await call(who, 'conversation_members', dm)).length, 0)
    await refused(call(who, 'send_message', dm, 'hi'), /cannot send/)
  }
})

test('only the author edits or deletes a message', async () => {
  const id = await val('ana', 'send_message', dm, 'typo')
  await refused(call('ben', 'edit_message', id, 'hacked'), /cannot edit/)
  await refused(call('ben', 'delete_message', id), /cannot delete/)
  await call('ana', 'edit_message', id, 'fixed')
  await call('ana', 'delete_message', id)
  const m = (await call('ben', 'get_messages', dm)).find(x => x.id === id)
  assert.equal(m.deleted, true); assert.equal(m.body, '')
})

test('unfriending and blocking stop messages but keep history', async () => {
  await call('ben', 'remove_friend', ids.ana)
  await refused(call('ana', 'send_message', dm, 'still there?'), /cannot send/)
  assert.ok((await call('ana', 'get_messages', dm)).length > 0)
  await call('ben', 'block_user', ids.ana)
  await refused(call('ana', 'send_friend_request', ids.ben), /not available/)
  assert.equal((await call('ana', 'search_users', 'ben')).length, 0)
  await refused(call('ana', 'unblock_user', ids.ben).then(() => call('ana', 'send_friend_request', ids.ben)), /not available/)
  await call('ben', 'unblock_user', ids.ana)
  await befriend('ana', 'ben')
  await call('ana', 'send_message', dm, 'back again')
})

test('groups: only friends can be added, only the owner manages', async () => {
  await refused(call('ana', 'create_group', 'G', [ids.dan]), /only your own friends/)
  await refused(call('ana', 'create_group', '  ', [ids.ben]), /Group name/)
  group = await val('ana', 'create_group', 'Tea', [ids.ben])
  await call('ana', 'send_message', group, 'before cat')
  await refused(call('ben', 'rename_group', group, 'X'), /owner/)
  await refused(call('ben', 'add_group_members', group, [ids.ana]), /owner/)
  await refused(call('ben', 'remove_group_member', group, ids.ana), /owner/)
  await call('ana', 'add_group_members', group, [ids.cat])
  assert.equal((await call('cat', 'get_messages', group)).length, 0) // joined later
  await call('ben', 'send_message', group, 'hi cat') // ben and cat are not friends
  assert.equal((await call('cat', 'get_messages', group))[0].body, 'hi cat')
  await refused(call('ana', 'remove_group_member', dm, ids.ana), /Not a member of this group/)
})

test('replies: only to a message you can see, in the same chat', async () => {
  const see = async (who, id) => (await call(who, 'get_messages', group)).find(m => m.id === id)
  const early = (await call('ana', 'get_messages', group)).find(m => m.body === 'before cat').id
  const elsewhere = (await call('ben', 'get_messages', dm))[0].id
  await refused(call('ben', 'send_message', group, 'x', null, elsewhere), /cannot reply/)
  await refused(call('cat', 'send_message', group, 'x', null, early), /cannot reply/) // sent before cat joined
  const id = await val('ben', 'send_message', group, 'me too', null, early)
  const ben = await see('ben', id), cat = await see('cat', id)
  assert.equal(ben.reply_to, early); assert.equal(ben.reply_name, 'ANA'); assert.equal(ben.reply_body, 'before cat')
  assert.equal(cat.reply_to, early); assert.equal(cat.reply_name, null); assert.equal(cat.reply_body, null)
  const answer = await val('cat', 'send_message', group, 'why?', null, id)
  await call('ben', 'delete_message', id)
  assert.equal((await see('cat', answer)).reply_body, 'Message deleted')
  await refused(call('cat', 'send_message', group, 'x', null, id), /cannot reply/)
})

test('reactions: one per person, only on messages you can see', async () => {
  const all = await call('ana', 'get_messages', group)
  const id = all.find(m => m.body === 'hi cat').id, early = all.find(m => m.body === 'before cat').id
  const seen = async who => (await call(who, 'get_messages', group)).find(m => m.id === id).reactions
  assert.deepEqual(await seen('ana'), [])
  await refused(call('dan', 'toggle_reaction', id, '👍'), /cannot react/)
  await refused(call('cat', 'toggle_reaction', early, '👍'), /cannot react/)
  await refused(call('cat', 'toggle_reaction', id, 'rude'), /reactions_emoji_check/)
  await call('cat', 'toggle_reaction', id, '👍'); await call('ben', 'toggle_reaction', id, '👍')
  assert.deepEqual(await seen('ana'), [{ emoji: '👍', count: 2, mine: false }])
  await call('cat', 'toggle_reaction', id, '😂') // replaces the first one
  assert.deepEqual((await seen('cat')).find(r => r.mine), { emoji: '😂', count: 1, mine: true })
  await call('cat', 'toggle_reaction', id, '😂') // same again removes it
  assert.deepEqual(await seen('cat'), [{ emoji: '👍', count: 1, mine: false }])
  const gone = await val('ben', 'send_message', group, 'oops')
  await call('ben', 'delete_message', gone)
  await refused(call('cat', 'toggle_reaction', gone, '👍'), /cannot react/)
})

test('owner leaving hands over the group; a removed member loses access', async () => {
  await call('ana', 'remove_group_member', group, ids.ana)
  assert.equal((await call('ana', 'get_messages', group)).length, 0)
  const owner = (await call('ben', 'conversation_members', group)).find(m => m.is_owner)
  assert.equal(owner.id, ids.ben)
})

test('normal users cannot use any admin function', async () => {
  const { rows } = await db.query(`select proname, pronargs, proargtypes::regtype[]::text[] t from pg_proc
    where pronamespace = 'public'::regnamespace and proname like 'admin%'`)
  assert.equal(rows.length, 10)
  for (const f of rows) for (const who of ['ana', null])
    await assert.rejects(as(who, `select * from ${f.proname}(${f.t.map(t => 'null::' + t)})`), /Admins only|permission denied/, `${who} ${f.proname}`)
  for (const fn of ['admin_users', 'admin_groups', 'admin_reports', 'admin_activity']) await refused(call('ana', fn), /Admins only/)
})

test('restricted: can read, cannot write or reach people', async () => {
  await call('boss', 'admin_set_status', [ids.ana, ids.cat], 'restricted', 'spam', 24)
  assert.equal((await val('ana', 'my_account')).status, 'restricted')
  assert.equal((await val('cat', 'my_account')).status, 'restricted')
  assert.ok((await call('ana', 'get_messages', dm)).length > 0)
  for (const p of [['send_message', dm, 'x'], ['send_friend_request', ids.dan], ['create_group', 'g', []],
    ['update_profile', 'n', null], ['edit_message', 1, 'x'], ['toggle_reaction', 1, '👍']])
    await refused(call('ana', ...p), /restricted/)
  await db.query(`update account_limits set until = now() - interval '1 minute' where user_id = $1`, [ids.ana])
  await call('ana', 'send_message', dm, 'restriction expired')
  await call('boss', 'admin_set_status', [ids.cat], 'active')
  assert.equal((await val('cat', 'my_account')).status, 'active')
})

test('suspended: locked out until restored', async () => {
  await call('boss', 'admin_set_status', [ids.ben], 'suspended', 'abuse')
  const me = await val('ben', 'my_account')
  assert.equal(me.status, 'suspended'); assert.equal(me.reason, 'abuse')
  for (const p of [['get_messages', dm], ['my_conversations'], ['my_people'], ['search_users', 'ana'], ['send_message', dm, 'x']])
    await refused(call('ben', ...p), /suspended/)
  await call('boss', 'admin_set_status', [ids.ben], 'active')
  await call('ben', 'get_messages', dm)
})

test('admins cannot limit or delete admins', async () => {
  await refused(call('boss', 'admin_set_status', [ids.boss], 'suspended'), /admin account/)
  await refused(call('boss', 'admin_delete_user', ids.boss), /admin account/)
})

test('admin reads a chat only through a report, and it is logged', async () => {
  const id = await val('ben', 'send_message', dm, 'nasty words')
  await refused(call('cat', 'report_message', id, 'x'), /not available/)
  await refused(call('ben', 'report_message', id, 'x'), /own message/)
  await call('ana', 'report_message', id, 'insult')
  const [r] = await call('boss', 'admin_reports')
  assert.equal(r.body, 'nasty words'); assert.equal(r.reported, 'ben')
  const ctx = await call('boss', 'admin_report_context', r.id)
  assert.ok(ctx.length <= 21 && ctx.some(m => m.reported))
  assert.equal((await call('boss', 'admin_activity'))[0].action, 'Opened reported chat')
  await call('boss', 'admin_resolve_report', r.id, true)
  const m = (await call('ana', 'get_messages', dm))[0]
  assert.equal(m.removed_by_admin, true); assert.equal(m.body, '')
  assert.equal((await call('boss', 'admin_reports')).length, 0)
})

test('deleting a reported message keeps the evidence', async () => {
  const id = await val('ben', 'send_message', dm, 'evidence')
  await call('ana', 'report_message', id, 'bad'); await call('ben', 'delete_message', id)
  assert.equal((await call('boss', 'admin_reports'))[0].body, 'evidence')
})

test('image files follow the same rules as messages', async () => {
  const put = (who, p, b = 'chat-images') => as(who, `insert into storage.objects (bucket_id, name) values ($1, $2)`, [b, p])
  const see = async (who, p) => (await as(who, `select 1 from storage.objects where name = $1`, [p])).length
  const path = `${dm}/${ids.ana}/a.png`
  await put('ana', path)
  assert.equal(await see('ben', path), 0) // not sent yet
  await refused(put('cat', `${dm}/${ids.cat}/a.png`), /row-level security/)
  await refused(put('ben', `${dm}/${ids.ana}/b.png`), /row-level security/)
  await refused(call('ben', 'send_message', dm, '', path), /Invalid image/)
  const id = await val('ana', 'send_message', dm, '', path)
  assert.equal(await see('ben', path), 1)
  assert.equal(await see('cat', path), 0); assert.equal(await see('boss', path), 0)
  await call('ben', 'report_message', id, 'bad photo')
  assert.equal(await see('boss', path), 1)
  await refused(put('ana', `${ids.ben}/x.png`, 'avatars'), /row-level security/)
  await put('ana', `${ids.ana}/x.png`, 'avatars')
})

test('live channels: own signals and member chats only', async () => {
  const join = async (who, t) => (await as(who, `select count(*)::int n from realtime.messages where topic = realtime.topic()`, [], t))[0].n
  const type = (who, t) => as(who, `insert into realtime.messages (topic, extension) values ($1, 'broadcast')`, [t], t)
  assert.ok(await join('ana', 'user:' + ids.ana) > 0)
  assert.equal(await join('ben', 'user:' + ids.ana), 0)
  await type('ana', 'chat:' + dm)
  await refused(type('cat', 'chat:' + dm), /row-level security/)
  await refused(type('ben', 'user:' + ids.ana), /row-level security/)
  const { rows } = await db.query(`select distinct k from realtime.messages, jsonb_object_keys(payload) k`)
  assert.deepEqual(rows.map(r => r.k).sort(), ['conversation_id', 'kind']) // no message text
})

test('sending too fast is stopped', async () => {
  await refused((async () => { for (let i = 0; i < 25; i++) await call('ana', 'send_message', dm, 'x' + i) })(), /too fast/)
})

test('welcome email: asked for once, when the account is confirmed', async () => {
  const confirm = who => db.query('update auth.users set email_confirmed_at = now() where id = $1', [ids[who]])
  const sent = async () => (await db.query('select url, body from net.sent')).rows
  const claim = async who => (await db.query('select * from claim_welcome($1)', [ids[who]])).rows
  await confirm('cat') // no project_url saved yet: nothing to call, but confirming still works
  assert.deepEqual(await sent(), [])
  await db.query(`insert into vault.decrypted_secrets values ('project_url', 'https://x.test')`)
  assert.deepEqual(await claim('dan'), []) // not confirmed
  await confirm('dan'); await confirm('dan')
  assert.deepEqual(await sent(), [{ url: 'https://x.test/functions/v1/welcome', body: { user_id: ids.dan } }])
  for (const who of [null, 'dan', 'boss']) await refused(call(who, 'claim_welcome', ids.dan), /permission denied/)
  assert.deepEqual(await claim('dan'), [{ email: 'dan@x.test', display_name: 'DAN', username: 'dan' }])
  assert.deepEqual(await claim('dan'), []) // only once
  await db.query(`update vault.decrypted_secrets set decrypted_secret = 'broken'`)
  await confirm('ana') // a failed request must not stop someone confirming
  assert.ok((await db.query('select email_confirmed_at t from auth.users where id = $1', [ids.ana])).rows[0].t)
})

test('notifications: reach the other members once, unless muted or suspended', async () => {
  const phone = 'https://fcm.googleapis.com/fcm/send/cat-phone', laptop = 'https://updates.push.services.mozilla.com/wpush/ben'
  const say = async who => val(who, 'send_message', group, 'ping')
  const asked = async () => (await db.query('delete from net.sent returning url, body')).rows
  const claim = async id => (await db.query('select * from claim_push($1)', [id])).rows
  await db.query(`update vault.decrypted_secrets set decrypted_secret = 'https://x.test'`); await asked()
  await say('ben'); assert.deepEqual(await asked(), []) // nobody turned notifications on
  for (const bad of ['https://evil.test/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x'])
    await refused(call('cat', 'save_push_subscription', bad, 'key', 'secret'), /not supported/)
  await call('cat', 'save_push_subscription', phone, 'key', 'secret')
  await call('ben', 'save_push_subscription', laptop, 'key', 'secret')

  const id = await say('ben')
  assert.deepEqual(await asked(), [{ url: 'https://x.test/functions/v1/push', body: { message_id: Number(id) } }])
  for (const who of [null, 'cat', 'boss']) {
    await refused(call(who, 'claim_push', id), /permission denied/)
    await refused(call(who, 'drop_push_subscriptions', [phone]), /permission denied/)
  }
  assert.deepEqual(await claim(id), [{ conversation_id: group, sender: 'BEN', group_name: 'Tea', endpoint: phone, p256dh: 'key', auth: 'secret' }])
  assert.deepEqual(await claim(id), []) // only once

  await refused(call('dan', 'set_muted', group, true), /Not a member/)
  await call('cat', 'set_muted', group, true)
  assert.equal((await call('cat', 'my_conversations')).find(c => c.id === group).muted, true)
  assert.equal((await call('ben', 'my_conversations')).find(c => c.id === group).muted, false)
  assert.deepEqual(await claim(await say('ben')), []); assert.deepEqual(await asked(), [])
  await call('cat', 'set_muted', group, false)

  const old = await say('ben')
  await db.query(`update messages set created_at = now() - interval '1 hour' where id = $1`, [old])
  assert.deepEqual(await claim(old), [])
  const late = await say('ben')
  await call('boss', 'admin_set_status', [ids.cat], 'suspended')
  assert.deepEqual(await claim(late), [])
  await call('boss', 'admin_set_status', [ids.cat], 'active')

  await call('ben', 'remove_push_subscription', phone) // not ben's: stays
  assert.equal((await claim(await say('ben'))).length, 1)
  await call('ben', 'save_push_subscription', phone, 'key2', 'secret2') // same device, new login
  assert.deepEqual(await claim(await say('ben')), [])
  await call('ben', 'remove_push_subscription', phone)
  await db.query('select drop_push_subscriptions($1)', [[laptop]])
  assert.equal((await db.query('select 1 from push_subscriptions')).rows.length, 0)

  await call('cat', 'save_push_subscription', phone, 'key', 'secret')
  await db.query(`update vault.decrypted_secrets set decrypted_secret = 'broken'`)
  assert.ok(await say('ben')) // a failed notification must not lose the message
})

test('inbox: pinned chats come first for me only, and my last message shows when everyone has read it', async () => {
  const inbox = async (who, id) => (await call(who, 'my_conversations')).find(c => c.id === id)
  await db.query(`update messages set created_at = created_at - interval '1 minute'`) // not "too fast"
  const old = await val('ana', 'create_group', 'Old', [ids.ben]), busy = await val('ana', 'create_group', 'Busy', [ids.ben, ids.cat])
  assert.equal((await call('ana', 'my_conversations'))[0].id, busy)
  await refused(call('dan', 'set_pinned', old, true), /Not a member/)
  await refused(call(null, 'set_pinned', old, true), /permission denied/)
  await call('ana', 'set_pinned', old, true)
  const [first] = await call('ana', 'my_conversations')
  assert.equal(first.id, old); assert.equal(first.pinned, true)
  assert.equal((await inbox('ben', old)).pinned, false)
  await call('ana', 'set_pinned', old, false)
  assert.equal((await call('ana', 'my_conversations'))[0].id, busy)

  assert.equal((await inbox('ana', busy)).seen, false) // nothing sent yet
  await call('ana', 'send_message', busy, 'who read this?')
  await call('ben', 'mark_read', busy)
  assert.equal((await inbox('ana', busy)).seen, false) // cat has not read it
  await call('cat', 'mark_read', busy)
  assert.equal((await inbox('ana', busy)).seen, true)
  assert.equal((await inbox('ben', busy)).seen, false) // only for the sender
  await db.query('delete from conversations where id = any ($1)', [[old, busy]])
})

test('profile: people I chat with see my "About", and friends are told when I change it', async () => {
  const told = async () => (await db.query(`delete from realtime.messages where event = 'changed' returning topic, payload ->> 'kind' kind`)).rows.map(r => `${r.topic} ${r.kind}`).sort()
  const about = async () => (await call('ben', 'conversation_members', dm)).find(m => m.id === ids.ana).about
  assert.equal((await val('ana', 'my_account')).about, '')
  await told()
  await call('ana', 'update_profile', 'ANA', null, '  Tea first  ')
  const heard = await told()
  assert.ok(heard.includes(`user:${ids.ana} account`)); assert.ok(heard.includes(`user:${ids.ben} friends`))
  assert.ok(!heard.some(t => t.includes(ids.dan))) // not a friend
  assert.equal((await val('ana', 'my_account')).about, 'Tea first'); assert.equal(await about(), 'Tea first')
  await call('ana', 'update_profile', 'ANA', null) // an app from before "About" leaves it alone
  assert.equal(await about(), 'Tea first')
  await refused(call('ana', 'update_profile', 'ANA', null, 'x'.repeat(140)), /139/)
  await refused(call('ana', 'update_profile', 'ANA', ids.ben + '/x.jpg', ''), /Invalid photo/)
  await refused(call(null, 'update_profile', 'X', null, ''), /permission denied/)
  assert.equal((await call('dan', 'conversation_members', dm)).length, 0)
  await call('ana', 'update_profile', 'ANA', null, '')
  assert.equal(await about(), '')
})

test('a new version is announced once, to every device except suspended accounts', async () => {
  const claim = async v => (await db.query('select endpoint from claim_release($1) order by 1', [v])).rows.map(r => r.endpoint)
  const [ben, cat] = ['https://fcm.googleapis.com/fcm/send/ben-v', 'https://fcm.googleapis.com/fcm/send/cat-v']
  await db.query('delete from push_subscriptions')
  await call('ben', 'save_push_subscription', ben, 'key', 'secret'); await call('cat', 'save_push_subscription', cat, 'key', 'secret')
  for (const who of [null, 'ben', 'boss']) await refused(call(who, 'claim_release', '9.0.0'), /permission denied/)
  assert.deepEqual(await claim('1.0.0'), []) // was live before announcements existed
  assert.deepEqual(await claim('9.0.0'), [ben, cat])
  assert.deepEqual(await claim('9.0.0'), []) // only once
  await call('boss', 'admin_set_status', [ids.cat], 'suspended')
  assert.deepEqual(await claim('9.0.1'), [ben])
  await call('boss', 'admin_set_status', [ids.cat], 'active')
  await refused(claim('latest'), /violates check/)
  await db.query('delete from push_subscriptions')
})

test('deleting an account keeps the chat for the other person', async () => {
  await call('boss', 'admin_delete_user', ids.ben)
  const [c] = await call('ana', 'my_conversations')
  assert.equal(c.title, 'Deleted user'); assert.equal(c.can_send, false)
  assert.equal((await call('ana', 'get_messages', dm)).length, 21)
  assert.equal((await call('cat', 'conversation_members', group)).find(m => m.is_owner).id, ids.cat)
})

test('deleting your own account: only yours, only when you type your username', async () => {
  await befriend('cat', 'dan')
  const own = await val('cat', 'create_group', 'Cats', [ids.dan])
  await refused(call(null, 'delete_my_account', 'cat'), /permission denied/)
  await refused(call('cat', 'delete_my_account', 'dan'), /does not match/)
  await refused(call('boss', 'delete_my_account', 'boss'), /admin account/)
  await call('boss', 'admin_set_status', [ids.cat], 'suspended')
  await refused(call('cat', 'delete_my_account', 'cat'), /suspended/)
  await call('boss', 'admin_set_status', [ids.cat], 'active')
  await refused(as('cat', 'select private.delete_account($1)', [ids.dan]), /permission denied/)

  await call('cat', 'delete_my_account', 'Cat ')
  assert.equal((await db.query('select 1 from auth.users where id = $1', [ids.cat])).rows.length, 0)
  assert.equal(await val('cat', 'my_account'), null)
  assert.equal((await call('dan', 'conversation_members', own)).find(m => m.is_owner).id, ids.dan) // group goes on
  assert.equal((await db.query('select 1 from auth.users where id = $1', [ids.dan])).rows.length, 1)
})
