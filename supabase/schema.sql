-- Twin Bridge — Supabase schema.
-- Run this whole file once in the Supabase SQL Editor (free tier).
-- Tables: cards (one row per posted twin card) + messages (anonymous
-- threads on a card). No auth: the anon key is used with Row Level
-- Security below. The service_role key is NEVER needed by the app.

create extension if not exists "pgcrypto";

-- ================= cards =================
create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,            -- e.g. TB-1042, shown in the UI
  city text not null check (char_length(city) between 1 and 60),
  age int not null check (age between 10 and 99),
  zodiac text not null check (char_length(zodiac) between 1 and 20),
  listening_time text not null check (char_length(listening_time) between 1 and 20),
  joined text not null check (char_length(joined) between 1 and 30),
  genre text not null check (char_length(genre) between 1 and 60),
  artist_from text not null check (char_length(artist_from) between 1 and 80),
  artist_to text not null check (char_length(artist_to) between 1 and 80),
  overlap int not null check (overlap between 0 and 200),
  song text not null check (char_length(song) between 1 and 120),
  plays text not null check (char_length(plays) between 1 and 12),
  owner_key text not null,                   -- random device key, only the owner holds it
  reports_count int not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists cards_created_idx on public.cards (created_at desc);
create index if not exists cards_public_idx on public.cards (public_id);

-- ================= messages =================
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  card_public_id text not null,              -- the card this message is on
  sender_card_id text,                       -- sender's own card id, or NULL (anonymous visitor)
  sender_label text not null default 'Anonymous',
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists messages_card_idx on public.messages (card_public_id, created_at);

-- ================= Row Level Security =================
alter table public.cards enable row level security;
alter table public.messages enable row level security;

-- Anyone may read cards that are live (not deleted, under 3 reports).
drop policy if exists "cards_read_live" on public.cards;
create policy "cards_read_live" on public.cards
  for select to anon using (deleted_at is null and reports_count < 3);

-- Anyone may post a card (lengths + ranges are enforced by the checks above).
drop policy if exists "cards_insert" on public.cards;
create policy "cards_insert" on public.cards
  for insert to anon with check (true);

-- No direct updates/deletes from clients: deletes go through the RPC below.
drop policy if exists "cards_no_update" on public.cards;
create policy "cards_no_update" on public.cards
  for update to anon using (false);
drop policy if exists "cards_no_delete" on public.cards;
create policy "cards_no_delete" on public.cards
  for delete to anon using (false);

-- Messages on live cards are readable by anyone (threads are public on the card).
drop policy if exists "messages_read" on public.messages;
create policy "messages_read" on public.messages
  for select to anon using (
    exists (select 1 from public.cards c
            where c.public_id = messages.card_public_id
              and c.deleted_at is null and c.reports_count < 3)
  );

-- Anyone may send a message to a live card.
drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert" on public.messages
  for insert to anon with check (
    exists (select 1 from public.cards c
            where c.public_id = messages.card_public_id
              and c.deleted_at is null and c.reports_count < 3)
  );

drop policy if exists "messages_no_update" on public.messages;
create policy "messages_no_update" on public.messages
  for update to anon using (false);
drop policy if exists "messages_no_delete" on public.messages;
create policy "messages_no_delete" on public.messages
  for delete to anon using (false);

-- ================= RPCs (moderation + owner delete) =================
-- Report a card. Returns the new report count. At 3+ the card is hidden
-- from the board by the read policy above.
create or replace function public.report_card(p_public_id text)
returns int language plpgsql security definer as $$
declare v_count int;
begin
  update public.cards
     set reports_count = reports_count + 1
   where public_id = p_public_id and deleted_at is null
   returning reports_count into v_count;
  return coalesce(v_count, 0);
end;
$$;

-- Delete your own card (proves ownership with the device owner_key).
-- Also removes its messages. Returns true when a card was deleted.
create or replace function public.delete_card(p_public_id text, p_owner_key text)
returns boolean language plpgsql security definer as $$
declare v_id uuid;
begin
  select id into v_id from public.cards
   where public_id = p_public_id and owner_key = p_owner_key and deleted_at is null;
  if v_id is null then return false; end if;
  delete from public.messages where card_public_id = p_public_id;
  update public.cards set deleted_at = now() where id = v_id;
  return true;
end;
$$;

grant execute on function public.report_card(text) to anon;
grant execute on function public.delete_card(text, text) to anon;

-- ================= seed: 6 fictional sample cards =================
-- So the board isn't empty on launch day. owner_key 'seed' means nobody
-- can delete them through the app (the key is not a real device key).
insert into public.cards
  (public_id, city, age, zodiac, listening_time, joined, genre,
   artist_from, artist_to, overlap, song, plays, owner_key, created_at)
values
  ('TB-1042', 'Jakarta', 24, 'Scorpio', 'Night', 'March 2020', 'Emo Pop',
   'Hozier', 'Paramore', 22, 'Work Song — Hozier', '21x', 'seed', now() - interval '6 hours'),
  ('TB-0773', 'Jakarta', 26, 'Leo', 'Morning', 'January 2019', 'Indie Rock',
   'Paramore', 'Arctic Monkeys', 14, 'Fluorescent Adolescent — Arctic Monkeys', '12x', 'seed', now() - interval '5 hours'),
  ('TB-3310', 'Barcelona', 25, 'Virgo', 'Afternoon', 'July 2021', 'Emo Pop',
   'Paramore', 'No Pressure', 19, 'Levitating — Dua Lipa', '30x', 'seed', now() - interval '4 hours'),
  ('TB-5520', 'Manchester', 22, 'Cancer', 'Night', 'March 2020', 'Emo Pop',
   'Hozier', 'No Pressure', 22, 'Cherry Wine — Hozier', '9x', 'seed', now() - interval '3 hours'),
  ('TB-9018', 'Busan', 21, 'Virgo', 'Afternoon', 'July 2021', 'K-Indie',
   'IU', '10cm', 25, 'Through the Night — IU', '40x', 'seed', now() - interval '2 hours'),
  ('TB-6644', 'Surabaya', 28, 'Taurus', 'Night', 'June 2022', 'Alt R&B',
   'SZA', 'Frank Ocean', 11, 'Kill Bill — SZA', '15x', 'seed', now() - interval '1 hour')
on conflict (public_id) do nothing;
