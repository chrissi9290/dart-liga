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

notify pgrst, 'reload schema';
