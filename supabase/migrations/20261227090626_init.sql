-- Adda: full schema. Run once on a new Supabase project.
-- Tables are closed to the API. All access goes through the functions below.

create schema if not exists private;

-- ───────────── Tables ─────────────
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_path text,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.admins (
  user_id uuid primary key references public.profiles on delete cascade
);

-- No row (or an expired row) means the account is active.
create table public.account_limits (
  user_id uuid primary key references public.profiles on delete cascade,
  status text not null check (status in ('restricted', 'suspended')),
  reason text,
  until timestamptz,
  created_at timestamptz not null default now()
);

create table public.friendships (
  user_a uuid not null references public.profiles on delete cascade,
  user_b uuid not null references public.profiles on delete cascade,
  requested_by uuid not null references public.profiles on delete cascade,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b),
  check (requested_by in (user_a, user_b))
);
create index on public.friendships (user_b);
create index on public.friendships (requested_by);

create table public.blocks (
  blocker uuid not null references public.profiles on delete cascade,
  blocked uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index on public.blocks (blocked);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct', 'group')),
  name text check (name is null or char_length(name) between 1 and 60),
  owner_id uuid references public.profiles on delete set null,
  direct_a uuid references public.profiles on delete set null,
  direct_b uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  unique (direct_a, direct_b),
  check (kind = 'direct' or name is not null)
);
create index on public.conversations (owner_id);
create index on public.conversations (direct_b);

create table public.members (
  conversation_id uuid not null references public.conversations on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index on public.members (user_id);

create table public.messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations on delete cascade,
  sender_id uuid references public.profiles on delete set null,
  body text not null default '' check (char_length(body) <= 4000),
  image_path text,
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  deleted_at timestamptz,
  removed_by_admin boolean not null default false
);
create index on public.messages (conversation_id, id desc);
create index on public.messages (sender_id, created_at desc);
create index on public.messages (image_path) where image_path is not null;

-- Keeps a copy, so deleting a message does not destroy the evidence.
create table public.reports (
  id bigint generated always as identity primary key,
  message_id bigint references public.messages on delete set null,
  conversation_id uuid references public.conversations on delete set null,
  reporter_id uuid references public.profiles on delete set null,
  reported_id uuid references public.profiles on delete set null,
  body text not null,
  image_path text,
  reason text not null check (char_length(reason) between 1 and 500),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);
create index on public.reports (conversation_id);
create index on public.reports (reporter_id);
create index on public.reports (reported_id);

create table public.admin_log (
  id bigint generated always as identity primary key,
  admin_name text not null,
  action text not null,
  target text not null,
  detail text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.admins enable row level security;
alter table public.account_limits enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.conversations enable row level security;
alter table public.members enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.admin_log enable row level security;

-- ───────────── Private helpers ─────────────
create function private.status_of(uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select l.status from public.account_limits l
    where l.user_id = uid and (l.until is null or l.until > now())), 'active')
$$;

-- The caller, if logged in and not suspended. Reading needs this.
create function private.require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from public.profiles p where p.id = uid) then
    raise exception 'Please log in first';
  end if;
  if private.status_of(uid) = 'suspended' then
    raise exception 'Your account is suspended';
  end if;
  return uid;
end $$;

-- The caller, if fully active. Writing to other people needs this.
create function private.require_active() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if private.status_of(uid) <> 'active' then
    raise exception 'Your account is restricted';
  end if;
  return uid;
end $$;

create function private.require_admin() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if not exists (select 1 from public.admins a where a.user_id = uid) then
    raise exception 'Admins only';
  end if;
  return uid;
end $$;

create function private.are_friends(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendships f
    where f.user_a = least(x, y) and f.user_b = greatest(x, y) and f.accepted_at is not null)
$$;

create function private.is_blocked(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks b
    where (b.blocker = x and b.blocked = y) or (b.blocker = y and b.blocked = x))
$$;

create function private.is_member(conv uuid, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.conversation_id = conv and m.user_id = uid)
$$;

