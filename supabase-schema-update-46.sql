-- The owner-only lock from update 34, for page_content. That table was
-- created later (update 39), so the lock never reached it. Already run on
-- the live database; safe to run more than once.
drop policy if exists "Only the site owner can change" on public.page_content;
create policy "Only the site owner can change" on public.page_content
  as restrictive for all to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'jgprice@mac.com')
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'jgprice@mac.com');
