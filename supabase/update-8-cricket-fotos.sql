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
