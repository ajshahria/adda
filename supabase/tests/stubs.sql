do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
grant usage on schema public to anon, authenticated;
-- Supabase opens new public objects by default; copy that so the tests prove we close them.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create schema auth; create schema storage; create schema realtime;
grant usage on schema auth, storage, realtime to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique,
  password text, raw_user_meta_data jsonb default '{}', email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant select, insert, delete on storage.objects to authenticated;
create table realtime.messages (id uuid default gen_random_uuid(), topic text, extension text, event text, payload jsonb, private boolean);
alter table realtime.messages enable row level security;
grant select, insert on realtime.messages to authenticated;
create function realtime.topic() returns text language sql stable as
  $$ select nullif(current_setting('realtime.topic', true), '') $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
language plpgsql as $$ begin
  insert into realtime.messages (topic, extension, event, payload, private) values (topic, 'broadcast', event, payload, private);
  perform pg_notify('realtime', json_build_object('topic', topic, 'event', event, 'payload', payload)::text);
end $$;
-- pg_net and Vault: keep each request in a table instead of sending it.
create schema net; create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
create table net.sent (url text, body jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds int default 5000) returns bigint language plpgsql as $$ begin
  if url like 'broken%' then raise exception 'pg_net is down'; end if;
  insert into net.sent values (url, body); return 1;
end $$;
