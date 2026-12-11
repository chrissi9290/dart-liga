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
