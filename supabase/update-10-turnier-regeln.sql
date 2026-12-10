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
