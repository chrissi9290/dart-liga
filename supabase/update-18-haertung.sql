-- Update 18: Sicherheit – interne Funktionen nicht mehr von außen aufrufbar
-- (Benachrichtigungen werden nur noch von der Seite selbst erzeugt, nicht per API)
revoke execute on function public.notify(uuid, text, text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.cleanup_snaps() from public, anon, authenticated;
revoke execute on function public.remind_deadlines() from public, anon, authenticated;
revoke execute on function public.resolve_noshows() from public, anon, authenticated;
alter function public.array_minus set search_path = public;
