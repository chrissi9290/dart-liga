-- =====================================================================
--  Update 5: Benachrichtigungen (Glocke, Push, E-Mail), Erinnerungen,
--            Einstufungsspiel, Auf- und Abstieg
--  Im Supabase SQL Editor einmal komplett ausführen.
-- =====================================================================

-- Einstellungen und Einstufung im Profil
alter table public.profiles add column if not exists notify_push boolean not null default true;
alter table public.profiles add column if not exists notify_email boolean not null default false;
alter table public.profiles add column if not exists placement_avg numeric;
alter table public.profiles add column if not exists placement_at timestamptz;

-- Einstufung darf nur über das Einstufungsspiel bzw. vom Admin gesetzt werden (Spieler setzt es nur einmal)
create or replace function public.protect_placement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() and old.placement_avg is not null
     and new.placement_avg is distinct from old.placement_avg then
    new.placement_avg := old.placement_avg; new.placement_at := old.placement_at;
  end if;
  return new;
end $$;
drop trigger if exists protect_placement on public.profiles;
create trigger protect_placement before update on public.profiles for each row execute function public.protect_placement();

-- Saison: Einteilung nach Stärke, Auf-/Abstieg
alter table public.seasons add column if not exists ranked boolean not null default true;
alter table public.seasons add column if not exists prev_season_id uuid references public.seasons(id) on delete set null;
alter table public.seasons add column if not exists promote int not null default 2;
alter table public.leagues add column if not exists tier int;

-- Benachrichtigungen
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  url text,
  ref uuid,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

grant select, update, delete on public.notifications to authenticated;
grant insert on public.notifications to authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
drop policy if exists "nt_sel" on public.notifications;
create policy "nt_sel" on public.notifications for select using (user_id = auth.uid());
drop policy if exists "nt_upd" on public.notifications;
create policy "nt_upd" on public.notifications for update using (user_id = auth.uid());
drop policy if exists "nt_del" on public.notifications;
create policy "nt_del" on public.notifications for delete using (user_id = auth.uid());
drop policy if exists "nt_ins" on public.notifications;
create policy "nt_ins" on public.notifications for insert with check (user_id = auth.uid() or public.is_admin());
drop policy if exists "ps_all" on public.push_subscriptions;
create policy "ps_all" on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Hilfsfunktion zum Anlegen
create or replace function public.notify(uid uuid, k text, t text, b text, u text, r uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications(user_id, kind, title, body, url, ref)
  select uid, k, t, b, u, r where uid is not null and exists (select 1 from public.profiles p where p.id = uid and not p.managed);
$$;
create or replace function public.pname(uid uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select name from public.profiles where id = uid), '?');
$$;

-- ---- Trigger: wer bekommt wann eine Nachricht ----
create or replace function public.trg_proposal() returns trigger language plpgsql security definer set search_path = public as $$
declare m record; other uuid;
begin
  select * into m from matches where id = new.match_id;
  if tg_op = 'INSERT' then
    other := case when m.p1 = new.proposer then m.p2 else m.p1 end;
    perform notify(other, 'proposal', 'Neuer Terminvorschlag', pname(new.proposer) || ' schlägt ' || to_char(new.proposed_at at time zone 'Europe/Berlin', 'DD.MM. HH24:MI') || ' Uhr vor', '#/spiel/' || m.id, m.id);
  elsif new.status = 'accepted' and old.status <> 'accepted' then
    perform notify(new.proposer, 'proposal_ok', 'Termin bestätigt', 'Euer Spiel am ' || to_char(new.proposed_at at time zone 'Europe/Berlin', 'DD.MM. HH24:MI') || ' Uhr steht', '#/spiel/' || m.id, m.id);
  end if;
  return new;
end $$;
drop trigger if exists trg_proposal on public.proposals;
create trigger trg_proposal after insert or update on public.proposals for each row execute function public.trg_proposal();

create or replace function public.trg_message() returns trigger language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select * into m from matches where id = new.match_id;
  perform notify(case when m.p1 = new.author then m.p2 else m.p1 end, 'message', 'Nachricht von ' || pname(new.author), left(new.text, 120), '#/spiel/' || m.id, m.id);
  return new;
end $$;
drop trigger if exists trg_message on public.messages;
create trigger trg_message after insert on public.messages for each row execute function public.trg_message();

create or replace function public.trg_friend() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform notify(new.addressee, 'friend', 'Freundschaftsanfrage', pname(new.requester) || ' möchte mit dir befreundet sein', '#/freunde');
  elsif new.status = 'accepted' and old.status <> 'accepted' then perform notify(new.requester, 'friend_ok', 'Neuer Freund', pname(new.addressee) || ' hat deine Anfrage angenommen', '#/freunde');
  end if;
  return new;
end $$;
drop trigger if exists trg_friend on public.friendships;
create trigger trg_friend after insert or update on public.friendships for each row execute function public.trg_friend();

create or replace function public.trg_duel() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notify(new.p2, 'duel', 'Trainings-Duell', pname(new.p1) || ' fordert dich zu einem Trainings-Duell heraus', '#/training');
  return new;
end $$;
drop trigger if exists trg_duel on public.training_duels;
create trigger trg_duel after insert on public.training_duels for each row execute function public.trg_duel();

