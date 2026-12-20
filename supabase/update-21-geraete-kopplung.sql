-- Update 21: Live-Übertragung nur noch von gekoppelten Turnier-PCs
-- Statt eines Live-Codes, den jeder benutzen könnte, der ihn kennt:
--   1. Der Turnier-PC erzeugt einen geheimen Schlüssel (verlässt den PC nie) und meldet nur dessen
--      SHA-256-Prüfsumme an. Er bekommt dafür einen kurzen Kopplungscode (10 Minuten gültig).
--   2. Der freigegebene Verein bestätigt den Code auf dartpulse.de – angemeldet mit seinem Konto.
--   3. Nur noch dieser PC (mit seinem Schlüssel) kann den Stand senden. Der Kopplungscode allein nützt niemandem.

-- Gekoppelte Turnier-PCs
create table if not exists public.offline_devices (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.offline_events(id) on delete cascade,
  secret_hash text not null unique check (secret_hash ~ '^[0-9a-f]{64}$'),
  label text check (char_length(label) <= 80),
  paired_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_push_at timestamptz
);
create index if not exists offline_devices_event_idx on public.offline_devices (event_id);
alter table public.offline_devices enable row level security;
grant select, delete on public.offline_devices to authenticated;
grant all on public.offline_devices to service_role;
-- Sehen und entfernen: Admins und der Verein, dem die Übertragung gehört
drop policy if exists "odev_sel" on public.offline_devices;
create policy "odev_sel" on public.offline_devices for select using (public.is_admin() or exists (
  select 1 from public.offline_requests r where r.event_id = offline_devices.event_id and r.user_id = auth.uid() and r.status = 'approved'));
drop policy if exists "odev_del" on public.offline_devices;
create policy "odev_del" on public.offline_devices for delete using (public.is_admin() or exists (
  select 1 from public.offline_requests r where r.event_id = offline_devices.event_id and r.user_id = auth.uid() and r.status = 'approved'));

-- Offene Kopplungen (nur über die Funktionen erreichbar, kein direkter Zugriff)
create table if not exists public.offline_pairings (
  code text primary key,
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  label text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);
alter table public.offline_pairings enable row level security;
revoke all on public.offline_pairings from anon, authenticated;

