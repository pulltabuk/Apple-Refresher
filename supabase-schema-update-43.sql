-- "Write with Claude" on the admin's X posts page: the owner types an
-- idea, a Claude run researches it, writes the posts and designs a
-- picture for each, and they come back as drafts ready to send
-- (netlify/functions/x-ask.js). Safe to run more than once.
-- Run it in the Supabase SQL editor.

-- One row per idea asked. The run that answers it carries a one-time
-- code; only the code's SHA-256 is kept here.
create table if not exists x_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  topic text not null,
  wanted int not null default 3,          -- how many posts were asked for
  code_sha256 text not null,
  status text not null default 'asked',   -- asked, working, done, failed
  note text,                              -- what the run is doing, or what went wrong
  session_url text,                       -- the run, to open in Claude
  finished_at timestamptz
);
create index if not exists x_requests_created_idx on x_requests (created_at desc);

alter table x_requests enable row level security;
drop policy if exists "Owner reads requests" on x_requests;
create policy "Owner reads requests" on x_requests for select to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'jgprice@mac.com');
-- (Written by the site's functions only, with the service key.)

-- Which request a draft answers.
alter table x_drafts add column if not exists request_id uuid;
create index if not exists x_drafts_request_idx on x_drafts (request_id) where request_id is not null;

-- Settings only the site's own functions may read: no policy at all, so
-- no login can see them. Values are stored encrypted (x-ask.js).
create table if not exists x_secrets (
  id text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table x_secrets enable row level security;
