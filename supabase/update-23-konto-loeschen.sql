-- Update 23: Spieler können ihr Konto selbst löschen (DSGVO Art. 17)
-- Löscht das Profil (und alles, was per Fremdschlüssel daran hängt) und den Anmelde-Zugang.
create or replace function public.delete_my_account(p_confirm text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Bitte anmelden'; end if;
  if coalesce(p_confirm, '') <> 'LÖSCHEN' then raise exception 'Bitte zur Bestätigung LÖSCHEN eintippen'; end if;
  if public.is_admin() and (select count(*) from public.profiles where is_admin) <= 1 then
    raise exception 'Du bist der einzige Admin. Bitte zuerst einen anderen Admin ernennen.';
  end if;
  delete from public.profiles where id = uid;
  delete from auth.users where id = uid;
end $$;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;
