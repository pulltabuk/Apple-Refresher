-- The owner's own photos, sent along with an idea for "Write with Claude"
-- (netlify/functions/x-ask.js): their public addresses, up to four. Claude
-- looks at them before writing. Safe to run more than once.
alter table x_requests add column if not exists photos jsonb not null default '[]'::jsonb;
