-- The "Are you looking forward to a new ...?" button and its count of
-- people waiting have been removed from the site. This takes what they
-- used out of the database:
--   the trigger that reset the count when a new release date was added,
--   the function the button called to add one to the count,
--   and the count itself.
-- Run after the site no longer shows the button.

drop trigger if exists trg_reset_waiting_on_refresh on products;
drop function if exists reset_waiting_on_refresh();
drop function if exists increment_waiting(uuid);
alter table products drop column if exists waiting_count;
