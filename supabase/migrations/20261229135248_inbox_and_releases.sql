-- Pinned chats and "seen" in the inbox, and one notification per new version of the app.

alter table public.members add column pinned boolean not null default false;

create function public.set_pinned(conv uuid, pin boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  update public.members set pinned = pin where conversation_id = conv and user_id = uid;
  if not found then raise exception 'Not a member of this chat'; end if;
  perform private.signal(uid, 'conversation', conv);
end $$;

-- Same as before, plus "pinned" and "seen": everyone else has read my last message.
drop function public.my_conversations();
create function public.my_conversations() returns table
  (id uuid, kind text, title text, avatar_path text, other_id uuid, online boolean, is_owner boolean,
   can_send boolean, unread bigint, last_text text, last_sender uuid, last_at timestamptz, muted boolean,
   pinned boolean, seen boolean)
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
    l.sender_id, coalesce(l.created_at, m.joined_at), m.muted, m.pinned,
    l.sender_id is not distinct from me.uid and coalesce((select bool_and(r.last_read_at >= l.created_at)
      from public.members r where r.conversation_id = c.id and r.user_id <> me.uid), false)
  from (select private.require_user() as uid) me
  join public.members m on m.user_id = me.uid
  join public.conversations c on c.id = m.conversation_id
  left join public.profiles o on c.kind = 'direct'
    and o.id = case when c.direct_a = me.uid then c.direct_b else c.direct_a end
  left join lateral (select * from public.messages x
    where x.conversation_id = c.id and (c.kind = 'direct' or x.created_at >= m.joined_at)
    order by x.id desc limit 1) l on true
  order by m.pinned desc, coalesce(l.created_at, m.joined_at) desc
$$;

-- Versions people have been told about.
create table public.releases (
  version text primary key check (version ~ '^\d+\.\d+\.\d+$'),
  announced_at timestamptz not null default now()
);
alter table public.releases enable row level security;
insert into public.releases values ('1.0.0'); -- live before announcements existed

-- Who to tell about a new version. Answers once per version, so asking again sends nothing.
create function public.claim_release(ver text) returns table (endpoint text, p256dh text, auth text)
language sql security definer set search_path = '' as $$
  with fresh as (insert into public.releases (version) values (ver) on conflict do nothing returning version)
  select s.endpoint, s.p256dh, s.auth from fresh, public.push_subscriptions s
  where private.status_of(s.user_id) <> 'suspended'
$$;

revoke execute on function public.set_pinned(uuid, boolean), public.my_conversations(), public.claim_release(text)
  from public, anon, authenticated;
grant execute on function public.set_pinned(uuid, boolean), public.my_conversations() to authenticated;
grant execute on function public.claim_release(text) to service_role;
