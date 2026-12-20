-- =====================================================================
--  Dart-Liga – Datenbank für Supabase
--  Im Supabase-Dashboard: SQL Editor → New query → alles einfügen → Run
-- =====================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists is_admin boolean not null default false;

-- Saison: Spieler melden sich an, beim Start wird zufällig in Ligen à max. 8 Spieler aufgeteilt
create table if not exists public.seasons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  start_date date not null,
  end_date date not null,
  max_per_league int not null default 8,
  game_mode jsonb not null default '{"start":501,"legs":3,"out":"double"}',
  owner_id uuid references public.profiles(id) on delete set null,
  status text not null default 'signup',          -- signup | running | done
  created_at timestamptz not null default now()
);

create table if not exists public.season_members (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (season_id, player_id)
);

create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  start_date date not null,
  end_date date not null,
  double_round boolean not null default false,
  game_mode jsonb not null default '{"start":501,"legs":3,"out":"double"}',
  owner_id uuid references public.profiles(id) on delete set null,
  status text not null default 'signup',          -- signup | running | done
  created_at timestamptz not null default now()
);
alter table public.leagues add column if not exists season_id uuid references public.seasons(id) on delete cascade;

create table if not exists public.league_members (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (league_id, player_id)
);

create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  date date not null,
  start_time text,
  mode text not null default 'groups_ko',          -- groups_ko | ko
  group_size int not null default 4,
  advance int not null default 2,
  max_players int,
  game_mode jsonb not null default '{"start":501,"legs":2,"out":"double"}',
  owner_id uuid references public.profiles(id) on delete set null,
  status text not null default 'signup',           -- signup | running | done
  winner uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.tournament_members (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (tournament_id, player_id)
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'friendly',           -- league | tournament | friendly
  league_id uuid references public.leagues(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  stage text,                                      -- group | ko
  group_no int,
  round int,
  slot int,
  matchday int,
  p1 uuid references public.profiles(id) on delete set null,
  p2 uuid references public.profiles(id) on delete set null,
  deadline timestamptz,
  scheduled_at timestamptz,
  status text not null default 'open',             -- open | scheduled | live | done
  legs1 int not null default 0,
  legs2 int not null default 0,
  winner uuid references public.profiles(id) on delete set null,
  bye boolean not null default false,
  game_mode jsonb,
  live_state jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists matches_league_idx on public.matches(league_id);
create index if not exists matches_tournament_idx on public.matches(tournament_id);

create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  proposer uuid not null references public.profiles(id) on delete cascade,
  proposed_at timestamptz not null,
  status text not null default 'open',             -- open | accepted | declined
  created_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  author uuid not null references public.profiles(id) on delete cascade,
  text text not null check (char_length(text) <= 500),
  created_at timestamptz not null default now()
);

create table if not exists public.player_stats (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  darts int default 0, points int default 0, f9darts int default 0, f9points int default 0,
  co_att int default 0, co_hit int default 0, high_finish int default 0, high_score int default 0,
  n180 int default 0, n140 int default 0, n100 int default 0, n60 int default 0,
  legs_won int default 0, best_leg int, avg numeric, f9avg numeric,
  created_at timestamptz not null default now()
);

-- ---------- Profil automatisch bei Registrierung anlegen ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1)), 30))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Hilfsfunktionen für Berechtigungen ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;

-- Niemand außer einem Admin darf das Admin-Recht setzen oder entziehen
create or replace function public.protect_admin_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_admin is distinct from old.is_admin and not public.is_admin() and auth.uid() is not null then
    new.is_admin := old.is_admin;
  end if;
  return new;
end $$;
drop trigger if exists protect_admin_flag on public.profiles;
create trigger protect_admin_flag before update on public.profiles for each row execute function public.protect_admin_flag();

create or replace function public.is_league_staff(lid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from leagues where id = lid and owner_id = auth.uid())
      or exists (select 1 from league_members where league_id = lid and player_id = auth.uid());
$$;
create or replace function public.is_tournament_staff(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from tournaments where id = tid and owner_id = auth.uid())
      or exists (select 1 from tournament_members where tournament_id = tid and player_id = auth.uid());
$$;
create or replace function public.can_edit_match(mid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from matches m where m.id = mid and (
      auth.uid() in (m.p1, m.p2, m.created_by)
      or (m.league_id is not null and public.is_league_staff(m.league_id))
      or (m.tournament_id is not null and public.is_tournament_staff(m.tournament_id))));
$$;

-- ---------- Zugriff für die Webseite freigeben ----------
-- (neue Supabase-Projekte geben Tabellen nicht mehr automatisch frei;
--  wer was darf, regeln danach die Row-Level-Security-Regeln unten)
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to anon, authenticated;

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.seasons enable row level security;
alter table public.season_members enable row level security;
alter table public.leagues enable row level security;
alter table public.league_members enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_members enable row level security;
alter table public.matches enable row level security;
alter table public.proposals enable row level security;
alter table public.messages enable row level security;
alter table public.player_stats enable row level security;

-- Alles ist öffentlich lesbar (Tabellen, Spielpläne, Statistik)
do $$ declare t text; begin
  foreach t in array array['profiles','seasons','season_members','leagues','league_members','tournaments','tournament_members','matches','proposals','messages','player_stats'] loop
    execute format('drop policy if exists "read_all" on public.%I', t);
    execute format('create policy "read_all" on public.%I for select using (true)', t);
  end loop;
end $$;

-- Profile
drop policy if exists "own_profile_ins" on public.profiles;
create policy "own_profile_ins" on public.profiles for insert with check (id = auth.uid());
drop policy if exists "own_profile_upd" on public.profiles;
create policy "own_profile_upd" on public.profiles for update using (id = auth.uid() or public.is_admin());

-- Saisons (nur Admin anlegen/verwalten, Spieler melden sich selbst an)
drop policy if exists "s_ins" on public.seasons;
create policy "s_ins" on public.seasons for insert with check (public.is_admin());
drop policy if exists "s_upd" on public.seasons;
create policy "s_upd" on public.seasons for update using (public.is_admin());
drop policy if exists "s_del" on public.seasons;
create policy "s_del" on public.seasons for delete using (public.is_admin());
drop policy if exists "sm_ins" on public.season_members;
create policy "sm_ins" on public.season_members for insert with check (
  public.is_admin() or (player_id = auth.uid() and exists (select 1 from seasons x where x.id = season_id and x.status = 'signup')));
drop policy if exists "sm_del" on public.season_members;
create policy "sm_del" on public.season_members for delete using (
  public.is_admin() or (player_id = auth.uid() and exists (select 1 from seasons x where x.id = season_id and x.status = 'signup')));

-- Ligen
drop policy if exists "league_ins" on public.leagues;
create policy "league_ins" on public.leagues for insert with check (public.is_admin());
drop policy if exists "league_upd" on public.leagues;
create policy "league_upd" on public.leagues for update using (public.is_admin());
drop policy if exists "league_del" on public.leagues;
create policy "league_del" on public.leagues for delete using (public.is_admin());

drop policy if exists "lm_ins" on public.league_members;
create policy "lm_ins" on public.league_members for insert with check (public.is_admin());
drop policy if exists "lm_del" on public.league_members;
create policy "lm_del" on public.league_members for delete using (public.is_admin());

-- Turniere (Teilnehmer dürfen Status/Sieger setzen, wenn das Finale eingetragen wird)
drop policy if exists "t_ins" on public.tournaments;
create policy "t_ins" on public.tournaments for insert with check (public.is_admin());
drop policy if exists "t_upd" on public.tournaments;
create policy "t_upd" on public.tournaments for update using (public.is_tournament_staff(id));
drop policy if exists "t_del" on public.tournaments;
create policy "t_del" on public.tournaments for delete using (public.is_admin());

drop policy if exists "tm_ins" on public.tournament_members;
create policy "tm_ins" on public.tournament_members for insert with check (
  public.is_admin() or (player_id = auth.uid() and exists (select 1 from tournaments t where t.id = tournament_id and t.status = 'signup')));
