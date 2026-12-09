-- =====================================================================
--  Update 3: Freunde, Bewertungen, Spieler ohne Login (vom Admin angelegt),
--            Turniere mit Startgeld
--  Im Supabase SQL Editor einmal komplett ausführen.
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
