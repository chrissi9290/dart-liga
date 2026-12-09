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

-- ---- Wartezeit alle 5 Minuten prüfen (pg_cron) ----
create extension if not exists pg_cron;
select cron.unschedule('oche-noshows') where exists (select 1 from cron.job where jobname = 'oche-noshows');
select cron.schedule('oche-noshows', '*/5 * * * *', 'select public.resolve_noshows()');
