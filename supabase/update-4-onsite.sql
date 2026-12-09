-- =====================================================================
--  Update 4: Vor-Ort-Turniere mit bis zu 6 Boards
--  Im Supabase SQL Editor einmal ausführen.
-- =====================================================================
alter table public.tournaments add column if not exists boards jsonb not null default '[]';
alter table public.matches add column if not exists board int;
alter table public.matches add column if not exists called_at timestamptz;
notify pgrst, 'reload schema';
