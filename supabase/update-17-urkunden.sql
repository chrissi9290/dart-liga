-- Update 17: Urkunden für Platz 1–3 nach Turnier- und Liga-Ende (automatisch per E-Mail als PDF)
-- Braucht: Update 14 (app_secrets, pg_net, pg_cron) und die Edge Function „certificates“.

create table if not exists public.certificates (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('tournament', 'league')),
  ref_id uuid not null,
  place int not null check (place between 1 and 3),
  player_id uuid not null references public.profiles(id) on delete cascade,   -- Spieler oder Team
  recipient uuid not null references public.profiles(id) on delete cascade,          -- wer die Mail bekommt (bei Teams: Mitglied)
  name text not null,
  event_name text not null,
  date_text text,
  stats jsonb not null default '[]',
  emailed_at timestamptz,
  email_error text,
  created_at timestamptz not null default now(),
  unique (kind, ref_id, player_id, recipient)
);
create index if not exists certificates_ref_idx on public.certificates (kind, ref_id);
create index if not exists certificates_recipient_idx on public.certificates (recipient);

create table if not exists public.certificate_jobs (
  kind text not null check (kind in ('tournament', 'league')),
  ref_id uuid not null,
  created_at timestamptz not null default now(),
  attempts int not null default 0,
  done_at timestamptz,
  error text,
  primary key (kind, ref_id)
);

grant select on public.certificates to anon, authenticated;
grant delete on public.certificates to authenticated;
grant select, delete on public.certificate_jobs to authenticated;
grant all on public.certificates, public.certificate_jobs to service_role;
alter table public.certificates enable row level security;
alter table public.certificate_jobs enable row level security;
drop policy if exists "cert_read" on public.certificates;
create policy "cert_read" on public.certificates for select using (true);   -- Siegerehrung ist öffentlich
drop policy if exists "cert_del" on public.certificates;
create policy "cert_del" on public.certificates for delete using (public.is_admin());
drop policy if exists "certjob_admin" on public.certificate_jobs;
create policy "certjob_admin" on public.certificate_jobs for select using (public.is_admin());
drop policy if exists "certjob_del" on public.certificate_jobs;
create policy "certjob_del" on public.certificate_jobs for delete using (public.is_admin());

-- Edge Function anstoßen (nur wenn etwas offen ist)
create or replace function public.certificates_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from certificate_jobs where done_at is null and attempts < 6) then
    perform net.http_post(
      url := 'https://tqctedjeeosgosegwwax.supabase.co/functions/v1/certificates',
      headers := jsonb_build_object('Content-Type', 'application/json',
                                    'x-cron-secret', (select value from app_secrets where id = 'newsletter_cron')),
      body := '{"due":true}'::jsonb);
  end if;
end $$;
revoke execute on function public.certificates_tick() from public, anon, authenticated;

-- Turnier oder Liga wird „beendet“ → Auftrag anlegen und sofort anstoßen
create or replace function public.certificates_on_done() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and coalesce(old.status, '') <> 'done' then
    insert into certificate_jobs (kind, ref_id) values (tg_argv[0], new.id)
      on conflict (kind, ref_id) do update set done_at = null, attempts = 0, error = null;
    perform public.certificates_tick();
  end if;
  return new;
end $$;
drop trigger if exists certificates_done on public.tournaments;
create trigger certificates_done after update of status on public.tournaments
  for each row execute function public.certificates_on_done('tournament');
drop trigger if exists certificates_done on public.leagues;
create trigger certificates_done after update of status on public.leagues
  for each row execute function public.certificates_on_done('league');

-- Falls der Mail-Dienst mal hakt: alle 10 Minuten erneut versuchen
select cron.unschedule('dartpulse-certificates') where exists (select 1 from cron.job where jobname = 'dartpulse-certificates');
select cron.schedule('dartpulse-certificates', '*/10 * * * *', 'select public.certificates_tick()');

notify pgrst, 'reload schema';
