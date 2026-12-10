-- =====================================================================
--  Update 9: Teilnahmegebühr für Ligen (vorbereitet), Fehlermeldungen
-- =====================================================================
alter table public.seasons add column if not exists entry_fee numeric not null default 0;
alter table public.seasons add column if not exists paypal text;
alter table public.seasons add column if not exists fee_active boolean not null default false;  -- erst wenn true, sehen Spieler die Gebühr
alter table public.season_members add column if not exists paid boolean not null default false;
alter table public.season_members add column if not exists paid_at timestamptz;

-- Nur Admins dürfen den Bezahlt-Status setzen
create or replace function public.protect_paid() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and not public.is_admin() then new.paid := false; new.paid_at := null; end if;
    return new;
  end if;
  if auth.uid() is not null and not public.is_admin() and (new.paid is distinct from old.paid or new.paid_at is distinct from old.paid_at) then
    raise exception 'Den Bezahlt-Status setzt nur der Admin';
  end if;
  return new;
end $$;
drop trigger if exists protect_paid on public.season_members;
create trigger protect_paid before insert or update on public.season_members for each row execute function public.protect_paid();
drop policy if exists "sm_upd" on public.season_members;
create policy "sm_upd" on public.season_members for update using (public.is_admin());
grant update on public.season_members to authenticated;

-- Fehlermeldungen aus der Testphase
create table if not exists public.bug_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  text text not null check (length(text) between 1 and 2000),
  page text,
  info jsonb not null default '{}',
  status text not null default 'open' check (status in ('open','done')),
  note text,
  created_at timestamptz not null default now()
);
alter table public.bug_reports enable row level security;
grant select, insert, update, delete on public.bug_reports to authenticated;
drop policy if exists "br_sel" on public.bug_reports;
create policy "br_sel" on public.bug_reports for select using (public.is_admin() or user_id = auth.uid());
drop policy if exists "br_ins" on public.bug_reports;
create policy "br_ins" on public.bug_reports for insert with check (user_id = auth.uid() and status = 'open');
drop policy if exists "br_adm" on public.bug_reports;
create policy "br_adm" on public.bug_reports for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "br_del" on public.bug_reports;
create policy "br_del" on public.bug_reports for delete using (public.is_admin());
do $$ begin
  begin alter publication supabase_realtime add table public.bug_reports; exception when duplicate_object then null; end;
end $$;

create or replace function public.trg_bug() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify(id, 'review', 'Fehlermeldung', pname(new.user_id) || ': ' || left(new.text, 120), '#/admin', new.id) from profiles where is_admin;
  elsif new.status = 'done' and old.status <> 'done' and new.user_id is not null then
    perform notify(new.user_id, 'info', 'Deine Fehlermeldung ist erledigt', coalesce(new.note, left(new.text, 120)), '#/', new.id);
  end if;
  return new;
end $$;
drop trigger if exists trg_bug on public.bug_reports;
create trigger trg_bug after insert or update on public.bug_reports for each row execute function public.trg_bug();

notify pgrst, 'reload schema';
