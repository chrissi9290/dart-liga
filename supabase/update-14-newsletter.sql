-- =====================================================================
--  Update 14: Newsletter per E-Mail
--  Im Supabase SQL Editor einmal komplett ausführen.
--  Versand läuft über die Edge Function "newsletter" (siehe supabase/functions/newsletter).
-- =====================================================================

-- Einwilligung im Profil (Standard: aus). newsletter_at = wann zuletzt gefragt/geändert.
alter table public.profiles add column if not exists newsletter boolean not null default false;
alter table public.profiles add column if not exists newsletter_at timestamptz;

-- Abmelde-Schlüssel je Spieler (nur der Server liest sie, deshalb ohne Freigabe)
create table if not exists public.newsletter_tokens (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  token uuid not null unique default gen_random_uuid()
);
alter table public.newsletter_tokens enable row level security;

-- Interne Werte für den Server (ohne Freigabe für Besucher)
create table if not exists public.app_secrets (
  id text primary key,
  value text not null
);
alter table public.app_secrets enable row level security;
insert into public.app_secrets (id, value)
  values ('newsletter_cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (id) do nothing;

-- Newsletter
create table if not exists public.newsletters (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  body text not null default '',
  cta_label text,
  cta_url text,
  audience text not null default 'newsletter' check (audience in ('newsletter', 'all')),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'sent', 'error')),
  send_at timestamptz,
  total int,
  sent_count int not null default 0,
  last_error text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create table if not exists public.newsletter_log (
  newsletter_id uuid not null references public.newsletters(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (newsletter_id, user_id)
);
grant select, insert, update, delete on public.newsletters to authenticated;
grant select on public.newsletter_log to authenticated;
alter table public.newsletters enable row level security;
alter table public.newsletter_log enable row level security;
drop policy if exists "nl_admin" on public.newsletters;
create policy "nl_admin" on public.newsletters for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "nll_admin" on public.newsletter_log;
create policy "nll_admin" on public.newsletter_log for select using (public.is_admin());

-- Anzahl der Empfänger für den Admin (ohne E-Mail-Adressen preiszugeben)
create or replace function public.newsletter_counts() returns json
language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then json_build_object(
    'newsletter', (select count(*) from profiles where newsletter and not managed and not coalesce(is_team, false)),
    'all', (select count(*) from profiles where not managed and not coalesce(is_team, false))
  ) end;
$$;
grant execute on function public.newsletter_counts() to authenticated;

-- Abmelden über den Link in der E-Mail (ohne Login)
create or replace function public.newsletter_unsubscribe(p_token uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select user_id into uid from newsletter_tokens where token = p_token;
  if uid is null then return false; end if;
  update profiles set newsletter = false, newsletter_at = now() where id = uid;
  return true;
end $$;
grant execute on function public.newsletter_unsubscribe(uuid) to anon, authenticated;

-- Server-Rolle braucht Rechte auf die Tabellen (neuere Supabase-Projekte vergeben sie nicht mehr automatisch)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- ---- Geplante Newsletter alle 10 Minuten anstoßen (pg_cron + pg_net) ----
-- Falls hier ein Fehler kommt: im Dashboard unter Database → Extensions „pg_cron“ und „pg_net“
-- aktivieren und diesen Teil erneut ausführen. „Jetzt senden“ funktioniert auch ohne.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create or replace function public.newsletter_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from newsletters where status in ('scheduled', 'sending') and coalesce(send_at, now()) <= now()) then
    perform net.http_post(
      url := 'https://tqctedjeeosgosegwwax.supabase.co/functions/v1/newsletter',
      headers := jsonb_build_object('Content-Type', 'application/json',
                                    'x-cron-secret', (select value from app_secrets where id = 'newsletter_cron')),
      body := '{"due":true}'::jsonb);
  end if;
end $$;
revoke execute on function public.newsletter_tick() from public, anon, authenticated;
select cron.unschedule('dartpulse-newsletter') where exists (select 1 from cron.job where jobname = 'dartpulse-newsletter');
select cron.schedule('dartpulse-newsletter', '*/10 * * * *', 'select public.newsletter_tick()');
