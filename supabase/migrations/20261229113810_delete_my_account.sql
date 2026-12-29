-- People can delete their own account. Admins already could delete others: both now share one helper.

create function private.delete_account(person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare convs uuid[]; c uuid;
begin
  if exists (select 1 from public.admins a where a.user_id = person) then
    raise exception 'You cannot delete an admin account';
  end if;
  select array_agg(m.conversation_id) into convs from public.members m
    join public.conversations x on x.id = m.conversation_id
    where m.user_id = person and x.kind = 'group';
  perform private.signal(person, 'account');
  delete from auth.users where id = person;
  foreach c in array coalesce(convs, '{}') loop perform private.settle_group(c); end loop;
end $$;

create or replace function public.admin_delete_user(person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uname text; me uuid := private.require_admin();
begin
  select username into uname from public.profiles where id = person;
  if uname is null then raise exception 'User not found'; end if;
  perform private.log('Deleted account', '@' || uname);
  perform private.delete_account(person);
end $$;

-- Typing your username is the confirmation.
create function public.delete_my_account(typed_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if not exists (select 1 from public.profiles p where p.id = uid and p.username = lower(btrim(typed_username))) then
    raise exception 'That does not match your username';
  end if;
  perform private.delete_account(uid);
end $$;

revoke execute on function private.delete_account(uuid), public.delete_my_account(text) from public, anon, authenticated;
grant execute on function public.delete_my_account(text) to authenticated;
