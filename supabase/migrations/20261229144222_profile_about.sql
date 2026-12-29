-- A short "About" line on profiles, and friends see profile changes right away.

alter table public.profiles add column about text not null default '' check (char_length(about) <= 139);

create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
    'avatar_path', p.avatar_path, 'about', p.about, 'status', private.status_of(p.id),
    'reason', l.reason, 'until', l.until,
    'is_admin', exists (select 1 from public.admins a where a.user_id = p.id))
  from public.profiles p
  left join public.account_limits l on l.user_id = p.id and (l.until is null or l.until > now())
  where p.id = auth.uid()
$$;

-- Leaving out new_about keeps the old one, for apps opened before this update.
drop function public.update_profile(text, text);
create function public.update_profile(new_name text, new_avatar text, new_about text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_active(); f record;
begin
  if char_length(btrim(new_name)) not between 1 and 40 then
    raise exception 'Name must be 1 to 40 characters';
  end if;
  if char_length(btrim(new_about)) > 139 then
    raise exception 'About can be up to 139 characters';
  end if;
  if new_avatar is not null and new_avatar not like uid::text || '/%' then
    raise exception 'Invalid photo';
  end if;
  update public.profiles set display_name = btrim(new_name), avatar_path = new_avatar,
    about = coalesce(btrim(new_about), about) where id = uid;
  perform private.signal(uid, 'account'); -- my other devices
  for f in select case when user_a = uid then user_b else user_a end as id from public.friendships
    where uid in (user_a, user_b) and accepted_at is not null loop
    perform private.signal(f.id, 'friends');
  end loop;
end $$;

drop function public.conversation_members(uuid);
create function public.conversation_members(conv uuid) returns table
  (id uuid, username text, display_name text, avatar_path text, about text, is_owner boolean, last_read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path, p.about, c.owner_id is not distinct from p.id, m.last_read_at
  from public.members m join public.profiles p on p.id = m.user_id
  join public.conversations c on c.id = m.conversation_id
  where m.conversation_id = conv and private.is_member(conv, private.require_user())
  order by c.owner_id is not distinct from p.id desc, p.display_name
$$;

revoke execute on function public.update_profile(text, text, text), public.conversation_members(uuid) from public, anon, authenticated;
grant execute on function public.update_profile(text, text, text), public.conversation_members(uuid) to authenticated;