create function private.can_send(conv uuid, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.status_of(uid) = 'active' and private.is_member(conv, uid) and exists (
    select 1 from public.conversations c where c.id = conv and (
      c.kind = 'group'
      or (private.are_friends(c.direct_a, c.direct_b) and not private.is_blocked(c.direct_a, c.direct_b))))
$$;

create function private.log(action text, target text, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_log (admin_name, action, target, detail)
  select p.username, action, target, detail from public.profiles p where p.id = auth.uid()
$$;

-- Tells one user's open app that something changed. Never contains message text.
create function private.signal(uid uuid, kind text, conv uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if uid is null then return; end if;
  perform realtime.send(jsonb_build_object('kind', kind, 'conversation_id', conv),
    'changed', 'user:' || uid::text, true);
exception when others then
  raise warning 'realtime signal failed: %', sqlerrm; -- a failed signal must not lose a message
end $$;

create function private.signal_members(conv uuid, kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  for m in select user_id from public.members where conversation_id = conv loop
    perform private.signal(m.user_id, kind, conv);
  end loop;
end $$;

-- ───────────── New accounts ─────────────
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uname text := lower(coalesce(new.raw_user_meta_data ->> 'username', ''));
begin
  if uname !~ '^[a-z0-9_]{3,20}$' then
    uname := 'user_' || substr(replace(new.id::text, '-', ''), 1, 12);
  end if;
  insert into public.profiles (id, username, display_name) values (new.id, uname,
    coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 40), ''), uname));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function public.username_available(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select lower(name) ~ '^[a-z0-9_]{3,20}$'
    and not exists (select 1 from public.profiles p where p.username = lower(name))
$$;

-- ───────────── My account ─────────────
-- Works even when suspended, so the app can explain why.
create function public.my_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
    'avatar_path', p.avatar_path, 'status', private.status_of(p.id),
    'reason', l.reason, 'until', l.until,
    'is_admin', exists (select 1 from public.admins a where a.user_id = p.id))
  from public.profiles p
  left join public.account_limits l on l.user_id = p.id and (l.until is null or l.until > now())
  where p.id = auth.uid()
$$;

create function public.heartbeat() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set last_seen = now() where id = auth.uid()
$$;

create function public.update_profile(new_name text, new_avatar text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_active();
begin
  if char_length(btrim(new_name)) not between 1 and 40 then
    raise exception 'Name must be 1 to 40 characters';
  end if;
  if new_avatar is not null and new_avatar not like uid::text || '/%' then
    raise exception 'Invalid photo';
  end if;
  update public.profiles set display_name = btrim(new_name), avatar_path = new_avatar where id = uid;
end $$;

-- ───────────── Friends ─────────────
create function public.my_people() returns table
  (id uuid, username text, display_name text, avatar_path text, relation text, online boolean)
language sql stable security definer set search_path = '' as $$
  with me as (select private.require_user() as uid)
  select p.id, p.username, p.display_name, p.avatar_path,
    case when f.accepted_at is not null then 'friend'
         when f.requested_by = me.uid then 'outgoing' else 'incoming' end,
    f.accepted_at is not null and p.last_seen > now() - interval '2 minutes'
  from me join public.friendships f on me.uid in (f.user_a, f.user_b)
  join public.profiles p on p.id = case when f.user_a = me.uid then f.user_b else f.user_a end
  union all
  select p.id, p.username, p.display_name, p.avatar_path, 'blocked', false
  from me join public.blocks b on b.blocker = me.uid join public.profiles p on p.id = b.blocked
  order by 3
$$;

create function public.search_users(q text) returns table
  (id uuid, username text, display_name text, avatar_path text, relation text)
language sql stable security definer set search_path = '' as $$
  with me as (select private.require_user() as uid, lower(btrim(q)) as term)
  select p.id, p.username, p.display_name, p.avatar_path,
    case when f.user_a is null then 'none' when f.accepted_at is not null then 'friend'
         when f.requested_by = me.uid then 'outgoing' else 'incoming' end
  from me join public.profiles p on p.id <> me.uid
  left join public.friendships f
    on f.user_a = least(p.id, me.uid) and f.user_b = greatest(p.id, me.uid)
  where char_length(me.term) >= 2
    and (starts_with(p.username, me.term) or strpos(lower(p.display_name), me.term) > 0)
    and private.status_of(p.id) <> 'suspended'
    and not private.is_blocked(p.id, me.uid)
  order by p.username = me.term desc, p.username limit 20
$$;

create function public.send_friend_request(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_active(); f public.friendships;
begin
  if target = uid then raise exception 'You cannot add yourself'; end if;
  if not exists (select 1 from public.profiles p where p.id = target)
     or private.is_blocked(uid, target) then
    raise exception 'This person is not available';
  end if;
  select * into f from public.friendships
    where user_a = least(uid, target) and user_b = greatest(uid, target);
  if found then
    if f.accepted_at is null and f.requested_by = target then -- they asked first: accept
      perform public.respond_friend_request(target, true);
    end if;
    return;
  end if;
  if (select count(*) from public.friendships x
      where x.requested_by = uid and x.accepted_at is null) >= 50 then
    raise exception 'Too many pending requests';
  end if;
  insert into public.friendships (user_a, user_b, requested_by)
    values (least(uid, target), greatest(uid, target), uid) on conflict do nothing;
  perform private.signal(target, 'friends');
end $$;

create function public.respond_friend_request(other uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if accept then
    perform private.require_active();
    update public.friendships set accepted_at = now()
      where user_a = least(uid, other) and user_b = greatest(uid, other)
        and requested_by = other and accepted_at is null;
  else
    delete from public.friendships
      where user_a = least(uid, other) and user_b = greatest(uid, other)
        and requested_by = other and accepted_at is null;
  end if;
  if not found then raise exception 'That request no longer exists'; end if;
  perform private.signal(other, 'friends');
  perform private.signal(uid, 'friends');
end $$;

-- Unfriend, or cancel a request you sent.
create function public.remove_friend(other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  delete from public.friendships
    where user_a = least(uid, other) and user_b = greatest(uid, other);
  perform private.signal(other, 'friends');
  perform private.signal(uid, 'friends');
end $$;

create function public.block_user(other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  insert into public.blocks (blocker, blocked) values (uid, other) on conflict do nothing;
  perform public.remove_friend(other);
end $$;

create function public.unblock_user(other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  delete from public.blocks where blocker = uid and blocked = other;
  perform private.signal(uid, 'friends');
end $$;

-- ───────────── Conversations ─────────────
create function public.open_direct(other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); conv uuid;
begin
  select c.id into conv from public.conversations c
    where c.direct_a = least(uid, other) and c.direct_b = greatest(uid, other);
  if conv is not null then return conv; end if;
  perform private.require_active();
  if not private.are_friends(uid, other) then
    raise exception 'You can chat after they accept your friend request';
  end if;
  insert into public.conversations (kind, direct_a, direct_b)
    values ('direct', least(uid, other), greatest(uid, other))
    on conflict (direct_a, direct_b) do update set kind = 'direct' returning id into conv;
  insert into public.members (conversation_id, user_id) values (conv, uid), (conv, other)
    on conflict do nothing;
  return conv;
end $$;

create function private.add_friends_to(conv uuid, uid uuid, people uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare p uuid;
begin
  foreach p in array coalesce(people, '{}') loop
    if not private.are_friends(uid, p) then
      raise exception 'You can add only your own friends';
    end if;
    insert into public.members (conversation_id, user_id) values (conv, p) on conflict do nothing;
  end loop;
  if (select count(*) from public.members m where m.conversation_id = conv) > 100 then
    raise exception 'A group can have up to 100 people';
  end if;
  perform private.signal_members(conv, 'conversation');
end $$;

create function public.create_group(group_name text, people uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_active(); conv uuid;
begin
  if char_length(btrim(coalesce(group_name, ''))) not between 1 and 60 then
    raise exception 'Group name must be 1 to 60 characters';
  end if;
  insert into public.conversations (kind, name, owner_id)
    values ('group', btrim(group_name), uid) returning id into conv;
  insert into public.members (conversation_id, user_id) values (conv, uid);
  perform private.add_friends_to(conv, uid, people);
  return conv;
end $$;

create function private.require_owner(conv uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := private.require_active();
begin
  if not exists (select 1 from public.conversations c
      where c.id = conv and c.kind = 'group' and c.owner_id = uid) then
    raise exception 'Only the group owner can do this';
  end if;
  return uid;
end $$;

create function public.add_group_members(conv uuid, people uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.add_friends_to(conv, private.require_owner(conv), people);
end $$;

create function public.rename_group(conv uuid, new_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(conv);
  if char_length(btrim(coalesce(new_name, ''))) not between 1 and 60 then
    raise exception 'Group name must be 1 to 60 characters';
  end if;
  update public.conversations set name = btrim(new_name) where id = conv;
  perform private.signal_members(conv, 'conversation');
end $$;

-- After someone goes: hand over ownership, or delete the group if it is empty.
create function private.settle_group(conv uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.members m where m.conversation_id = conv) then
    delete from public.conversations c where c.id = conv and c.kind = 'group';
    return;
  end if;
  update public.conversations c set owner_id = (select m.user_id from public.members m
      where m.conversation_id = conv order by m.joined_at, m.user_id limit 1)
    where c.id = conv and c.kind = 'group'
      and (c.owner_id is null or not private.is_member(conv, c.owner_id));
  perform private.signal_members(conv, 'conversation');
end $$;

create function public.remove_group_member(conv uuid, person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if person <> uid then perform private.require_owner(conv); end if;
  delete from public.members m using public.conversations c
    where m.conversation_id = conv and m.user_id = person and c.id = conv and c.kind = 'group';
  if not found then raise exception 'Not a member of this group'; end if;
  perform private.settle_group(conv);
  perform private.signal(person, 'conversation', conv);
end $$;

create function public.conversation_members(conv uuid) returns table
  (id uuid, username text, display_name text, avatar_path text, is_owner boolean, last_read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path, c.owner_id is not distinct from p.id, m.last_read_at
  from public.members m join public.profiles p on p.id = m.user_id
  join public.conversations c on c.id = m.conversation_id
  where m.conversation_id = conv and private.is_member(conv, private.require_user())
  order by c.owner_id is not distinct from p.id desc, p.display_name
$$;

create function public.my_conversations() returns table
  (id uuid, kind text, title text, avatar_path text, other_id uuid, online boolean, is_owner boolean,
   can_send boolean, unread bigint, last_text text, last_sender uuid, last_at timestamptz)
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
    l.sender_id, coalesce(l.created_at, m.joined_at)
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

-- ───────────── Messages ─────────────
create function private.can_see(msg public.messages, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m join public.conversations c on c.id = m.conversation_id
    where m.conversation_id = msg.conversation_id and m.user_id = uid
      and (c.kind = 'direct' or msg.created_at >= m.joined_at))
$$;

create function public.get_messages(conv uuid, before_id bigint default null, search text default null)
returns table (id bigint, sender_id uuid, sender_name text, sender_avatar text, body text, image_path text,
  created_at timestamptz, edited_at timestamptz, deleted boolean, removed_by_admin boolean)
language sql stable security definer set search_path = '' as $$
  select x.id, x.sender_id, coalesce(p.display_name, 'Deleted user'), p.avatar_path, x.body, x.image_path,
    x.created_at, x.edited_at, x.deleted_at is not null, x.removed_by_admin
  from public.messages x left join public.profiles p on p.id = x.sender_id
  where x.conversation_id = conv and private.can_see(x, private.require_user())
    and (before_id is null or x.id < before_id)
    and (search is null or (x.deleted_at is null and strpos(lower(x.body), lower(search)) > 0))
  order by x.id desc limit 50
$$;

create function public.send_message(conv uuid, body text, image text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_active(); new_id bigint; txt text := btrim(coalesce(body, ''));
begin
  if not private.can_send(conv, uid) then
    raise exception 'You cannot send messages in this chat';
  end if;
  if txt = '' and image is null then raise exception 'Write a message first'; end if;
  if char_length(txt) > 4000 then raise exception 'Message is too long'; end if;
  if image is not null and image not like conv::text || '/' || uid::text || '/%' then
    raise exception 'Invalid image';
  end if;
  if (select count(*) from public.messages m where m.sender_id = uid
      and m.created_at > clock_timestamp() - interval '10 seconds') >= 20 then
    raise exception 'You are sending too fast. Wait a few seconds';
  end if;
  insert into public.messages (conversation_id, sender_id, body, image_path)
    values (conv, uid, txt, image) returning id into new_id;
  update public.members set last_read_at = clock_timestamp()
    where conversation_id = conv and user_id = uid;
  perform private.signal_members(conv, 'message');
  return new_id;
end $$;

create function public.edit_message(msg bigint, new_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_active(); conv uuid;
begin
  if char_length(btrim(coalesce(new_body, ''))) not between 1 and 4000 then
    raise exception 'Message must be 1 to 4000 characters';
  end if;
  update public.messages m set body = btrim(new_body), edited_at = now()
    where m.id = msg and m.sender_id = uid and m.deleted_at is null
      and private.can_send(m.conversation_id, uid)
    returning m.conversation_id into conv;
  if conv is null then raise exception 'You cannot edit this message'; end if;
  perform private.signal_members(conv, 'message');
end $$;

create function public.delete_message(msg bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); conv uuid;
begin
  update public.messages m set body = '', image_path = null, deleted_at = now()
    where m.id = msg and m.sender_id = uid and m.deleted_at is null
    returning m.conversation_id into conv;
  if conv is null then raise exception 'You cannot delete this message'; end if;
  perform private.signal_members(conv, 'message');
end $$;

create function public.mark_read(conv uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  update public.members m set last_read_at = clock_timestamp()
    where m.conversation_id = conv and m.user_id = uid and exists (
      select 1 from public.messages x where x.conversation_id = conv
        and x.created_at > m.last_read_at and x.sender_id is distinct from uid);
  if found then perform private.signal_members(conv, 'read'); end if;
end $$;

create function public.report_message(msg bigint, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); m public.messages;
begin
  select * into m from public.messages x where x.id = msg;
  if m.id is null or not private.can_see(m, uid) or m.deleted_at is not null then
    raise exception 'This message is not available';
  end if;
  if m.sender_id = uid then raise exception 'You cannot report your own message'; end if;
  if char_length(btrim(coalesce(why, ''))) not between 1 and 500 then
    raise exception 'Say what is wrong, in up to 500 characters';
  end if;
  insert into public.reports (message_id, conversation_id, reporter_id, reported_id, body, image_path, reason)
    values (m.id, m.conversation_id, uid, m.sender_id, m.body, m.image_path, btrim(why))
    on conflict (message_id, reporter_id) do nothing;
end $$;

-- ───────────── Admin ─────────────
-- In SQL functions keep the admin check in WHERE. Postgres skips a check whose result is unused.
create function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'online', (select count(*) from public.profiles where last_seen > now() - interval '2 minutes'),
    'limited', (select count(*) from public.account_limits where until is null or until > now()),
    'groups', (select count(*) from public.conversations where kind = 'group'),
    'messages_24h', (select count(*) from public.messages where created_at > now() - interval '24 hours'),
    'open_reports', (select count(*) from public.reports where resolved_at is null));
end $$;

create function public.admin_users(q text default '', only_status text default null) returns table
  (id uuid, username text, display_name text, avatar_path text, email text, status text, reason text,
   until timestamptz, is_admin boolean, last_seen timestamptz, created_at timestamptz, reports bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path, u.email::text, private.status_of(p.id),
    l.reason, l.until, a.user_id is not null, p.last_seen, p.created_at,
    (select count(*) from public.reports r where r.reported_id = p.id)
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.account_limits l on l.user_id = p.id and (l.until is null or l.until > now())
  left join public.admins a on a.user_id = p.id
  where private.require_admin() is not null
    and (coalesce(q, '') = '' or strpos(p.username, lower(q)) > 0
      or strpos(lower(p.display_name), lower(q)) > 0 or strpos(lower(u.email), lower(q)) > 0)
    and (only_status is null or private.status_of(p.id) = only_status)
  order by p.created_at desc limit 200
$$;

-- new_status: 'active', 'restricted' or 'suspended'. hours null = until changed.
create function public.admin_set_status(people uuid[], new_status text, why text default null, hours int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.profiles; me uuid := private.require_admin();
begin
  if new_status is null or new_status not in ('active', 'restricted', 'suspended') then
    raise exception 'Unknown status';
  end if;
  if hours is not null and hours <= 0 then raise exception 'Duration must be positive'; end if;
  for p in select * from public.profiles x where x.id = any (people) loop
    if exists (select 1 from public.admins a where a.user_id = p.id) then
      raise exception 'You cannot change an admin account (@%)', p.username;
    end if;
    if new_status = 'active' then
      delete from public.account_limits where user_id = p.id;
    else
      insert into public.account_limits (user_id, status, reason, until)
        values (p.id, new_status, nullif(btrim(why), ''), now() + make_interval(hours => hours))
        on conflict (user_id) do update set status = excluded.status, reason = excluded.reason,
          until = excluded.until, created_at = now();
    end if;
    perform private.log(case new_status when 'active' then 'Restored account'
        when 'restricted' then 'Restricted account' else 'Suspended account' end, '@' || p.username,
      nullif(concat_ws(', ', nullif(btrim(why), ''), case when hours is not null then hours || ' hours' end), ''));
    perform private.signal(p.id, 'account');
  end loop;
end $$;

create function public.admin_delete_user(person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uname text; convs uuid[]; c uuid; me uuid := private.require_admin();
begin
  if exists (select 1 from public.admins a where a.user_id = person) then
    raise exception 'You cannot delete an admin account';
  end if;
  select username into uname from public.profiles where id = person;
  if uname is null then raise exception 'User not found'; end if;
  select array_agg(m.conversation_id) into convs from public.members m
    join public.conversations x on x.id = m.conversation_id
    where m.user_id = person and x.kind = 'group';
  perform private.log('Deleted account', '@' || uname);
  perform private.signal(person, 'account');
  delete from auth.users where id = person;
  foreach c in array coalesce(convs, '{}') loop perform private.settle_group(c); end loop;
end $$;

create function public.admin_groups() returns table
  (id uuid, name text, owner text, members bigint, messages bigint, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, p.username,
    (select count(*) from public.members m where m.conversation_id = c.id),
    (select count(*) from public.messages m where m.conversation_id = c.id), c.created_at
  from public.conversations c
  left join public.profiles p on p.id = c.owner_id
  where private.require_admin() is not null and c.kind = 'group' order by c.created_at desc limit 200
$$;

create function public.admin_delete_group(conv uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare gname text; people uuid[]; p uuid; me uuid := private.require_admin();
begin
  select array_agg(user_id) into people from public.members where conversation_id = conv;
  delete from public.conversations where id = conv and kind = 'group' returning name into gname;
  if gname is null then raise exception 'Group not found'; end if;
  perform private.log('Deleted group', gname);
  foreach p in array coalesce(people, '{}') loop perform private.signal(p, 'conversation', conv); end loop;
end $$;

create function public.admin_reports(include_resolved boolean default false) returns table
  (id bigint, body text, image_path text, reason text, reporter text, reported_id uuid, reported text,
   reported_status text, message_live boolean, resolved_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.body, r.image_path, r.reason, a.username, r.reported_id, b.username,
    private.status_of(r.reported_id), m.id is not null and m.deleted_at is null, r.resolved_at, r.created_at
  from public.reports r
  left join public.profiles a on a.id = r.reporter_id
  left join public.profiles b on b.id = r.reported_id
  left join public.messages m on m.id = r.message_id
  where private.require_admin() is not null and (include_resolved or r.resolved_at is null)
  order by r.created_at desc limit 200
$$;

-- The only way an admin can read chat: a reported message and 10 either side. Logged.
create function public.admin_report_context(report bigint) returns table
  (id bigint, sender text, body text, has_image boolean, created_at timestamptz, deleted boolean, reported boolean)
language plpgsql security definer set search_path = '' as $$
declare r public.reports; me uuid := private.require_admin();
begin
  select * into r from public.reports x where x.id = report;
  if r.id is null then raise exception 'Report not found'; end if;
  perform private.log('Opened reported chat', 'Report #' || r.id);
  return query
    select x.id, coalesce(p.username, 'deleted user'), x.body, x.image_path is not null,
      x.created_at, x.deleted_at is not null, x.id = r.message_id
    from ((select * from public.messages m where m.conversation_id = r.conversation_id
             and m.id <= r.message_id order by m.id desc limit 11)
          union all
          (select * from public.messages m where m.conversation_id = r.conversation_id
             and m.id > r.message_id order by m.id limit 10)) x
    left join public.profiles p on p.id = x.sender_id order by x.id;
end $$;

create function public.admin_resolve_report(report bigint, remove_message boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reports; me uuid := private.require_admin();
begin
  select * into r from public.reports x where x.id = report;
  if r.id is null then raise exception 'Report not found'; end if;
  if remove_message then
    update public.messages set body = '', image_path = null, deleted_at = now(), removed_by_admin = true
      where id = r.message_id and deleted_at is null;
    perform private.signal_members(r.conversation_id, 'message');
    update public.reports set resolved_at = now() where message_id = r.message_id and resolved_at is null;
  end if;
  update public.reports set resolved_at = now() where id = report and resolved_at is null;
  perform private.log(case when remove_message then 'Removed reported message' else 'Dismissed report' end,
    'Report #' || r.id);
end $$;

create function public.admin_activity() returns setof public.admin_log
language sql stable security definer set search_path = '' as $$
  select l.* from public.admin_log l where private.require_admin() is not null order by l.id desc limit 200
$$;

-- ───────────── Images ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('chat-images', 'chat-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

-- Chat image path: <conversation id>/<sender id>/<file>
create function private.can_upload_image(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(path, '/', 2) = auth.uid()::text and exists (select 1 from public.members m
    where m.user_id = auth.uid() and m.conversation_id::text = split_part(path, '/', 1)
      and private.can_send(m.conversation_id, m.user_id))
$$;

create function private.can_view_image(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.status_of(auth.uid()) <> 'suspended' and (
    split_part(path, '/', 2) = auth.uid()::text
    or exists (select 1 from public.messages x where x.image_path = path and private.can_see(x, auth.uid()))
    or (exists (select 1 from public.reports r where r.image_path = path)
        and exists (select 1 from public.admins a where a.user_id = auth.uid())))
$$;

-- Your own image, once no message or report uses it.
create function private.can_delete_image(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(path, '/', 2) = auth.uid()::text
    and not exists (select 1 from public.messages x where x.image_path = path)
    and not exists (select 1 from public.reports r where r.image_path = path)
$$;

create policy "chat images: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-images' and private.can_upload_image(name));
create policy "chat images: view" on storage.objects for select to authenticated
  using (bucket_id = 'chat-images' and private.can_view_image(name));
create policy "chat images: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-images' and private.can_delete_image(name));
create policy "avatars: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and split_part(name, '/', 1) = (select auth.uid())::text
    and private.status_of((select auth.uid())) = 'active');
create policy "avatars: view own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy "avatars: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and split_part(name, '/', 1) = (select auth.uid())::text);

-- ───────────── Realtime ─────────────
-- user:<id> = signals for that person. chat:<id> = typing, for members only.
create function private.can_join(topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select topic = 'user:' || auth.uid()::text
    or (private.status_of(auth.uid()) <> 'suspended' and exists (select 1 from public.members m
      where m.user_id = auth.uid() and topic = 'chat:' || m.conversation_id::text))
$$;
create policy "join own and member topics" on realtime.messages for select to authenticated
  using (private.can_join((select realtime.topic())));
create policy "send typing in member chats" on realtime.messages for insert to authenticated
  with check (extension = 'broadcast' and (select realtime.topic()) like 'chat:%'
    and private.can_join((select realtime.topic())));

-- ───────────── Permissions ─────────────
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on all functions in schema public to authenticated;
grant execute on function public.username_available(text) to anon;
grant usage on schema private to authenticated;
grant execute on function private.can_upload_image(text), private.can_view_image(text),
  private.can_delete_image(text), private.can_join(text), private.status_of(uuid) to authenticated;
-- Anything added later starts closed too.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
