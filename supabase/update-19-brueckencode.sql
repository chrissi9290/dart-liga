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
