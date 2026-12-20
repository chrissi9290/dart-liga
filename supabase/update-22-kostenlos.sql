-- Update 22: DartPulse ist komplett kostenlos
-- Keine Teilnahmegebühren, kein Startgeld, kein Preisgeld – auch nicht über Umwege (Trigger setzt alles auf 0).

create or replace function public.force_free() returns trigger
language plpgsql set search_path = public as $$
begin
  new.entry_fee := 0;
  new.paypal := null;
  if tg_table_name = 'seasons' then new.fee_active := false; end if;
  if tg_table_name = 'tournaments' then new.prizes := '[]'::jsonb; end if;
  return new;
end $$;

drop trigger if exists seasons_force_free on public.seasons;
create trigger seasons_force_free before insert or update on public.seasons
  for each row execute function public.force_free();
drop trigger if exists tournaments_force_free on public.tournaments;
create trigger tournaments_force_free before insert or update on public.tournaments
  for each row execute function public.force_free();

update public.seasons set entry_fee = 0 where coalesce(entry_fee, 0) <> 0 or fee_active or paypal is not null;
update public.tournaments set entry_fee = 0 where coalesce(entry_fee, 0) <> 0 or paypal is not null or prizes <> '[]'::jsonb;
