-- Stops the database starting a site rebuild on every product or gallery
-- edit: every rebuild uses Netlify credits, and one save can make several
-- edits. Changes go live with Publish changes in admin, or overnight
-- (netlify/functions/daily-build.js). Safe to run more than once.

drop trigger if exists products_netlify_rebuild on public.products;
drop trigger if exists gallery_photos_netlify_rebuild on public.gallery_photos;
drop function if exists public.trigger_netlify_build();
