-- =====================================================================
--  Update 11: Ausbullen – das System ermittelt, wer beginnt
-- =====================================================================
-- Online (jeder an seinem Board): { round, t: { "0-1": {s,m,x,y}, "1-1": {...} } }
alter table public.matches add column if not exists bulloff jsonb;

notify pgrst, 'reload schema';
