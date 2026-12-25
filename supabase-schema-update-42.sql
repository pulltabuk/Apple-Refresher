-- Gallery: one album can be pinned in admin ("Pin to top"). The pinned
-- album is shown as a wide banner across the top of the Gallery page,
-- above the album tiles.

alter table gallery_photos add column if not exists pinned boolean not null default false;
