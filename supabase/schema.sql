-- =====================================================================
--  Dart-Liga – Datenbank für Supabase
--  Im Supabase-Dashboard: SQL Editor → New query → alles einfügen → Run
-- =====================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  created_at timestamptz not null default now()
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
create or replace function public.is_league_staff(lid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from leagues where id = lid and owner_id = auth.uid())
      or exists (select 1 from league_members where league_id = lid and player_id = auth.uid());
$$;
create or replace function public.is_tournament_staff(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tournaments where id = tid and owner_id = auth.uid())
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

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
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
  foreach t in array array['profiles','leagues','league_members','tournaments','tournament_members','matches','proposals','messages','player_stats'] loop
    execute format('drop policy if exists "read_all" on public.%I', t);
    execute format('create policy "read_all" on public.%I for select using (true)', t);
  end loop;
end $$;

-- Profile
drop policy if exists "own_profile_ins" on public.profiles;
create policy "own_profile_ins" on public.profiles for insert with check (id = auth.uid());
drop policy if exists "own_profile_upd" on public.profiles;
create policy "own_profile_upd" on public.profiles for update using (id = auth.uid());

-- Ligen
drop policy if exists "league_ins" on public.leagues;
create policy "league_ins" on public.leagues for insert with check (owner_id = auth.uid());
drop policy if exists "league_upd" on public.leagues;
create policy "league_upd" on public.leagues for update using (owner_id = auth.uid());
drop policy if exists "league_del" on public.leagues;
create policy "league_del" on public.leagues for delete using (owner_id = auth.uid());

drop policy if exists "lm_ins" on public.league_members;
create policy "lm_ins" on public.league_members for insert with check (
  player_id = auth.uid() or exists (select 1 from leagues l where l.id = league_id and l.owner_id = auth.uid()));
drop policy if exists "lm_del" on public.league_members;
create policy "lm_del" on public.league_members for delete using (
  player_id = auth.uid() or exists (select 1 from leagues l where l.id = league_id and l.owner_id = auth.uid()));

-- Turniere (Teilnehmer dürfen Status/Sieger setzen, wenn das Finale eingetragen wird)
drop policy if exists "t_ins" on public.tournaments;
create policy "t_ins" on public.tournaments for insert with check (owner_id = auth.uid());
drop policy if exists "t_upd" on public.tournaments;
create policy "t_upd" on public.tournaments for update using (public.is_tournament_staff(id));
drop policy if exists "t_del" on public.tournaments;
create policy "t_del" on public.tournaments for delete using (owner_id = auth.uid());

drop policy if exists "tm_ins" on public.tournament_members;
create policy "tm_ins" on public.tournament_members for insert with check (
  player_id = auth.uid() or exists (select 1 from tournaments t where t.id = tournament_id and t.owner_id = auth.uid()));
drop policy if exists "tm_del" on public.tournament_members;
create policy "tm_del" on public.tournament_members for delete using (
  player_id = auth.uid() or exists (select 1 from tournaments t where t.id = tournament_id and t.owner_id = auth.uid()));

-- Spiele
drop policy if exists "m_ins" on public.matches;
create policy "m_ins" on public.matches for insert with check (
  (league_id is not null and exists (select 1 from leagues l where l.id = league_id and l.owner_id = auth.uid()))
  or (tournament_id is not null and exists (select 1 from tournaments t where t.id = tournament_id and t.owner_id = auth.uid()))
  or (kind = 'friendly' and created_by = auth.uid()));
drop policy if exists "m_upd" on public.matches;
create policy "m_upd" on public.matches for update using (public.can_edit_match(id));
drop policy if exists "m_del" on public.matches;
create policy "m_del" on public.matches for delete using (
  created_by = auth.uid()
  or (league_id is not null and exists (select 1 from leagues l where l.id = league_id and l.owner_id = auth.uid()))
  or (tournament_id is not null and exists (select 1 from tournaments t where t.id = tournament_id and t.owner_id = auth.uid())));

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

-- ---------- Echtzeit (Live-Spiele, Chat, Tabellen) ----------
do $$ declare t text; begin
  foreach t in array array['profiles','leagues','league_members','tournaments','tournament_members','matches','proposals','messages','player_stats'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;
