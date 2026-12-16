-- =====================================================================
--  Update 16: Chat im Spiel und Liga-Chat
--  Im Supabase SQL Editor einmal komplett ausführen.
-- =====================================================================

-- Chat im Spiel nutzt die vorhandene Tabelle „messages“.
-- Schreiben dürfen nur die Spieler des Spiels (bzw. Turnierleitung/Admin), nicht beliebige Zuschauer.
drop policy if exists "msg_ins" on public.messages;
create policy "msg_ins" on public.messages for insert with check (
  author = auth.uid() and (public.can_edit_match(match_id) or public.is_admin()));
drop policy if exists "msg_del" on public.messages;
create policy "msg_del" on public.messages for delete using (author = auth.uid() or public.is_admin());

-- Liga-Chat
create table if not exists public.league_messages (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  author uuid not null references public.profiles(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists league_messages_league_idx on public.league_messages (league_id, created_at);
grant select, insert, delete on public.league_messages to authenticated;
grant all on public.league_messages to service_role;
alter table public.league_messages enable row level security;

-- Lesen: Spieler der Liga und Admins
drop policy if exists "lmsg_sel" on public.league_messages;
create policy "lmsg_sel" on public.league_messages for select using (
  public.is_admin() or exists (select 1 from league_members lm where lm.league_id = league_messages.league_id and lm.player_id = auth.uid()));
-- Schreiben: nur in gestarteten Ligen, als Spieler der Liga (oder Admin)
drop policy if exists "lmsg_ins" on public.league_messages;
create policy "lmsg_ins" on public.league_messages for insert with check (
  author = auth.uid()
  and exists (select 1 from leagues l where l.id = league_id and l.status = 'running')
  and (public.is_admin() or exists (select 1 from league_members lm where lm.league_id = league_messages.league_id and lm.player_id = auth.uid())));
-- Löschen: eigene Nachricht oder Admin
drop policy if exists "lmsg_del" on public.league_messages;
create policy "lmsg_del" on public.league_messages for delete using (author = auth.uid() or public.is_admin());

do $$ begin
  begin alter publication supabase_realtime add table public.league_messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.messages; exception when duplicate_object then null; end;
end $$;

notify pgrst, 'reload schema';
