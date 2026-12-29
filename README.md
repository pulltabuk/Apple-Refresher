# Apple Sunset

Static site, generated at build time from a Supabase table, deployed on Netlify.
No JavaScript rendering on the way in, so it's crawlable from day one.

## 1. Supabase

1. Create a new project (or use an existing one).
2. Open the SQL editor and run, in order: `supabase-schema.sql`, then
   `supabase-schema-update.sql`, then `supabase-schema-update-2.sql`,
   then `supabase-schema-update-3.sql`, then
   `supabase-schema-update-4.sql`, then `supabase-schema-update-5.sql`,
   then `supabase-schema-update-6.sql`, then `supabase-schema-update-7.sql`,
   then `supabase-schema-update-8.sql`, then `supabase-schema-update-9.sql`, then `supabase-schema-update-10.sql`,
   then `supabase-schema-update-11.sql`, then `supabase-schema-update-12.sql`, then `supabase-schema-update-13.sql`, then `supabase-schema-update-14.sql`, then `supabase-schema-update-15.sql`, then `supabase-schema-update-16.sql`, then `supabase-schema-update-17.sql`, then `supabase-schema-update-18.sql`, then `supabase-schema-update-19.sql`, then `supabase-schema-update-20.sql`, then `supabase-schema-update-21.sql`, then `supabase-schema-update-22.sql`, then `supabase-schema-update-23.sql`, then `supabase-schema-update-24.sql`.
3. Storage: create a bucket called exactly `product-images`, and make
   sure its **Public** toggle is on. Uploads will silently produce
   broken image links if this is off, even though the upload itself
   succeeds, so this is the first thing to check if a photo doesn't
   show up after uploading it.
4. Settings > API: copy the Project URL, the `service_role` key, and the
   `anon` key, you'll need all three below.
5. Authentication > Users > Add user: create yourself a login (email +
   password). This is what you'll use to sign into `/admin/` on the live
   site, it's the only account that can add, edit, or delete products
   and the About page.

You can still add products directly in Table Editor if you'd rather, the
admin panel is just a friendlier way to do the same thing.

## 2. Local preview

```
npm install
node build.js
```

Runs with sample data if no `.env` is set, open `dist/index.html` in a
browser to check it looks right before connecting real data.

## 3. Netlify

1. Push this folder to a GitHub repo, connect it in Netlify as a new site.
2. Site settings > Environment variables, add `SITE_URL`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` (see `.env.example`).
   Build command and publish directory are already set in `netlify.toml`.
3. Deploy. The site now builds from your real Supabase data.

## 4. Rebuilds

The site only updates when Netlify rebuilds it: once a night, just after
midnight UTC (`netlify/functions/daily-build.js`), and when you press
Publish changes in the admin panel. Both start it through a build hook:

1. Netlify: Project configuration > Build & deploy > Build hooks, create
   one, copy the URL.
2. Netlify: Environment variables, save it as `NETLIFY_BUILD_HOOK`.

Anyone with that URL can start a rebuild, and every rebuild uses credits,
so keep it out of this repository. Don't have the database call it on
every edit either: a batch of edits would each start one.

## 5. Using the admin panel

Once the site's live, go to `your-site.netlify.app/admin/` and log in with
the email and password you created in Supabase. From there you can add,
edit, and delete products (with screenshot upload), and edit the About
page's heading, text, and image. Changes save straight to Supabase and
go live when you press Publish changes, or with the nightly rebuild.

The admin link sits in the site's footer. It's marked `noindex` so search
engines won't list it, but it isn't hidden, anyone who finds the URL
still needs your login to change anything.

## Notes

- `src/share-images.js` draws one social share card per product into
  `dist/share/<slug>.png` at build time, using sharp. If sharp is
  missing or rendering fails the page falls back to the logo, so a
  share image never breaks a deploy.

- The Page text tab in admin writes intro and footer copy for the
  homepage and each family page into `page_content`, keyed `home`, `products`,
  `categories`, `discontinued`, `gallery`, `events`, `facts`, or
  `category:<slug>`. Heading and the line under it are editable too. Family pages can also show an automatic stats
  sentence worked out from their own dates at build time.
- `SITE_URL` must be the public domain. It defaults to
  `https://applesunset.com`; everything canonical, Open Graph, sitemap
  and RSS is built from it, and the build writes a 301 from the
  netlify.app address so only one copy of the site is indexable.

- Deleting a product in admin offers to record a redirect for its old
  page address. Those are stored in `product_redirects` and written to
  `dist/_redirects` at build time as 301s, so old links and search
  results land on the replacement page.

- Products are organised as family (Category) > product line (a product)
  > generations (dates in `refresh_history`). Each generation can have an
  optional name and announced date, stored in `generation_details` keyed
  by its date. Generations without a typed name get one automatically,
  e.g. "AirPods Pro (2nd generation)".

- Status (fresh / aging / overdue) is computed automatically from each
  product's own `refresh_history`, once it has two or more entries. Until
  then it falls back to a per-category typical cycle length, see
  `src/status.js` to adjust either.
- The "waiting for this" button writes straight to Supabase via a
  Postgres function, so it never needs a backend of its own. One vote per
  browser, tracked in localStorage.
- Discontinued products: set `discontinued = true` and a
  `discontinued_date`, they'll drop out of the main pages and appear on
  `/discontinued/` automatically.
