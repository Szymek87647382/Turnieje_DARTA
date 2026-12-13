-- Tabele dla aplikacji turniejowej Darts (GitHub Pages + Supabase)

create table if not exists tournaments (
  id uuid default gen_random_uuid() primary key,
  owner_id uuid references auth.users(id),
  name text not null,
  code text not null unique check (char_length(code) = 4),
  access_password text not null,
  format text not null, -- 'SE', 'DE', 'RR_SE', 'RR_SE2'
  start_score int default 501,
  out_mode text default 'DO', -- 'DO' (Double Out), 'SO' (Straight Out)
  sets_to_win int default 1,
  legs_per_set int default 3,
  player_count int default 8,
  group_count int default 2,
  group_assign_mode text default 'random', -- 'random', 'manual'
  board_count int default 2,
  status text default 'active',
  created_at timestamptz default now()
);

create table if not exists boards (
  id uuid default gen_random_uuid() primary key,
  tournament_id uuid references tournaments(id) on delete cascade not null,
  code text not null, -- np. G1-T1, G2-T1, T1
  label text,
  group_index int, -- null jeśli ogólna
  status text default 'free', -- 'free', 'busy'
  current_match_id uuid,
  unique(tournament_id, code)
);

create table if not exists players (
  id uuid default gen_random_uuid() primary key,
  tournament_id uuid references tournaments(id) on delete cascade not null,
  nick text not null,
  group_index int default 0,
  seed int default 0
);

create table if not exists matches (
  id uuid default gen_random_uuid() primary key,
  tournament_id uuid references tournaments(id) on delete cascade not null,
  stage text not null, -- 'group', 'main', 'losers', 'plate'
  group_index int,
  round int default 1,
  match_order int default 1,
  player1_id uuid references players(id),
  player2_id uuid references players(id),
  player1_name text,
  player2_name text,
  marker_name text,
  board_id uuid references boards(id),
  status text default 'pending', -- 'pending', 'bull', 'live', 'finished'
  p1_sets int default 0,
  p2_sets int default 0,
  p1_legs int default 0,
  p2_legs int default 0,
  first_thrower int default 1, -- 1 lub 2 (po bull-off)
  current_leg_state jsonb default '{}'::jsonb,
  winner_slot int, -- 1 lub 2
  next_match_win_id uuid,
  next_match_win_slot int,
  next_match_lose_id uuid,
  next_match_lose_slot int,
  updated_at timestamptz default now()
);

-- Włączenie Realtime dla synchronizacji na żywo między telefonami i PC
alter publication supabase_realtime add table tournaments, boards, players, matches;

-- Polityki dostępu (RLS) - na start otwarte dla anon key (turnieje z kodem/hasłem w aplikacji)
alter table tournaments enable row level security;
alter table boards enable row level security;
alter table players enable row level security;
alter table matches enable row level security;

create policy "Public read/write tournaments" on tournaments for all using (true) with check (true);
create policy "Public read/write boards" on boards for all using (true) with check (true);
create policy "Public read/write players" on players for all using (true) with check (true);
create policy "Public read/write matches" on matches for all using (true) with check (true);