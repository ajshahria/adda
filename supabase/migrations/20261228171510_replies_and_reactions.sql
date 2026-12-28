-- Replies and emoji reactions.

alter table public.messages add column reply_to bigint references public.messages on delete set null;
create index on public.messages (reply_to) where reply_to is not null;

create table public.reactions (
  message_id bigint not null references public.messages on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏')),
  primary key (message_id, user_id)
);
create index on public.reactions (user_id);
alter table public.reactions enable row level security;

-- A quoted message shows only to people who can see the original. Others get reply_to without a name or text.
drop function public.get_messages(uuid, bigint, text);
create function public.get_messages(conv uuid, before_id bigint default null, search text default null)
returns table (id bigint, sender_id uuid, sender_name text, sender_avatar text, body text, image_path text,
  created_at timestamptz, edited_at timestamptz, deleted boolean, removed_by_admin boolean,
  reply_to bigint, reply_name text, reply_body text, reactions jsonb)
language sql stable security definer set search_path = '' as $$
  select x.id, x.sender_id, coalesce(p.display_name, 'Deleted user'), p.avatar_path, x.body, x.image_path,
    x.created_at, x.edited_at, x.deleted_at is not null, x.removed_by_admin,
    x.reply_to, q.name, q.body,
    coalesce((select jsonb_agg(jsonb_build_object('emoji', e.emoji, 'count', e.n, 'mine', e.mine) order by e.n desc, e.emoji)
      from (select r.emoji, count(*) as n, bool_or(r.user_id = auth.uid()) as mine
        from public.reactions r where r.message_id = x.id and x.deleted_at is null group by r.emoji) e), '[]')
  from public.messages x left join public.profiles p on p.id = x.sender_id
  left join lateral (
    select coalesce(op.display_name, 'Deleted user') as name,
      case when o.deleted_at is not null then 'Message deleted' when o.body = '' then 'Photo' else left(o.body, 120) end as body
    from public.messages o left join public.profiles op on op.id = o.sender_id
    where o.id = x.reply_to and private.can_see(o, auth.uid())) q on true
  where x.conversation_id = conv and private.can_see(x, private.require_user())
    and (before_id is null or x.id < before_id)
    and (search is null or (x.deleted_at is null and strpos(lower(x.body), lower(search)) > 0))
  order by x.id desc limit 50
$$;

drop function public.send_message(uuid, text, text);
create function public.send_message(conv uuid, body text, image text default null, reply bigint default null) returns bigint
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
  if reply is not null and not exists (select 1 from public.messages m where m.id = reply
      and m.conversation_id = conv and m.deleted_at is null and private.can_see(m, uid)) then
    raise exception 'You cannot reply to this message';
  end if;
  if (select count(*) from public.messages m where m.sender_id = uid
      and m.created_at > clock_timestamp() - interval '10 seconds') >= 20 then
    raise exception 'You are sending too fast. Wait a few seconds';
  end if;
  insert into public.messages (conversation_id, sender_id, body, image_path, reply_to)
    values (conv, uid, txt, image, reply) returning id into new_id;
  update public.members set last_read_at = clock_timestamp()
    where conversation_id = conv and user_id = uid;
  perform private.signal_members(conv, 'message');
  return new_id;
end $$;

-- The same emoji again removes it. A different one replaces it.
create function public.toggle_reaction(msg bigint, icon text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_active(); m public.messages;
begin
  select * into m from public.messages x where x.id = msg;
  if m.id is null or m.deleted_at is not null or not private.can_see(m, uid)
     or not private.can_send(m.conversation_id, uid) then
    raise exception 'You cannot react to this message';
  end if;
  delete from public.reactions r where r.message_id = msg and r.user_id = uid and r.emoji = icon;
  if not found then
    insert into public.reactions (message_id, user_id, emoji) values (msg, uid, icon)
      on conflict (message_id, user_id) do update set emoji = excluded.emoji;
  end if;
  perform private.signal_members(m.conversation_id, 'message');
end $$;

-- Postgres opens new functions to everyone, and per-schema default privileges cannot undo that. Close each one here.
revoke execute on function public.get_messages(uuid, bigint, text), public.send_message(uuid, text, text, bigint),
  public.toggle_reaction(bigint, text) from public, anon;
grant execute on function public.get_messages(uuid, bigint, text), public.send_message(uuid, text, text, bigint),
  public.toggle_reaction(bigint, text) to authenticated;