drop policy if exists "tm_del" on public.tournament_members;
create policy "tm_del" on public.tournament_members for delete using (
  public.is_admin() or (player_id = auth.uid() and exists (select 1 from tournaments t where t.id = tournament_id and t.status = 'signup')));

-- Spiele
drop policy if exists "m_ins" on public.matches;
create policy "m_ins" on public.matches for insert with check (
  public.is_admin() or (kind = 'friendly' and created_by = auth.uid()));
drop policy if exists "m_upd" on public.matches;
create policy "m_upd" on public.matches for update using (public.can_edit_match(id));
drop policy if exists "m_del" on public.matches;
create policy "m_del" on public.matches for delete using (public.is_admin() or (kind = 'friendly' and created_by = auth.uid()));

-- Terminvorschläge
drop policy if exists "p_ins" on public.proposals;
create policy "p_ins" on public.proposals for insert with check (proposer = auth.uid() and public.can_edit_match(match_id));
drop policy if exists "p_upd" on public.proposals;
create policy "p_upd" on public.proposals for update using (public.can_edit_match(match_id));
drop policy if exists "p_del" on public.proposals;
create policy "p_del" on public.proposals for delete using (proposer = auth.uid());

-- Nachrichten
drop policy if exists "msg_ins" on public.messages;
create policy "msg_ins" on public.messages for insert with check (author = auth.uid());

-- Statistik
drop policy if exists "ps_ins" on public.player_stats;
create policy "ps_ins" on public.player_stats for insert with check (public.can_edit_match(match_id));
drop policy if exists "ps_del" on public.player_stats;
create policy "ps_del" on public.player_stats for delete using (public.can_edit_match(match_id));

-- ---------- Admin festlegen ----------
-- Nach deiner Registrierung einmal ausführen (E-Mail anpassen):
-- update public.profiles set is_admin = true where id = (select id from auth.users where email = 'DEINE@EMAIL.de');