create or replace function public.trg_match() returns trigger language plpgsql security definer set search_path = public as $$
declare bname text;
begin
  if tg_op = 'INSERT' then
    if new.kind = 'friendly' and new.created_by is not null then
      perform notify(case when new.p1 = new.created_by then new.p2 else new.p1 end, 'friendly', 'Freundschaftsspiel', pname(new.created_by) || ' möchte gegen dich spielen', '#/live/' || new.id, new.id);
    end if;
    return new;
  end if;
  -- an ein Board aufgerufen (vor Ort)
  if new.board is not null and (old.board is null or old.board <> new.board) then
    select b->>'name' into bname from tournaments t, jsonb_array_elements(t.boards) b where t.id = new.tournament_id and (b->>'nr')::int = new.board;
    perform notify(new.p1, 'called', 'Du bist dran!', 'Bitte an ' || coalesce(bname, 'Board ' || new.board) || ' – gegen ' || pname(new.p2), '#/spiel/' || new.id, new.id);
    perform notify(new.p2, 'called', 'Du bist dran!', 'Bitte an ' || coalesce(bname, 'Board ' || new.board) || ' – gegen ' || pname(new.p1), '#/spiel/' || new.id, new.id);
  end if;
  -- Online-Spiel wurde gestartet: der andere Spieler soll dazukommen
  if old.status <> 'live' and new.status = 'live' and new.board is null then
    perform notify(new.p1, 'live', 'Dein Spiel läuft', pname(new.p1) || ' gegen ' || pname(new.p2) || ' wurde gestartet', '#/live/' || new.id, new.id);
    perform notify(new.p2, 'live', 'Dein Spiel läuft', pname(new.p1) || ' gegen ' || pname(new.p2) || ' wurde gestartet', '#/live/' || new.id, new.id);
  end if;
  return new;
end $$;
drop trigger if exists trg_match on public.matches;
create trigger trg_match after insert or update on public.matches for each row execute function public.trg_match();

create or replace function public.trg_league_member() returns trigger language plpgsql security definer set search_path = public as $$
declare l record;
begin
  select * into l from leagues where id = new.league_id;
  perform notify(new.player_id, 'league', 'Saison startet', 'Du spielst in ' || l.name || '. Viel Erfolg!', '#/liga/' || l.id, l.id);
  return new;
end $$;
drop trigger if exists trg_league_member on public.league_members;
create trigger trg_league_member after insert on public.league_members for each row execute function public.trg_league_member();

-- ---- Erinnerungen (stündlich per pg_cron) ----
create or replace function public.remind_deadlines() returns void language plpgsql security definer set search_path = public as $$
declare m record;
begin
  -- Spieltag endet in weniger als 48 Stunden, Spiel noch nicht gespielt
  for m in select * from matches where league_id is not null and status <> 'done' and deadline between now() and now() + interval '48 hours' loop
    if not exists (select 1 from notifications n where n.ref = m.id and n.kind = 'deadline' and n.created_at > now() - interval '30 hours') then
      perform notify(m.p1, 'deadline', 'Spieltag endet bald', 'Dein Spiel gegen ' || pname(m.p2) || ' muss bis ' || to_char(m.deadline at time zone 'Europe/Berlin', 'DD.MM. HH24:MI') || ' Uhr gespielt sein', '#/spiel/' || m.id, m.id);
      perform notify(m.p2, 'deadline', 'Spieltag endet bald', 'Dein Spiel gegen ' || pname(m.p1) || ' muss bis ' || to_char(m.deadline at time zone 'Europe/Berlin', 'DD.MM. HH24:MI') || ' Uhr gespielt sein', '#/spiel/' || m.id, m.id);
    end if;
  end loop;
  -- vereinbarter Termin in 1–2 Stunden
  for m in select * from matches where status = 'scheduled' and scheduled_at between now() + interval '1 hour' and now() + interval '2 hours' loop
    if not exists (select 1 from notifications n where n.ref = m.id and n.kind = 'soon') then
      perform notify(m.p1, 'soon', 'Gleich geht''s los', 'Dein Spiel gegen ' || pname(m.p2) || ' um ' || to_char(m.scheduled_at at time zone 'Europe/Berlin', 'HH24:MI') || ' Uhr', '#/spiel/' || m.id, m.id);
      perform notify(m.p2, 'soon', 'Gleich geht''s los', 'Dein Spiel gegen ' || pname(m.p1) || ' um ' || to_char(m.scheduled_at at time zone 'Europe/Berlin', 'HH24:MI') || ' Uhr', '#/spiel/' || m.id, m.id);
    end if;
  end loop;
end $$;

do $$ begin
  begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
end $$;

notify pgrst, 'reload schema';

-- ---- Stündliche Erinnerungen einschalten (pg_cron) ----
-- Falls hier ein Fehler kommt: im Dashboard unter Database → Extensions „pg_cron“ aktivieren und diesen Teil erneut ausführen.
create extension if not exists pg_cron;
select cron.unschedule('oche-reminders') where exists (select 1 from cron.job where jobname = 'oche-reminders');
select cron.schedule('oche-reminders', '7 * * * *', 'select public.remind_deadlines()');
