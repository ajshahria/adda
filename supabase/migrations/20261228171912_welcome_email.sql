-- One welcome email per person, sent by the "welcome" Edge Function when they confirm their account.

-- pg_net lets the database call the function. A plain Postgres, as in the tests, does not have it.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;

alter table public.profiles add column welcomed_at timestamptz;

-- Runs when an account is confirmed. Needs the project's address saved in Vault as 'project_url'.
create function private.request_welcome() returns trigger
language plpgsql security definer set search_path = '' as $$
declare project_url text;
begin
  select s.decrypted_secret into project_url from vault.decrypted_secrets s where s.name = 'project_url';
  if project_url is not null then
    perform net.http_post(url := project_url || '/functions/v1/welcome',
      body := jsonb_build_object('user_id', new.id), timeout_milliseconds := 15000);
  end if;
  return new;
exception when others then
  raise warning 'welcome email failed: %', sqlerrm; -- must not stop anyone confirming
  return new;
end $$;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function private.request_welcome();

-- Who to welcome. Answers once per confirmed account, so calling the function again sends nothing.
create function public.claim_welcome(person uuid) returns table (email text, display_name text, username text)
language sql security definer set search_path = '' as $$
  update public.profiles p set welcomed_at = now() from auth.users u
    where p.id = person and u.id = p.id and u.email_confirmed_at is not null and p.welcomed_at is null
    returning u.email::text, p.display_name, p.username
$$;

revoke execute on function private.request_welcome(), public.claim_welcome(uuid) from public, anon, authenticated;
grant execute on function public.claim_welcome(uuid) to service_role;