-- ---------- Echtzeit (Live-Spiele, Chat, Tabellen) ----------
do $$ declare t text; begin
  foreach t in array array['profiles','seasons','season_members','leagues','league_members','tournaments','tournament_members','matches','proposals','messages','player_stats'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- =====================================================================
--  Training (entspricht update-2-training.sql)
-- =====================================================================
create table if not exists public.training_results (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null,
  opts jsonb not null default '{}',
  score numeric not null,
  summary text,
  duel_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists training_results_player_idx on public.training_results(player_id);

create table if not exists public.training_duels (
  id uuid primary key default gen_random_uuid(),
  mode text not null,
  opts jsonb not null default '{}',
  seed bigint not null,
  p1 uuid not null references public.profiles(id) on delete cascade,
  p2 uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'invited',          -- invited | running | done | declined
  p1_score numeric, p2_score numeric,
  p1_view jsonb, p2_view jsonb,
  p1_done boolean not null default false,
  p2_done boolean not null default false,
  winner uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

grant select on public.training_results, public.training_duels to anon, authenticated;
grant insert, update, delete on public.training_results, public.training_duels to authenticated;

alter table public.training_results enable row level security;
alter table public.training_duels enable row level security;

drop policy if exists "read_all" on public.training_results;
create policy "read_all" on public.training_results for select using (true);
drop policy if exists "tr_ins" on public.training_results;
create policy "tr_ins" on public.training_results for insert with check (player_id = auth.uid());
drop policy if exists "tr_del" on public.training_results;
create policy "tr_del" on public.training_results for delete using (player_id = auth.uid() or public.is_admin());

drop policy if exists "read_all" on public.training_duels;
create policy "read_all" on public.training_duels for select using (true);
drop policy if exists "td_ins" on public.training_duels;
create policy "td_ins" on public.training_duels for insert with check (p1 = auth.uid());
drop policy if exists "td_upd" on public.training_duels;
create policy "td_upd" on public.training_duels for update using (auth.uid() in (p1, p2));
drop policy if exists "td_del" on public.training_duels;
create policy "td_del" on public.training_duels for delete using (auth.uid() in (p1, p2) or public.is_admin());

do $$ begin
  begin alter publication supabase_realtime add table public.training_results; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.training_duels; exception when duplicate_object then null; end;
end $$;

-- =====================================================================
--  Freunde, Bewertungen, Spieler ohne Login, Startgeld (entspricht update-3-social.sql)
-- =====================================================================
-- Spieler ohne eigenes Konto (vom Admin angelegt)
alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles alter column id set default gen_random_uuid();
alter table public.profiles add column if not exists managed boolean not null default false;

drop policy if exists "own_profile_ins" on public.profiles;
create policy "own_profile_ins" on public.profiles for insert with check (id = auth.uid() or public.is_admin());

-- Spieler löschen (nur Admin): entfernt auch das Login-Konto
create or replace function public.admin_delete_player(pid uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'Nur Admins dürfen Spieler löschen'; end if;
  if pid = auth.uid() then raise exception 'Du kannst dich nicht selbst löschen'; end if;
  delete from public.profiles where id = pid;
  delete from auth.users where id = pid;
end $$;
grant execute on function public.admin_delete_player(uuid) to authenticated;

-- Freundschaften
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references public.profiles(id) on delete cascade,
  addressee uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending',          -- pending | accepted | declined
  created_at timestamptz not null default now(),
  unique (requester, addressee)
);
-- Bewertungen nach einem Spiel (1–5 Punkte für Fairness und Spielweise)
create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  rater uuid not null references public.profiles(id) on delete cascade,
  rated uuid not null references public.profiles(id) on delete cascade,
  fairness int not null check (fairness between 1 and 5),
  quality int not null check (quality between 1 and 5),
  comment text check (char_length(comment) <= 300),
  created_at timestamptz not null default now(),
  unique (match_id, rater)
);

-- Turniere mit Startgeld
alter table public.tournaments add column if not exists entry_fee numeric not null default 0;
alter table public.tournaments add column if not exists paypal text;
alter table public.tournaments add column if not exists prize_mode text not null default 'percent'; -- percent | fixed
alter table public.tournaments add column if not exists prizes jsonb not null default '[]';
alter table public.tournament_members add column if not exists paid boolean not null default false;

grant select on public.friendships, public.ratings to anon, authenticated;
grant insert, update, delete on public.friendships, public.ratings to authenticated;

alter table public.friendships enable row level security;
alter table public.ratings enable row level security;

drop policy if exists "read_all" on public.friendships;
create policy "read_all" on public.friendships for select using (auth.uid() in (requester, addressee) or public.is_admin());
drop policy if exists "fr_ins" on public.friendships;
create policy "fr_ins" on public.friendships for insert with check (requester = auth.uid() and addressee <> auth.uid());
drop policy if exists "fr_upd" on public.friendships;
create policy "fr_upd" on public.friendships for update using (addressee = auth.uid());
drop policy if exists "fr_del" on public.friendships;
create policy "fr_del" on public.friendships for delete using (auth.uid() in (requester, addressee));

drop policy if exists "read_all" on public.ratings;
create policy "read_all" on public.ratings for select using (true);
drop policy if exists "rt_ins" on public.ratings;
create policy "rt_ins" on public.ratings for insert with check (
  rater = auth.uid() and rated <> auth.uid()
  and exists (select 1 from public.matches m where m.id = match_id and m.status = 'done'
              and auth.uid() in (m.p1, m.p2) and rated in (m.p1, m.p2)));
drop policy if exists "rt_del" on public.ratings;
create policy "rt_del" on public.ratings for delete using (rater = auth.uid() or public.is_admin());

-- Bezahlt-Haken darf nur der Admin setzen
drop policy if exists "tm_upd" on public.tournament_members;
create policy "tm_upd" on public.tournament_members for update using (public.is_admin());

do $$ begin
  begin alter publication supabase_realtime add table public.friendships; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.ratings; exception when duplicate_object then null; end;
end $$;

notify pgrst, 'reload schema';

-- Vor-Ort-Turniere (entspricht update-4-onsite.sql)
alter table public.tournaments add column if not exists boards jsonb not null default '[]';
alter table public.matches add column if not exists board int;
alter table public.matches add column if not exists called_at timestamptz;
notify pgrst, 'reload schema';

-- =====================================================================
--  Benachrichtigungen, Einstufung, Auf-/Abstieg (entspricht update-5-notify.sql;
--  die stündlichen Erinnerungen per pg_cron stehen nur in update-5-notify.sql)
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


-- =====================================================================
--  Update 6: Fair Play – Ergebnis bestätigen, Check-in mit 30 Min.
--            Wartezeit, Spiel abgeben, Einspruch beim Admin
-- =====================================================================
alter table public.matches add column if not exists pending_result jsonb;   -- gemeldetes, noch unbestätigtes Ergebnis
alter table public.matches add column if not exists checkin1 timestamptz;   -- Spieler 1 ist zum Termin da
alter table public.matches add column if not exists checkin2 timestamptz;
alter table public.matches add column if not exists decision jsonb;         -- kampflose Wertung {type, against, at}
alter table public.matches add column if not exists appeal jsonb;           -- Einspruch {by, reason, status, ...}

-- Schutz: Spieler dürfen Ergebnisse nicht an der Bestätigung vorbei eintragen oder Wertungen ändern
create or replace function public.trg_match_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or public.is_admin() or new.kind = 'friendly' then return new; end if;
  if coalesce(new.appeal->>'status', '') is distinct from coalesce(old.appeal->>'status', '') and coalesce(new.appeal->>'status', '') <> 'open' then
    raise exception 'Über Einsprüche entscheidet nur der Admin';
  end if;
  if old.status = 'done' and (new.status <> 'done' or new.winner is distinct from old.winner or new.legs1 <> old.legs1
      or new.legs2 <> old.legs2 or new.decision is distinct from old.decision) then
    raise exception 'Nur der Admin kann ein gewertetes Spiel ändern – lege Einspruch ein';
  end if;
  if old.status <> 'done' and new.status = 'done' and not new.bye then
    if old.status = 'live' then return new; end if;                                   -- online gespielt
    if (new.decision->>'against')::uuid = me and new.decision->>'type' in ('declined', 'forfeit') then return new; end if;
    if new.decision->>'type' = 'noshow' and old.scheduled_at + interval '30 minutes' < now()
       and ((old.checkin1 is not null) <> (old.checkin2 is not null))
       and (new.decision->>'against')::uuid = (case when old.checkin1 is null then old.p1 else old.p2 end) then return new; end if;
    if old.pending_result is not null and (old.pending_result->>'by')::uuid <> me and me in (old.p1, old.p2)
       and new.legs1 = (old.pending_result->>'legs1')::int and new.legs2 = (old.pending_result->>'legs2')::int then return new; end if;
    raise exception 'Das Ergebnis muss vom Gegner bestätigt werden';
  end if;
  return new;
end $$;
drop trigger if exists trg_match_guard on public.matches;
create trigger trg_match_guard before update on public.matches for each row execute function public.trg_match_guard();

-- Admins benachrichtigen, wenn etwas zu prüfen ist
create or replace function public.trg_match_review() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.appeal is not null and new.appeal->>'status' = 'open' and (old.appeal is null or old.appeal->>'status' <> 'open') then
    perform notify(id, 'review', 'Einspruch', pname((new.appeal->>'by')::uuid) || ': ' || pname(new.p1) || ' – ' || pname(new.p2), '#/spiel/' || new.id, new.id) from profiles where is_admin;
  end if;
  if new.pending_result ? 'disputed' and not coalesce(old.pending_result ? 'disputed', false) then
    perform notify(id, 'review', 'Ergebnis strittig', pname(new.p1) || ' – ' || pname(new.p2), '#/spiel/' || new.id, new.id) from profiles where is_admin;
  end if;
  return new;
end $$;
drop trigger if exists trg_match_review on public.matches;
create trigger trg_match_review after update on public.matches for each row execute function public.trg_match_review();

-- Nicht erschienen: nach 30 Minuten gewinnt, wer eingecheckt hat (läuft per pg_cron alle 5 Minuten,
-- zusätzlich erledigt das die Webseite, sobald einer der Spieler sie offen hat)
create or replace function public.resolve_noshows() returns void language plpgsql security definer set search_path = public as $$
declare m record; L int; absent uuid; w uuid;
begin
  for m in select * from matches where status <> 'done' and decision is null and scheduled_at is not null and p1 is not null and p2 is not null
      and scheduled_at + interval '30 minutes' < now() and ((checkin1 is null) <> (checkin2 is null)) loop
    select coalesce((coalesce(m.game_mode, l.game_mode, t.game_mode)->>'legs')::int, 3) into L
      from (select 1) x left join leagues l on l.id = m.league_id left join tournaments t on t.id = m.tournament_id;
    absent := case when m.checkin1 is null then m.p1 else m.p2 end;
    w := case when absent = m.p1 then m.p2 else m.p1 end;
    update matches set status = 'done', winner = w, legs1 = case when w = m.p1 then L else 0 end, legs2 = case when w = m.p2 then L else 0 end,
      finished_at = now(), pending_result = null, decision = jsonb_build_object('type', 'noshow', 'against', absent, 'at', now())
      where id = m.id and status <> 'done';
    insert into messages(match_id, author, text) values (m.id, w, '⏱ ' || pname(absent) || ' ist nicht innerhalb von 30 Minuten erschienen. Das Spiel wird mit ' || L || ' : 0 für ' || pname(w) || ' gewertet. Einspruch ist möglich.');
    if m.stage = 'ko' then
      update matches set p1 = case when m.slot % 2 = 0 then w else p1 end, p2 = case when m.slot % 2 = 1 then w else p2 end
        where tournament_id = m.tournament_id and stage = 'ko' and round = m.round + 1 and slot = m.slot / 2;
      if not found then update tournaments set status = 'done', winner = w where id = m.tournament_id; end if;
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

-- =====================================================================
--  Update 7: Sets, Doppel & Mannschaften, Verwarnungen & Sperren, Datensicherung
-- =====================================================================
-- ---------- Sets (PDC-Format) ----------
-- game_mode.sets = Sätze zum Sieg; legs1/legs2 zählen dann gewonnene Sätze.
create or replace function public.resolve_noshows() returns void language plpgsql security definer set search_path = public as $$
declare m record; L int; absent uuid; w uuid; gm jsonb; tf jsonb;
begin
  for m in select * from matches where status <> 'done' and decision is null and scheduled_at is not null and p1 is not null and p2 is not null
      and scheduled_at + interval '30 minutes' < now() and ((checkin1 is null) <> (checkin2 is null)) loop
    select coalesce(m.game_mode, l.game_mode, t.game_mode), l.team_format into gm, tf
      from (select 1) x left join leagues l on l.id = m.league_id left join tournaments t on t.id = m.tournament_id;
    L := case when m.kind = 'teammatch'
      then coalesce((tf->>'singles')::int, 4) + coalesce((tf->>'doubles')::int, 2)
      else coalesce(nullif((gm->>'sets')::int, 0), (gm->>'legs')::int, 3) end;
    absent := case when m.checkin1 is null then m.p1 else m.p2 end;
    w := case when absent = m.p1 then m.p2 else m.p1 end;
    update matches set status = 'done', winner = w, legs1 = case when w = m.p1 then L else 0 end, legs2 = case when w = m.p2 then L else 0 end,
      finished_at = now(), pending_result = null, decision = jsonb_build_object('type', 'noshow', 'against', absent, 'at', now())
      where id = m.id and status <> 'done';
    insert into messages(match_id, author, text) values (m.id, w, '⏱ ' || pname(absent) || ' ist nicht innerhalb von 30 Minuten erschienen. Das Spiel wird mit ' || L || ' : 0 für ' || pname(w) || ' gewertet. Einspruch ist möglich.');
    if m.stage = 'ko' then
      update matches set p1 = case when m.slot % 2 = 0 then w else p1 end, p2 = case when m.slot % 2 = 1 then w else p2 end
        where tournament_id = m.tournament_id and stage = 'ko' and round = m.round + 1 and slot = m.slot / 2;
      if not found then update tournaments set status = 'done', winner = w where id = m.tournament_id; end if;
    end if;
  end loop;
end $$;

-- ---------- Doppel und Mannschaften ----------
-- Ein Team ist ein Profil ohne Login (managed) mit Mitgliedern. Dadurch funktionieren Tabellen,
-- Spielpläne, Turnierbäume und Namen wie bei Einzelspielern.
alter table public.profiles add column if not exists is_team boolean not null default false;
alter table public.profiles add column if not exists team_type text;          -- 'double' | 'team'
alter table public.profiles add column if not exists members uuid[];
alter table public.profiles add column if not exists captain uuid;
alter table public.seasons add column if not exists format text not null default 'single';      -- single | double | team
alter table public.seasons add column if not exists team_format jsonb;                            -- {singles, doubles}
alter table public.leagues add column if not exists format text not null default 'single';
alter table public.leagues add column if not exists team_format jsonb;
alter table public.tournaments add column if not exists format text not null default 'single';
alter table public.matches add column if not exists parent_id uuid references public.matches(id) on delete cascade;
alter table public.matches add column if not exists rubber int;           -- Nr. des Spiels in der Begegnung
alter table public.matches add column if not exists rtype text;           -- single | double
alter table public.matches add column if not exists side1 uuid[];         -- Doppel: Spieler der Seite 1
alter table public.matches add column if not exists side2 uuid[];
create index if not exists matches_parent_idx on public.matches(parent_id);

-- Auf welcher Seite steht uid in diesem Spiel? (0, 1 oder -1)
create or replace function public.match_side(m public.matches, uid uuid) returns int language sql stable security definer set search_path = public as $$
  select case
    when uid is null then -1
    when uid = m.p1 or uid = any(coalesce(m.side1, '{}')) or exists (select 1 from profiles p where p.id = m.p1 and uid = any(coalesce(p.members, '{}'))) then 0
    when uid = m.p2 or uid = any(coalesce(m.side2, '{}')) or exists (select 1 from profiles p where p.id = m.p2 and uid = any(coalesce(p.members, '{}'))) then 1
    else -1 end;
$$;
create or replace function public.is_team_member(tid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = tid and is_team and auth.uid() = any(coalesce(members, '{}')));
$$;

create or replace function public.can_edit_match(mid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from matches m where m.id = mid and (
      auth.uid() in (m.p1, m.p2, m.created_by)
      or public.match_side(m, auth.uid()) >= 0
      or (m.league_id is not null and public.is_league_staff(m.league_id))
      or (m.tournament_id is not null and public.is_tournament_staff(m.tournament_id))
      or (m.parent_id is not null and exists (select 1 from matches pm where pm.id = m.parent_id and (
            public.match_side(pm, auth.uid()) >= 0 or public.is_admin()
            or (pm.league_id is not null and public.is_league_staff(pm.league_id)))))));
$$;

-- Teams gründen und verwalten: Kapitän (oder Admin)
drop policy if exists "own_profile_ins" on public.profiles;
create policy "own_profile_ins" on public.profiles for insert with check (
  id = auth.uid() or public.is_admin()
  or (is_team and managed and captain = auth.uid() and auth.uid() = any(members) and not is_admin));
drop policy if exists "own_profile_upd" on public.profiles;
create policy "own_profile_upd" on public.profiles for update using (
  id = auth.uid() or public.is_admin() or (is_team and (captain = auth.uid() or auth.uid() = any(members))));
drop policy if exists "team_del" on public.profiles;
create policy "team_del" on public.profiles for delete using (is_team and (captain = auth.uid() or public.is_admin()));

-- Mitglieder dürfen nur sich selbst austragen; Kapitän und Admin dürfen alles am Team
create or replace function public.protect_team() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.is_team or auth.uid() is null or public.is_admin() or old.captain = auth.uid() then return new; end if;
  if new.name is distinct from old.name or new.captain is distinct from old.captain or new.team_type is distinct from old.team_type
     or not (new.members <@ old.members and public.array_minus(old.members, new.members) = array[auth.uid()]) then
    raise exception 'Nur der Kapitän kann das Team ändern';
  end if;
  return new;
end $$;
-- Array-Differenz
create or replace function public.array_minus(a uuid[], b uuid[]) returns uuid[] language sql immutable as $$
  select coalesce(array_agg(x), '{}') from unnest(a) x where not x = any(b);
$$;
drop trigger if exists protect_team on public.profiles;
create trigger protect_team before update on public.profiles for each row execute function public.protect_team();

-- Neue Teammitglieder benachrichtigen
create or replace function public.trg_team() returns trigger language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not new.is_team then return new; end if;
  foreach uid in array coalesce(new.members, '{}') loop
    if uid <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000') and (tg_op = 'INSERT' or not uid = any(coalesce(old.members, '{}'))) then
      perform notify(uid, 'team', 'Neues Team', 'Du bist jetzt im Team „' || new.name || '“', '#/teams', new.id);
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists trg_team on public.profiles;
create trigger trg_team after insert or update on public.profiles for each row execute function public.trg_team();

-- Anmeldung mit Team (Kapitän oder Mitglied)
drop policy if exists "sm_ins" on public.season_members;
create policy "sm_ins" on public.season_members for insert with check (
  public.is_admin() or ((player_id = auth.uid() or public.is_team_member(player_id))
    and exists (select 1 from seasons x where x.id = season_id and x.status = 'signup')));
drop policy if exists "sm_del" on public.season_members;
create policy "sm_del" on public.season_members for delete using (
  public.is_admin() or ((player_id = auth.uid() or public.is_team_member(player_id))
    and exists (select 1 from seasons x where x.id = season_id and x.status = 'signup')));
drop policy if exists "tm_ins" on public.tournament_members;
create policy "tm_ins" on public.tournament_members for insert with check (
  public.is_admin() or ((player_id = auth.uid() or public.is_team_member(player_id))
    and exists (select 1 from tournaments t where t.id = tournament_id and t.status = 'signup')));
drop policy if exists "tm_del" on public.tournament_members;
create policy "tm_del" on public.tournament_members for delete using (
  public.is_admin() or ((player_id = auth.uid() or public.is_team_member(player_id))
    and exists (select 1 from tournaments t where t.id = tournament_id and t.status = 'signup')));

-- Fair-Play-Schutz, jetzt auch für Teams und Mannschaftsbegegnungen
create or replace function public.trg_match_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); ms int;
begin
  if me is null or public.is_admin() or new.kind = 'friendly' then return new; end if;
  ms := public.match_side(old, me);
  if coalesce(new.appeal->>'status', '') is distinct from coalesce(old.appeal->>'status', '') and coalesce(new.appeal->>'status', '') <> 'open' then
    raise exception 'Über Einsprüche entscheidet nur der Admin';
  end if;
  if public.is_banned(me) and (new.status is distinct from old.status or new.pending_result is distinct from old.pending_result) then
    raise exception 'Du bist zurzeit gesperrt';
  end if;
  if old.status = 'done' and (new.status <> 'done' or new.winner is distinct from old.winner or new.legs1 <> old.legs1
      or new.legs2 <> old.legs2 or new.decision is distinct from old.decision) then
    raise exception 'Nur der Admin kann ein gewertetes Spiel ändern – lege Einspruch ein';
  end if;
  if old.status <> 'done' and new.status = 'done' and not new.bye then
    if old.status = 'live' and old.kind <> 'teammatch' then return new; end if;   -- online gespielt
    -- Mannschaftsbegegnung: Ergebnis muss genau den gewerteten Einzelspielen entsprechen
    if old.kind = 'teammatch' and new.decision is null
       and not exists (select 1 from matches r where r.parent_id = old.id and r.status <> 'done')
       and new.legs1 = (select count(*) from matches r where r.parent_id = old.id and r.legs1 > r.legs2)
       and new.legs2 = (select count(*) from matches r where r.parent_id = old.id and r.legs2 > r.legs1) then return new; end if;
    if new.decision->>'type' in ('declined', 'forfeit') and ms >= 0
       and ms = (case when (new.decision->>'against')::uuid = old.p1 then 0 when (new.decision->>'against')::uuid = old.p2 then 1 else public.match_side(old, (new.decision->>'against')::uuid) end) then return new; end if;
    if new.decision->>'type' = 'noshow' and old.scheduled_at + interval '30 minutes' < now()
       and ((old.checkin1 is not null) <> (old.checkin2 is not null))
       and (new.decision->>'against')::uuid = (case when old.checkin1 is null then old.p1 else old.p2 end) then return new; end if;
    if old.pending_result is not null and ms >= 0 and ms <> public.match_side(old, (old.pending_result->>'by')::uuid)
       and new.legs1 = (old.pending_result->>'legs1')::int and new.legs2 = (old.pending_result->>'legs2')::int then return new; end if;
    raise exception 'Das Ergebnis muss vom Gegner bestätigt werden';
  end if;
  return new;
end $$;

-- ---------- Verwarnungen und Sperren ----------
create table if not exists public.sanctions (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('warning', 'ban')),
  reason text not null default '',
  until timestamptz,                 -- Sperre bis (leer = unbefristet); bei Verwarnungen leer
  match_id uuid references public.matches(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz              -- vorzeitig aufgehoben
);
alter table public.sanctions enable row level security;
grant select, insert, update, delete on public.sanctions to authenticated;
drop policy if exists "sa_sel" on public.sanctions;
create policy "sa_sel" on public.sanctions for select using (public.is_admin() or player_id = auth.uid());
drop policy if exists "sa_all" on public.sanctions;
create policy "sa_all" on public.sanctions for all using (public.is_admin()) with check (public.is_admin());
do $$ begin
  begin alter publication supabase_realtime add table public.sanctions; exception when duplicate_object then null; end;
end $$;

create or replace function public.is_banned(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select uid is not null and exists (select 1 from sanctions s where s.player_id = uid and s.type = 'ban' and s.lifted_at is null and (s.until is null or s.until > now()));
$$;

-- Betroffenen Spieler benachrichtigen
create or replace function public.trg_sanction() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notify(new.player_id, 'sanction', case when new.type = 'ban' then 'Du wurdest gesperrt' else 'Verwarnung' end,
    coalesce(nullif(new.reason, ''), 'Siehe Einstellungen') || case when new.type = 'ban' and new.until is not null then ' (bis ' || to_char(new.until at time zone 'Europe/Berlin', 'DD.MM.YYYY') || ')' else '' end,
    '#/einstellungen', new.id);
  return new;
end $$;
drop trigger if exists trg_sanction on public.sanctions;
create trigger trg_sanction after insert on public.sanctions for each row execute function public.trg_sanction();

-- Gesperrte Spieler können sich nicht anmelden und keine Freundschaftsspiele anlegen
drop policy if exists "sm_ins" on public.season_members;
create policy "sm_ins" on public.season_members for insert with check (
  public.is_admin() or ((player_id = auth.uid() or public.is_team_member(player_id)) and not public.is_banned(auth.uid())
    and exists (select 1 from seasons x where x.id = season_id and x.status = 'signup')));
drop policy if exists "tm_ins" on public.tournament_members;
create policy "tm_ins" on public.tournament_members for insert with check (
  public.is_admin() or ((player_id = auth.uid() or public.is_team_member(player_id)) and not public.is_banned(auth.uid())
    and exists (select 1 from tournaments t where t.id = tournament_id and t.status = 'signup')));
drop policy if exists "m_ins" on public.matches;
create policy "m_ins" on public.matches for insert with check (
  public.is_admin() or (kind = 'friendly' and created_by = auth.uid() and not public.is_banned(auth.uid())));

-- ---------- Datensicherung wiederherstellen (nur Admin) ----------
-- Während der Wiederherstellung werden keine Benachrichtigungen verschickt.
create or replace function public.notify(uid uuid, k text, t text, b text, u text, r uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications(user_id, kind, title, body, url, ref)
  select uid, k, t, b, u, r where uid is not null and coalesce(current_setting('oche.restore', true), '') <> 'on'
    and exists (select 1 from public.profiles p where p.id = uid and not p.managed);
$$;

create or replace function public.admin_restore(payload jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare t text; cols text; rec jsonb; ok int; bad int; res jsonb := '{}';
begin
  if not public.is_admin() then raise exception 'Nur der Admin darf eine Sicherung einspielen'; end if;
  perform set_config('oche.restore', 'on', true);
  foreach t in array array['profiles','seasons','leagues','tournaments','season_members','league_members','tournament_members',
      'matches','proposals','messages','player_stats','training_results','training_duels','friendships','ratings','sanctions'] loop
    continue when not (payload->'tables' ? t) or to_regclass('public.' || t) is null;
    select string_agg(format('%I = excluded.%I', column_name, column_name), ', ') into cols
      from information_schema.columns where table_schema = 'public' and table_name = t and column_name <> 'id';
    ok := 0; bad := 0;
    for rec in select * from jsonb_array_elements(payload->'tables'->t) loop
      begin
        execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) on conflict (id) do update set %s', t, t, cols) using rec;
        ok := ok + 1;
      exception when others then bad := bad + 1;
      end;
    end loop;
    res := res || jsonb_build_object(t, jsonb_build_object('ok', ok, 'skipped', bad));
  end loop;
  perform set_config('oche.restore', 'off', true);
  return res;
end $$;
grant execute on function public.admin_restore(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
--  Update 8: Cricket-Statistik, Board-Fotos je Aufnahme
-- =====================================================================
alter table public.player_stats add column if not exists mpr numeric;   -- Cricket: Marks pro Runde

create table if not exists public.visit_snaps (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid references public.profiles(id) on delete set null,
  leg int not null default 0,
  visit_no int not null default 0,
  data text not null,                       -- kleines JPEG als data:-URL (ca. 10–20 KB)
  created_at timestamptz not null default now()
);
create index if not exists visit_snaps_match_idx on public.visit_snaps(match_id);
alter table public.visit_snaps enable row level security;
grant select, insert, delete on public.visit_snaps to authenticated;
drop policy if exists "vs_sel" on public.visit_snaps;
create policy "vs_sel" on public.visit_snaps for select using (public.is_admin() or public.can_edit_match(match_id));
drop policy if exists "vs_ins" on public.visit_snaps;
create policy "vs_ins" on public.visit_snaps for insert with check (public.can_edit_match(match_id) and length(data) < 200000);
drop policy if exists "vs_del" on public.visit_snaps;
create policy "vs_del" on public.visit_snaps for delete using (public.is_admin());

-- Fotos älter als 30 Tage löschen (läuft per pg_cron täglich)
create or replace function public.cleanup_snaps() returns void language sql security definer set search_path = public as $$
  delete from public.visit_snaps where created_at < now() - interval '30 days';
$$;

-- Sicherung: Fotos werden bewusst nicht mitgesichert (zu groß, verfallen ohnehin)
notify pgrst, 'reload schema';

-- =====================================================================
--  Update 9: Teilnahmegebühr für Ligen (vorbereitet), Fehlermeldungen
-- =====================================================================
alter table public.seasons add column if not exists entry_fee numeric not null default 0;
alter table public.seasons add column if not exists paypal text;
alter table public.seasons add column if not exists fee_active boolean not null default false;  -- erst wenn true, sehen Spieler die Gebühr
alter table public.season_members add column if not exists paid boolean not null default false;
alter table public.season_members add column if not exists paid_at timestamptz;

-- Nur Admins dürfen den Bezahlt-Status setzen
create or replace function public.protect_paid() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and not public.is_admin() then new.paid := false; new.paid_at := null; end if;
    return new;
  end if;
  if auth.uid() is not null and not public.is_admin() and (new.paid is distinct from old.paid or new.paid_at is distinct from old.paid_at) then
    raise exception 'Den Bezahlt-Status setzt nur der Admin';
  end if;
  return new;
end $$;
drop trigger if exists protect_paid on public.season_members;
create trigger protect_paid before insert or update on public.season_members for each row execute function public.protect_paid();
drop policy if exists "sm_upd" on public.season_members;
create policy "sm_upd" on public.season_members for update using (public.is_admin());
grant update on public.season_members to authenticated;

-- Fehlermeldungen aus der Testphase
create table if not exists public.bug_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  text text not null check (length(text) between 1 and 2000),
  page text,
  info jsonb not null default '{}',
  status text not null default 'open' check (status in ('open','done')),
  note text,
  created_at timestamptz not null default now()
);
alter table public.bug_reports enable row level security;
grant select, insert, update, delete on public.bug_reports to authenticated;
drop policy if exists "br_sel" on public.bug_reports;
create policy "br_sel" on public.bug_reports for select using (public.is_admin() or user_id = auth.uid());
drop policy if exists "br_ins" on public.bug_reports;
create policy "br_ins" on public.bug_reports for insert with check (user_id = auth.uid() and status = 'open');
drop policy if exists "br_adm" on public.bug_reports;
create policy "br_adm" on public.bug_reports for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "br_del" on public.bug_reports;
create policy "br_del" on public.bug_reports for delete using (public.is_admin());
do $$ begin
  begin alter publication supabase_realtime add table public.bug_reports; exception when duplicate_object then null; end;
end $$;

create or replace function public.trg_bug() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify(id, 'review', 'Fehlermeldung', pname(new.user_id) || ': ' || left(new.text, 120), '#/admin', new.id) from profiles where is_admin;
  elsif new.status = 'done' and old.status <> 'done' and new.user_id is not null then
    perform notify(new.user_id, 'info', 'Deine Fehlermeldung ist erledigt', coalesce(new.note, left(new.text, 120)), '#/', new.id);
  end if;
  return new;
end $$;
drop trigger if exists trg_bug on public.bug_reports;
create trigger trg_bug after insert or update on public.bug_reports for each row execute function public.trg_bug();

notify pgrst, 'reload schema';

-- =====================================================================
--  Update 10: Turnier-Regeln (Gruppenphase und KO-Phase frei einstellbar),
--  Spiel um Platz 3, KO-Baum wird von der Datenbank fortgeschrieben
-- =====================================================================
alter table public.tournaments add column if not exists rules jsonb;   -- { groups: {...}, ko: {...} }

-- KO-Baum fortschreiben, sobald ein KO-Spiel gewertet ist – egal wer das Ergebnis bestätigt hat
-- (Spieler dürfen das nächste Spiel selbst nicht bearbeiten, deshalb macht das die Datenbank).
create or replace function public.trg_ko_advance() returns trigger language plpgsql security definer set search_path = public as $$
declare maxr int; fin record; thr record; loser uuid;
begin
  if new.stage not in ('ko', 'ko3') or new.tournament_id is null then return new; end if;
  if not (new.status = 'done' and old.status is distinct from 'done') then return new; end if;
  select max(round) into maxr from matches where tournament_id = new.tournament_id and stage = 'ko';
  if new.stage = 'ko' and new.round < maxr then
    update matches set p1 = case when new.slot % 2 = 0 then new.winner else p1 end,
                       p2 = case when new.slot % 2 = 1 then new.winner else p2 end
      where tournament_id = new.tournament_id and stage = 'ko' and round = new.round + 1 and slot = new.slot / 2;
    if new.round = maxr - 1 and not coalesce(new.bye, false) then
      loser := case when new.winner = new.p1 then new.p2 else new.p1 end;
      update matches set p1 = case when new.slot % 2 = 0 then loser else p1 end,
                         p2 = case when new.slot % 2 = 1 then loser else p2 end
        where tournament_id = new.tournament_id and stage = 'ko3';
    end if;
    return new;
  end if;
  -- Finale oder Spiel um Platz 3 beendet
  select * into fin from matches where tournament_id = new.tournament_id and stage = 'ko' and round = maxr limit 1;
  select * into thr from matches where tournament_id = new.tournament_id and stage = 'ko3' limit 1;
  if fin.id is not null and fin.status = 'done' then
    if thr.id is null or thr.status = 'done' then
      update tournaments set status = 'done', winner = fin.winner where id = new.tournament_id;
    else
      update tournaments set winner = fin.winner where id = new.tournament_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_ko_advance on public.matches;
create trigger trg_ko_advance after update on public.matches for each row execute function public.trg_ko_advance();

-- Nicht erschienen: Spielmodus je Spiel (Turnierrunden können unterschiedlich lang sein);
-- das Weiterschieben im KO-Baum übernimmt jetzt trg_ko_advance.
create or replace function public.resolve_noshows() returns void language plpgsql security definer set search_path = public as $$
declare m record; L int; absent uuid; w uuid; gm jsonb; tf jsonb;
begin
  for m in select * from matches where status <> 'done' and decision is null and scheduled_at is not null and p1 is not null and p2 is not null
      and scheduled_at + interval '30 minutes' < now() and ((checkin1 is null) <> (checkin2 is null)) loop
    select coalesce(m.game_mode, l.game_mode, t.game_mode), l.team_format into gm, tf
      from (select 1) x left join leagues l on l.id = m.league_id left join tournaments t on t.id = m.tournament_id;
    L := case when m.kind = 'teammatch'
      then coalesce((tf->>'singles')::int, 4) + coalesce((tf->>'doubles')::int, 2)
      else coalesce(nullif((gm->>'sets')::int, 0), (gm->>'legs')::int, 3) end;
    absent := case when m.checkin1 is null then m.p1 else m.p2 end;
    w := case when absent = m.p1 then m.p2 else m.p1 end;
    update matches set status = 'done', winner = w, legs1 = case when w = m.p1 then L else 0 end, legs2 = case when w = m.p2 then L else 0 end,
      finished_at = now(), pending_result = null, decision = jsonb_build_object('type', 'noshow', 'against', absent, 'at', now())
      where id = m.id and status <> 'done';
    insert into messages(match_id, author, text) values (m.id, w, '⏱ ' || pname(absent) || ' ist nicht innerhalb von 30 Minuten erschienen. Das Spiel wird mit ' || L || ' : 0 für ' || pname(w) || ' gewertet. Einspruch ist möglich.');
  end loop;
end $$;

notify pgrst, 'reload schema';

-- =====================================================================
--  Update 11: Ausbullen – das System ermittelt, wer beginnt
-- =====================================================================
-- Online (jeder an seinem Board): { round, t: { "0-1": {s,m,x,y}, "1-1": {...} } }
alter table public.matches add column if not exists bulloff jsonb;

notify pgrst, 'reload schema';

-- =====================================================================
--  Update 12: Funktionen freischalten (Admin legt fest, was Spieler sehen)
-- =====================================================================
create table if not exists public.app_settings (
  id text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
grant select on public.app_settings to anon, authenticated;
grant insert, update, delete on public.app_settings to authenticated;
drop policy if exists "as_sel" on public.app_settings;
create policy "as_sel" on public.app_settings for select using (true);
drop policy if exists "as_ins" on public.app_settings;
create policy "as_ins" on public.app_settings for insert with check (public.is_admin());
drop policy if exists "as_upd" on public.app_settings;
create policy "as_upd" on public.app_settings for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "as_del" on public.app_settings;
create policy "as_del" on public.app_settings for delete using (public.is_admin());
do $$ begin
  begin alter publication supabase_realtime add table public.app_settings; exception when duplicate_object then null; end;
end $$;

-- Vor-Ort-Leitstand: freie Boards automatisch mit dem nächsten Spiel belegen (Standard: an)
alter table public.tournaments add column if not exists auto_boards boolean not null default true;

notify pgrst, 'reload schema';

-- =====================================================================
--  Update 13: Offline-Turniere live ins Internet übertragen
--  Der Turnier-PC schickt mit einem Live-Code regelmäßig den Stand;
--  jeder kann ihn ohne Anmeldung auf der Live-Seite ansehen.
-- =====================================================================
create table if not exists public.offline_events (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Offline-Turnier',
  data jsonb,
  pushed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.offline_event_keys (
  event_id uuid primary key references public.offline_events(id) on delete cascade,
  token text not null unique
);
alter table public.offline_events enable row level security;
alter table public.offline_event_keys enable row level security;
grant select on public.offline_events to anon, authenticated;
grant insert, update, delete on public.offline_events to authenticated;
grant select, insert, update, delete on public.offline_event_keys to authenticated;
drop policy if exists "oe_sel" on public.offline_events;
create policy "oe_sel" on public.offline_events for select using (true);
drop policy if exists "oe_adm" on public.offline_events;
create policy "oe_adm" on public.offline_events for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "oek_adm" on public.offline_event_keys;
create policy "oek_adm" on public.offline_event_keys for all using (public.is_admin()) with check (public.is_admin());
do $$ begin
  begin alter publication supabase_realtime add table public.offline_events; exception when duplicate_object then null; end;
end $$;

-- Vom Turnier-PC aufgerufen (ohne Konto): nur mit gültigem Live-Code
create or replace function public.offline_push(p_token text, p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare eid uuid;
begin
  select event_id into eid from offline_event_keys where token = p_token;
  if eid is null then raise exception 'Unbekannter Live-Code'; end if;
  if pg_column_size(p_data) > 2000000 then raise exception 'Daten zu groß'; end if;
  update offline_events set data = p_data, pushed_at = now(),
    name = coalesce(nullif(p_data->'tournament'->>'name', ''), name)
    where id = eid;
  return eid;
end $$;
revoke all on function public.offline_push(text, jsonb) from public;
grant execute on function public.offline_push(text, jsonb) to anon, authenticated;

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

-- =====================================================================
--  Update 15: Umfragen auf der Startseite
--  Im Supabase SQL Editor einmal komplett ausführen.
-- =====================================================================

create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  description text,
  options jsonb not null default '[]',          -- ["Samstag, 23.01.", "Sonntag, 24.01.", ...]
  multi boolean not null default false,          -- mehrere Antworten erlaubt
  show_results text not null default 'after_vote' check (show_results in ('after_vote', 'always', 'after_end')),
  ends_at timestamptz,
  closed boolean not null default false,
  closed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.polls add column if not exists closed_at timestamptz;

create table if not exists public.poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  choices int[] not null,
  created_at timestamptz not null default now(),
  unique (poll_id, user_id)
);
grant select on public.polls to anon, authenticated;
grant insert, update, delete on public.polls to authenticated;
grant select, insert, update, delete on public.poll_votes to authenticated;
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
drop policy if exists "poll_sel" on public.polls;
create policy "poll_sel" on public.polls for select using (true);
drop policy if exists "poll_adm" on public.polls;
create policy "poll_adm" on public.polls for all using (public.is_admin()) with check (public.is_admin());
-- Stimmen: jeder sieht nur die eigene (Ergebnisse gibt es zusammengezählt über poll_results)
drop policy if exists "pv_sel" on public.poll_votes;
create policy "pv_sel" on public.poll_votes for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "pv_ins" on public.poll_votes;
create policy "pv_ins" on public.poll_votes for insert with check (
  user_id = auth.uid() and exists (select 1 from polls p where p.id = poll_id and not p.closed and (p.ends_at is null or p.ends_at > now())));
drop policy if exists "pv_upd" on public.poll_votes;
create policy "pv_upd" on public.poll_votes for update using (user_id = auth.uid()) with check (
  user_id = auth.uid() and exists (select 1 from polls p where p.id = poll_id and not p.closed and (p.ends_at is null or p.ends_at > now())));
drop policy if exists "pv_del" on public.poll_votes;
create policy "pv_del" on public.poll_votes for delete using (user_id = auth.uid() or public.is_admin());

-- Ergebnis: Stimmen je Antwort und Zahl der Teilnehmer (ohne Namen)
create or replace function public.poll_results(p_poll uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'voters', (select count(*) from poll_votes where poll_id = p_poll),
    'counts', coalesce((select json_object_agg(c, n) from (
       select c, count(*) n from poll_votes, unnest(choices) c where poll_id = p_poll group by c) t), '{}'::json));
$$;
grant execute on function public.poll_results(uuid) to anon, authenticated;

-- Alle Spieler über eine neue Umfrage benachrichtigen (Glocke, Push, ggf. E-Mail)
create or replace function public.poll_notify(p_poll uuid) returns int
language plpgsql security definer set search_path = public as $$
declare q text; n int;
begin
  if not public.is_admin() then raise exception 'Nur für Admins'; end if;
  select question into q from polls where id = p_poll;
  if q is null then return 0; end if;
  insert into notifications(user_id, kind, title, body, url, ref)
    select id, 'poll', 'Neue Umfrage', q, '#/', p_poll from profiles
    where not managed and not coalesce(is_team, false) and id <> auth.uid();
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.poll_notify(uuid) to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.polls; exception when others then null; end;
end $$;

-- Server-Rolle braucht Rechte auf die Tabellen (neuere Supabase-Projekte vergeben sie nicht mehr automatisch)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

notify pgrst, 'reload schema';

-- ===== Update 16: Chat (Spiel + Liga) =====
-- =====================================================================
--  Update 16: Chat im Spiel und Liga-Chat
--  Im Supabase SQL Editor einmal komplett ausführen.
-- =====================================================================

-- Chat im Spiel nutzt die vorhandene Tabelle „messages“.
-- Schreiben dürfen nur die Spieler des Spiels (bzw. Turnierleitung/Admin), nicht beliebige Zuschauer.
drop policy if exists "msg_ins" on public.messages;
create policy "msg_ins" on public.messages for insert with check (
  author = auth.uid() and (public.can_edit_match(match_id) or public.is_admin()));
drop policy if exists "msg_del" on public.messages;
create policy "msg_del" on public.messages for delete using (author = auth.uid() or public.is_admin());

-- Liga-Chat
create table if not exists public.league_messages (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  author uuid not null references public.profiles(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists league_messages_league_idx on public.league_messages (league_id, created_at);
grant select, insert, delete on public.league_messages to authenticated;
grant all on public.league_messages to service_role;
alter table public.league_messages enable row level security;

-- Lesen: Spieler der Liga und Admins
drop policy if exists "lmsg_sel" on public.league_messages;
create policy "lmsg_sel" on public.league_messages for select using (
  public.is_admin() or exists (select 1 from league_members lm where lm.league_id = league_messages.league_id and lm.player_id = auth.uid()));
-- Schreiben: nur in gestarteten Ligen, als Spieler der Liga (oder Admin)
drop policy if exists "lmsg_ins" on public.league_messages;
create policy "lmsg_ins" on public.league_messages for insert with check (
  author = auth.uid()
  and exists (select 1 from leagues l where l.id = league_id and l.status = 'running')
  and (public.is_admin() or exists (select 1 from league_members lm where lm.league_id = league_messages.league_id and lm.player_id = auth.uid())));
-- Löschen: eigene Nachricht oder Admin
drop policy if exists "lmsg_del" on public.league_messages;
create policy "lmsg_del" on public.league_messages for delete using (author = auth.uid() or public.is_admin());

do $$ begin
  begin alter publication supabase_realtime add table public.league_messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.messages; exception when duplicate_object then null; end;
end $$;

notify pgrst, 'reload schema';

-- ===== Update 17: Urkunden =====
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


notify pgrst, 'reload schema';

-- ===== Update 18: Härtung =====
-- Update 18: Sicherheit – interne Funktionen nicht mehr von außen aufrufbar
-- (Benachrichtigungen werden nur noch von der Seite selbst erzeugt, nicht per API)
revoke execute on function public.notify(uuid, text, text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.cleanup_snaps() from public, anon, authenticated;
revoke execute on function public.remind_deadlines() from public, anon, authenticated;
revoke execute on function public.resolve_noshows() from public, anon, authenticated;
alter function public.array_minus set search_path = public;

-- ===== Update 19: Brücken-Code =====
-- Update 19: Brücken-Code fürs Autodarts-Skript pro Spieler (gleich auf allen Geräten, nur für sich selbst lesbar)
create table if not exists public.user_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  bridge_code text check (bridge_code ~ '^[A-Z0-9]{4,12}$'),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.user_settings to authenticated;
grant all on public.user_settings to service_role;
alter table public.user_settings enable row level security;
drop policy if exists "us_own" on public.user_settings;
create policy "us_own" on public.user_settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());
notify pgrst, 'reload schema';

-- ===== Update 20: Offline-Modus für Vereine (Freigabe) =====
-- Update 20: Offline-Modus für Vereine – Anfrage auf der Seite, Freigabe durch den Admin, geschützter Download
-- Das Paket liegt im privaten Speicher „offline“ (Supabase Storage). Herunterladen können es nur Admins
-- und Spieler mit freigegebener Anfrage.

create table if not exists public.offline_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  club text not null check (char_length(club) between 2 and 100),
  place text check (char_length(place) <= 100),
  boards int check (boards between 1 and 8),
  message text check (char_length(message) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'revoked')),
  admin_note text check (char_length(admin_note) <= 500),
  event_id uuid references public.offline_events(id) on delete set null,
  live_token text,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  downloaded_at timestamptz,
  downloads int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists offline_requests_user_idx on public.offline_requests (user_id);

grant select, insert, delete on public.offline_requests to authenticated;
grant all on public.offline_requests to service_role;
alter table public.offline_requests enable row level security;
drop policy if exists "oreq_sel" on public.offline_requests;
create policy "oreq_sel" on public.offline_requests for select using (user_id = auth.uid() or public.is_admin());
-- Anfragen stellt jeder angemeldete Spieler für sich selbst; nur eine offene oder freigegebene zur Zeit
drop policy if exists "oreq_ins" on public.offline_requests;
create policy "oreq_ins" on public.offline_requests for insert with check (
  user_id = auth.uid() and status = 'pending' and event_id is null and live_token is null
  and admin_note is null and decided_by is null and decided_at is null and downloads = 0 and downloaded_at is null
  and not exists (select 1 from public.offline_requests r where r.user_id = auth.uid() and r.status in ('pending', 'approved')));
-- Eigene offene Anfrage zurückziehen; Admins dürfen alles löschen
drop policy if exists "oreq_del" on public.offline_requests;
create policy "oreq_del" on public.offline_requests for delete using ((user_id = auth.uid() and status = 'pending') or public.is_admin());
-- Ändern nur über die Funktionen unten (kein direktes Update)

-- Freigeben, ablehnen oder Freigabe entziehen (nur Admin)
create or replace function public.offline_decide(p_id uuid, p_action text, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare r offline_requests; ev uuid; tok text; abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if not public.is_admin() then raise exception 'Nur für Admins'; end if;
  select * into r from offline_requests where id = p_id for update;
  if r.id is null then raise exception 'Anfrage nicht gefunden'; end if;
  if p_action = 'approve' then
    if r.event_id is null then
      insert into offline_events (name, created_by) values (r.club, auth.uid()) returning id into ev;
      tok := '';
      for i in 1..10 loop tok := tok || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
      tok := substr(tok, 1, 5) || '-' || substr(tok, 6, 5);
      insert into offline_event_keys (event_id, token) values (ev, tok);
    else
      ev := r.event_id; tok := r.live_token;
      if tok is null or not exists (select 1 from offline_event_keys where event_id = ev) then
        tok := '';
        for i in 1..10 loop tok := tok || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
        tok := substr(tok, 1, 5) || '-' || substr(tok, 6, 5);
        insert into offline_event_keys (event_id, token) values (ev, tok)
          on conflict (event_id) do update set token = excluded.token;
      end if;
    end if;
    update offline_requests set status = 'approved', event_id = ev, live_token = tok, admin_note = left(p_note, 500),
      decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus freigegeben', 'Du kannst das Turnierprogramm jetzt herunterladen.', '#/offline-modus', p_id);
  elsif p_action = 'reject' then
    update offline_requests set status = 'rejected', admin_note = left(p_note, 500), decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus nicht freigegeben', coalesce(left(p_note, 120), 'Deine Anfrage wurde abgelehnt.'), '#/offline-modus', p_id);
  elsif p_action = 'revoke' then
    -- Download sperren und Live-Code ungültig machen (die Live-Seite bleibt erhalten)
    delete from offline_event_keys where event_id = r.event_id;
    update offline_requests set status = 'revoked', live_token = null, admin_note = left(p_note, 500), decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus: Freigabe beendet', coalesce(left(p_note, 120), 'Die Freigabe wurde beendet.'), '#/offline-modus', p_id);
  else
    raise exception 'Unbekannte Aktion';
  end if;
  return (select row_to_json(x) from offline_requests x where id = p_id);
end $$;
revoke all on function public.offline_decide(uuid, text, text) from public, anon;
grant execute on function public.offline_decide(uuid, text, text) to authenticated;

-- Download zählen (nur eigene, freigegebene Anfrage)
create or replace function public.offline_mark_download() returns void
language plpgsql security definer set search_path = public as $$
begin
  update offline_requests set downloads = downloads + 1, downloaded_at = now()
    where user_id = auth.uid() and status = 'approved';
end $$;
revoke all on function public.offline_mark_download() from public, anon;
grant execute on function public.offline_mark_download() to authenticated;

-- Admins bei neuer Anfrage benachrichtigen
create or replace function public.trg_offline_request() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify(p.id, 'review', 'Neue Anfrage Offline-Modus', pname(new.user_id) || ' – ' || new.club, '#/admin', new.id)
    from profiles p where p.is_admin;
  return new;
end $$;
drop trigger if exists trg_offline_request on public.offline_requests;
create trigger trg_offline_request after insert on public.offline_requests for each row execute function public.trg_offline_request();

-- Privater Speicher für das Paket
insert into storage.buckets (id, name, public, file_size_limit)
  values ('offline', 'offline', false, 104857600)
  on conflict (id) do update set public = false;
drop policy if exists "offline_pkg_read" on storage.objects;
create policy "offline_pkg_read" on storage.objects for select to authenticated using (
  bucket_id = 'offline' and (public.is_admin() or exists (
    select 1 from public.offline_requests r where r.user_id = auth.uid() and r.status = 'approved')));
drop policy if exists "offline_pkg_ins" on storage.objects;
create policy "offline_pkg_ins" on storage.objects for insert to authenticated with check (bucket_id = 'offline' and public.is_admin());
drop policy if exists "offline_pkg_upd" on storage.objects;
create policy "offline_pkg_upd" on storage.objects for update to authenticated using (bucket_id = 'offline' and public.is_admin()) with check (bucket_id = 'offline' and public.is_admin());
drop policy if exists "offline_pkg_del" on storage.objects;
create policy "offline_pkg_del" on storage.objects for delete to authenticated using (bucket_id = 'offline' and public.is_admin());

do $$ begin
  begin alter publication supabase_realtime add table public.offline_requests; exception when duplicate_object then null; end;
end $$;
notify pgrst, 'reload schema';
