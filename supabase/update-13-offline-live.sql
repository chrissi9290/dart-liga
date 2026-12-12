-- =====================================================================
--  Update 13: Offline-Turniere live ins Internet übertragen
--  Der Turnier-PC schickt mit einem Live-Code regelmäßig den Stand;
--  jeder kann ihn ohne Anmeldung auf der Live-Seite ansehen.
-- =====================================================================
create table if not exists public.offline_events (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Offline-Turnier',
  data jsonb,
  pushed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.offline_event_keys (
  event_id uuid primary key references public.offline_events(id) on delete cascade,
  token text not null unique
);
alter table public.offline_events enable row level security;
alter table public.offline_event_keys enable row level security;
grant select on public.offline_events to anon, authenticated;
grant insert, update, delete on public.offline_events to authenticated;
grant select, insert, update, delete on public.offline_event_keys to authenticated;
drop policy if exists "oe_sel" on public.offline_events;
create policy "oe_sel" on public.offline_events for select using (true);
drop policy if exists "oe_adm" on public.offline_events;
create policy "oe_adm" on public.offline_events for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "oek_adm" on public.offline_event_keys;
create policy "oek_adm" on public.offline_event_keys for all using (public.is_admin()) with check (public.is_admin());
do $$ begin
  begin alter publication supabase_realtime add table public.offline_events; exception when duplicate_object then null; end;
end $$;

-- Vom Turnier-PC aufgerufen (ohne Konto): nur mit gültigem Live-Code
create or replace function public.offline_push(p_token text, p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare eid uuid;
begin
  select event_id into eid from offline_event_keys where token = p_token;
  if eid is null then raise exception 'Unbekannter Live-Code'; end if;
  if pg_column_size(p_data) > 2000000 then raise exception 'Daten zu groß'; end if;
  update offline_events set data = p_data, pushed_at = now(),
    name = coalesce(nullif(p_data->'tournament'->>'name', ''), name)
    where id = eid;
  return eid;
end $$;
revoke all on function public.offline_push(text, jsonb) from public;
grant execute on function public.offline_push(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
