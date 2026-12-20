-- Update 20: Offline-Modus für Vereine – Anfrage auf der Seite, Freigabe durch den Admin, geschützter Download
-- Das Paket liegt im privaten Speicher „offline“ (Supabase Storage). Herunterladen können es nur Admins
-- und Spieler mit freigegebener Anfrage.

create table if not exists public.offline_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  club text not null check (char_length(club) between 2 and 100),
  place text check (char_length(place) <= 100),
  boards int check (boards between 1 and 8),
  message text check (char_length(message) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'revoked')),
  admin_note text check (char_length(admin_note) <= 500),
  event_id uuid references public.offline_events(id) on delete set null,
  live_token text,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  downloaded_at timestamptz,
  downloads int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists offline_requests_user_idx on public.offline_requests (user_id);

grant select, insert, delete on public.offline_requests to authenticated;
grant all on public.offline_requests to service_role;
alter table public.offline_requests enable row level security;
drop policy if exists "oreq_sel" on public.offline_requests;
create policy "oreq_sel" on public.offline_requests for select using (user_id = auth.uid() or public.is_admin());
-- Anfragen stellt jeder angemeldete Spieler für sich selbst; nur eine offene oder freigegebene zur Zeit
drop policy if exists "oreq_ins" on public.offline_requests;
create policy "oreq_ins" on public.offline_requests for insert with check (
  user_id = auth.uid() and status = 'pending' and event_id is null and live_token is null
  and admin_note is null and decided_by is null and decided_at is null and downloads = 0 and downloaded_at is null
  and not exists (select 1 from public.offline_requests r where r.user_id = auth.uid() and r.status in ('pending', 'approved')));
-- Eigene offene Anfrage zurückziehen; Admins dürfen alles löschen
drop policy if exists "oreq_del" on public.offline_requests;
create policy "oreq_del" on public.offline_requests for delete using ((user_id = auth.uid() and status = 'pending') or public.is_admin());
-- Ändern nur über die Funktionen unten (kein direktes Update)

-- Freigeben, ablehnen oder Freigabe entziehen (nur Admin)
create or replace function public.offline_decide(p_id uuid, p_action text, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare r offline_requests; ev uuid; tok text; abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if not public.is_admin() then raise exception 'Nur für Admins'; end if;
  select * into r from offline_requests where id = p_id for update;
  if r.id is null then raise exception 'Anfrage nicht gefunden'; end if;
  if p_action = 'approve' then
    if r.event_id is null then
      insert into offline_events (name, created_by) values (r.club, auth.uid()) returning id into ev;
      tok := '';
      for i in 1..10 loop tok := tok || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
      tok := substr(tok, 1, 5) || '-' || substr(tok, 6, 5);
      insert into offline_event_keys (event_id, token) values (ev, tok);
    else
      ev := r.event_id; tok := r.live_token;
      if tok is null or not exists (select 1 from offline_event_keys where event_id = ev) then
        tok := '';
        for i in 1..10 loop tok := tok || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
        tok := substr(tok, 1, 5) || '-' || substr(tok, 6, 5);
        insert into offline_event_keys (event_id, token) values (ev, tok)
          on conflict (event_id) do update set token = excluded.token;
      end if;
    end if;
    update offline_requests set status = 'approved', event_id = ev, live_token = tok, admin_note = left(p_note, 500),
      decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus freigegeben', 'Du kannst das Turnierprogramm jetzt herunterladen.', '#/offline-modus', p_id);
  elsif p_action = 'reject' then
    update offline_requests set status = 'rejected', admin_note = left(p_note, 500), decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus nicht freigegeben', coalesce(left(p_note, 120), 'Deine Anfrage wurde abgelehnt.'), '#/offline-modus', p_id);
  elsif p_action = 'revoke' then
    -- Download sperren und Live-Code ungültig machen (die Live-Seite bleibt erhalten)
    delete from offline_event_keys where event_id = r.event_id;
    update offline_requests set status = 'revoked', live_token = null, admin_note = left(p_note, 500), decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform notify(r.user_id, 'info', 'Offline-Modus: Freigabe beendet', coalesce(left(p_note, 120), 'Die Freigabe wurde beendet.'), '#/offline-modus', p_id);
  else
    raise exception 'Unbekannte Aktion';
  end if;
  return (select row_to_json(x) from offline_requests x where id = p_id);
end $$;
revoke all on function public.offline_decide(uuid, text, text) from public, anon;
grant execute on function public.offline_decide(uuid, text, text) to authenticated;

-- Download zählen (nur eigene, freigegebene Anfrage)
create or replace function public.offline_mark_download() returns void
language plpgsql security definer set search_path = public as $$
begin
  update offline_requests set downloads = downloads + 1, downloaded_at = now()
    where user_id = auth.uid() and status = 'approved';
end $$;
revoke all on function public.offline_mark_download() from public, anon;
grant execute on function public.offline_mark_download() to authenticated;

-- Admins bei neuer Anfrage benachrichtigen
create or replace function public.trg_offline_request() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify(p.id, 'review', 'Neue Anfrage Offline-Modus', pname(new.user_id) || ' – ' || new.club, '#/admin', new.id)
    from profiles p where p.is_admin;
  return new;
end $$;
drop trigger if exists trg_offline_request on public.offline_requests;
create trigger trg_offline_request after insert on public.offline_requests for each row execute function public.trg_offline_request();

-- Privater Speicher für das Paket
insert into storage.buckets (id, name, public, file_size_limit)
  values ('offline', 'offline', false, 104857600)
  on conflict (id) do update set public = false;
drop policy if exists "offline_pkg_read" on storage.objects;
create policy "offline_pkg_read" on storage.objects for select to authenticated using (
  bucket_id = 'offline' and (public.is_admin() or exists (
    select 1 from public.offline_requests r where r.user_id = auth.uid() and r.status = 'approved')));
drop policy if exists "offline_pkg_ins" on storage.objects;
create policy "offline_pkg_ins" on storage.objects for insert to authenticated with check (bucket_id = 'offline' and public.is_admin());
drop policy if exists "offline_pkg_upd" on storage.objects;
create policy "offline_pkg_upd" on storage.objects for update to authenticated using (bucket_id = 'offline' and public.is_admin()) with check (bucket_id = 'offline' and public.is_admin());
drop policy if exists "offline_pkg_del" on storage.objects;
create policy "offline_pkg_del" on storage.objects for delete to authenticated using (bucket_id = 'offline' and public.is_admin());

do $$ begin
  begin alter publication supabase_realtime add table public.offline_requests; exception when duplicate_object then null; end;
end $$;
notify pgrst, 'reload schema';
