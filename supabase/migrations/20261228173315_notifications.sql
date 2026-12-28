-- Push notifications for new messages, and muting a chat.

alter table public.members add column muted boolean not null default false;
alter table public.messages add column notified boolean not null default false;

-- One row per device that turned notifications on.
create table public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) <= 1000),
  user_id uuid not null references public.profiles on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

-- ───────────── For the app ─────────────
create function public.set_muted(conv uuid, mute boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  update public.members set muted = mute where conversation_id = conv and user_id = uid;
  if not found then raise exception 'Not a member of this chat'; end if;
  perform private.signal(uid, 'conversation', conv);
end $$;

-- Our server will call this address, so accept only the browsers' own push services.
create function public.save_push_subscription(url text, key text, secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if url !~ '^https://([a-z0-9-]+\.)*(googleapis\.com|google\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)/' then
    raise exception 'Notifications are not supported in this browser';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (url, uid, key, secret)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  delete from public.push_subscriptions s where s.user_id = uid and s.endpoint not in (
    select k.endpoint from public.push_subscriptions k where k.user_id = uid order by k.created_at desc limit 10);
end $$;

-- Works even when suspended, so logging out always stops notifications on that device.
create function public.remove_push_subscription(url text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = url and user_id = auth.uid()
$$;

drop function public.my_conversations();
create function public.my_conversations() returns table
  (id uuid, kind text, title text, avatar_path text, other_id uuid, online boolean, is_owner boolean,
   can_send boolean, unread bigint, last_text text, last_sender uuid, last_at timestamptz, muted boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind,
    case when c.kind = 'group' then c.name else coalesce(o.display_name, 'Deleted user') end,
    o.avatar_path, o.id,
    o.id is not null and private.are_friends(me.uid, o.id) and o.last_seen > now() - interval '2 minutes',
    c.owner_id is not distinct from me.uid,
    private.can_send(c.id, me.uid),
    (select count(*) from public.messages x where x.conversation_id = c.id
      and x.created_at > m.last_read_at and x.sender_id is distinct from me.uid and x.deleted_at is null),
    case when l.id is null then null when l.deleted_at is not null then 'Message deleted'
         when l.body = '' then 'Photo' else left(l.body, 120) end,
    l.sender_id, coalesce(l.created_at, m.joined_at), m.muted
  from (select private.require_user() as uid) me
  join public.members m on m.user_id = me.uid
  join public.conversations c on c.id = m.conversation_id
  left join public.profiles o on c.kind = 'direct'
    and o.id = case when c.direct_a = me.uid then c.direct_b else c.direct_a end
  left join lateral (select * from public.messages x
    where x.conversation_id = c.id and (c.kind = 'direct' or x.created_at >= m.joined_at)
    order by x.id desc limit 1) l on true
  order by coalesce(l.created_at, m.joined_at) desc
$$;

-- ───────────── Sending ─────────────
-- After a new message, ask the "push" Edge Function to notify people. It gets only the message id.
create function private.request_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare project_url text;
begin
  if exists (select 1 from public.members m join public.push_subscriptions s on s.user_id = m.user_id
      where m.conversation_id = new.conversation_id and m.user_id <> new.sender_id and not m.muted) then
    select s.decrypted_secret into project_url from vault.decrypted_secrets s where s.name = 'project_url';
    if project_url is not null then
      perform net.http_post(url := project_url || '/functions/v1/push',
        body := jsonb_build_object('message_id', new.id), timeout_milliseconds := 15000);
    end if;
  end if;
  return new;
exception when others then
  raise warning 'notification failed: %', sqlerrm; -- must not lose the message
  return new;
end $$;
create trigger on_message_sent after insert on public.messages
  for each row execute function private.request_push();

-- Who to notify. Answers once per new message, so calling the function again sends nothing.
create function public.claim_push(msg bigint) returns table
  (conversation_id uuid, sender text, group_name text, endpoint text, p256dh text, auth text)
language sql security definer set search_path = '' as $$
  with claimed as (
    update public.messages m set notified = true
      where m.id = msg and not m.notified and m.deleted_at is null and m.created_at > now() - interval '5 minutes'
      returning m.conversation_id, m.sender_id)
  select c.id, p.display_name, c.name, s.endpoint, s.p256dh, s.auth
  from claimed x
  join public.conversations c on c.id = x.conversation_id
  join public.profiles p on p.id = x.sender_id
  join public.members m on m.conversation_id = c.id and m.user_id <> x.sender_id and not m.muted
  join public.push_subscriptions s on s.user_id = m.user_id
  where private.status_of(m.user_id) <> 'suspended'
$$;

-- Devices that no longer accept notifications.
create function public.drop_push_subscriptions(urls text[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = any (urls)
$$;

-- ───────────── Permissions ─────────────
revoke execute on function public.set_muted(uuid, boolean), public.save_push_subscription(text, text, text),
  public.remove_push_subscription(text), public.my_conversations(), public.claim_push(bigint),
  public.drop_push_subscriptions(text[]), private.request_push() from public, anon, authenticated;
grant execute on function public.set_muted(uuid, boolean), public.save_push_subscription(text, text, text),
  public.remove_push_subscription(text), public.my_conversations() to authenticated;
grant execute on function public.claim_push(bigint), public.drop_push_subscriptions(text[]) to service_role;
