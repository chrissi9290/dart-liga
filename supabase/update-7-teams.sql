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
