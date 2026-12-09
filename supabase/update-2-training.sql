-- =====================================================================
--  Update 2: Training (Ergebnisse + Online-Duelle)
--  Im Supabase SQL Editor einmal ausführen (ist auch in schema.sql enthalten)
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