-- Fehlversuche beim Bestätigen (gegen Durchprobieren)
create table if not exists public.offline_pair_fails (
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists offline_pair_fails_idx on public.offline_pair_fails (user_id, at);
alter table public.offline_pair_fails enable row level security;
revoke all on public.offline_pair_fails from anon, authenticated;

-- 1. Turnier-PC: Kopplung beginnen (ohne Konto). Gibt den Kopplungscode zurück.
create or replace function public.offline_pair_start(p_secret_hash text, p_label text default null) returns json
language plpgsql security definer set search_path = public as $$
declare abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int; tries int := 0; b bytea;
begin
  if p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then raise exception 'Ungültiger Schlüssel'; end if;
  delete from offline_pairings where expires_at < now();
  if (select count(*) from offline_pairings) >= 500 then raise exception 'Zu viele offene Kopplungen – bitte gleich noch einmal versuchen'; end if;
  delete from offline_pairings where secret_hash = p_secret_hash;
  loop
    b := extensions.gen_random_bytes(8); c := '';
    for i in 0..7 loop c := c || substr(abc, 1 + (get_byte(b, i) % 32), 1); end loop;
    c := substr(c, 1, 4) || '-' || substr(c, 5, 4);
    exit when not exists (select 1 from offline_pairings where code = c);
    tries := tries + 1; if tries > 20 then raise exception 'Bitte noch einmal versuchen'; end if;
  end loop;
  insert into offline_pairings (code, secret_hash, label) values (c, p_secret_hash, left(nullif(trim(p_label), ''), 80));
  return json_build_object('code', c, 'expires_at', now() + interval '10 minutes');
end $$;
revoke all on function public.offline_pair_start(text, text) from public;
grant execute on function public.offline_pair_start(text, text) to anon, authenticated;

-- 2. Verein (angemeldet): Code bestätigen. Admins dürfen eine Übertragung angeben (p_event).
--    Ein falscher Code wird gezählt (8 in 15 Minuten = Sperre) und als {error} zurückgegeben – kein raise,
--    sonst würde der Fehlversuch mit zurückgerollt.
create or replace function public.offline_pair_confirm(p_code text, p_event uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare pr offline_pairings; ev uuid; c text; rq offline_requests;
begin
  if auth.uid() is null then raise exception 'Bitte anmelden'; end if;
  if (select count(*) from offline_pair_fails where user_id = auth.uid() and at > now() - interval '15 minutes') >= 8 then
    raise exception 'Zu viele falsche Codes – bitte in 15 Minuten noch einmal versuchen';
  end if;
  if p_event is not null then
    if not public.is_admin() then raise exception 'Nicht erlaubt'; end if;
    ev := p_event;
    if not exists (select 1 from offline_events where id = ev) then raise exception 'Übertragung nicht gefunden'; end if;
  else
    select * into rq from offline_requests where user_id = auth.uid() and status = 'approved'
      order by decided_at desc nulls last limit 1 for update;
    if rq.id is null then raise exception 'Für dein Konto ist der Offline-Modus nicht freigegeben'; end if;
  end if;
  c := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(c) = 8 then c := substr(c, 1, 4) || '-' || substr(c, 5, 4); end if;
  select * into pr from offline_pairings where code = c and expires_at > now() for update;
  if pr.code is null then
    insert into offline_pair_fails (user_id) values (auth.uid());
    return json_build_object('error', 'Code unbekannt oder abgelaufen – am Turnier-PC einen neuen Code anzeigen lassen');
  end if;
  if p_event is null then
    ev := rq.event_id;
    if ev is null or not exists (select 1 from offline_events where id = ev) then   -- Übertragung fehlt: neu anlegen
      insert into offline_events (name, created_by) values (rq.club, auth.uid()) returning id into ev;
      update offline_requests set event_id = ev where id = rq.id;
    end if;
  end if;
  insert into offline_devices (event_id, secret_hash, label, paired_by) values (ev, pr.secret_hash, pr.label, auth.uid())
    on conflict (secret_hash) do update set event_id = excluded.event_id, label = excluded.label, paired_by = excluded.paired_by, created_at = now();
  delete from offline_pairings where code = pr.code;
  delete from offline_pair_fails where user_id = auth.uid();
  return json_build_object('event_id', ev, 'label', pr.label);
end $$;
revoke all on function public.offline_pair_confirm(text, uuid) from public, anon;
grant execute on function public.offline_pair_confirm(text, uuid) to authenticated;

-- 3. Turnier-PC: Ist meine Kopplung bestätigt? Nur mit dem geheimen Schlüssel selbst.
create or replace function public.offline_device_check(p_secret text) returns json
language plpgsql security definer set search_path = public as $$
declare h text; d offline_devices; pending boolean;
begin
  if p_secret is null or length(p_secret) < 32 then raise exception 'Ungültiger Schlüssel'; end if;
  h := encode(extensions.digest(p_secret, 'sha256'), 'hex');
  select * into d from offline_devices where secret_hash = h;
  if d.id is not null then return json_build_object('paired', true, 'event_id', d.event_id); end if;
  pending := exists (select 1 from offline_pairings where secret_hash = h and expires_at > now());
  return json_build_object('paired', false, 'pending', pending);
end $$;
revoke all on function public.offline_device_check(text) from public;
grant execute on function public.offline_device_check(text) to anon, authenticated;

-- Stand senden: nur ein gekoppelter PC mit seinem geheimen Schlüssel
create or replace function public.offline_push_device(p_secret text, p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare h text; d offline_devices;
begin
  if p_secret is null or length(p_secret) < 32 then raise exception 'Dieser PC ist nicht verbunden'; end if;
  h := encode(extensions.digest(p_secret, 'sha256'), 'hex');
  select * into d from offline_devices where secret_hash = h;
  if d.id is null then raise exception 'Dieser PC ist nicht (mehr) verbunden – bitte neu koppeln'; end if;
  if pg_column_size(p_data) > 2000000 then raise exception 'Daten zu groß'; end if;
  update offline_events set data = p_data, pushed_at = now(),
    name = coalesce(nullif(p_data->'tournament'->>'name', ''), name)
    where id = d.event_id;
  update offline_devices set last_push_at = now() where id = d.id;
  return d.event_id;
end $$;
revoke all on function public.offline_push_device(text, jsonb) from public;
grant execute on function public.offline_push_device(text, jsonb) to anon, authenticated;

-- Der alte Weg mit Live-Code ist abgeschaltet
create or replace function public.offline_push(p_token text, p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Live-Codes gibt es nicht mehr – bitte das Turnierprogramm aktualisieren und den PC koppeln';
end $$;
delete from public.offline_event_keys;
revoke all on public.offline_event_keys from anon, authenticated;
update public.offline_requests set live_token = null where live_token is not null;

-- Freigabe: legt nur noch die Übertragung an; Entziehen trennt alle gekoppelten PCs
create or replace function public.offline_decide(p_id uuid, p_action text, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare r offline_requests; ev uuid;
begin
  if not public.is_admin() then raise exception 'Nur für Admins'; end if;
  select * into r from offline_requests where id = p_id for update;
  if r.id is null then raise exception 'Anfrage nicht gefunden'; end if;
  if p_action = 'approve' then
    ev := r.event_id;
    if ev is null or not exists (select 1 from offline_events where id = ev) then
      insert into offline_events (name, created_by) values (r.club, auth.uid()) returning id into ev;
    end if;
    update offline_requests set status = 'approved', event_id = ev, live_token = null, admin_note = left(p_note, 500),
      decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus freigegeben', 'Du kannst das Turnierprogramm jetzt herunterladen.', '#/offline-modus', p_id);
  elsif p_action = 'reject' then
    update offline_requests set status = 'rejected', admin_note = left(p_note, 500), decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus nicht freigegeben', coalesce(left(p_note, 120), 'Deine Anfrage wurde abgelehnt.'), '#/offline-modus', p_id);
  elsif p_action = 'revoke' then
    -- Download sperren und alle gekoppelten PCs trennen (die Live-Seite bleibt erhalten)
    delete from offline_devices where event_id = r.event_id;
    update offline_requests set status = 'revoked', live_token = null, admin_note = left(p_note, 500), decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus: Freigabe beendet', coalesce(left(p_note, 120), 'Die Freigabe wurde beendet.'), '#/offline-modus', p_id);
  else
    raise exception 'Unbekannte Aktion';
  end if;
  return (select row_to_json(x) from offline_requests x where id = p_id);
end $$;
revoke all on function public.offline_decide(uuid, text, text) from public, anon;
grant execute on function public.offline_decide(uuid, text, text) to authenticated;

-- Abgelaufene Kopplungen und alte Fehlversuche aufräumen
do $$ begin
  perform cron.unschedule('dartpulse-offline-pair-cleanup');
exception when others then null; end $$;
do $$ begin
  perform cron.schedule('dartpulse-offline-pair-cleanup', '17 * * * *',
    $c$delete from public.offline_pairings where expires_at < now() - interval '1 hour'; delete from public.offline_pair_fails where at < now() - interval '1 day';$c$);
exception when others then null; end $$;

notify pgrst, 'reload schema';
