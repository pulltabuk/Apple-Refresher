// The line icons for each product family. Shared with the X post cards
// (public/facts-kit.js), which draw the same icon.
const CATEGORY_ICONS = require('../public/facts-kit.js').CATEGORY_ICONS;

let CUSTOM_CATEGORY_ICONS = {};

// A file in public/ with a short content hash in its URL, so browsers
// and the phone app's service worker can never keep serving an old copy
// after a change.
const assetHashes = {};
const FactsKit = require('../public/facts-kit.js');
// The search-facing words of product and family pages (titles, main
// headings, answers), shared with the browser's redraw in app.js.
const SeoKit = require('../public/seo-kit.js');

function assetUrl(file) {
  if (!assetHashes[file]) {
    try {
      const nodeFs = require('fs');
      const nodePath = require('path');
      const body = nodeFs.readFileSync(nodePath.join(__dirname, '..', 'public', file));
      assetHashes[file] = require('crypto').createHash('md5').update(body).digest('hex').slice(0, 10);
    } catch (err) {
      assetHashes[file] = 'dev';
    }
  }
  return `/${file}?v=${assetHashes[file]}`;
}

// Apple's own spelling for product and category names, whatever was
// typed: "Airpods Pro" -> "AirPods Pro", "Mac Mini" -> "Mac mini". Only
// the casing changes, so slugs and links stay the same. Must match
// appleNameJS() in public/app.js.
const appleName = require('../public/facts-kit.js').appleName;

function setCustomCategoryIcons(icons) {
  CUSTOM_CATEGORY_ICONS = icons || {};
}

function categoryIcon(category, size) {
  const s = size || 40;
  const customKey = Object.keys(CUSTOM_CATEGORY_ICONS).find((k) => k.toLowerCase() === String(category || '').toLowerCase());
  if (customKey) {
    return cdnImgHtml(CUSTOM_CATEGORY_ICONS[customKey], iconPixels(s), ` class="placeholder-icon" alt="" width="${s}" height="${s}" style="object-fit:contain;"`);
  }
  const key = Object.keys(CATEGORY_ICONS).find((k) => k.toLowerCase() === String(category || '').toLowerCase());
  const shape = (key && CATEGORY_ICONS[key]) || CATEGORY_ICONS.Other;
  return `<svg class="placeholder-icon" viewBox="0 0 40 40" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;
}

// A product line can have its own icon (e.g. AirPods Max inside the
// AirPods family). Blank falls back to the family (category) icon.
function productIcon(product, size) {
  if (product && product.icon_url) {
    const s = size || 40;
    return cdnImgHtml(String(product.icon_url).replace(/"/g, '%22'), iconPixels(s), ` class="placeholder-icon placeholder-icon--product" alt="" width="${s}" height="${s}" style="object-fit:contain;"`);
  }
  return categoryIcon(product && product.category, size);
}

// A product name or address reduced to its words, so Apple's wording and
// the site's match: "AirPods (2nd generation)", "airpods-2nd-generation"
// and "AirPods 2" all give "airpods 2", and a first generation drops its
// number ("AirPods (1st generation)" gives "airpods", like "AirPods").
// Keep in step with productKeyJS() in app.js.
function productKey(text) {
  return String(text || '').toLowerCase()
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\b(\d+)(?:st|nd|rd|th)[\s-]+gen(?:eration)?\b/g, ' $1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/ 1$/, '');
}

// Every product, for repairing links in written text (set by build.js).
let linkProducts = [];
const missingProductLinks = new Set();
function setLinkProducts(products) {
  linkProducts = products || [];
}

// A link in written text (notes, "Did you know?", page copy) to a product
// page that doesn't exist, such as /products/airpods-1st-generation/
// typed from Apple's name for a product the site calls AirPods: sent to
// the right page when its address or its words name exactly one product.
// Anything else is left alone and listed at the end of the build. Keep in
// step with fixProductLinksJS() in app.js.
function fixProductLinks(html, siteHost) {
  if (!linkProducts.length) return html;
  const known = new Set(linkProducts.map((p) => p.slug));
  const byKey = {};
  linkProducts.forEach((p) => {
    [productKey(p.name), productKey(p.slug)].forEach((k) => {
      if (!k) return;
      byKey[k] = byKey[k] || new Set();
      byKey[k].add(p.slug);
    });
  });
  const only = (k) => (byKey[k] && byKey[k].size === 1 ? Array.from(byKey[k])[0] : null);
  return html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs, inner) => {
    const m = attrs.match(/href\s*=\s*(["'])([^"']*)\1/i);
    if (!m) return whole;
    let url;
    try { url = new URL(m[2]); } catch (e) { return whole; }
    if (!siteHost || url.host.replace(/^www\./, '') !== siteHost.replace(/^www\./, '')) return whole;
    const slug = (url.pathname.match(/^\/products\/([^/]+)\/?$/) || [])[1];
    if (!slug || known.has(slug)) return whole;
    const target = only(productKey(slug)) || only(productKey(inner));
    if (!target) {
      missingProductLinks.add(url.pathname);
      return whole;
    }
    url.pathname = '/products/' + target + '/';
    return '<a' + attrs.replace(m[0], 'href="' + url.href + '"') + '>' + inner + '</a>';
  });
}

function sanitizeRichText(html, siteUrl) {
  if (!html) return '';
  const allowed = new Set(['p', 'b', 'strong', 'i', 'em', 'u', 'br', 'a']);
  let siteHost = '';
  try { siteHost = siteUrl ? new URL(siteUrl).host : ''; } catch (e) { siteHost = ''; }
  let out = fixProductLinks(FactsKit.mdLinks(html), siteHost);
  out = out.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '');
  out = out.replace(/<div([^>]*)>/gi, '<p>').replace(/<\/div>/gi, '</p>');
  out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (match, tag, attrs) => {
    const lower = tag.toLowerCase();
    const isClosing = match.charAt(1) === '/';
    if (!allowed.has(lower)) return '';
    if (lower === 'a') {
      if (isClosing) return '</a>';
      const hrefMatch = attrs.match(/href\s*=\s*"([^"]*)"/i) || attrs.match(/href\s*=\s*'([^']*)'/i);
      const href = hrefMatch ? hrefMatch[1] : '';
      const isHttp = /^https?:\/\//i.test(href);
      const safeHref = isHttp ? href.replace(/"/g, '&quot;') : '#';
      let isInternal = false;
      if (isHttp && siteHost) {
        try { isInternal = new URL(href).host === siteHost; } catch (e) { isInternal = false; }
      }
      return isInternal ? `<a href="${safeHref}">` : `<a href="${safeHref}" target="_blank" rel="noopener">`;
    }
    return isClosing ? `</${lower}>` : `<${lower}>`;
  });
  return out;
}

// Quotes too: the result often goes inside an attribute (alt, title,
// content, href), where a name like MacBook Pro 14" would otherwise end
// it early. Must match escapeHtmlJS() in public/app.js.
function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function galleryPhotoSlug(photo) {
  // SEO-friendly gallery URL built from the caption, so the address says
  // what the photo actually shows. Falls back to the UUID if there is
  // nothing to build from, and appends month and year unless the caption
  // already carries a year.
  const base = photo.caption || (photo.tags && photo.tags[0]) || '';
  let slug = slugify(String(base).replace(/['\u2019]/g, ''));
  if (slug.length > 70) {
    slug = slug.slice(0, 70).replace(/-[^-]*$/, '');
  }
  if (photo.date_taken && !/\d{4}/.test(slug)) {
    const d = new Date(photo.date_taken);
    if (!isNaN(d)) {
      const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
      slug = [slug, months[d.getUTCMonth()] + '-' + d.getUTCFullYear()].filter(Boolean).join('-');
    }
  }
  return slug || String(photo.id);
}

// SEO-friendly event URL: heading plus month and year, e.g.
// "surprise-and-shine-september-2026" (shared with facts-kit.js).
function eventSlug(event) {
  return FactsKit.eventSlug(event);
}

function readableSlugFallback(value) {
  // A reference whose product no longer exists under that slug. Showing
  // the raw slug looks broken, so present it as words instead.
  return escapeHtml(String(value || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-+|-+$)/g, '');
}

// When a page last changed (YYYY-MM-DD), for the sitemap's lastmod: Google
// uses it to decide what to read again. The latest of when its record was
// edited (updated_at, kept by the database), a release or discontinuation
// that has since come round, and the day the site's own wording on that
// kind of page last changed. Move a REWORDED date on when every page of
// that kind gets new text, never for a change of looks: Google stops
// trusting dates that move for nothing.
const REWORDED = { product: '2026-12-25', family: '2026-12-28', album: '2026-12-28' };
function changedOn(kind, record) {
  const edited = record.updated_at || record.created_at;
  const event = kind === 'product' ? mostRecentActivityDate(record) : null;
  return [REWORDED[kind], edited && String(edited).slice(0, 10), event].filter(Boolean).sort().pop();
}

// The latest thing that has actually happened to a product (a coming
// release doesn't count): the feed's date.
function mostRecentActivityDate(product) {
  const today = new Date().toISOString().slice(0, 10);
  const dates = [product.discontinued && product.discontinued_date, ...(product.refresh_history || [])]
    .filter((d) => d && String(d).slice(0, 10) <= today);
  if (!dates.length) return null;
  return dates.sort().reverse()[0];
}

function rssFeedXml({ allItems, siteUrl }) {
  const escapeXml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const withDates = allItems
    .map((i) => ({ product: i.product, date: mostRecentActivityDate(i.product) }))
    .filter((i) => i.date)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 40);
  const items = withDates.map(({ product, date }) => {
    const link = `${siteUrl}/products/${product.slug}/`;
    // Say what happened on that date: discontinued, first released, or a
    // later release.
    const first = (product.refresh_history || []).slice().sort()[0];
    const desc = product.discontinued && product.discontinued_date === date
      ? `${product.name} was discontinued ${onDate(date)}.`
      : date === (product.original_launch_date || first)
      ? `${product.name} was released ${onDate(date)}.`
      : `A new ${product.name} was released ${onDate(date)}.`;
    let pubDate;
    try {
      pubDate = new Date(date).toUTCString();
    } catch (e) {
      pubDate = new Date().toUTCString();
    }
    return `  <item>
    <title>${escapeXml(product.name)}</title>
    <link>${link}</link>
    <guid>${link}#${date}</guid>
    <pubDate>${pubDate}</pubDate>
    <description>${escapeXml(desc)}</description>
  </item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>Apple Sunset — Recent Refreshes &amp; Discontinuations</title>
  <link>${siteUrl}</link>
  <atom:link href="${siteUrl}/feed.xml" rel="self" type="application/rss+xml"/>
  <description>Recently refreshed and discontinued Apple products, tracked by Apple Sunset.</description>
  <language>en-gb</language>
  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
</channel>
</rss>
`;
}

function datePrecision(str) {
  if (!str) return null;
  if (/^\d{4}$/.test(str)) return 'year';
  if (/^\d{4}-\d{2}$/.test(str)) return 'month';
  return 'day';
}

function formatDate(str) {
  if (!str) return '';
  const precision = datePrecision(str);
  if (precision === 'year') return str;
  if (precision === 'month') {
    const [y, m] = str.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { year: 'numeric', month: 'short' });
  }
  return new Date(str).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}

// "on 9 May 2022", or "in May 2022" / "in 2022" when only the month or
// the year is known. Must match onDateJS() in public/app.js.
function onDate(str) {
  if (!str) return '';
  return `${datePrecision(str) === 'day' ? 'on' : 'in'} ${formatDate(str)}`;
}

// The last day a month-only or year-only date can mean ("2021" is any
// day up to 31 December), for sums that must not run early.
function periodEnd(str) {
  if (!str) return str;
  if (datePrecision(str) === 'year') return `${str}-12-31`;
  if (datePrecision(str) === 'month') {
    const [y, m] = str.split('-').map(Number);
    return `${str}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  }
  return str;
}

function sortedHistory(product) {
  return (product.refresh_history || []).slice().sort();
}

// Dates in the history that are actual releases: leaves out a
// discontinued date and any announcement or pre-order date that has
// ended up in the list, so they never count as extra releases. Must
// stay in step with releaseDatesJS() in public/app.js.
function releaseDates(product) {
  const notReleases = new Set();
  if (product.discontinued && product.discontinued_date) notReleases.add(product.discontinued_date);
  Object.values(generationDetails(product)).forEach((info) => {
    if (info && info.announced) notReleases.add(info.announced);
    if (info && info.preorder) notReleases.add(info.preorder);
  });
  const releases = sortedHistory(product).filter((d) => !notReleases.has(d));
  return releases.length ? releases : sortedHistory(product);
}

// What kind of release one of a product's release dates was. Worked out
// from what is already recorded, nothing more: whether that date is the
// line's launch, whether it is the product's first release, and whether
// the product replaced another. Must match releaseTypeJS() in
// public/app.js.
//   the launch of a line (nothing before it) -> "First of the line"
//   a later release of the same product -> "Refresh of an existing model"
//   a first release that replaced one   -> "Successor model"
//   a first release that replaced none  -> "New model"
function releaseType(product, date) {
  const releases = releaseDates(product);
  const first = releases[0] || null;
  const when = date || first;
  const startsLine = product.is_new_launch || product.previous_model === '__new__';
  // A product that replaced another did not start its line, even though
  // its first release is on record as its original launch date.
  const replaced = !!product.previous_model && product.previous_model !== '__new__';
  if (when && ((when === product.original_launch_date && !replaced) || (startsLine && when === first))) return 'First of the line';
  if (when && first && when !== first) return 'Refresh of an existing model';
  return replaced ? 'Successor model' : 'New model';
}

function launchDate(product) {
  const h = sortedHistory(product);
  return h.length ? h[0] : null;
}

function latestRefresh(product) {
  const h = sortedHistory(product);
  return h.length ? h[h.length - 1] : null;
}

function ordinal(n) {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
}

function generationDetails(product) {
  const d = product && product.generation_details;
  return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
}

// A release's updates since it came out (more memory, a new colour),
// oldest first: { date, note }, at most five. They're listed under the
// release and don't restart the days-since count. Must match
// releaseUpdatesJS() and updateKindLabelJS() in public/app.js.
function releaseUpdates(product, date) {
  const info = generationDetails(product)[date];
  const list = info && Array.isArray(info.updates) ? info.updates : [];
  return list
    .filter((u) => u && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(u.date || ''))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(0, 10);
}
// Its pill: [past, still to come], by kind ("Released", "New colour").
const UPDATE_KIND_LABELS = { release: ['Released', 'Release'], update: ['Updated', 'Update'], colour: ['New colour', 'New colour'], price: ['Price change', 'Price change'], dropped: ['Discontinued', 'Discontinued'] };
function updateKindLabel(u) {
  const today = new Date().toISOString().slice(0, 10);
  return (UPDATE_KIND_LABELS[u.kind] || UPDATE_KIND_LABELS.update)[u.date > today ? 1 : 0];
}

// Used for any generation without a name typed in admin. A line with a
// single generation just uses the product name; once there are more,
// each gets its place in the sequence, so the names stay right as new
// generations are added without anything needing to be re-entered.
function autoGenerationName(product, index, total) {
  if (total <= 1) return product.name;
  return `${product.name} (${ordinal(index + 1)} generation)`;
}

function storedGenerationName(product, date) {
  const info = generationDetails(product)[date];
  return info && info.name && String(info.name).trim() ? String(info.name).trim() : null;
}

function productGenerations(product) {
  const details = generationDetails(product);
  const dates = [...new Set(product.refresh_history || [])].sort();
  const today = new Date().toISOString().slice(0, 10);
  return dates.map((date, i) => {
    const info = details[date] || {};
    const next = dates[i + 1] || null;
    // A release marked "still on sale" stays current alongside a newer one
    // (e.g. the 14-inch M5 MacBook Pro next to the M5 Pro and M5 Max).
    const stillOnSale = !product.discontinued && !!info.still_on_sale;
    const end = stillOnSale ? today : next || (product.discontinued ? product.discontinued_date || null : today);
    return {
      date,
      name: storedGenerationName(product, date) || autoGenerationName(product, i, dates.length),
      hasStoredDetails: !!(storedGenerationName(product, date) || info.announced),
      announced: info.announced || null,
      end,
      isCurrent: (!next || stillOnSale) && !product.discontinued,
    };
  });
}

function generationsSectionHtml(product) {
  const gens = productGenerations(product);
  if (!gens.length) return '';
  if (gens.length < 2 && !gens.some((g) => g.hasStoredDetails)) return '';
  const showAnnounced = gens.some((g) => g.announced);
  const rows = gens.slice().reverse().map((g) => {
    const onMarket = g.end ? `${lifespanText(g.date, g.end)}${g.isCurrent ? ' so far' : ''}` : '\u2013';
    return `<tr class="generation-row${g.isCurrent ? ' generation-row--current' : ''}">
    <td class="generation-name">${escapeHtml(g.name)}${g.isCurrent ? ' <span class="generation-current-pill">Current</span>' : ''}</td>
    ${showAnnounced ? `<td data-label="Announced">${g.announced ? formatDate(g.announced) : '\u2013'}</td>` : ''}
    <td data-label="Released">${formatDate(g.date)}</td>
    <td data-label="Time on market">${onMarket}</td>
  </tr>`;
  }).join('\n');
  return `<h2 class="tone-h">${twoTone('Generations')}</h2>
  <div class="generations-table-wrap">
  <table class="generations-table">
    <thead><tr><th>Generation</th>${showAnnounced ? '<th>Announced</th>' : ''}<th>Released</th><th>Time on market</th></tr></thead>
    <tbody>
  ${rows}
    </tbody>
  </table>
  </div>`;
}

// To the nearest month: 21 Sep 2018 to 20 Sep 2019 is 12 months, not 11.
// Keep in step with monthsBetweenJS() in public/app.js.
function monthsBetween(a, b) {
  const days = (new Date(b) - new Date(a)) / 86400000;
  return Math.max(0, Math.round(days / 30.4375));
}

function normaliseGroupKey(value) {
  return (value || '').trim().toLowerCase();
}

// "Apple Watch release history": named after the family (or line) the
// timeline shows. A catch-all "Other" family keeps the plain heading.
function releaseHistoryHeading(name) {
  const n = String(name || '').trim();
  return !n || n.toLowerCase() === 'other' ? twoTone('Release history') : `${toneName(escapeHtml(n))} release history.`;
}

// The product a family ended with: marked "last of the line" in the
// admin, while nothing else in its family is on sale. Shown as a black
// "End of the line" pill on its timeline entry, product page and family
// list. Must match isEndOfLineJS() in public/app.js.
function isEndOfLine(product, allProducts) {
  if (!product || !product.last_in_line || !product.discontinued) return false;
  const family = (product.category || '').trim().toLowerCase();
  return !(allProducts || []).some((p) => (p.category || '').trim().toLowerCase() === family && !p.discontinued);
}

function categoryTimelinePoints(product, allProducts) {
  const groupKey = normaliseGroupKey(product.timeline_name || product.category);
  const sameCategory = (allProducts || []).filter((p) => normaliseGroupKey(p.timeline_name || p.category) === groupKey);

  // Collect every date a product in the group was refreshed. Keyed by
  // (date, product) so two different products sharing the exact same
  // date (e.g. a base model and its Pro sibling launching together)
  // both keep their own point here — the "merge" step in
  // horizontalTimelineHtml is what visually pairs same-date points,
  // this step must never drop one first just because a date repeats.
  // On a timeline holding one product line only, every point can safely
  // use its generation name (typed or automatic). With several lines
  // together, only typed names are used, so each point stays clearly
  // tied to its own product.
  const singleLine = sameCategory.length === 1;
  const pointName = (p, d) => {
    if (!singleLine) return storedGenerationName(p, d);
    const gen = productGenerations(p).find((g) => g.date === d);
    return gen ? gen.name : storedGenerationName(p, d);
  };
  const seenKeys = new Set();
  const dateEntries = [];
  sameCategory.forEach((p) => (p.refresh_history || []).forEach((d) => {
    const key = d + '|' + p.name;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    dateEntries.push({ date: d, productName: p.name, displayName: pointName(p, d) });
  }));
  const sortedEntries = dateEntries.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // Each product with its own original_launch_date is a genuine origin
  // point (e.g. the first iPhone in 2007, and separately iPhone Air
  // debuting a new line within the same timeline) and gets its own
  // Launch label, rather than only the single earliest one winning.
  // A group with no explicit launch dates at all still falls back to
  // its earliest entry, as before.
  const explicitLaunches = sameCategory.filter((p) => p.original_launch_date);
  const points = [];
  const consumedKeys = new Set();

  if (explicitLaunches.length) {
    explicitLaunches.forEach((p) => {
      points.push({ date: p.original_launch_date, label: 'Launch', type: 'launch', productName: p.name, displayName: pointName(p, p.original_launch_date) });
      consumedKeys.add(p.original_launch_date + '|' + p.name);
    });
  }
  // No fallback here on purpose: without a recorded launch date the
  // earliest entry we hold may not be the start of the line at all,
  // so it is shown as an ordinary release rather than a launch.

  sortedEntries.forEach((e) => {
    if (consumedKeys.has(e.date + '|' + e.productName)) {
      return;
    }
    points.push({ date: e.date, label: 'Refresh', type: 'refresh', productName: e.productName, displayName: e.displayName });
  });

  sameCategory.forEach((p) => {
    if (p.discontinued && p.discontinued_date) {
      points.push({ date: p.discontinued_date, label: 'Discontinued', type: 'discontinued', productName: p.name, endOfLine: isEndOfLine(p, allProducts) });
    }
  });
  // Mark the newest released entry of each product still on sale, so the
  // timeline shows at a glance which model is the current one.
  const todayStr = new Date().toISOString().slice(0, 10);
  sameCategory.forEach((p) => {
    if (p.discontinued) return;
    const mine = points
      .filter((pt) => pt.productName === p.name && pt.type !== 'discontinued' && pt.date <= todayStr)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    const newest = mine[mine.length - 1];
    if (newest) newest.isCurrent = true;
    // Older releases marked "still on sale" are current too.
    const details = generationDetails(p);
    mine.forEach((pt) => { if (details[pt.date] && details[pt.date].still_on_sale) pt.isCurrent = true; });
  });

  // Updates to a release (a new model, a model discontinued) are entries
  // of their own, on their own dates, named after the release they changed.
  sameCategory.forEach((p) => {
    const history = p.refresh_history || [];
    Object.keys(generationDetails(p)).filter((d) => history.includes(d)).forEach((rd) => {
      releaseUpdates(p, rd).forEach((u) => {
        points.push({ date: u.date, type: 'update', kind: u.kind || 'update', note: u.note || '', productName: p.name, displayName: pointName(p, rd) });
      });
    });
  });

  // The product's own Discontinued entry adds nothing when a model line
  // says the same day (its last model going); that line stands for it,
  // keeping any "End of the line" tag.
  const dropDays = new Map();
  points.forEach((pt) => { if (pt.type === 'update' && pt.kind === 'dropped') dropDays.set(pt.productName + '|' + pt.date, pt); });
  for (let i = points.length - 1; i >= 0; i--) {
    const pt = points[i];
    const line = pt.type === 'discontinued' && dropDays.get(pt.productName + '|' + pt.date);
    if (line) {
      if (pt.endOfLine) line.endOfLine = true;
      points.splice(i, 1);
    }
  }

  const typePriority = { discontinued: 0, launch: 1, refresh: 1, update: 2 };
  points.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : typePriority[a.type] - typePriority[b.type]));
  return points;
}

// A vertical timeline, newest first. It replaces the horizontal rail,
// which ran out of room once a family had more than a handful of dates.
// Same-day entries share one node (four iPhones launching together are
// one row, not four), years act as headings, and the gap between dates
// is labelled, which is the whole point of the site. It is plain HTML
// and CSS: no scripts, no images, nothing to load.
const TIMELINE_ICONS = {
  launch: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.5 14 13H2z" fill="currentColor"/></svg>',
  refresh: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="5" fill="currentColor"/></svg>',
  update: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 2.5 13.5 8 8 13.5 2.5 8z" fill="currentColor"/></svg>',
  discontinued: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>',
};

function timelineGapText(earlier, later) {
  const days = daysBetween(earlier, later);
  if (days < 45) return '';
  // A yearly cycle often lands a few days short of the anniversary, so
  // round to the nearest year rather than reporting "11 months later".
  const years = Math.round(days / 365.25);
  if (years >= 1 && Math.abs(days - years * 365.25) <= 45) {
    return `about ${years} year${years === 1 ? '' : 's'} later`;
  }
  const months = monthsBetween(earlier, later);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} later`;
  return `${lifespanText(earlier, later)} later`;
}

function verticalTimelineHtml(product, allProducts, ownSlug) {
  const points = categoryTimelinePoints(product, allProducts);
  if (!points.length) return '';

  // Each product named on the timeline links to its own page. On that
  // product's own page (ownSlug) the name jumps back to the top instead.
  // Must match verticalTimelineHtmlJS() in public/app.js.
  const slugByName = new Map();
  (allProducts || []).forEach((p) => { if (p && p.slug && p.name && !slugByName.has(p.name)) slugByName.set(p.name, p.slug); });
  const entryName = (e) => {
    const text = escapeHtml(e.displayName || e.productName);
    const slug = slugByName.get(e.productName);
    return slug
      ? `<a class="tl-entry-name tl-entry-link" href="${slug === ownSlug ? '#top' : `/products/${slug}/`}">${text}</a>`
      : `<span class="tl-entry-name">${text}</span>`;
  };

  const byDate = new Map();
  points.forEach((pt) => {
    if (!byDate.has(pt.date)) byDate.set(pt.date, []);
    byDate.get(pt.date).push(pt);
  });
  const dates = [...byDate.keys()].sort().reverse();

  const today = new Date().toISOString().slice(0, 10);
  const isRelease = (pt) => pt.type === 'launch' || pt.type === 'refresh';
  const newestRelease = dates.find((d) => byDate.get(d).some(isRelease));
  const sinceDays = newestRelease ? daysBetween(newestRelease, today) : null;
  const nowNode = !product.discontinued && sinceDays !== null && sinceDays >= 0
    ? `<li class="tl-now">
      <span class="tl-marker tl-marker--now" aria-hidden="true">&#9679;</span>
      <div class="tl-body"><p class="tl-now-text">Today &middot; ${plural(sinceDays, 'day', 'days')} since the last release</p></div>
    </li>`
    : '';

  let lastYear = null;
  const rows = dates.map((date, i) => {
    const entries = byDate.get(date);
    const type = entries.some(isRelease)
      ? (entries.some((e) => e.type === 'launch') ? 'launch' : 'refresh')
      : entries.some((e) => e.type === 'discontinued') ? 'discontinued' : 'update';
    const year = String(date).slice(0, 4);
    const yearRow = year !== lastYear ? `<li class="tl-year"><span>${year}</span></li>` : '';
    lastYear = year;

    const nextDate = dates[i + 1];
    const gap = nextDate ? timelineGapText(nextDate, date) : '';
    const gapRow = gap ? `<li class="tl-gap"><span class="tl-gap-text">&#8593; ${gap}</span></li>` : '';

    // A product being replaced on the same day as its successor reads
    // better with the new thing first.
    // Same day: releases before discontinuations, then A to Z (numbers
    // in order, so iPhone 13, iPhone 13 mini, iPhone 13 Pro, iPhone 13 Pro Max).
    // Must match verticalTimelineHtmlJS() in public/app.js.
    const ordered = entries.slice().sort((a, b) => {
      const rank = (e) => (e.type === 'discontinued' ? 2 : e.type === 'update' ? 1 : 0);
      return rank(a) - rank(b) || String(a.displayName || a.productName).localeCompare(String(b.displayName || b.productName), 'en', { numeric: true, sensitivity: 'base' });
    });
    // Every entry here is a release, so a "Refresh" pill only repeats what
    // the timeline already says. Launch, Discontinued and Current each
    // tell you something the date alone does not, so they stay. Tags are
    // grouped so they wrap together instead of splitting across lines.
    const lines = ordered.map((e) => {
      // An update: the release it changed, what kind, and what.
      if (e.type === 'update') {
        return `<p class="tl-entry tl-entry--update">
        ${entryName(e)}
        <span class="tl-entry-tags"><span class="tl-entry-type tl-entry-type--update${e.kind === 'dropped' ? ' tl-entry-type--update-dropped' : ''}">${updateKindLabel(e)}</span>${e.endOfLine ? '<span class="tl-entry-type tl-entry-type--end">End of the line</span>' : ''}</span>
      </p>${e.note ? `<p class="tl-update-note">${escapeHtml(e.note)}</p>` : ''}`;
      }
      const tags = [
        // Every entry carries a label, so the column reads consistently.
        // "Released" rather than "Refresh": it says what happened that day.
        // A date still ahead is a "Release", not yet "Released".
        `<span class="tl-entry-type tl-entry-type--${e.type}">${e.type === 'refresh' ? (String(date) > new Date().toISOString().slice(0, 10) ? 'Release' : 'Released') : e.label}</span>`,
        e.isCurrent ? '<span class="tl-entry-type tl-entry-type--current">Current</span>' : '',
        e.endOfLine ? '<span class="tl-entry-type tl-entry-type--end">End of the line</span>' : '',
      ].filter(Boolean).join('');
      return `<p class="tl-entry">
        ${entryName(e)}
        ${tags ? `<span class="tl-entry-tags">${tags}</span>` : ''}
      </p>`;
    }).join('');

    return `${yearRow}
    <li class="tl-item tl-item--${type}">
      <span class="tl-marker tl-marker--${type}${type === 'update' && entries.every((e) => e.kind === 'dropped') ? ' tl-marker--dropped' : ''}">${type === 'update' && entries.every((e) => e.kind === 'dropped') ? TIMELINE_ICONS.discontinued : TIMELINE_ICONS[type] || TIMELINE_ICONS.refresh}</span>
      <div class="tl-body">
        <p class="tl-date">${formatDate(date)}${date > new Date().toISOString().slice(0, 10) ? ' <span class="tl-upcoming">Upcoming</span>' : ''}</p>
        ${lines}
      </div>
    </li>${gapRow}`;
  }).join('\n');

  return `<ol class="tl">
    ${nowNode}
    ${rows}
  </ol>`;
}

function horizontalTimelineHtml(product, allProducts) {
  const points = categoryTimelinePoints(product, allProducts).filter((pt) => pt.type !== 'update');
  if (!points.length) return '';

  // Merge ALL consecutive same-date points into one shared position,
  // regardless of how many share that date, so e.g. a base model, its
  // Pro sibling, and Pro Max all launching together sit at one spot
  // on the timeline rather than some of them being left stranded as
  // separate dots (a pairs-only merge would only catch the first two).
  const groups = [];
  let gi = 0;
  while (gi < points.length) {
    let gj = gi + 1;
    while (gj < points.length && points[gj].date === points[gi].date) gj++;
    groups.push(points.slice(gi, gj));
    gi = gj;
  }

  const entryHtml = (pt) => `<div class="timeline-point-entry">
      <p class="timeline-point-name">${escapeHtml(pt.displayName || pt.productName)}</p>
      <p class="timeline-point-label">${pt.label}</p>
      <p class="timeline-point-date">${formatDate(pt.date)}</p>
    </div>`;

  // A single row gets cramped fast as a line grows year over year, so
  // once there are more than this many points, wrap onto additional
  // rows instead, each with full breathing room. A short connector
  // between rows shows the line carries on rather than restarting.
  const POINTS_PER_ROW = 4;
  const rows = [];
  for (let i = 0; i < groups.length; i += POINTS_PER_ROW) {
    rows.push(groups.slice(i, i + POINTS_PER_ROW));
  }

  const rowsHtml = rows.map((row, rowIndex) => {
    // Padding scales with the tallest stack of entries in this row
    // (a single point needs far less room than 2-3 products merged
    // into one shared position), so a simple timeline doesn't carry
    // the same large gap a busy one needs.
    let maxStack = 1;
    row.forEach((group) => {
      if (group.length >= 2) {
        const aboveCount = group.filter((e) => e.type !== 'discontinued').length;
        const belowCount = group.filter((e) => e.type === 'discontinued').length;
        maxStack = Math.max(maxStack, aboveCount, belowCount);
      }
    });
    const rowPadding = 100 + (maxStack - 1) * 60;

    const items = row.map((group, i) => {
      const leftLine = i > 0 ? `<span class="timeline-point-line-half timeline-point-line-half--left"></span>` : '';
      const rightLine = i < row.length - 1 ? `<span class="timeline-point-line-half timeline-point-line-half--right"></span>` : '';
      if (group.length >= 2) {
        const aboveEntries = group.filter((e) => e.type !== 'discontinued');
        const belowEntries = group.filter((e) => e.type === 'discontinued');
        return `<div class="timeline-point timeline-point--merged">
    ${leftLine}
    ${rightLine}
    <span class="timeline-dot"></span>
    <div class="timeline-point-content timeline-point-content--above">
      ${aboveEntries.map(entryHtml).join('\n')}
    </div>
    <div class="timeline-point-content timeline-point-content--below">
      ${belowEntries.map(entryHtml).join('\n')}
    </div>
  </div>`;
      }
      const pt = group[0];
      const side = pt.type === 'discontinued' ? 'below' : 'above';
      return `<div class="timeline-point timeline-point--${pt.type} timeline-point--${side}">
    ${leftLine}
    ${rightLine}
    <span class="timeline-dot"></span>
    <div class="timeline-point-content">
      ${entryHtml(pt)}
    </div>
  </div>`;
    }).join('\n');
    const continues = rowIndex < rows.length - 1 ? ' timeline-horizontal--continues' : '';
    return `<div class="timeline-horizontal${continues}" style="padding-top:${rowPadding}px;padding-bottom:${rowPadding}px;">${items}</div>`;
  }).join('\n');

  return rows.length > 1 ? `<div class="timeline-rows">${rowsHtml}</div>` : rowsHtml;
}

function appleSupportStatus(product) {
  if (!product.discontinued || !product.discontinued_date) return null;
  const years = daysBetween(periodEnd(product.discontinued_date), new Date().toISOString().slice(0, 10)) / 365.25;
  if (years >= 7) return 'Obsolete (Apple no longer services it)';
  if (years >= 5) return 'Vintage (limited repairs, subject to parts)';
  return 'Discontinued, not yet Vintage';
}

// A span of time, no more exact than its two dates: whole years when
// only a year is known for either, whole months when only a month is.
// Must match lifespanTextJS() in public/app.js.
function lifespanText(start, end) {
  const ps = datePrecision(start);
  const pe = datePrecision(end);
  if (ps === 'year' || pe === 'year') {
    const n = Number(String(end).slice(0, 4)) - Number(String(start).slice(0, 4));
    return n < 1 ? 'under a year' : `about ${n} year${n === 1 ? '' : 's'}`;
  }
  const days = Math.max(0, Math.round((new Date(end) - new Date(start)) / 86400000));
  if (days < 31 && ps === 'day' && pe === 'day') return `${days} day${days === 1 ? '' : 's'}`;
  const months = ps === 'month' || pe === 'month'
    ? Math.max(0, (Number(String(end).slice(0, 4)) - Number(String(start).slice(0, 4))) * 12 + Number(String(end).slice(5, 7)) - Number(String(start).slice(5, 7)))
    : monthsBetween(start, end);
  if (!months) return 'under a month';
  const years = Math.floor(months / 12);
  const rem = months % 12;
  const parts = [];
  if (years) parts.push(`${years} year${years === 1 ? '' : 's'}`);
  if (rem || !years) parts.push(`${rem} month${rem === 1 ? '' : 's'}`);
  return parts.join(', ');
}

function daysBetween(a, b) {
  return Math.floor((new Date(b) - new Date(a)) / 86400000);
}

// The heading, the line under it and the intro are all editable in
// admin. Anything left blank falls back to the built-in wording, so a
// page is never left without a heading.
// Two-tone capital headings: a page or section heading is set in heavy
// capitals (.tone-h), with its last word or two in the accent colour
// (.tone-2) and a full stop to finish. `escaped` is text that has
// already been escaped. Keep in step with twoToneJS() in public/app.js.
function twoTone(escaped) {
  const words = String(escaped || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const last = words[words.length - 1];
  const stop = /[.?!:]$/.test(last) ? '' : '.';
  if (words.length === 1) return stop ? `${last}<span class="tone-2">.</span>` : last;
  const shortLast = last.replace(/&[a-z0-9#]+;/gi, 'x').replace(/[.?!:]$/, '').length <= 3;
  const take = words.length >= 4 || (words.length === 3 && shortLast) ? 2 : 1;
  return `${words.slice(0, -take).join(' ')} <span class="tone-2">${words.slice(-take).join(' ')}${stop}</span>`;
}

// A product or family name inside a capital heading keeps Apple's own
// lettering (iPhone, never IPHONE) and takes the accent colour.
function toneName(escapedName) {
  return `<span class="tone-2 tone-name">${escapedName}</span>`;
}

// Apple's own lower-case names (iPhone, macOS) inside text that is shown
// in capitals: each is wrapped so it keeps its lettering. Keep in step
// with keepAppleNamesJS() in public/app.js.
function keepAppleNames(escaped) {
  return String(escaped || '').replace(/\b(?:i(?:Phone|Pad|Mac|Pod|Book|Cloud|Tunes|Sight|Life|Work|Message|Movie|OS|PadOS)|(?:mac|watch|tv|vision)OS|eMac|eMate)\b/g, (m) => `<span class="tone-name">${m}</span>`);
}

function pageHeading(pageContent, fallback) {
  const custom = pageContent && pageContent.heading && pageContent.heading.trim();
  return escapeHtml(custom || fallback);
}

function pageStandardLine(pageContent, fallbackHtml) {
  if (pageContent && pageContent.subheading && pageContent.subheading.trim()) {
    return `<p class="page-intro">${escapeHtml(pageContent.subheading.trim())}</p>`;
  }
  if (pageContent && pageContent.hide_default_line) return '';
  return fallbackHtml;
}

// Editable page text, written in admin. Passed through the same
// sanitiser as product notes, so only safe formatting survives.
function notFoundPage({ siteUrl, supabaseUrl, supabaseAnonKey }) {
  // An X card link (/c/<key>/<page>) is served by the card function; if
  // that ever misses, send the reader straight on to <page> anyway.
  const body = `
<script>(function(){var a=location.pathname.split('/');if(a[1]==='c'&&/^[0-9a-z]{1,16}$/i.test(a[2]||'')){var p='/'+a.slice(3).join('/');if(!/^[A-Za-z0-9._~/-]*$/.test(p)||p.indexOf('//')===0)p='/';location.replace(p);}})();</script>
<div class="not-found">
  <h1 class="tone-h">${twoTone('That page has gone')}</h1>
  <p class="page-intro">The product may have been renamed or merged into another line. These will get you back on track.</p>
  <p class="not-found-links">
    <a class="intro-cta" href="/a-z/">All products</a>
    <a class="intro-cta intro-cta--ghost" href="/products/">On sale now</a>
    <a class="intro-cta intro-cta--ghost" href="/">Home</a>
  </p>
</div>`;
  return shell({
    title: 'Apple Sunset: Page Not Found',
    description: 'That page could not be found on Apple Sunset.',
    siteUrl,
    path: '/404.html',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    noindex: true,
  });
}

function pageIntroHtml(pageContent, siteUrl, position) {
  const raw = pageContent && (position === 'footer' ? pageContent.footer_html : pageContent.intro_html);
  const clean = sanitizeRichText(raw, siteUrl);
  return clean ? `<div class="page-copy page-copy--${position}">${clean}</div>` : '';
}

// A sentence built from the family's own data. It costs nothing to
// maintain because every build works it out again from the dates.
function familyCadence(items) {
  // Real gaps between releases across a whole family. One product often
  // has a single date, which tells us nothing about cadence.
  const dates = Array.from(new Set(items.flatMap((i) => (i.product || i).refresh_history || []))).sort();
  const today = new Date().toISOString().slice(0, 10);
  const past = dates.filter((d) => d <= today);
  if (past.length < 2) return null;
  const toDays = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  return {
    releases: past.length,
    avg: Math.round(toDays(past[0], past[past.length - 1]) / (past.length - 1)),
    sinceLast: toDays(past[past.length - 1], today),
    lastDate: past[past.length - 1],
  };
}

// "roughly every 10 months", "about once a year", "roughly every 3½
// years": a family's average gap in words. Half-year precision reads
// naturally without rounding 3.5 up to a misleading 4.
// Must match roughCadenceJS() in public/app.js.
function roughCadence(d) {
  if (d < 330) { const m = Math.max(1, Math.round(d / 30.4)); return m === 1 ? 'about once a month' : `roughly every ${m} months`; }
  const years = Math.round((d / 365.25) * 2) / 2;
  if (years === 1) return 'about once a year';
  const whole = Math.floor(years);
  return `roughly every ${years % 1 ? whole + '½' : whole} years`;
}

// The product a family ended with: the one marked "last of the line" in
// the admin, while nothing else in the family is on sale. Without the
// mark, a family with nothing on sale is just "none on sale now".
function familyEnding(items) {
  const products = items.map((i) => i.product || i);
  if (!products.length || products.some((p) => !p.discontinued)) return null;
  const byDate = (a, b) => String(a.discontinued_date || '').localeCompare(String(b.discontinued_date || ''));
  const marked = products.filter((p) => p.last_in_line).sort(byDate).pop();
  const last = marked || products.slice().sort(byDate).pop();
  // Unmarked, every product that went on that last day is named.
  const names = marked ? [marked.name] : products
    .filter((p) => (p.discontinued_date || null) === (last.discontinued_date || null))
    .map((p) => p.name).sort((a, b) => a.localeCompare(b));
  return { product: last, names, date: last.discontinued_date || null, ended: !!marked };
}

// "about 20½ years", "about 8 months": a length of time read naturally.
function spanText(days) {
  if (days < 330) { const m = Math.max(1, Math.round(days / 30.4)); return m === 1 ? 'about a month' : `about ${m} months`; }
  const years = Math.round((days / 365.25) * 2) / 2;
  if (years === 1) return 'about a year';
  const whole = Math.floor(years);
  return `about ${years % 1 ? whole + '½' : whole} years`;
}

// A date written out in full for a sentence: "29 April 1985", "June
// 1983", "1983". (formatDate's short months suit tables and labels.)
function formatDateLong(str) {
  if (!str) return '';
  const precision = datePrecision(str);
  if (precision === 'year') return str;
  if (precision === 'month') {
    const [y, m] = str.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { year: 'numeric', month: 'long' });
  }
  return new Date(str).toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' });
}
// "on 29 April 1985", or "in June 1983" / "in 1983".
function onDateLong(str) {
  if (!str) return '';
  return `${datePrecision(str) === 'day' ? 'on' : 'in'} ${formatDateLong(str)}`;
}

// A family with nothing left on sale: a dusk banner near the top of its
// page. The line is drawn as a line: a dot for each release, running
// from the first product to a sun setting where the last one went. It
// echoes the black half of a last product's Discontinued box (the same
// sun and colours) without repeating it.
const FAMILY_END_SUN = '<svg class="family-end-sun" viewBox="0 0 120 72" width="120" height="72" focusable="false"><defs><linearGradient id="fam-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7c653"/><stop offset="0.55" stop-color="#ee8130"/><stop offset="1" stop-color="#de4f3a"/></linearGradient><clipPath id="fam-sun-cut"><rect width="120" height="46"/></clipPath></defs><circle cx="60" cy="46" r="36" fill="url(#fam-sun)" clip-path="url(#fam-sun-cut)"/><g fill="none" stroke-linecap="round" stroke-width="2.6"><path d="M32 54.3h56" stroke="#ee8130" opacity="0.9"/><path d="M43 61h34" stroke="#de4f3a" opacity="0.7"/><path d="M52 67.7h16" stroke="#de4f3a" opacity="0.45"/></g></svg>';
function familyEndBannerHtml(category, items) {
  const ending = familyEnding(items);
  if (!ending) return '';
  const cat = escapeHtml(category);
  const products = items.map((i) => i.product || i);
  // A vague date ("1983", "1983-06") counts from its start.
  const time = (d) => {
    const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(String(d || ''));
    return m ? Date.UTC(Number(m[1]), Number(m[2] || 1) - 1, Number(m[3] || 1)) : NaN;
  };
  const firstOf = (p) => [p.original_launch_date].concat(p.refresh_history || []).filter(Boolean).map(String).sort()[0] || null;
  const starts = products.map((p) => ({ product: p, date: firstOf(p) })).filter((x) => x.date && !isNaN(time(x.date)))
    .sort((a, b) => time(a.date) - time(b.date) || a.product.name.localeCompare(b.product.name));
  const first = starts[0] || null;
  const end = ending.date && !isNaN(time(ending.date)) ? ending.date : null;
  const dated = !!(first && end && time(first.date) <= time(end));
  const link = (p) => `<a href="/products/${p.slug}/">${escapeHtml(p.name)}</a>`;

  let dots = '';
  let ends = '';
  let sub = `${products.length === 1 ? 'One product' : `${products.length} products`}.`;
  if (dated) {
    const from = time(first.date);
    const length = time(end) - from;
    // One dot for each release date. Products released on the same day
    // share a dot, which then says how many ("Oct 1991 ×2"); dates too
    // close to tell apart share one too, and one that would sit under
    // the sun is left to the sun.
    let lastAt = -100;
    const shown = [];
    starts.forEach((x) => {
      const at = length > 0 ? Math.round(((time(x.date) - from) / length) * 1000) / 10 : 0;
      const prev = shown[shown.length - 1];
      if (prev && prev.date === x.date) { prev.names.push(x.product.name); prev.same += 1; return; }
      if (at - lastAt < 3.5 || at > 93) { if (prev && at <= 93) prev.names.push(x.product.name); return; }
      lastAt = at;
      shown.push({ at, date: x.date, names: [x.product.name], same: 1 });
    });
    // Each dot's date sits in a small box above it. Boxes that would
    // run into each other take turns on two rows (the upper row clears
    // the sun) and can sit to one side of their dot; one with no room
    // anywhere is left out, and its dot still shows. Worked out three
    // times, as a phone has room for far fewer: "w" classes for wide
    // screens, "d" for a tablet, "m" for a phone, where only the year is
    // shown. width: a box as a share of the line; late: where a box
    // would meet the sun, so it hangs back from its dot on the upper
    // row; endHalf: half the end date's box, which sits over the sun.
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dateBox = (d, same) => {
      const m = /^(\d{4})(?:-(\d{2}))?/.exec(d);
      return (m[2] ? `<span class="family-end-date-month">${MONTHS[Number(m[2]) - 1]} </span>${m[1]}` : m[1]) + (same > 1 ? `<span class="family-end-date-n">&times;${same}</span>` : '');
    };
    const place = (mode, baseWidth, late, endHalf) => {
      // Where a dot's box may go, best first: [row, side, span]. Side
      // '' is centred over the dot, 'f' starts at it, 'l' ends at it.
      const choices = (dot, i) => {
        const width = baseWidth * (dot.same > 1 ? 1.32 : 1);
        const centred = [dot.at - width / 2, dot.at + width / 2];
        const after = [dot.at - 1, dot.at + width];
        const before = [dot.at - width, dot.at + 1];
        if (i === 0) return [[0, 'f', after], [1, 'f', after]];
        if (dot.at > late) return [[1, 'l', before]];
        return [[0, '', centred], [0, 'f', after], [1, '', centred], [1, 'l', before], [0, 'l', before], [1, 'f', after]];
      };
      // A lower box keeps clear of the sun and of the stem of an upper
      // box before it; an upper box's stem drops clear of the lower
      // boxes, and the box itself of the end date's.
      const fits = (st, dot, [row, , span]) => span[0] >= st.last[row] + 1 &&
        (row === 0 ? span[0] >= st.stem + 1 && span[1] <= late + baseWidth / 2 + 0.01 : dot.at >= st.last[0] + 1 && span[1] <= 100 - endHalf - 1);
      const after = (st, dot, [row, , span]) => ({ last: row === 0 ? [span[1], st.last[1]] : [st.last[0], span[1]], stem: row === 1 ? dot.at : st.stem });
      const states = [{ last: [-100, -100], stem: -100 }];
      const picked = [];
      shown.forEach((dot, i) => {
        let pick = choices(dot, i).find((c) => fits(states[i], dot, c)) || null;
        // No room: see whether the dot before can take another place
        // that leaves some for this one.
        if (!pick && i > 0 && picked[i - 1]) {
          const prev = shown[i - 1];
          choices(prev, i - 1).some((alt) => {
            if (alt[0] === picked[i - 1][0] && alt[1] === picked[i - 1][1]) return false;
            if (!fits(states[i - 1], prev, alt)) return false;
            const moved = after(states[i - 1], prev, alt);
            const here = choices(dot, i).find((c) => fits(moved, dot, c));
            if (!here) return false;
            picked[i - 1] = alt;
            states[i] = moved;
            pick = here;
            return true;
          });
        }
        picked[i] = pick;
        states[i + 1] = pick ? after(states[i], dot, pick) : states[i];
      });
      shown.forEach((dot, i) => { const c = picked[i]; dot[mode] = c ? `${mode}${c[0]}${c[1] ? ` ${mode}${c[1]}` : ''}` : `${mode}x`; });
    };
    place('w', 9.5, 88, 5.5);
    place('d', 13.5, 86, 7);
    place('m', 20, 70, 13);
    const listed = (names) => names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join(' and ');
    dots = shown.map((dot) => `<span class="family-end-dot ${dot.w} ${dot.d} ${dot.m}" style="left:${dot.at}%" title="${escapeHtml(listed(dot.names))}, ${escapeHtml(formatDate(dot.date))}"><span class="family-end-date">${dateBox(dot.date, dot.same)}</span></span>`).join('')
      + `<span class="family-end-dot family-end-dot--end" style="left:100%"><span class="family-end-date">${dateBox(end, 1)}</span></span>`;
    const days = Math.round(length / 86400000);
    if (days > 0) sub = `${products.length === 1 ? 'One product, sold for' : `${products.length} products over`} ${spanText(days)}.`;
    const lastOnes = ending.names.map((n) => products.find((p) => p.name === n)).filter(Boolean);
    const lastLinks = lastOnes.length > 2 ? `${link(lastOnes[0])} and others` : lastOnes.map(link).join(' and ');
    ends = `<div class="family-end-ends">
    <p class="family-end-end"><span class="family-end-year">${first.date.slice(0, 4)}</span><span class="family-end-what">${products.length === 1 ? link(first.product) : `First: ${link(first.product)}`}</span></p>
    <p class="family-end-end family-end-end--last"><span class="family-end-year">${end.slice(0, 4)}</span><span class="family-end-what">${products.length === 1 ? 'Discontinued' : `Last: ${lastLinks}`}</span></p>
  </div>`;
  }
  const label = ending.ended ? 'End of the line' : 'No longer on sale';
  const title = ending.ended ? `The sun has set on the ${cat} line` : `No ${cat} is on sale now`;
  return `<section class="family-end${dated ? '' : ' family-end--undated'}" aria-label="${escapeHtml(label)}">
  <div class="family-end-words">
    <p class="family-end-label">${label}</p>
    <p class="family-end-title">${title}</p>
    <p class="family-end-sub">${sub}</p>
  </div>
  <div class="family-end-track" aria-hidden="true"><span class="family-end-rail">${dots}</span>${FAMILY_END_SUN}</div>
  ${ends}
</section>`;
}

function categoryStatsSentence(category, items) {
  // Measured across the whole family, since that is where the real
  // history lives: one product usually has a single release date, and a
  // single date has no gap to measure. Earlier this fell back to a
  // built-in default and presented it as fact, which could claim yearly
  // updates on a line that had waited years.
  const dates = Array.from(new Set(
    items.flatMap((i) => i.product.refresh_history || [])
  )).sort();
  const today = new Date().toISOString().slice(0, 10);
  const past = dates.filter((d) => d <= today);
  const toDays = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const avg = past.length >= 2 ? Math.round(toDays(past[0], past[past.length - 1]) / (past.length - 1)) : null;
  const cadence = roughCadence;
  const cat = escapeHtml(category);

  // The release date in the words people search for ("apple watch ultra
  // release date"), with what came out on it. Not named when it is only the
  // family's own name again.
  const outOn = (date) => {
    const names = items.filter((i) => (i.product.refresh_history || []).indexOf(date) !== -1).map((i) => i.product.name).sort((a, b) => a.localeCompare(b));
    if (!names.length || (names.length === 1 && names[0].toLowerCase() === category.toLowerCase())) return '';
    return escapeHtml(names.length > 2 ? `the ${names[0]} and others` : `the ${names.join(' and the ')}`);
  };
  const days = (n) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'day' : 'days'}`;
  const lastDate = past[past.length - 1];
  const cameOut = lastDate && outOn(lastDate) ? `, when ${outOn(lastDate)} came out` : '';

  // Nothing in the family on sale: no "next is due" talk. Marked as the
  // last of the line in the admin, it says the line has ended.
  const ending = familyEnding(items);
  if (ending) {
    const name = escapeHtml(ending.product.name);
    const parts = [];
    if (ending.ended) {
      parts.push(ending.date
        ? `Apple ended the ${cat} line ${onDateLong(ending.date)}, when it discontinued the ${name}, the last one.`
        : `Apple has ended the ${cat} line. The ${name} was the last one.`);
    } else if (ending.date) {
      const many = ending.names.length > 1;
      const who = ending.names.length > 2 ? `the ${ending.names[0]} and others` : `the ${ending.names.join(' and the ')}`;
      parts.push(`No ${cat} is on sale now. The last ${many ? 'ones' : 'one'}, ${escapeHtml(who)}, ${many ? 'were' : 'was'} discontinued ${onDateLong(ending.date)}.`);
    } else {
      parts.push(`No ${cat} is on sale now.`);
    }
    if (past.length) {
      const one = past.length === 1;
      // The sentence before has just named the last product.
      const named = outOn(lastDate) === `the ${name}` ? '' : cameOut;
      parts.push(`The ${one ? '' : 'last '}${cat} release date was ${formatDateLong(lastDate)}${named}.`);
      const end = ending.date && ending.date >= lastDate ? ending.date : lastDate;
      const ran = ending.ended ? 'The line ran' : 'The family ran';
      const from = one ? '' : ` from ${formatDateLong(past[0])}`;
      const span = past[0] < end ? `${ran} for ${spanText(toDays(past[0], end))}${from ? `,${from}` : ''}` : from ? `${ran}${from}` : '';
      if (span) {
        parts.push(avg != null
          ? `${span}, and across the ${past.length} release dates recorded here, Apple updated it ${cadence(avg)}.`
          : `${span}.`);
      }
    }
    return `<p class="page-stats">${parts.join(' ')}</p>`;
  }

  const coming = dates.find((d) => d > today);
  const parts = [];
  if (past.length) {
    const sinceLast = toDays(lastDate, today);
    parts.push(`The ${past.length > 1 ? 'latest ' : ''}${cat} release date was ${formatDateLong(lastDate)}${cameOut}. That was ${sinceLast ? `${days(sinceLast)} ago` : 'today'}.`);
    if (past.length === 1) {
      if (!coming) parts.push('It is the only one so far, so there is no usual gap to go by.');
    } else if (past.length === 2) {
      parts.push(`The one before was ${days(avg)} earlier${coming ? '.' : ', and with only two recorded here it is too early to tell when the next is due.'}`);
    } else {
      const due = coming ? '' : sinceLast > avg * 1.25 ? ', so it is now well past the usual gap' : sinceLast > avg ? ', so it is now a little beyond the usual gap' : ', so the next is not due yet';
      parts.push(`Across the ${past.length} release dates recorded here (several products often launch on the same day), Apple has updated ${cat} ${cadence(avg)}${due}.`);
    }
  }
  if (coming) parts.push(`The ${past.length ? 'next ' : ''}${cat} release date is ${formatDateLong(coming)}${outOn(coming) ? `, for ${outOn(coming)}` : ''}.`);
  if (!parts.length) return '';
  return `<p class="page-stats">${parts.join(' ')}</p>`;
}

function productStatusKey(product) {
  if (product.discontinued) return 'discontinued';
  return 'current';
}

// Out now and still sold: not discontinued, and its first release date
// has come. Keep in step with isOnSaleNowJS() in public/app.js.
function isOnSaleNow(product) {
  if (product.discontinued) return false;
  const launch = launchDate(product);
  return !launch || launch <= new Date().toISOString().slice(0, 10);
}

function formatPrice(price) {
  if (!price) return null;
  const trimmed = String(price).trim();
  return /^[£$€]/.test(trimmed) ? trimmed : `£${trimmed}`;
}

function categoryPill(category) {
  return `<a class="pill" href="/categories/${slugify(category)}/">${escapeHtml(category)}</a>`;
}

function badgeDaysInfo(product, statusInfo) {
  if (!statusInfo) return null;
  if (product.days_basis === 'launch') {
    const launch = launchDate(product);
    if (launch) {
      return { days: daysBetween(launch, new Date().toISOString().slice(0, 10)), suffix: 'since launch' };
    }
  }
  return { days: statusInfo.daysSince, suffix: 'since refresh' };
}

// One row of the homepage's "Waiting longest" top five.
function overdueRowHtml(product, statusInfo) {
  return `<li><a class="overdue-row overdue-row--${statusInfo.status}" href="/products/${product.slug}/">
    <span class="overdue-row-icon">${productIcon(product, 36)}</span>
    <span class="overdue-row-main"><span class="overdue-row-name">${escapeHtml(product.name)}</span></span>
    <span class="overdue-row-days"><strong>${statusInfo.daysSince}</strong> ${statusInfo.daysSince === 1 ? 'day' : 'days'}</span>
  </a></li>`;
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// The colour compares a product against its own usual cycle, not a
// fixed number of days, so 365 days can be amber for one product and
// red for another. The tooltip says which, rather than leaving people
// to guess.
function badgeExplanation(statusInfo) {
  if (!statusInfo) return '';
  if (!statusInfo.hasCycle) return 'Only one release recorded so far';
  const cycle = `${plural(statusInfo.avgCycleDays, 'day', 'days')}`;
  if (statusInfo.status === 'overdue') return `Overdue: this one is usually updated every ${cycle}`;
  if (statusInfo.status === 'aging') return `Getting on: this one is usually updated every ${cycle}`;
  return `Recently updated: this one is usually updated every ${cycle}`;
}

function badgeHtml(product, statusInfo) {
  if (!statusInfo) return '';
  const info = badgeDaysInfo(product, statusInfo);
  if (info.days < 0) {
    const due = (product.refresh_history || []).slice().sort().pop();
    return `<span class="badge badge--upcoming">Coming ${due ? formatDate(due) : 'soon'}</span>`;
  }
  return `<span class="badge badge--${statusInfo.status}" title="${escapeHtml(badgeExplanation(statusInfo))}">${plural(info.days, 'day', 'days')} ${info.suffix}</span>`;
}

function productBadge(product, statusInfo) {
  if (product.discontinued) {
    const date = product.discontinued_date ? ` ${formatDate(product.discontinued_date)}` : '';
    return `<span class="badge badge--discontinued">Discontinued${date}</span>`;
  }
  return badgeHtml(product, statusInfo);
}

const DEFAULT_SCRIPTS = [
  '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js" defer></script>',
  '<script src="/app.js" defer></script>',
];


// When this copy of the site was built, in every page's head: tells a
// fresh page from a cached one.
const BUILT_AT = new Date().toISOString();

// Where people can reach Apple Sunset: the contact page, the footer and
// the site's structured data.
const CONTACT_EMAIL = 'infoswiper@yahoo.com';

function contactPage({ siteUrl, supabaseUrl, supabaseAnonKey }) {
  // Handled by Netlify Forms: the form is detected in the built HTML at
  // deploy time, so there is no server code. The honeypot field catches
  // most bots without putting a puzzle in front of real people.
  const body = `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li class="crumb-sep" aria-hidden="true">&rsaquo;</li><li aria-current="page">Contact</li></ol></nav>

  <h1 class="tone-h">${twoTone('Get in touch')}</h1>
  <p class="page-intro">Spotted something wrong, know a date we have missed, or want to suggest a product? Send us a note and we will read every one.</p>
  <p class="contact-email-line">Prefer email? Write to <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>

  <form name="contact" method="POST" data-netlify="true" netlify-honeypot="bot-field" action="/contact/thanks/" class="contact-form">
    <input type="hidden" name="form-name" value="contact">
    <p class="contact-hp" aria-hidden="true"><label>Leave this empty <input name="bot-field" tabindex="-1" autocomplete="off"></label></p>

    <div class="contact-field">
      <label for="contact-name">Your name</label>
      <input id="contact-name" name="name" type="text" autocomplete="name" required>
    </div>

    <div class="contact-field">
      <label for="contact-email">Email address</label>
      <input id="contact-email" name="email" type="email" autocomplete="email" required>
      <p class="contact-help">Only used to reply to you. Never shared or added to a list.</p>
    </div>

    <div class="contact-field">
      <label for="contact-topic">What is this about?</label>
      <select id="contact-topic" name="topic">
        <option value="Correction">A correction to a page</option>
        <option value="Missing product">A product or date that is missing</option>
        <option value="General question">A general question</option>
        <option value="Feedback">Feedback about the site</option>
        <option value="Something else">Something else</option>
      </select>
    </div>

    <div class="contact-field" id="contact-about-page" hidden>
      <label for="contact-page">Page you are writing about</label>
      <input id="contact-page" name="page" type="text" readonly>
      <input type="hidden" id="contact-page-url" name="page_url">
      <p class="contact-help">Filled in automatically from the page you came from.</p>
    </div>

    <div class="contact-field">
      <label for="contact-message">Your message</label>
      <textarea id="contact-message" name="message" rows="7" required placeholder="The more detail the better. If it is a correction, a link to a source really helps."></textarea>
    </div>

    <button type="submit" class="intro-cta contact-submit">Send message</button>
  </form>`;

  return shell({
    title: 'Apple Sunset: Contact Us',
    description: 'Get in touch with Apple Sunset to report a correction, suggest a product or ask a question.',
    siteUrl,
    path: '/contact/',
    bodyHtml: `<div class="page-narrow">${body}</div>`,
    supabaseUrl,
    supabaseAnonKey,
  });
}

function contactThanksPage({ siteUrl, supabaseUrl, supabaseAnonKey }) {
  const body = `<h1 class="tone-h">${twoTone('Thanks, that has been sent')}</h1>
  <p class="page-intro">We read everything that comes in. If your note needs a reply, we will get back to you by email.</p>
  <p><a class="intro-cta" href="/a-z/">See all products</a></p>`;
  return shell({
    title: 'Apple Sunset: Thanks',
    description: 'Your message has been sent.',
    siteUrl,
    path: '/contact/thanks/',
    bodyHtml: `<div class="page-narrow">${body}</div>`,
    supabaseUrl,
    supabaseAnonKey,
    noindex: true,
  });
}

// The header search as a page of its own (/search/?q=mac): every
// result rather than the dropdown's few of each kind, and still there
// after Back from one of them. Filled in by public/app.js from the same
// data as the dropdown; kept out of search engines.
function searchPage({ pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  // The picture at the top: a magnifying glass among the product lines
  // it searches, drawn with the site's own line icons.
  const glass = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';
  const bubble = (key) => `<span class="search-hero-bubble">${lineIcon(key)}</span>`;
  const art = `<div class="search-hero-art" aria-hidden="true">${['iPod', 'iPad', 'iPhone'].map(bubble).join('')}<span class="search-hero-bubble search-hero-bubble--glass">${glass}</span>${['Mac', 'Apple Watch', 'AirPods'].map(bubble).join('')}</div>`;
  // The heading, the line under it and any longer text are editable in
  // the admin (Page text, "Search page"), like the other pages'.
  const body = `<section class="search-hero">
    ${art}
    <h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Search'))}</h1>
    ${pageStandardLine(pageContent, `<p class="page-intro">Find any Apple product, family, Apple Event or photo album on Apple Sunset.</p>`)}
    <form class="search-page-form" id="search-page-form" action="/search/" method="get" role="search">
      <input type="search" id="search-page-input" name="q" class="search-input" placeholder="Search products, events and photos" aria-label="Search the site" autocomplete="off">
      <button type="submit" class="intro-cta search-page-go">Search</button>
    </form>
  </section>
  ${pageIntroHtml(pageContent, siteUrl, 'intro')}
  <p class="page-intro" id="search-page-summary" role="status" aria-live="polite"></p>
  <div id="search-page-results"></div>
  <noscript><p class="page-intro">Search needs JavaScript. You can browse <a href="/a-z/">every category and product</a> instead.</p></noscript>
  ${pageIntroHtml(pageContent, siteUrl, 'footer')}`;
  return shell({
    title: 'Search \u00b7 Apple Sunset',
    description: 'Search Apple Sunset: products, families, Apple Events and photo albums.',
    siteUrl,
    path: '/search/',
    bodyHtml: `<div class="search-page">${body}</div>`,
    supabaseUrl,
    supabaseAnonKey,
    noindex: true,
  });
}

// How the gallery photos may be used. Every photo's structured data
// points here as its licence, which Google Images asks for.
function photoLicencePage({ siteUrl, supabaseUrl, supabaseAnonKey }) {
  const mailto = `mailto:infoswiper@yahoo.com?subject=${encodeURIComponent('Can I use a photo from Apple Sunset?')}`;
  const body = `<h1 class="tone-h">${twoTone('Photo licence')}</h1>
  <p class="page-intro">Every photo in the <a href="/gallery/">Apple Sunset gallery</a> was taken by Apple Sunset and is protected by copyright. All rights are reserved.</p>
  <h2 class="tone-h">${twoTone('Using a photo')}</h2>
  <p>You are welcome to link to any photo page. To use a photo anywhere else, such as on a website, in an article or on social media, please ask first. Most requests are happily agreed, usually with a credit to Apple Sunset and a link back.</p>
  <p><a class="intro-cta" href="${mailto}">Request to use a photo</a></p>
  <p>Please include a link to the photo and say where and how you would like to use it. You can also get in touch through the <a href="/contact/">contact page</a>.</p>`;
  return shell({
    title: 'Apple Sunset: Photo Licence',
    description: 'How the photos in the Apple Sunset gallery may be used, and how to ask permission.',
    siteUrl,
    path: '/photo-licence/',
    bodyHtml: `<div class="page-narrow">${body}</div>`,
    supabaseUrl,
    supabaseAnonKey,
  });
}

// The menu. Ten places to go is too many for one row, so the four ways
// into the products themselves share one button (with how many are in
// each, counted at this build), and the rest stand on their own. The
// link for the page being read is marked, and so is its section.
function siteNavHtml(path) {
  const here = String(path || '');
  const all = linkProducts || [];
  const onSale = all.filter(isOnSaleNow).length;
  const gone = all.filter((p) => p.discontinued).length;
  const soon = all.length - onSale - gone;
  const under = (href) => (href === '/' ? here === '/' : here.indexOf(href) === 0);
  const mark = (href) => (here === href ? ' aria-current="page"' : under(href) ? ' class="is-here"' : '');
  // Icons for the folded menu (phones and upright tablets), where every
  // entry is a tile; hidden on the wide menu.
  const linkIcons = {
    '/next-expected/': '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
    '/events/': '<path d="M3 10v4h3l7 4V6l-7 4H3z"/><path d="M17 9.500a4 4 0 0 1 0 5"/>',
    '/earnings/': '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    '/facts/': '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.600.500 1 1.200 1 2.100h5c0-.900.400-1.600 1-2.100A6 6 0 0 0 12 3z"/>',
    '/gallery/': '<rect x="3" y="5" width="18" height="14" rx="2.500"/><circle cx="8.500" cy="10" r="1.500"/><path d="M21 15.500l-5-5L6 19"/>',
  };
  const link = (href, label) => `<a href="${href}"${mark(href)}>${linkIcons[href] ? `<span class="nav-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">${linkIcons[href]}</svg></span>` : ''}${label}</a>`;
  const panelIcons = {
    sale: '<path d="M3 11.500V4.500A1.500 1.500 0 0 1 4.500 3h7a2 2 0 0 1 1.400.600l8 8a2 2 0 0 1 0 2.800l-6.500 6.500a2 2 0 0 1-2.800 0l-8-8A2 2 0 0 1 3 11.500z"/><circle cx="8" cy="8" r="1.300"/>',
    soon: '<rect x="3.500" y="5" width="17" height="15.500" rx="2.500"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
    gone: '<rect x="3" y="4" width="18" height="5" rx="1.500"/><path d="M5 9v9.500A1.500 1.500 0 0 0 6.500 20h11a1.500 1.500 0 0 0 1.500-1.500V9M10 13h4"/>',
    all: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.010M4 12h.010M4 18h.010"/>',
  };
  const inPanel = (href, kind, title, note) => `<a class="nav-panel-link nav-panel-link--${kind}" href="${href}"${here === href ? ' aria-current="page"' : ''}><span class="nav-panel-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">${panelIcons[kind]}</svg></span><span class="nav-panel-title">${title}</span><span class="nav-panel-note">${note}</span></a>`;
  const inProducts = ['/products/', '/coming-soon/', '/discontinued/', '/a-z/', '/categories/'].some(under);
  const count = (n, one, many, none) => (n ? `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}` : none);
  return `<nav class="site-nav" id="site-nav" aria-label="Main">
      <div class="site-nav-links">
        <a href="/" class="site-nav-home${here === '/' ? ' is-here' : ''}" title="Home"${here === '/' ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-6h4v6"/></svg><span class="site-nav-home-text">Home</span></a>
        <div class="nav-group${inProducts ? ' is-here' : ''}">
          <button type="button" class="nav-group-btn" aria-expanded="false" aria-controls="nav-products"><span>Products</span><svg class="nav-group-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
          <div class="nav-panel" id="nav-products">
            ${inPanel('/products/', 'sale', 'On sale now', count(onSale, 'product you can buy today', 'products you can buy today', 'What you can buy today'))}
            ${inPanel('/coming-soon/', 'soon', 'Coming soon', count(soon, 'announced and on its way', 'announced and on their way', 'Announced, not out yet'))}
            ${inPanel('/discontinued/', 'gone', 'Discontinued', count(gone, 'product Apple has retired', 'products Apple has retired', 'Everything Apple has retired'))}
            ${inPanel('/a-z/', 'all', 'A&ndash;Z All Products', count(all.length, 'product, by name', 'products, by name', 'Every product, by name'))}
          </div>
        </div>
        <span class="nav-label" aria-hidden="true">More</span>
        ${link('/next-expected/', 'Next expected')}
        ${link('/events/', 'Apple Events')}
        ${link('/earnings/', 'Earnings')}
        ${link('/facts/', 'Facts')}
        ${link('/gallery/', 'Gallery')}
      </div>
    </nav>`;
}

// The logo: a plain half sun on its horizon. The same shape is drawn on
// the cards (drawMark in facts-kit.js) and kept as public/logo.svg.
const LOGO_MARK = '<svg class="site-logo-mark" viewBox="0 0 46 23" aria-hidden="true" focusable="false"><defs><linearGradient id="site-sun" x2="0" y2="1"><stop stop-color="#ffd166"/><stop offset="1" stop-color="#f29a3b"/></linearGradient></defs><path d="M8 15.5a15 15 0 0 1 30 0z" fill="url(#site-sun)"/><path d="M2 21h42" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>';

// The picture X, WhatsApp and the like show for a page with none of its
// own (build.js draws it); the logo until it is set.
let defaultShareImage = '/logo.png';
function setDefaultShareImage(path) { if (path) defaultShareImage = path; }

function shell({ title, description, siteUrl, path, bodyHtml, supabaseUrl, supabaseAnonKey, noindex, scripts, ogImage, ogType, extraJsonLd }) {
  const bodyClass = path === '/admin/' ? ' class="is-admin"' : '';
  const scriptTags = (scripts || DEFAULT_SCRIPTS).join('\n');
  const fullUrl = `${siteUrl}${path}`;
  const imageUrl = ogImage || siteUrl + defaultShareImage;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
${noindex ? '<meta name="robots" content="noindex">' : '<meta name="robots" content="index, follow">'}
<link rel="canonical" href="${fullUrl}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${fullUrl}">
<meta property="og:type" content="${ogType || 'website'}">
<meta property="og:site_name" content="Apple Sunset">
<meta property="og:image" content="${imageUrl}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${imageUrl}">
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      name: 'Apple Sunset',
      url: siteUrl,
      description: "Tracks how long it's been since every Apple product was last refreshed or discontinued.",
    },
    {
      '@type': 'Organization',
      name: 'Apple Sunset',
      url: siteUrl,
      logo: `${siteUrl}/logo.png`,
      email: CONTACT_EMAIL,
    },
  ],
})}</script>
${extraJsonLd ? `<script type="application/ld+json">${JSON.stringify(extraJsonLd).replace(/</g, "\\u003c")}</script>` : ''}
<link rel="stylesheet" href="/styles.css">
<link rel="alternate" type="application/rss+xml" title="Apple Sunset — Recent Refreshes &amp; Discontinuations" href="/feed.xml">
<link rel="icon" type="image/png" href="/favicon.png?v=2">
<meta name="generated" content="${BUILT_AT}">
<noscript><style>.site-search{display:inline-flex!important;position:static!important;transform:none!important}.search-toggle,.site-search-close{display:none!important}.nav-group:focus-within .nav-panel{opacity:1;visibility:visible;transform:none}</style></noscript>
</head>
<body${bodyClass}>
<header class="site-header-bg">
  <div class="site-header">
    <a class="site-title" href="/">
      ${LOGO_MARK}<span class="site-logo-name">Apple Sunset</span>
    </a>
    <button type="button" class="search-toggle" id="search-toggle" aria-expanded="false" aria-controls="site-search" aria-label="Search the site" title="Search the site"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg></button>
    <button type="button" class="nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="site-nav" aria-label="Menu">
      <span class="nav-toggle-bars" aria-hidden="true"><span></span><span></span><span></span></span>
      <span class="nav-toggle-text">Menu</span>
    </button>
    ${siteNavHtml(path)}
    <form class="site-search" id="site-search" action="/search/" method="get" role="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
      <input type="search" name="q" placeholder="Search the site" aria-label="Search the site" autocomplete="off">
      <button type="button" class="site-search-close" aria-label="Close search">&times;</button>
    </form>
  </div>
</header>
<main>
${bodyHtml}
</main>
<footer class="site-footer-bg">
  <div class="site-footer">
    <nav class="footer-nav">
      <a href="/about/">About us</a>
      <a href="/events/">Apple Events</a>
      <a href="/contact/">Contact</a>
      <a href="/earnings/">Earnings</a>
      <a href="/facts/">Facts</a>
      <a href="/gallery/">Gallery</a>
      <a href="/feed.xml">RSS Feed</a>
      <a href="/search/">Search</a>
    </nav>
    <p>Apple Sunset is an independent tracker and is not affiliated with Apple Inc.</p>
    <p class="footer-email">Email <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></p>
  </div>
</footer>
<script>
  window.SUPABASE_URL = ${JSON.stringify(supabaseUrl || '')};
  window.SUPABASE_ANON_KEY = ${JSON.stringify(supabaseAnonKey || '')};
</script>
${scriptTags}
</body>
</html>`;
}

// One card component for every grid: current, coming soon, and
// discontinued products all render through this, with data attributes
// that the client-side sort and filter controls read from.
function cardHtml(product, statusInfo) {
  const status = productStatusKey(product);
  const launch = launchDate(product);
  const days = statusInfo && status === 'current' ? statusInfo.daysSince : '';
  const launchTs = launch ? new Date(launch).getTime() : '';
  const discTs = product.discontinued && product.discontinued_date ? new Date(product.discontinued_date).getTime() : '';
  const lifespanDays = launch && product.discontinued && product.discontinued_date ? daysBetween(launch, product.discontinued_date) : '';
  const decade = product.discontinued && product.discontinued_date ? `${Math.floor(new Date(product.discontinued_date).getFullYear() / 10) * 10}s` : '';
  // The day an on-sale product last came out, for /products/?released=
  // (the homepage's "+2" beside Apple's last release).
  const todayIso = new Date().toISOString().slice(0, 10);
  const lastRelease = product.discontinued ? '' : ((product.refresh_history || []).filter((d) => d <= todayIso && d !== product.discontinued_date).sort().pop() || '');
  return `<article class="card${status === 'discontinued' ? ' card--discontinued' : ''}" data-released="${escapeHtml(lastRelease)}" data-category="${escapeHtml(product.category)}" data-status="${status}" data-days="${days}" data-wait="${days !== '' ? statusInfo.ratio.toFixed(3) : ''}" data-launch="${launchTs}" data-discontinued="${discTs}" data-lifespan="${lifespanDays}" data-decade="${decade}">
  ${productRowInner(product, statusInfo)}
</article>`;
}

// A product as a row in the Currently on sale and Discontinued lists: icon,
// name, family and dates, how far through its usual wait it is, and the
// one number that matters on the right. Keep in step with
// productRowInnerJS() in public/app.js.
const ROW_STATUS_LABELS = { fresh: 'Recently updated', aging: 'Getting on', overdue: 'Overdue' };
function productRowInner(product, statusInfo) {
  const launch = launchDate(product);
  const releases = (product.refresh_history || []).slice().sort();
  const lastDone = releases.filter((d) => d <= new Date().toISOString().slice(0, 10)).pop();
  const meta = [escapeHtml(product.category || '')];
  let figure = '';
  let status = '';
  let bar = '';
  if (product.discontinued) {
    if (launch && product.discontinued_date) meta.push(`Lived ${lifespanText(launch, product.discontinued_date)}`);
    if (launch) meta.push(`Released ${formatDate(launch)}`);
    const year = product.discontinued_date ? String(product.discontinued_date).slice(0, 4) : '';
    // The year, big, on the Discontinued page; in lists that mix in
    // current products (More in, Currently on sale), the plain date instead,
    // so it never reads like a current product's day count (styles.css).
    figure = year
      ? `<span class="prow-num">${year}</span> <span class="prow-unit">discontinued${datePrecision(product.discontinued_date) === 'year' ? '' : ` ${escapeHtml(formatDate(product.discontinued_date).replace(/ \d{4}$/, ''))}`}</span><span class="prow-ended">${escapeHtml(formatDate(product.discontinued_date))}</span>`
      : '<span class="prow-unit">Discontinued</span>';
    status = '<span class="prow-status prow-status--discontinued">Discontinued</span>';
  } else if (statusInfo) {
    const info = badgeDaysInfo(product, statusInfo);
    if (info.days < 0) {
      const due = releases[releases.length - 1];
      meta.push(lastDone ? `Last released ${formatDate(lastDone)}` : 'New product');
      figure = `<span class="prow-unit">Coming</span> <span class="prow-num prow-num--date">${due ? escapeHtml(formatDate(due)) : 'soon'}</span>`;
      status = '<span class="prow-status prow-status--upcoming">Coming soon</span>';
    } else {
      meta.push(statusInfo.hasCycle ? `Last released ${formatDate(lastDone || launch)}` : `Only release ${formatDate(lastDone || launch)}`);
      figure = `<span class="prow-num">${info.days.toLocaleString('en-GB')}</span> <span class="prow-unit">${info.days === 1 ? 'day' : 'days'} ${info.suffix}</span>`;
      if (statusInfo.hasCycle) {
        status = `<span class="prow-status prow-status--${statusInfo.status}">${ROW_STATUS_LABELS[statusInfo.status] || ''}</span>`;
        bar = `<span class="prow-bar prow-bar--${statusInfo.status}" title="${escapeHtml(badgeExplanation(statusInfo))}"><span style="width:${Math.min(100, Math.round(statusInfo.ratio * 100))}%"></span></span>`;
      }
    }
  } else {
    meta.push('No release date yet');
  }
  return `<a class="card-link prow" href="/products/${product.slug}/">
    <span class="prow-icon">${productIcon(product, 32)}</span>
    <span class="prow-main">
      <span class="card-name">${escapeHtml(product.name)}</span>
      <span class="prow-meta">${meta.filter(Boolean).join(' &middot; ')}</span>
      ${bar}
    </span>
    ${status}
    <span class="prow-figure">${figure}</span>
  </a>`;
}

function filterBar(key, values, labels, counts, totalCount, showAll = true, allLabel = 'All') {
  return `<div class="filter-bar" data-filter-key="${key}">
  ${showAll ? `<button class="filter-btn active" data-filter-value="all">${allLabel}${totalCount != null ? ` <span class="filter-btn-count">(${totalCount})</span>` : ''}</button>` : ''}
  ${values.map((v, i) => `<button class="filter-btn" data-filter-value="${escapeHtml(v)}">${escapeHtml(labels ? labels[i] : v)}${counts ? ` <span class="filter-btn-count">(${counts[i]})</span>` : ''}</button>`).join('\n')}
</div>`;
}

function sortSelect(options) {
  return `<div class="sort-select-wrap">
    <select id="sort-select" class="sort-select" aria-label="Sort products">
      <option value="" selected disabled>Sort by...</option>
      ${options.map(([value, label]) => `<option value="${value}">${label}</option>`).join('\n')}
    </select>
    <button type="button" id="sort-reset-btn" class="sort-reset-btn" aria-label="Reset sort order" title="Reset to default order" style="display:none;">&times;</button>
  </div>`;
}

const PRODUCT_SORT_OPTIONS = [
  ['wait-desc', 'Most overdue first'],
  ['days-desc', 'Days since refresh: high to low'],
  ['days-asc', 'Days since refresh: low to high'],
  ['launch-desc', 'Launched: newest first'],
  ['launch-asc', 'Launched: oldest first'],
  ['name-asc', 'Name: A to Z'],
  ['name-desc', 'Name: Z to A'],
];

const DISCONTINUED_SORT_OPTIONS = [
  ['discontinued-desc', 'Discontinued: newest first'],
  ['discontinued-asc', 'Discontinued: oldest first'],
  ['lifespan-desc', 'Longest lived first'],
  ['lifespan-asc', 'Shortest lived first'],
  ['launch-asc', 'Launched: oldest first'],
  ['name-asc', 'Name: A to Z'],
  ['name-desc', 'Name: Z to A'],
];

const STATUS_VALUES = ['current', 'discontinued'];
const STATUS_LABELS = ['Current', 'Discontinued'];

const GALLERY_SORT_OPTIONS = [
  ['created-desc', 'Recently added'],
  ['date-desc', 'Newest first'],
  ['date-asc', 'Oldest first'],
  ['name-asc', 'Name: A to Z'],
  ['name-desc', 'Name: Z to A'],
];

function dateToTimestamp(str) {
  if (!str) return '';
  const ms = new Date(str).getTime();
  return Number.isNaN(ms) ? '' : ms;
}

function galleryPhotoImages(photo) {
  if (photo.image_urls && photo.image_urls.length) return photo.image_urls;
  return photo.image_url ? [photo.image_url] : [];
}

function galleryTagLink(value, extraClass) {
  return `<a class="pill${extraClass ? ` ${extraClass}` : ''}" href="/gallery/?search=${encodeURIComponent(value)}">${escapeHtml(value)}</a>`;
}

function galleryTagsHtml(photo, singleRow) {
  const sortedTags = (photo.tags || []).slice().sort((a, b) => a.localeCompare(b));
  const placePills = [
    photo.location ? galleryTagLink(photo.location, 'pill--location') : '',
    photo.country ? galleryTagLink(photo.country, 'pill--location') : '',
  ].filter(Boolean).join('');
  const tagPills = sortedTags.map((t) => galleryTagLink(t)).join('');
  if (singleRow) {
    const all = placePills + tagPills;
    return all ? `<div class="gallery-tags"><div class="gallery-tags-row">${all}</div></div>` : '';
  }
  // Album tiles: subject tags first, places underneath.
  const rows = [
    tagPills ? `<div class="gallery-tags-row">${tagPills}</div>` : '',
    placePills ? `<div class="gallery-tags-row">${placePills}</div>` : '',
  ].filter(Boolean).join('\n');
  return rows ? `<div class="gallery-tags">${rows}</div>` : '';
}

// The first album tiles are on screen straight away: load them now
// rather than lazily, the very first one ahead of everything else.
function tileLoading(index, first) {
  if (index === 0 && first) return ' fetchpriority="high"';
  return index < 3 ? '' : ' loading="lazy"';
}

function galleryPhotoCardHtml(photo, index, isPinned) {
  const i = typeof index === 'number' ? index : 99;
  const displayName = photo.caption || (photo.tags && photo.tags[0]) || 'Untitled photo';
  const searchText = [photo.caption, photo.story, photo.location, photo.country, ...(photo.tags || [])].filter(Boolean).join(' ');
  const images = galleryPhotoImages(photo);
  const tagsHtml = galleryTagsHtml(photo);
  const footer = tagsHtml ? `<div class="gallery-card-footer">${tagsHtml}</div>` : '';
  return `<article class="card${isPinned === true ? ' card--pinned' : ''}" data-date="${dateToTimestamp(photo.date_taken)}" data-created="${dateToTimestamp(photo.created_at)}" data-search="${escapeHtml(searchText.toLowerCase())}">
  <a class="card-link" href="/gallery/${galleryPhotoSlug(photo)}/">
    <div class="card-image">
      ${images.length > 1
        ? `<span class="gallery-strip-mosaic${images.length === 2 ? ' gallery-strip-mosaic--two' : ''}">
            <span class="gallery-strip-main">${photoImgHtml(images[0], ` alt="${escapeHtml(displayName)}"${tileLoading(i, true)}`)}</span>
            <span class="gallery-strip-side${images.length === 2 ? ' gallery-strip-side--one' : ''}">
              ${images.slice(1, 3).map((url) => `<span class="gallery-strip-thumb">${photoImgHtml(url, ` alt=""${tileLoading(i)}`)}</span>`).join('')}
              ${images.length > 3 ? `<span class="gallery-strip-more">+${images.length - 3}</span>` : ''}
            </span>
          </span>`
        : images[0] ? photoImgHtml(images[0], ` alt="${escapeHtml(displayName)}"${tileLoading(i, true)}`) : ''}
      ${images.length > 1 ? `<span class="gallery-strip-count">${images.length} photos</span>` : ''}
    </div>
    <p class="card-name album-title">${keepAppleNames(escapeHtml(displayName))}</p>
    ${photo.date_taken ? `<p class="card-meta">${formatDate(photo.date_taken)}</p>` : ''}
    ${photo.story ? `<p class="card-story">${escapeHtml(storyPreview(photo.story))}</p>` : ''}
  </a>
  ${footer}
</article>`;
}

// Netlify's Image CDN answered every request with 400 (October 2026), so
// each image cost a failed request before the original loaded. Off until
// that's fixed; gallery photos use their own smaller copies instead
// (photoImgHtml). Same switch in app.js and public/facts-kit.js.
const IMAGE_CDN = false;

// Gallery photos the build copied onto this site (src/photo-mirror.js).
let servedPhotos = new Set();
function setServedPhotos(set) {
  servedPhotos = set || new Set();
}

// A gallery photo at a given width: this site's copy when the build made
// one, else the smaller copy in Supabase (see sizedPhotoUrl in
// public/facts-kit.js). Keep in step with photoSrcJS() in app.js.
function photoSrc(url, width) {
  return servedPhotos.has(url) ? FactsKit.localPhotoPath(url, width) : FactsKit.sizedPhotoUrl(url, width);
}

// A gallery photo's <img>: its 800px copy, or the photo itself if that
// copy is missing. Keep in step with photoImgHtmlJS() in app.js.
function photoImgHtml(url, attrs) {
  const small = photoSrc(url, 800);
  if (small === url) return `<img src="${escapeHtml(url)}"${attrs || ''}>`;
  return `<img src="${escapeHtml(small)}" data-full="${escapeHtml(url)}" onerror="this.onerror=null;this.src=this.dataset.full"${attrs || ''}>`;
}

// Netlify Image CDN version of a remote photo at a given width. Only
// Supabase storage is allowed as a source (see netlify.toml); anything
// else is used as-is.
function cdnImage(url, width) {
  if (!IMAGE_CDN || !/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\//.test(url)) return url;
  return `/.netlify/images?url=${encodeURIComponent(url)}&w=${width}&q=80`;
}

// An <img> served by Netlify's Image CDN at the size it is shown, so
// Supabase sends each photo once instead of on every visit. If the CDN
// can't serve it, the original loads instead. square crops it to fit a
// square tile. Keep in step with cdnImgHtmlJS() in app.js.
function cdnImgHtml(url, width, attrs, square) {
  const cdn = cdnImage(url, width);
  if (cdn === url) return `<img src="${escapeHtml(url)}"${attrs || ''}>`;
  const src = square ? `${cdn}&h=${width}&fit=cover` : cdn;
  return `<img src="${escapeHtml(src)}" data-full="${escapeHtml(url)}" onerror="this.onerror=null;this.src=this.dataset.full"${attrs || ''}>`;
}

// Icons are drawn at 22 to 40px; one size of file covers them all on
// any screen, and keeps the number of copies the CDN fetches down.
function iconPixels(size) {
  return size <= 40 ? 120 : 240;
}

// A carousel photo: its 800px or 1600px copy via srcset, whichever suits
// the screen, with the photo itself in data-full for the full-screen
// viewer and as the fallback if a copy is missing. Keep in step with
// galleryCarouselImgHtmlJS() in app.js.
function galleryCarouselImgHtml(url, alt, index) {
  const small = photoSrc(url, 800);
  const load = index === 0 ? ' fetchpriority="high"' : ' loading="lazy"';
  if (small === url) return `<img src="${escapeHtml(url)}" data-full="${escapeHtml(url)}" alt="${escapeHtml(alt)}"${load} decoding="async">`;
  const medium = photoSrc(url, 1600);
  return `<img src="${escapeHtml(medium)}" srcset="${escapeHtml(small)} 800w, ${escapeHtml(medium)} 1600w" sizes="(max-width: 700px) 100vw, 640px" data-full="${escapeHtml(url)}" alt="${escapeHtml(alt)}"${load} decoding="async" onerror="this.onerror=null;this.removeAttribute('srcset');this.src=this.dataset.full">`;
}

// Where a photo was taken, e.g. "London, UK" (either part may be missing).
function galleryPlace(photo) {
  return [photo.location, photo.country].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
}

// Per-photo description for search engines and screen readers, e.g.
// "iPod Hi-Fi — photo 2 of 5, London, UK". Must stay in step with
// galleryImageAltJS() in public/app.js.
function galleryImageAlt(displayName, photo, index, total) {
  const place = galleryPlace(photo);
  return `${displayName}${total > 1 ? ` — photo ${index + 1} of ${total}` : ''}${place ? `, ${place}` : ''}`;
}

// The start of an album's story for its gallery tile: whole sentences
// only, as many as fit in about 160 characters and always the first, so
// a tile never stops mid-sentence. A full stop after an abbreviation
// ("Apple St. David's", "7 a.m.") or an initial isn't a sentence end.
// Keep in step with storyPreviewJS() in app.js.
const STORY_MAX = 160;
function storyPreview(story) {
  const text = String(story || '').replace(/\s+/g, ' ').trim();
  if (text.length <= STORY_MAX) return text;
  const ends = /[.!?]+["'\u2019\u201d)]*(?= |$)/g;
  let shown = '';
  let start = 0;
  let m;
  while ((m = ends.exec(text))) {
    const end = m.index + m[0].length;
    const lastWord = text.slice(start, m.index).split(' ').pop();
    const atEnd = end >= text.length;
    if (!atEnd && (/^(?:St|Mr|Mrs|Ms|Dr|Jr|Sr|No|vs|approx|Mt|Rd|[A-Z]|[a-z]\.[a-z]|e\.g|i\.e)$/i.test(lastWord) || !/^ ["'\u2018\u201c(]?(?:[A-Z0-9]|i[A-Z])/.test(text.slice(end)))) continue;
    const sentence = text.slice(start, end);
    if (shown && (shown + sentence).length > STORY_MAX) break;
    shown += sentence;
    start = end;
  }
  return shown ? shown.trim() : text;
}

// A search-result summary built from the album's own details, led by its
// story (its first sentence or two) when it has one.
function galleryPhotoDescription(displayName, photo, count) {
  const place = galleryPlace(photo);
  if (photo.story) {
    const story = storyPreview(photo.story).replace(/([^.!?"'\u2019\u201d)])$/, '$1.');
    return `${story} ${count > 1 ? `${count} photos` : 'A photo'}${place ? ` taken in ${place}` : ''}${photo.date_taken ? `, ${formatDate(photo.date_taken)}` : ''}, from the Apple Sunset gallery.`;
  }
  const tags = (photo.tags || []).filter((t) => t !== displayName).slice(0, 5);
  let text = `${count > 1 ? `${count} photos` : 'A photo'} of ${displayName}`;
  if (place) text += ` taken in ${place}`;
  if (photo.date_taken) text += `${place ? ',' : ''} ${formatDate(photo.date_taken)}`;
  text += ' — from the Apple Sunset gallery.';
  if (tags.length) text += ` Tags: ${tags.join(', ')}.`;
  return text;
}

// An album's title for Google: what it shows, the word "photos" people
// search with, and when. The caption without its country or date, which
// the title gives in its own way. Must match albumTitleJS() in app.js.
const LOCAL_NAMES = { Brussels: 'Bruxelles' };
function albumTitle(photo, many) {
  const date = String(photo.date_taken || '');
  const [year, month] = date.split('-');
  let name = String(photo.caption || (photo.tags && photo.tags[0]) || 'Untitled').trim();
  name = name.replace(/ [-\u2013] \d{1,2} [A-Z][a-z]+ \d{4}$/, '').replace(/^Apple Store, /, 'Apple Store ');
  [year, photo.country, 'UK'].forEach((end) => { if (end && name.endsWith(', ' + end)) name = name.slice(0, -end.length - 2); });
  const local = LOCAL_NAMES[photo.location];
  if (local && name.includes(photo.location) && !name.includes(local)) name = name.replace(photo.location, `${photo.location} (${local})`);
  const words = `${name} ${many ? 'Photos' : 'Photo'}`;
  const when = month ? factsMonthName(date) : year;
  const full = when ? `${words}, ${when}` : words;
  return full.length <= 65 ? full : words;
}

// Other albums taken in the same town, newest first. Must match
// albumsNearJS() in app.js.
function albumsNear(photo, photos) {
  if (!photo.location) return [];
  return (photos || []).filter((g) => g.id !== photo.id && g.location === photo.location && g.country === photo.country)
    .sort((a, b) => String(b.date_taken || '').localeCompare(String(a.date_taken || ''))).slice(0, 3);
}

// On an album about one product: the way to that product's page, its icon
// on the sun of the site's own logo. app.js keeps this as built when it redraws
// the page, so it has no copy there.
function albumProductHtml(product) {
  if (!product) return '';
  const today = new Date().toISOString().slice(0, 10);
  const released = launchDate(product);
  const gone = product.discontinued && product.discontinued_date;
  const meta = [
    released ? `${released > today ? 'Coming' : 'Released'} ${formatDate(released)}` : '',
    gone ? `Discontinued ${formatDate(product.discontinued_date)}` : '',
  ].filter(Boolean).map((part) => `<span>${part}</span>`).join('<b class="album-product-dot"> &middot; </b>');
  return `<a class="album-product" href="/products/${product.slug}/">` +
    `<span class="album-product-sky" aria-hidden="true">${LOGO_MARK.replace('site-logo-mark', 'album-product-mark').replace(/site-sun/g, 'album-sun')}<span class="album-product-icon">${productIcon(product, 40)}</span></span>` +
    '<span class="album-product-text">' +
      `<span class="album-product-name">${escapeHtml(product.name)}</span>` +
      (meta ? `<span class="album-product-meta">${meta}</span>` : '') +
      '<span class="album-product-go">See its full history &rarr;</span>' +
    '</span></a>';
}

function galleryPhotoPage({ photo, prevPhoto, nextPhoto, photos, products, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const displayName = photo.caption || (photo.tags && photo.tags[0]) || 'Untitled photo';
  const images = galleryPhotoImages(photo);
  const imagesHtml = images.map((url, i) => galleryCarouselImgHtml(url, galleryImageAlt(displayName, photo, i, images.length), i)).join('\n');
  const place = galleryPlace(photo);
  const description = galleryPhotoDescription(displayName, photo, images.length);
  const pageUrl = `${siteUrl}/gallery/${galleryPhotoSlug(photo)}/`;
  const near = albumsNear(photo, photos);
  const product = SeoKit.productFor(photo, products);
  const mailtoHref = `mailto:infoswiper@yahoo.com?subject=${encodeURIComponent(`Can I use this photo? — ${displayName}`)}&body=${encodeURIComponent(`Hi, I'd like to ask about using this photo:\n${pageUrl}`)}`;
  const body = `
<article class="gallery-photo-page">
  <div class="gallery-photo-header">
    <div class="page-header-row">
      <h1 class="tone-plain tone-caps">${keepAppleNames(escapeHtml(displayName))}</h1>
      <a class="admin-edit-link" data-admin-href="/admin/?editPhoto=${photo.id}" data-admin-label="Edit" style="display:none;"></a>
    </div>
    ${photo.date_taken ? `<p class="gallery-photo-date">${formatDate(photo.date_taken)}</p>` : ''}
    ${photo.story ? `<p class="gallery-photo-story">${escapeHtml(photo.story)}</p>` : ''}
    ${galleryTagsHtml(photo, true)}
  </div>
  <div class="gallery-photo-images">${imagesHtml}</div>
  ${albumProductHtml(product)}
  ${near.length ? `<section class="albums-near"><h2 class="tone-h">${twoTone(`More photos from ${escapeHtml(photo.location)}`)}</h2><div class="gallery-strip">${near.map(galleryStripItemHtml).join('\n')}</div></section>` : ''}
  <div class="gallery-photo-copyright">
    <p>These photos are my own property. <a href="/photo-licence/">Photo licence</a></p>
    <a class="intro-cta" href="${mailtoHref}">Request to use photo</a>
  </div>
  <div class="gallery-photo-nav">
    ${prevPhoto ? `<a href="/gallery/${galleryPhotoSlug(prevPhoto)}/" class="gallery-nav-link">&larr; Previous</a>` : '<span></span>'}
    <a href="/gallery/" class="gallery-nav-link">Full Gallery</a>
    ${nextPhoto ? `<a href="/gallery/${galleryPhotoSlug(nextPhoto)}/" class="gallery-nav-link">Next &rarr;</a>` : '<span></span>'}
  </div>
</article>`;
  return shell({
    title: albumTitle(photo, images.length > 1 || near.length > 0),
    description,
    siteUrl,
    path: `/gallery/${galleryPhotoSlug(photo)}/`,
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    // Shared links show this site's 1600px copy: quicker, and well under
    // the size limits social sites set, which a camera original can pass.
    ogImage: images[0] && servedPhotos.has(images[0]) ? siteUrl + FactsKit.localPhotoPath(images[0], 1600) : images[0],
    ogType: 'article',
    extraJsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'ImageGallery',
          name: displayName,
          description,
          url: pageUrl,
          keywords: (photo.tags || []).join(', ') || undefined,
          about: product ? { '@type': 'Thing', name: product.name, url: `${siteUrl}/products/${product.slug}/` } : undefined,
          image: images.map((url, i) => ({
            '@type': 'ImageObject',
            contentUrl: url,
            name: galleryImageAlt(displayName, photo, i, images.length),
            dateCreated: photo.date_taken || undefined,
            contentLocation: place ? { '@type': 'Place', name: place } : undefined,
            creator: { '@type': 'Organization', name: 'Apple Sunset' },
            creditText: 'Apple Sunset',
            copyrightNotice: 'Apple Sunset',
            license: `${siteUrl}/photo-licence/`,
            acquireLicensePage: `${siteUrl}/photo-licence/`,
          })),
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Gallery', item: `${siteUrl}/gallery/` },
            { '@type': 'ListItem', position: 2, name: displayName, item: pageUrl },
          ],
        },
      ],
    },
    scripts: DEFAULT_SCRIPTS.concat(`<script src="${assetUrl('gallery-viewer.js')}" defer></script>`),
  });
}

// The album pinned in admin (Gallery: "Pin to top"): a wide banner across
// the top of the Gallery page, its words on dark blue beside its first
// photos. If more than one is somehow pinned, the newest. Keep in step
// with galleryPinHtmlJS() in app.js.
function galleryPinned(photos) {
  return (photos || []).find((p) => p && p.pinned === true) || null;
}
// onProduct: the same banner on the page of the product it shows, where it
// is further down, so its photos wait until they are near.
function galleryPinHtml(photo, onProduct) {
  if (!photo) return '';
  const displayName = photo.caption || (photo.tags && photo.tags[0]) || 'Untitled photo';
  const images = galleryPhotoImages(photo);
  const place = [photo.location, photo.country].filter(Boolean).join(', ');
  const meta = [photo.date_taken ? formatDate(photo.date_taken) : '', escapeHtml(place), images.length > 1 ? `${images.length} photos` : ''].filter(Boolean).map((part) => `<span>${part}</span>`).join(' &middot; ');
  return `<a class="gallery-pin" href="/gallery/${galleryPhotoSlug(photo)}/" data-pin="${escapeHtml(String(photo.id))}">` +
    '<span class="gallery-pin-text">' +
      `<span class="gallery-pin-title" role="heading" aria-level="2">${keepAppleNames(escapeHtml(displayName))}</span>` +
      (meta ? `<span class="gallery-pin-meta">${meta}</span>` : '') +
      (photo.story ? `<span class="gallery-pin-story">${escapeHtml(storyPreview(photo.story))}</span>` : '') +
      `<span class="gallery-pin-go">View ${images.length > 1 ? 'photos' : 'photo'} &rarr;</span>` +
    '</span>' +
    `<span class="gallery-pin-photos gallery-pin-photos--${Math.min(images.length, 4)}">` +
      images.slice(0, 4).map((url, n) => `<span class="gallery-pin-photo">${photoImgHtml(url, ` alt="${n === 0 ? escapeHtml(displayName) : ''}"${onProduct ? ' loading="lazy"' : n === 0 ? ' fetchpriority="high"' : ''}`)}</span>`).join('') +
    '</span>' +
  '</a>';
}

function galleryPage({ photos, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const pinned = galleryPinned(photos);
  const body = photos.length
    ? `
<div class="page-header-row">
  <h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Gallery'))}</h1>
  <a class="admin-edit-link" data-admin-href="/admin/" data-admin-label="Admin" style="display:none;"></a>
</div>
${pageStandardLine(pageContent, `<p class="page-intro">Photos taken along the way, in Apple Stores and elsewhere.</p>`)}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
<div class="controls-row">
  <input type="search" id="search-input" class="search-input" placeholder="Search photos…" aria-label="Search photos">
  ${sortSelect(GALLERY_SORT_OPTIONS)}
</div>
<p id="no-results" class="page-intro" style="display:none;">No photos match your search.</p>
<div class="gallery-pin-slot" id="gallery-pin-slot">${galleryPinHtml(pinned)}</div>
<div class="card-grid" id="grid" data-mode="gallery">
  ${photos.map((photo, i) => galleryPhotoCardHtml(photo, i, !!pinned && photo.id === pinned.id)).join('\n')}
</div>`
    : `
<div class="page-header-row">
  <h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Gallery'))}</h1>
  <a class="admin-edit-link" data-admin-href="/admin/" data-admin-label="Admin" style="display:none;"></a>
</div>
<p class="page-intro">No photos yet.</p>`;
  return shell({
    title: 'Apple Sunset: Apple Product Photo Gallery',
    description: 'Photos taken along the way, in Apple Stores and elsewhere.',
    siteUrl,
    path: '/gallery/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

function emptyState(what) {
  return `<p class="page-intro">No ${what} yet.</p>`;
}

function upcomingExtras(product) {
  // Announcement and pre-order dates live alongside each release in
  // generation_details, so pull them off the newest release.
  const newest = (product.refresh_history || []).slice().sort().pop();
  if (!newest) return {};
  const info = generationDetails(product)[newest] || {};
  return { release: newest, announced: info.announced || null, preorder: info.preorder || null };
}

function daysUntil(dateStr) {
  const target = new Date(dateStr + 'T00:00:00Z');
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((target.getTime() - todayUtc) / 86400000);
}

// role: why it's on the homepage ({ kind, label }, FactsKit.pickHeroTiles),
// shown as the tile's coloured header.
function featuredCardHtml(product, statusInfo, productsBySlug, role, turn) {
  const daysInfo = statusInfo ? badgeDaysInfo(product, statusInfo) : null;
  const countHtml = daysInfo
    ? (daysInfo.days < 0
        ? (function () {
            const due = (product.refresh_history || []).slice().sort().pop();
            // The clock is filled in and kept ticking by app.js. The
            // server-rendered day count is the fallback if scripts are off.
            const away = due ? daysUntil(due) : null;
            const fallback = away !== null && away > 0
              ? `<span class="countdown-unit countdown-unit--wide"><span class="countdown-value">${away}</span> <span class="countdown-unit-label">${away === 1 ? 'day' : 'days'}</span></span>`
              : '<span class="countdown-unit countdown-unit--wide"><span class="countdown-value">Today</span></span>';
            return `<div class="card-featured-count card-featured-count--upcoming" data-product-countdown="${due}"${product.release_time ? ` data-product-countdown-time="${escapeHtml(product.release_time)}"` : ''}><span class="card-featured-count-due">Coming ${formatDate(due)}${product.release_time ? ` &middot; ${timeWithUk(due, product.release_time)}` : ''}</span><span class="product-countdown-clock" data-product-countdown-clock>${fallback}</span></div>`;
          })()
        : `<div class="card-featured-count card-featured-count--${statusInfo.status}"><span class="card-featured-count-number">${Number(daysInfo.days).toLocaleString('en-GB')}</span> <span class="card-featured-count-suffix">days ${daysInfo.suffix}</span></div>`)
    : product.discontinued && launchDate(product) && product.discontinued_date
    // A discontinued product (featured as a look back): how many days it
    // was on sale, as big as the other tiles' day counts. Must match
    // featuredCardHtmlJS() in public/app.js.
    ? `<span class="card-featured-gone"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor" opacity="0.16"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span>Discontinued ${formatDate(product.discontinued_date)}</span></span><div class="card-featured-count card-featured-count--discontinued"><span class="card-featured-count-number${daysBetween(launchDate(product), product.discontinued_date) >= 10000 ? ' card-featured-count-number--long' : ''}">${Math.max(1, daysBetween(launchDate(product), product.discontinued_date)).toLocaleString('en-GB')}</span> <span class="card-featured-count-suffix">${daysBetween(launchDate(product), product.discontinued_date) === 1 ? 'day' : 'days'} on sale</span></div>`
    : productBadge(product, statusInfo);
  const launch = launchDate(product);
  const predecessor = product.previous_model && productsBySlug ? productsBySlug[product.previous_model] : null;
  // Once the predicted date has gone by, saying "expected" is wrong: it
  // was expected, and the product is overdue.
  const expectedDate = statusInfo && statusInfo.canForecast && !product.discontinued
    ? new Date(new Date(statusInfo.lastRefresh).getTime() + statusInfo.avgCycleDays * 86400000)
    : null;
  const expectedPassed = expectedDate ? expectedDate.getTime() < Date.now() : false;
  const nextExpected = expectedDate ? expectedDate.toLocaleDateString('en-GB', { year: 'numeric', month: 'short' }) : null;
  const extras = upcomingExtras(product);
  // Still to come: the countdown says when, so the line's first launch
  // and a "next refresh" worked out from a future date only confuse.
  const isUpcoming = !!(daysInfo && daysInfo.days < 0);
  // How far through its usual refresh cycle the product is, as a bar.
  // Keep in step with featuredCycleHtmlJS() in public/app.js.
  // One release: no cycle to show, so say that instead of drawing a bar.
  const firstRelease = (product.refresh_history || []).slice().sort()[0];
  const singleHtml = `<div class="card-featured-cycle card-featured-cycle--single">
      <div class="card-featured-cycle-head"><span>Releases so far</span><strong>1</strong></div>
      <p class="card-featured-cycle-note">The first and only release${firstRelease ? `, ${formatDate(firstRelease)}` : ''}. No refresh cycle to go on yet.</p>
    </div>`;
  const cycleHtml = statusInfo && daysInfo && daysInfo.days >= 0 && !product.discontinued && !statusInfo.hasCycle
    ? singleHtml
    : statusInfo && daysInfo && daysInfo.days >= 0 && !product.discontinued
    ? `<div class="card-featured-cycle card-featured-cycle--${statusInfo.status}">
      <div class="card-featured-cycle-head"><span>Average refresh cycle</span><strong>${plural(statusInfo.avgCycleDays, 'day', 'days')}</strong></div>
      <div class="card-featured-cycle-bar"><span style="width:${Math.min(100, Math.round(statusInfo.ratio * 100))}%"></span></div>
      <p class="card-featured-cycle-note">${statusInfo.ratio >= 1 ? `${statusInfo.ratio.toFixed(1)}&times; the usual wait` : `${Math.max(1, Math.round(statusInfo.ratio * 100))}% of the usual wait`}</p>
    </div>`
    : '';
  const detailRows = [
    product.price ? `<div class="card-featured-detail"><span class="card-featured-detail-label">Launch price from</span> ${escapeHtml(formatPrice(product.price))}</div>` : '',
    extras.announced ? `<div class="card-featured-detail"><span class="card-featured-detail-label">Announced</span> ${formatDate(extras.announced)}</div>` : '',
    extras.preorder ? `<div class="card-featured-detail"><span class="card-featured-detail-label">Pre-orders open</span> ${formatDate(extras.preorder)}${product.preorder_time ? ` &middot; ${timeWithUk(extras.preorder, product.preorder_time)}` : ''}</div>` : '',
    launch && !isUpcoming ? `<div class="card-featured-detail"><span class="card-featured-detail-label">Launch date</span> ${formatDate(launch)}</div>` : '',
    // (Said in the label above the count when that shows it.)
    product.discontinued && product.discontinued_date
      ? (launch ? '' : `<div class="card-featured-detail"><span class="card-featured-detail-label">Discontinued</span> ${formatDate(product.discontinued_date)}</div>`)
      : nextExpected && !isUpcoming
      ? `<div class="card-featured-detail"><span class="card-featured-detail-label">${expectedPassed ? 'Refresh was expected' : 'Next refresh expected'}</span> ${nextExpected}</div>`
      : '',
    predecessor ? `<div class="card-featured-detail"><span class="card-featured-detail-label">Previous model</span> ${escapeHtml(predecessor.name)}</div>` : '',
  ].filter(Boolean).join('\n');
  // Once the expected date has gone by, the tile says so: the sun gone
  // down, and when it was expected. Must match featuredCardHtmlJS().
  const pastMark = expectedPassed && !isUpcoming
    ? `<span class="card-featured-gone card-featured-past">${CROW_PAST_SUN}<span><span class="card-featured-past-lead">Was expected</span> ${nextExpected}</span></span>`
    : '';
  return `<article class="card card--featured${role ? ` card--role-${role.kind}` : ''}" data-category="${escapeHtml(product.category)}"${turn ? ` data-featured-turn="${escapeHtml(product.slug)}"${turn.hidden ? ' hidden' : ''}` : ''}>
  <a class="card-link" href="/products/${product.slug}/">
    ${role ? `<span class="card-featured-role">${escapeHtml(role.label)}</span>` : ''}
    <span class="card-featured-label">Featured</span>
    <div class="card-name-row">${productIcon(product, 42)}<p class="card-name">${escapeHtml(product.name)}</p></div>
    ${pastMark}${countHtml}
    ${cycleHtml}
    ${detailRows ? `<div class="card-featured-details">${detailRows}</div>` : ''}
  </a>
  ${categoryPill(product.category)}
</article>`;
}

function galleryStripItemHtml(photo) {
  const displayName = photo.caption || (photo.tags && photo.tags[0]) || 'Untitled photo';
  const images = galleryPhotoImages(photo);
  // An album shows one large photo with two smaller ones beside it, so
  // it reads as a set at a glance rather than a single picture.
  const media = images.length > 1
    ? `<span class="gallery-strip-mosaic${images.length === 2 ? ' gallery-strip-mosaic--two' : ''}">
        <span class="gallery-strip-main">${photoImgHtml(images[0], ` alt="${escapeHtml(displayName)}" loading="lazy"`)}</span>
        <span class="gallery-strip-side${images.length === 2 ? ' gallery-strip-side--one' : ''}">
          ${images.slice(1, 3).map((url) => `<span class="gallery-strip-thumb">${photoImgHtml(url, ' alt="" loading="lazy"')}</span>`).join('')}
          ${images.length > 3 ? `<span class="gallery-strip-more">+${images.length - 3}</span>` : ''}
        </span>
      </span>`
    : `<span class="gallery-strip-single">${images[0] ? photoImgHtml(images[0], ` alt="${escapeHtml(displayName)}" loading="lazy"`) : ''}</span>`;
  // Subject tags (e.g. iPod), in orange like the gallery tiles.
  const tags = (photo.tags || []).slice().sort((a, b) => a.localeCompare(b)).slice(0, 3)
    .map((t) => `<span class="pill pill--tag">${escapeHtml(t)}</span>`).join('');
  const count = images.length > 1 ? `<span class="gallery-strip-count">${images.length} photos</span>` : '';
  return `<a class="gallery-strip-item" href="/gallery/${galleryPhotoSlug(photo)}/">
    <span class="gallery-strip-media">${media}${count}</span>
    <span class="gallery-strip-caption album-title">${keepAppleNames(escapeHtml(displayName))}</span>
    ${tags ? `<span class="gallery-strip-pills">${tags}</span>` : ''}
  </a>`;
}

// The Apple Event in the hero: counting down, live, then what was
// announced. Built by public/facts-kit.js, which the live refresh in
// app.js also uses, so the two always match.
function eventHeroTileHtml(event, productsBySlug) {
  return FactsKit.eventHeroHtml(event, {
    artSpace: true,
    href: `/events/${eventSlug(event)}/`,
    // The artwork's colour, as on the Events page (src/event-colours.js).
    tint: (event.image_url && eventTints[event.image_url]) || '',
    products: Object.values(productsBySlug || {}).map((p) => ({ name: p.name, slug: p.slug })),
  });
}

function normalizedAnnouncedProducts(event) {
  return (event.announced_products || []).map((p) => (typeof p === 'string' ? { name: p, featured: false } : p));
}

// The main colour of each event's artwork (src/event-colours.js), keyed by
// image address, for the tile's frame and glow. Set by build.js.
// Titles (and Vimeo pictures) of the products' videos, by the player's
// address: see src/video-titles.js.
let videoTitles = {};
function setVideoTitles(map) {
  videoTitles = map || {};
}
let eventTints = {};
function setEventTints(map) {
  eventTints = map || {};
}

function eventArchiveCardHtml(event, productsBySlug) {
  const dateText = [formatDate(event.event_date), event.event_time].filter(Boolean).join(' \u00b7 ');
  const products = normalizedAnnouncedProducts(event);
  const featured = products.filter((p) => p.featured).sort((a, b) => a.name.localeCompare(b.name));
  const rest = products.filter((p) => !p.featured).sort((a, b) => a.name.localeCompare(b.name));
  // The headline products make the cut first when there are many, and
  // the pills read A to Z. Must match eventArchiveCardHtmlJS() in app.js.
  const shown = featured.concat(rest).slice(0, 10)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));
  const remaining = products.length - shown.length;
  // A pill for a product we track links straight to it, which also
  // means the event page is no longer a dead end.
  const productByName = {};
  Object.values(productsBySlug || {}).forEach((p) => { productByName[p.name.toLowerCase()] = p; });
  const tags = shown.map((p) => {
    const match = productByName[p.name.toLowerCase()];
    return match
      ? `<a class="pill pill--link" href="/products/${match.slug}/">${escapeHtml(p.name)}</a>`
      : `<span class="pill">${escapeHtml(p.name)}</span>`;
  }).join('') + (remaining > 0 ? `<span class="pill pill--muted">+${remaining} more</span>` : '');
  // The event's name, big and bold, with its date and time under it,
  // above the artwork. Must match eventArchiveCardHtmlJS() in app.js.
  const inner = `<div class="event-card-head">
      <p class="card-name event-card-title">${keepAppleNames(escapeHtml(event.heading))}</p>
      ${dateText ? `<p class="card-meta event-card-date">${escapeHtml(dateText)}</p>` : ''}
    </div>
    <div class="card-image">${event.image_url ? cdnImgHtml(event.image_url, 800, ' alt="" loading="lazy"') : ''}</div>`;
  // data-search lets the page filter match the announced products as
  // well as the event's own title and date.
  const searchText = [event.heading, dateText, ...products.map((p) => p.name)].filter(Boolean).join(' ');
  const tint = event.image_url && /^#[0-9a-f]{6}$/i.test(eventTints[event.image_url] || '') ? eventTints[event.image_url] : '';
  // Still to come: a clock at the foot of the tile.
  return `<article class="card card--event-archive${tint ? ' card--tinted' : ''}"${tint ? ` style="--tint: ${tint}"` : ''} data-search="${escapeHtml(searchText.toLowerCase())}">
  <a class="card-link" href="/events/${eventSlug(event)}/">${inner}</a>
  ${tags ? `<div class="gallery-tags"><div class="gallery-tags-row">${tags}</div></div>` : ''}
  ${FactsKit.eventCardCountdownHtml(event, `/events/${eventSlug(event)}/`)}
</article>`;
}

// An event's summary: formatted in the admin or the phone app (bold,
// italic, links), or plain text from before the editors had a toolbar,
// whose line breaks become paragraphs.
function eventSummaryHtml(summary, siteUrl) {
  const raw = String(summary || '').trim();
  if (!raw) return '';
  if (/<[a-z][^>]*>/i.test(raw)) {
    // Words typed before the first paragraph break come without a <p>;
    // wrap them so every paragraph is spaced the same.
    return sanitizeRichText(raw, siteUrl).split(/(<p>[\s\S]*?<\/p>)/)
      .map((part) => (/^<p>/.test(part) ? part : part.replace(/^(\s|<br>)+|(\s|<br>)+$/g, '') ? `<p>${part.replace(/^(\s|<br>)+|(\s|<br>)+$/g, '')}</p>` : ''))
      .filter((part) => part && part.replace(/<\/?p>|<br>|&nbsp;|\s/g, '')).join('');
  }
  return raw.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => `<p>${escapeHtml(line)}</p>`).join('');
}

// The summary as plain words, for the page's description.
function eventSummaryText(summary) {
  return String(summary || '')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(p|div)\b[^>]*>|<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}

// The event's day and time as pills under the heading: the date on a
// solid violet pill, the time (Apple's and the UK's) on a soft one.
function eventDatePillsHtml(event) {
  const day = new Date(String(event.event_date || '').slice(0, 10) + 'T12:00:00Z');
  if (isNaN(day)) return '';
  const longDate = day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(',', '');
  const uk = FactsKit.eventUkTime(event);
  const time = [event.event_time, uk].filter(Boolean).join(' \u00b7 ');
  const calendar = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
  const clock = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  return `<p class="event-date-pills"><span class="event-date-pill">${calendar}<time datetime="${escapeHtml(String(event.event_date).slice(0, 10))}">${escapeHtml(longDate)}</time></span>${time ? `<span class="event-date-pill event-date-pill--time">${clock}<span>${escapeHtml(time)}</span></span>` : ''}</p>`;
}

function eventDetailPage({ event, productsBySlug, siteUrl, supabaseUrl, supabaseAnonKey }) {
  // Written in the admin or the phone app; also the page's description.
  const summaryHtml = eventSummaryHtml(event.summary, siteUrl);
  const summary = eventSummaryText(event.summary);
  const dateText = [formatDate(event.event_date), event.event_time].filter(Boolean).join(' \u00b7 ');
  // A product on the site is shown under its own name ("AirPods 5", even
  // if typed "Airpods 5"), and the whole row links to its page.
  const announced = normalizedAnnouncedProducts(event).map((p) => {
    const match = Object.values(productsBySlug || {}).find((x) => x.name.toLowerCase() === String(p.name).trim().toLowerCase());
    return { name: match ? match.name : appleName(String(p.name).trim()), slug: match ? match.slug : null };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const sortedProducts = announced.map((p) => p.name);
  const productsList = announced.length
    ? `<ul class="event-products-list">
    ${announced.map((p) => (p.slug
      ? `<li><a class="event-product-link" href="/products/${p.slug}/">${escapeHtml(p.name)}<span class="event-product-go" aria-hidden="true">&rarr;</span></a></li>`
      : `<li><span class="event-product-plain">${escapeHtml(p.name)}</span></li>`)).join('\n')}
  </ul>`
    : '';
  // The date and time pills and the clock take the event's own colour,
  // from its artwork (as its tile does on the Events page and homepage);
  // burnt orange, the site's colour, when the artwork has none.
  const tint = event.image_url && /^#[0-9a-f]{6}$/i.test(eventTints[event.image_url] || '') ? eventTints[event.image_url] : '';
  const body = `
<article class="event-detail-page${tint ? '' : ' event-detail-page--orange'}"${tint ? ` style="${FactsKit.eventTintStyle(tint)}"` : ''}>
  <div class="page-header-row">
    <h1 class="tone-plain tone-caps">${keepAppleNames(escapeHtml(event.heading))}</h1>
    <a class="admin-edit-link" data-admin-href="/admin/" data-admin-label="Admin" style="display:none;"></a>
  </div>
  ${eventDatePillsHtml(event)}
  ${FactsKit.eventCountdownHtml(event)}
  ${event.image_url ? cdnImgHtml(event.image_url, 1280, ' class="event-detail-image" alt=""') : ''}
  ${summaryHtml ? `<div class="page-copy event-summary">${summaryHtml}</div>` : ''}
  ${productsList ? `<h2 class="tone-h">${twoTone('What was announced')}</h2>${productsList}` : ''}
  ${event.event_url ? `<p><a class="intro-cta" href="${escapeHtml(event.event_url)}" target="_blank" rel="noopener">Watch on Apple's site</a></p>` : ''}
  <p><a href="/events/" class="gallery-nav-link">&larr; All Apple Events</a></p>
</article>`;
  return shell({
    title: `Apple Sunset: ${event.heading}`,
    description: `${event.heading}${dateText ? `, ${dateText}` : ''}. ${summary ? summary : sortedProducts.length ? 'Announced: ' + sortedProducts.join(', ') + '.' : 'The date, time and what Apple announced, tracked by Apple Sunset.'}`,
    siteUrl,
    path: `/events/${eventSlug(event)}/`,
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

function eventsPage({ events, productsBySlug, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const body = `
<div class="page-header-row">
  <h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Apple Events'))}</h1>
  <a class="admin-edit-link" data-admin-href="/admin/" data-admin-label="Admin" style="display:none;"></a>
</div>
${pageStandardLine(pageContent, `<p class="page-intro">A running record of every Apple Event announced here, and what was revealed at each one.</p>`)}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
${events.length ? '' : '<p id="no-events" class="page-intro">No events yet.</p>'}
<div class="card-grid" id="grid" data-mode="events">
  ${events.map((event) => eventArchiveCardHtml(event, productsBySlug)).join('\n')}
</div>`;
  return shell({
    title: 'Apple Sunset: Apple Events, Dates & Announcements',
    description: 'A running archive of every Apple Event announced, and what was revealed at each one.',
    siteUrl,
    path: '/events/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    // facts-kit.js: the live refresh redraws the upcoming event's clock.
    scripts: [`<script src="${assetUrl('facts-kit.js')}" defer></script>`].concat(DEFAULT_SCRIPTS),
  });
}

// Statistics worked out from every product, then each product's own
// "Did you know?". Built by the same code (public/facts-kit.js) that
// the page's live refresh uses.
// The Facts page shows the latest two months; every month also has its own
// page (/facts/2026/10/) and every year a page of its months
// (/facts/2026/), linked under "Earlier facts". A search on the Facts
// page still finds any fact: the older months are on it, hidden until
// someone searches.
const FACTS_RECENT_MONTHS = 2;
const FACTS_MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const factsMonthName = (m) => `${FACTS_MONTH_NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
function factsArchiveHtml(months, skip) {
  const older = months.slice(skip || 0);
  if (!older.length) return '';
  const years = Array.from(new Set(older.map((m) => m.month.slice(0, 4))));
  return `<nav class="facts-archive" aria-labelledby="facts-archive-title">
  <h2 class="facts-archive-title tone-h" id="facts-archive-title">${twoTone('Earlier facts')}</h2>
  ${years.map((y) => `<div class="facts-archive-year"><a class="facts-archive-year-link" href="/facts/${y}/">${y}</a><ul class="facts-archive-months">${older.filter((m) => m.month.slice(0, 4) === y).map((m) => `<li><a href="/facts/${y}/${m.month.slice(5, 7)}/">${FACTS_MONTH_NAMES[Number(m.month.slice(5, 7)) - 1]} <span class="facts-archive-count">${m.count}</span></a></li>`).join('')}</ul></div>`).join('\n  ')}
</nav>`;
}

function factsPage({ facts, products, todayKey, history, months, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const inner = FactsKit.factsPageHtml(facts, products, { todayKey, history, recentMonths: FACTS_RECENT_MONTHS });
  const body = `
<div class="page-header-row">
  <h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Facts'))}</h1>
  <a class="admin-edit-link" data-admin-href="/admin/" data-admin-label="Admin" style="display:none;"></a>
</div>
${pageStandardLine(pageContent, `<p class="page-intro">Every &ldquo;Did you know?&rdquo; from the Apple Sunset homepage, newest first.</p>`)}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
${inner ? '' : '<p id="no-facts" class="page-intro">Nothing here yet.</p>'}
<div class="controls-row facts-controls">
  <input type="search" id="facts-search" class="search-input" placeholder="Search facts…" aria-label="Search facts">
</div>
<p id="facts-no-results" class="page-intro" hidden>No facts match your search.</p>
<div id="facts-list" class="facts-list" data-mode="facts" data-recent-months="${FACTS_RECENT_MONTHS}" data-today-key="${escapeHtml(todayKey || '')}" data-history="${escapeHtml(JSON.stringify(history || []))}">${inner}</div>
${factsArchiveHtml(months || [], FACTS_RECENT_MONTHS)}`;
  return shell({
    title: 'Apple Sunset: Apple Facts & Trivia',
    description: 'Every "Did you know?" fact from the Apple Sunset homepage, newest first.',
    siteUrl,
    path: '/facts/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    scripts: [`<script src="${assetUrl('facts-kit.js')}" defer></script>`].concat(DEFAULT_SCRIPTS),
  });
}

// One month of facts (/facts/2026/10/): the month's "Did you know?"
// facts, newest first, with the months either side.
function factsMonthPage({ facts, products, todayKey, history, month, months, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const inner = FactsKit.factsPageHtml(facts, products, { todayKey, history, onlyMonth: month });
  const at = months.findIndex((m) => m.month === month);
  const newer = at > 0 ? months[at - 1] : null;
  const older = at >= 0 && at < months.length - 1 ? months[at + 1] : null;
  const link = (m, dir) => `<a class="facts-nav-link facts-nav-link--${dir}" href="/facts/${m.month.slice(0, 4)}/${m.month.slice(5, 7)}/">${dir === 'older' ? '&larr; ' : ''}${factsMonthName(m.month)}${dir === 'newer' ? ' &rarr;' : ''}</a>`;
  const name = factsMonthName(month);
  const body = `
<nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li class="crumb-sep" aria-hidden="true">&rsaquo;</li><li><a href="/facts/">Facts</a></li><li class="crumb-sep" aria-hidden="true">&rsaquo;</li><li><a href="/facts/${month.slice(0, 4)}/">${month.slice(0, 4)}</a></li><li class="crumb-sep" aria-hidden="true">&rsaquo;</li><li aria-current="page">${FACTS_MONTH_NAMES[Number(month.slice(5, 7)) - 1]}</li></ol></nav>
<h1 class="tone-h">${twoTone('Facts from ' + escapeHtml(name))}</h1>
<p class="page-intro">Every &ldquo;Did you know?&rdquo; shown on the Apple Sunset homepage in ${escapeHtml(name)}, newest first.</p>
<div class="controls-row facts-controls">
  <input type="search" id="facts-search" class="search-input" placeholder="Search all facts…" aria-label="Search all facts">
</div>
<p id="facts-no-results" class="page-intro" hidden>No facts match your search.</p>
<div id="facts-list" class="facts-list facts-list--month" data-mode="facts" data-only-month="${month}" data-today-key="${escapeHtml(todayKey || '')}" data-history="${escapeHtml(JSON.stringify(history || []))}">${inner}</div>
<nav class="facts-nav" aria-label="Other months">${older ? link(older, 'older') : '<span></span>'}<a class="facts-nav-link" href="/facts/">All facts</a>${newer ? link(newer, 'newer') : '<span></span>'}</nav>`;
  return shell({
    title: `Apple Sunset: Apple Facts from ${name}`,
    description: `Every "Did you know?" fact from the Apple Sunset homepage in ${name}.`,
    siteUrl,
    path: `/facts/${month.slice(0, 4)}/${month.slice(5, 7)}/`,
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    scripts: [`<script src="${assetUrl('facts-kit.js')}" defer></script>`].concat(DEFAULT_SCRIPTS),
  });
}

// One year of facts (/facts/2026/): its months, each with how many facts.
function factsYearPage({ year, months, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const inYear = months.filter((m) => m.month.slice(0, 4) === year);
  const total = inYear.reduce((n, m) => n + m.count, 0);
  const years = Array.from(new Set(months.map((m) => m.month.slice(0, 4))));
  const at = years.indexOf(year);
  const body = `
<nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li class="crumb-sep" aria-hidden="true">&rsaquo;</li><li><a href="/facts/">Facts</a></li><li class="crumb-sep" aria-hidden="true">&rsaquo;</li><li aria-current="page">${year}</li></ol></nav>
<h1 class="tone-h">${twoTone('Facts from ' + year)}</h1>
<p class="page-intro">${plural(total, 'fact', 'facts')} shown on the Apple Sunset homepage in ${year}, month by month.</p>
<ul class="facts-year-months">
  ${inYear.map((m) => `<li><a href="/facts/${year}/${m.month.slice(5, 7)}/"><span class="facts-year-month-name">${FACTS_MONTH_NAMES[Number(m.month.slice(5, 7)) - 1]}</span><span class="facts-year-month-count">${plural(m.count, 'fact', 'facts')}</span><span class="facts-year-month-go" aria-hidden="true">&rarr;</span></a></li>`).join('\n  ')}
</ul>
<nav class="facts-nav" aria-label="Other years">${at < years.length - 1 ? `<a class="facts-nav-link" href="/facts/${years[at + 1]}/">&larr; ${years[at + 1]}</a>` : '<span></span>'}<a class="facts-nav-link" href="/facts/">All facts</a>${at > 0 ? `<a class="facts-nav-link" href="/facts/${years[at - 1]}/">${years[at - 1]} &rarr;</a>` : '<span></span>'}</nav>`;
  return shell({
    title: `Apple Sunset: Apple Facts from ${year}`,
    description: `Every "Did you know?" fact from the Apple Sunset homepage in ${year}, month by month.`,
    siteUrl,
    path: `/facts/${year}/`,
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

// One fact's own page. Its main job is the link preview: tweets link
// here, and X shows the fact's card (og:image) under the tweet.
function factPage({ fact: savedFact, products, cardUrl, related, siteUrl, supabaseUrl, supabaseAnonKey }) {
  // A statistic shows its current numbers (FactsKit.liveFacts).
  const fact = (FactsKit.liveFacts([savedFact], products)[0]) || savedFact;
  const path = `/facts/${fact.id}/`;
  const body = `
<article class="fact-page">
  <p class="fact-label">Did you know?</p>
  <h1 class="fact-page-text">${escapeHtml(fact.text)}</h1>
  ${cardUrl ? cdnImgHtml(cardUrl, 1200, ' class="fact-page-card" alt="" width="1200" height="675"') : ''}
  <div class="fact-actions">${factRelatedLinkHtml(related)}<a href="/facts/" class="fact-more-link">More facts <span aria-hidden="true">&rarr;</span></a></div>
</article>`;
  return shell({
    title: `Apple Sunset: Did you know? ${fact.text.length > 44 ? fact.text.slice(0, 42).trim() + '…' : fact.text}`,
    description: fact.text,
    siteUrl,
    path,
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    ogImage: cardUrl || undefined,
    ogType: 'article',
    noindex: true,
  });
}

// Where a fact can send a curious reader: the product it names (longest
// name wins, so "AirPods Pro" beats "AirPods"), otherwise a gallery
// album whose title it names. Null when it names neither.
function factRelatedLink(text, products, galleryPhotos) {
  // Spacing and punctuation don't matter: "Hi-Fi", "Hi Fi" and "HiFi"
  // all match.
  const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const factWords = ' ' + words(text) + ' ';
  const factJoined = factWords.replace(/ /g, '');
  const names = (str) => {
    const n = words(str);
    if (n.length < 3) return false;
    if (factWords.includes(' ' + n + ' ')) return true;
    const joined = n.replace(/ /g, '');
    return joined.length >= 6 && factJoined.includes(joined);
  };
  const product = (products || []).filter((p) => p.slug && names(p.name))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (product) return { href: `/products/${product.slug}/`, label: `More on the ${product.name}` };
  // An album matches on its title or on one of its tags.
  const albums = (galleryPhotos || []).map((g) => {
    const hit = [g.caption].concat(g.tags || []).filter((t) => t && names(t)).sort((a, b) => b.length - a.length)[0];
    return hit ? { album: g, hit } : null;
  }).filter(Boolean).sort((a, b) => b.hit.length - a.hit.length);
  if (albums.length) {
    const { album, hit } = albums[0];
    return { href: `/gallery/${galleryPhotoSlug(album)}/`, label: `See the ${album.caption || hit} photos` };
  }
  return null;
}

function factRelatedLinkHtml(related) {
  return related ? `<a href="${escapeHtml(related.href)}" class="fact-more-link fact-related-link">${escapeHtml(related.label)} <span aria-hidden="true">&rarr;</span></a>` : '';
}

function factBoxInnerHtml(fact, related) {
  return `<p class="fact-label">Did you know?</p>
    <p class="fact-text" data-fact-id="${escapeHtml(String(fact.id || ''))}">${escapeHtml(fact.text)}</p>
    ${factRelatedLinkHtml(related)}
    <a href="/facts/" class="fact-more-link">More facts &rarr;</a>`;
}

// A live countdown to whatever is next: a pinned Apple Event, or the
// nearest future release date. The days are rendered here so the page
// is correct before any script runs; the script only adds the clock.
// Products launching at the same moment share one clock: their names
// are listed together on one tile instead of two identical countdowns.
function groupCountdowns(countdown) {
  const items = !countdown ? [] : Array.isArray(countdown) ? countdown : [countdown];
  const out = [];
  const byMoment = {};
  items.forEach((item) => {
    // One group per day (pre-orders apart from launches), whatever the
    // time: the list is soonest first, so the group's clock is the earliest.
    const key = item.product ? `${item.date}|${item.kind || 'launch'}` : null;
    if (key && byMoment[key]) {
      byMoment[key].group.push(item);
      return;
    }
    const entry = item.product ? { ...item, group: [item] } : item;
    if (key) byMoment[key] = entry;
    out.push(entry);
  });
  return out;
}

// opts.stack: one box. The first (the soonest) has the clock; everything
// after it is on a short timeline under it in the same box.
// When the first has launched, the next day's build drops it and the
// next moves up and takes the clock.
// opts.max: how many show in the box, the first included; the rest wait
// behind "+2 more coming" at its foot, which opens them in place.
function countdownHtml(countdown, opts) {
  if (!countdown) return '';
  // Accepts one countdown or several, so more than one upcoming product
  // can be shown at once.
  const items = Array.isArray(countdown) ? countdown : [countdown];
  if (!items.length) return '';
  if (!(opts && opts.stack) || items.length < 2) return items.map((item) => oneCountdownHtml(item)).join('\n');
  const [first, ...rest] = items;
  // Every later launch, one per product (two on the same day are two).
  const later = rest.flatMap((item) => (item.group && item.group.length > 1 ? item.group : [item]));
  const room = Math.max(0, (opts.max || items.length) - 1);
  const shown = later.slice(0, room);
  const hidden = later.slice(room);
  const list = `<div class="countdown-next-list">
    <p class="countdown-next-label">Up next</p>
    ${countdownStopsHtml(shown)}
    ${hidden.length ? `<details class="countdown-more">
      <summary><span class="countdown-more-closed">+${hidden.length} more coming</span><span class="countdown-more-open">Show fewer</span></summary>
      ${countdownStopsHtml(hidden)}
    </details>` : ''}
    <a class="countdown-more-all" href="/coming-soon/">Everything coming soon &rarr;</a>
  </div>`;
  return oneCountdownHtml(first, list);
}

// The later launches as a short timeline under the clock: a stop per
// launch day, with its date and how far off it is ("in 10 days", kept
// current by app.js) beside every product launching then, each linking
// to its page. A time the whole day shares goes by the date; otherwise
// each product carries its own. Pre-orders are tagged as such.
// A release or pre-order time, with the UK time after it when it was set
// in another zone: "9am ET (2pm UK)", "11pm PT (7am Sat UK)". Already
// escaped. Keep in step with timeWithUkJS() in public/app.js.
function timeWithUk(date, time) {
  if (!time) return '';
  const exact = date && datePrecision(date) === 'day';
  // A time set in GMT (or UTC, BST) reads as UK time, "8am UK", like
  // every other UK time on the site.
  if (exact && /(GMT|UTC|BST)\s*$/i.test(time)) {
    const ukOnly = FactsKit.ukClockText({ event_date: date, event_time: time });
    if (ukOnly) return escapeHtml(ukOnly);
  }
  const uk = exact ? FactsKit.eventUkTime({ event_date: date, event_time: time }) : '';
  return escapeHtml(time) + (uk ? ` (${escapeHtml(uk)})` : '');
}

function countdownStopsHtml(items) {
  const year = String(new Date().getUTCFullYear());
  const stops = [];
  items.forEach((item) => {
    const last = stops[stops.length - 1];
    if (last && last.date === item.date) last.items.push(item);
    else stops.push({ date: item.date, items: [item] });
  });
  return stops.map((stop) => {
    const date = formatDate(stop.date).replace(new RegExp(' ' + year + '$'), '');
    const away = FactsKit.daysUntilText(stop.date);
    const times = Array.from(new Set(stop.items.map((item) => item.time || '')));
    const shared = times.length === 1 ? times[0] : '';
    return `<div class="countdown-stop">
      <span class="countdown-stop-when"><span class="countdown-stop-date">${escapeHtml(date)}</span>${away ? `<span class="countdown-stop-in" data-days-until="${escapeHtml(stop.date)}">${escapeHtml(away)}</span>` : ''}${shared ? `<span class="countdown-stop-time">${timeWithUk(stop.date, shared)}</span>` : ''}</span>
      <span class="countdown-stop-items">${stop.items.map((item) => `<a class="countdown-stop-item" href="${item.href}">${item.product ? `<span class="countdown-stop-icon">${productIcon(item.product, 18)}</span>` : ''}<span class="countdown-stop-name">${escapeHtml(item.label)}${item.kind === 'preorder' ? ' <span class="countdown-stop-tag">Pre-orders</span>' : ''}${!shared && item.time ? ` <span class="countdown-stop-item-time">${timeWithUk(item.date, item.time)}</span>` : ''}</span></a>`).join('')}</span>
    </div>`;
  }).join('\n    ');
}

// tail: the later launches' lines, inside the same box (opts.stack). The
// box then holds several links, so it isn't one itself: its name is.
// The badge a countdown becomes when its moment comes ("🎉 Available
// now"): a link to the product (or event) when the tile around it isn't
// already one. app.js builds the same (countdown(), data-done-href).
// Where the launch-day badge ("Available now", "Pre-order now") of a
// tile for several products goes: the Coming soon page, which lists them
// all on the day. (It used to go to the first of them only.)
function groupDoneHref(members) {
  return members.length > 1 && members.every((m) => m.product) ? '/coming-soon/' : members[0].href;
}

function doneBadgeHtml(text, href) {
  return href
    ? `<a class="countdown-done-badge countdown-done-badge--link" href="${href}">${escapeHtml(text)}<span class="countdown-done-go" aria-hidden="true">&rarr;</span></a>`
    : `<span class="countdown-done-badge">${escapeHtml(text)}</span>`;
}

function oneCountdownHtml(item, tail) {
  // Whole days to go, as the ticking clock shows them: to the time
  // given (e.g. "1:30pm PT"), else 8am UK on the day.
  const target = item.time ? FactsKit.eventStartMs({ event_date: item.date, event_time: item.time }) : Date.parse(item.date + 'T07:00:00Z');
  const days = Math.max(0, Math.floor((target - Date.now()) / 86400000));
  const over = target <= Date.now();
  // What the tile says once its moment arrives (app.js switches to it,
  // e.g. in a tab left open overnight; the next build drops the tile).
  const isEvent = /^\/events\//.test(item.href);
  const done = item.kind === 'preorder'
    ? { kicker: 'Pre-orders open', text: '🛒 Pre-order now', date: `Pre-orders opened ${formatDate(item.date)}` }
    : item.product
    ? { kicker: 'Out today', text: '🎉 Available now', date: `Released ${formatDate(item.date)}` }
    : isEvent
    ? { kicker: 'Happening now', text: 'Live now', date: '' }
    : { kicker: 'Results day', text: 'Results are out', date: '' };
  // Several products at the same moment: one tile, each name its own
  // link (so the tile itself isn't one).
  const members = item.group && item.group.length > 1 ? item.group : null;
  const linkedNames = !!(members || tail);
  const tag = linkedNames ? 'div' : 'a';
  // The tile isn't a link (its names are): the badge links instead.
  const doneHref = linkedNames ? (members ? groupDoneHref(members) : item.href) : '';
  // A product counts down with its icon, as on the featured tile.
  const nameHtml = (m, linked) => (m.product
    ? `<${linked ? `a href="${m.href}"` : 'span'} class="countdown-name-row"><span class="countdown-icon">${productIcon(m.product, 32)}</span><span class="countdown-name">${escapeHtml(m.label)}</span></${linked ? 'a' : 'span'}>`
    : linked ? `<a class="countdown-name" href="${m.href}">${escapeHtml(m.label)}</a>` : `<span class="countdown-name">${escapeHtml(m.label)}</span>`);
  const namesHtml = (members || [item]).map((m) => nameHtml(m, linkedNames)).join('');
  const clockHtml = `<span class="countdown-clock" data-countdown-clock>
    ${over
      ? doneBadgeHtml(done.text, doneHref)
      : `<span class="countdown-unit"><span class="countdown-value">${days}</span> <span class="countdown-unit-label">${days === 1 ? 'day' : 'days'}</span></span>`}
  </span>`;
  // A product's tile is titled with its date, the time under it ("6
  // November 2026" / "9am ET (2pm UK)"), so no date line under the clock.
  const titleDate = item.product && !over && datePrecision(item.date) === 'day'
    ? `${item.kind === 'preorder' ? 'Pre-orders &middot; ' : ''}${escapeHtml(longDayText(item.date))}${item.time ? ` <span class="countdown-label-time">${timeWithUk(item.date, item.time)}</span>` : ''}`
    : '';
  const dateHtml = item.product ? '' : `<span class="countdown-date">${over && done.date ? escapeHtml(done.date) : `${item.datePrefix ? `${item.datePrefix} ` : ''}${formatDate(item.date)}${item.time ? ` &middot; ${timeWithUk(item.date, item.time)}` : ''}`}</span>`;
  // Counting down to pre-orders: the release day under it, how far off it
  // is kept current by app.js (data-days-until). It stays once pre-orders
  // open, under "Pre-order now", until the next build counts to the release.
  const releaseDays = item.kind === 'preorder' ? (members || [item]).map((m) => m.releaseDate).filter(Boolean).sort() : [];
  const rel = releaseDays[0];
  const relAway = rel && datePrecision(rel) === 'day' ? FactsKit.daysUntilText(rel) : '';
  const relTimes = Array.from(new Set((members || [item]).map((m) => m.releaseTime || '')));
  const releaseHtml = rel
    ? `<span class="countdown-release">${releaseDays[releaseDays.length - 1] !== rel ? 'In stores from' : 'In stores'} ${escapeHtml(formatDate(rel))}${relTimes.length === 1 && relTimes[0] ? ` &middot; ${timeWithUk(rel, relTimes[0])}` : ''}${relAway ? ` &middot; <span data-days-until="${escapeHtml(rel)}">${escapeHtml(relAway)}</span>` : ''}</span>`
    : '';
  // Built after the moment (a rebuild on release day): already finished.
  return `<${tag} class="countdown${isEvent ? ' countdown--event' : ''}${item.product ? ' countdown--product' : ''}${linkedNames ? ' countdown--group' : ''}${tail ? ' countdown--stack' : ''}${over ? ' countdown--done' : ''}"${linkedNames ? '' : ` href="${item.href}"`} data-countdown="${escapeHtml(item.date)}"${item.time ? ` data-countdown-time="${escapeHtml(item.time)}"` : ''} data-done-kicker="${escapeHtml(done.kicker)}" data-done-text="${escapeHtml(done.text)}"${done.date ? ` data-done-date="${escapeHtml(done.date)}"` : ''}${doneHref ? ` data-done-href="${doneHref}"` : ''}>
  <span class="countdown-label${titleDate ? ' countdown-label--date' : ''}">${titleDate || escapeHtml(over ? done.kicker : (item.kicker || 'Counting down to'))}</span>
  ${namesHtml}
  ${clockHtml}
  ${dateHtml}
  ${releaseHtml}
  ${tail || ''}
  </${tag}>`;
}

// The homepage's at-a-glance counts. Must stay in step with
// siteStatsJS() / siteStatsHtmlJS() in public/app.js, which refresh them
// from live data a moment after the page loads.
// --- Apple's quarterly results (the earnings table) ---

function earningsQuarter(e) {
  return `Q${e.fiscal_quarter} FY${e.fiscal_year}`;
}

// The next results still to come (today counts), or null.
function nextEarnings(earnings, today) {
  const day = today || new Date().toISOString().slice(0, 10);
  return (earnings || []).filter((e) => e.report_date && e.report_date >= day)
    .sort((a, b) => (a.report_date < b.report_date ? -1 : 1))[0] || null;
}

// The homepage line under the countdown: the next results, days to go.
// where: 'stacked' for the copy placed after the hero tiles for stacked
// layouts; 'words' for the copy under the hero's words, shown on laptops
// when something else counts down beside them.
function earningsLineHtml(e, where) {
  if (!e) return '';
  const today = new Date().toISOString().slice(0, 10);
  // UK calendar days, kept current in the browser by app.js.
  const when = FactsKit.daysUntilText(e.report_date);
  // A results chart (rising bars) beside the words.
  const icon = '<span class="earnings-next-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><rect x="5" y="13" width="3.2" height="5" rx="1"/><rect x="10.4" y="9" width="3.2" height="9" rx="1"/><rect x="15.8" y="4.5" width="3.2" height="13.5" rx="1"/></svg></span>';
  // With a time, the box can also hold a clock counting down to the
  // results, plus their time in the UK and when the call starts. They show
  // only when the box has room for them (beside the hero tiles with
  // nothing else counting down: see .earnings-next--clock in styles.css).
  // The clock ticks with the site's others (app.js, data-countdown-at) and
  // hides itself once the results are out.
  const at = e.report_time ? FactsKit.eventStartMs({ event_date: e.report_date, event_time: e.report_time }) : NaN;
  const hasClock = !isNaN(at) && at > Date.now();
  const uk = e.report_time ? FactsKit.eventUkTime({ event_date: e.report_date, event_time: e.report_time }) : '';
  const extra = [uk, e.call_time ? `call at ${escapeHtml(e.call_time)}` : ''].filter(Boolean).join(' &middot; ');
  const clock = hasClock
    ? `<span class="earnings-next-clock" data-countdown-at="${at}" data-countdown-box role="timer" aria-label="Time until Apple's results">${FactsKit.eventClockUnits(at - Date.now())}</span>`
    : '';
  return `<a class="earnings-next${where ? ` earnings-next--${where}` : ''}${hasClock ? ' earnings-next--clock' : ''}" href="/earnings/"><span class="earnings-next-head">${icon}<span class="earnings-next-body"><span class="earnings-next-label">Next earnings<span class="earnings-next-in"> &middot; <span data-days-until="${escapeHtml(e.report_date)}">${when}</span></span></span><span class="earnings-next-text"><span class="earnings-next-title">Apple ${earningsQuarter(e)} results</span><span class="earnings-next-sep">, </span><span class="earnings-next-when">${formatDate(e.report_date).replace(' ' + today.slice(0, 4), '')}${e.report_time ? ` at ${escapeHtml(e.report_time)}` : ''}&nbsp;<span aria-hidden="true">&rarr;</span></span></span>${hasClock && extra ? `<span class="earnings-next-extra">${extra}</span>` : ''}</span></span>${clock}</a>`;
}

// ---------- Homepage hero: "Up next" ----------
// One dark spotlight for whatever's next: an Apple Event (drawn live by
// FactsKit.eventHeroHtml into #hero-event), else the next launch, else
// the next earnings. Then a "Coming up" strip of date cards for
// everything after it, then the featured products in a row. Each part
// shows only when it has something in it, and each runs the full width,
// so nothing is ever stretched to match a neighbour or left with a gap.

// "Friday 6 November" (the year too when it isn't this year).
function weekdayDateText(date) {
  if (datePrecision(date) !== 'day') return formatDate(date);
  const d = new Date(date + 'T12:00:00Z');
  const text = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return date.slice(0, 4) === new Date().toISOString().slice(0, 4) ? text : `${text} ${date.slice(0, 4)}`;
}


// The next launch (or pre-orders, or a non-featured Apple Event): one
// product by name with its icon, several as chips under their day. The
// clock ticks in app.js (data-countdown), which also swaps in "Out
// today" and the "Available now" badge when the moment comes.
function heroLaunchSpotHtml(item) {
  const members = item.group && item.group.length > 1 ? item.group : [item];
  const isPreorder = item.kind === 'preorder';
  const isEvent = !item.product;
  const exactDay = datePrecision(item.date) === 'day';
  const target = item.time ? FactsKit.eventStartMs({ event_date: item.date, event_time: item.time }) : Date.parse(item.date + 'T07:00:00Z');
  const over = exactDay && target <= Date.now();
  const done = isPreorder ? { kicker: 'Pre-orders open', text: '🛒 Pre-order now' }
    : isEvent ? { kicker: 'Happening now', text: 'Live now' }
    : { kicker: 'Out today', text: '🎉 Available now' };
  const label = over ? done.kicker
    : isEvent ? 'Apple Event'
    : isPreorder ? (members.length > 1 ? 'Pre-orders open for' : 'Pre-orders open')
    : members.length > 1 ? 'Next launches' : 'Next launch';
  const away = exactDay && !over ? FactsKit.daysUntilText(item.date) : '';
  const when = weekdayDateText(item.date);
  const mixedTimes = new Set(members.map((m) => m.time || '')).size > 1;
  const time = item.time && !mixedTimes ? timeWithUk(item.date, item.time) : '';
  const single = members.length === 1;
  const title = single
    ? `<h2 class="hx-spot-title"><a href="${item.href}">${escapeHtml(item.label).replace(/[^\s()]+-[^\s(),]+/g, '<span class="product-h1-nb">$&</span>')}</a></h2>`
    : `<h2 class="hx-spot-title">${escapeHtml(when)}</h2>`;
  // Counting down to pre-orders: when it's in stores, too.
  const rel = isPreorder ? members.map((m) => m.releaseDate).filter(Boolean).sort()[0] : '';
  const sub = [single ? escapeHtml(when) : '', time,
    rel ? `In stores ${escapeHtml(formatDate(rel))}` : ''].filter(Boolean).join(' &middot; ');
  const icon = single && item.product ? `<span class="hx-spot-icon">${productIcon(item.product, 34)}</span>` : '';
  const chips = single ? '' : `<ul class="hx-chips">${members.map((m) => `<li><a class="hx-chip" href="${m.href}">${m.product ? `<span class="hx-chip-icon">${productIcon(m.product, 20)}</span>` : ''}<span class="hx-chip-text"><span class="hx-chip-name">${escapeHtml(m.label)}</span>${mixedTimes && m.time ? `<span class="hx-chip-time">${timeWithUk(m.date, m.time)}</span>` : ''}</span></a></li>`).join('')}</ul>`;
  const clock = exactDay
    ? `<div class="hx-clock" data-countdown-clock role="timer" aria-label="Time to go">${over ? doneBadgeHtml(done.text, groupDoneHref(members)) : FactsKit.eventClockUnits(target - Date.now())}</div>`
    : '';
  return `<div class="hx-spot hx-spot--${isEvent ? 'event' : 'launch'}${over ? ' countdown--done' : ''}${single ? ' hx-spot--single' : ''}"${exactDay ? ` data-countdown="${escapeHtml(item.date)}"${item.time ? ` data-countdown-time="${escapeHtml(item.time)}"` : ''} data-done-kicker="${escapeHtml(done.kicker)}" data-done-text="${escapeHtml(done.text)}" data-done-href="${groupDoneHref(members)}"` : ''}>
    <div class="hx-spot-main">
      <p class="hx-eyebrow"><span class="countdown-label">${escapeHtml(label)}</span>${away ? `<span class="hx-eyebrow-in" data-days-until="${escapeHtml(item.date)}">${escapeHtml(away)}</span>` : ''}</p>
      <div class="hx-spot-head">${icon}<div>${title}${sub ? `<p class="hx-spot-sub">${sub}</p>` : ''}</div></div>
    </div>
    ${clock}
    ${chips}
  </div>`;
}

// The next earnings, when nothing else is coming: the whole tile opens
// the earnings page. The clock hides itself once the results are out.
function heroEarningsSpotHtml(e) {
  const at = e.report_time ? FactsKit.eventStartMs({ event_date: e.report_date, event_time: e.report_time }) : NaN;
  const hasClock = !isNaN(at) && at > Date.now();
  const away = FactsKit.daysUntilText(e.report_date);
  const sub = [escapeHtml(weekdayDateText(e.report_date)), e.report_time ? timeWithUk(e.report_date, e.report_time) : '',
    e.call_time ? `call at ${escapeHtml(e.call_time)}` : ''].filter(Boolean).join(' &middot; ');
  return `<a class="hx-spot hx-spot--earnings" href="/earnings/">
    <div class="hx-spot-main">
      <p class="hx-eyebrow"><span>Next earnings</span>${away ? `<span class="hx-eyebrow-in" data-days-until="${escapeHtml(e.report_date)}">${escapeHtml(away)}</span>` : ''}</p>
      <div class="hx-spot-head"><div><h2 class="hx-spot-title">Apple ${earningsQuarter(e)} results</h2><p class="hx-spot-sub">${sub}</p></div></div>
    </div>
    ${hasClock ? `<div class="hx-clock" data-countdown-at="${at}" data-countdown-box role="timer" aria-label="Time until Apple's results">${FactsKit.eventClockUnits(at - Date.now())}</div>` : ''}
  </a>`;
}

// Everything after the spotlight (under it, in the same dark tones), a
// mini tile each (every product its
// own, earnings too), soonest first: a calendar leaf (the month in the
// colour of what's happening), what it is, and how far off ("in 9 days",
// kept current by app.js). The whole tile opens the product. Six tiles at
// most: past that, five and one saying how many more, opening Coming soon.
function heroRailHtml(items, earnings) {
  const year = String(new Date().getUTCFullYear());
  const stops = items.map((item) => ({ date: item.date, kind: !item.product ? 'event' : item.kind === 'preorder' ? 'preorder' : 'launch', item }));
  if (earnings) {
    stops.push({ date: earnings.report_date, kind: 'earnings', item: { label: `Apple ${earningsQuarter(earnings)} results`, href: '/earnings/', time: earnings.report_time || null } });
    stops.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  if (!stops.length) return '';
  const KIND_LABEL = { launch: 'Launch', preorder: 'Pre-orders', event: 'Apple Event', earnings: 'Earnings' };
  const MAX = 6;
  const shown = stops.length > MAX ? stops.slice(0, MAX - 1) : stops;
  const rest = stops.slice(shown.length);
  const stopHtml = (stop) => {
    const exact = datePrecision(stop.date) === 'day';
    const d = new Date(String(stop.date).slice(0, 7) + (exact ? stop.date.slice(7) : '-01') + 'T12:00:00Z');
    const month = d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
    const day = exact ? String(d.getUTCDate()) : (stop.date.slice(0, 4) === year ? '–' : `’${stop.date.slice(2, 4)}`);
    const away = exact ? FactsKit.daysUntilText(stop.date) : '';
    const time = stop.item.time ? escapeHtml(stop.item.time) : '';
    const meta = [away ? `<span data-days-until="${escapeHtml(stop.date)}">${escapeHtml(away)}</span>` : escapeHtml(formatDate(stop.date)), time].filter(Boolean).join(' &middot; ');
    return `<li class="hx-stop hx-stop--${stop.kind}"><a class="hx-stop-link" href="${stop.item.href}">
      <span class="hx-leaf" aria-hidden="true"><span class="hx-leaf-month">${escapeHtml(month)}</span><span class="hx-leaf-day">${escapeHtml(day)}</span></span>
      <span class="hx-stop-body"><span class="hx-stop-kind">${KIND_LABEL[stop.kind]}<span class="sr-only">, ${escapeHtml(formatDate(stop.date))}</span></span><span class="hx-stop-names">${escapeHtml(stop.item.label)}</span><span class="hx-stop-meta">${meta}</span></span>
    </a></li>`;
  };
  const moreHtml = rest.length
    ? `<li class="hx-stop hx-stop--more"><a href="/coming-soon/"><span class="hx-stop-more-count">+${rest.length}</span><span class="hx-stop-more-text">more coming</span></a></li>`
    : '';
  // Up to four side by side; five or six as two rows of three.
  const tiles = shown.length + (rest.length ? 1 : 0);
  return `<ol class="hx-stops" style="--stops:${tiles <= 4 ? tiles : 3}">${shown.map(stopHtml).join('')}${moreHtml}</ol>`;
}

// The featured products' heading and row. app.js redraws the inside of
// #hero-cards with the same markup (renderHeroCards), so keep in step.
// The featured products take turns: each visit to the homepage shows the
// next one (the count is kept in this browser). Runs straight after the
// tiles, before anything is painted, so nothing is seen to swap.
const FEATURED_TURN_SCRIPT = `<script>(function(){try{var c=document.querySelectorAll('#hero-cards [data-featured-turn]');if(c.length<2)return;var k='as-featured-turn',n=parseInt(localStorage.getItem(k),10);n=isNaN(n)?0:n+1;localStorage.setItem(k,String(n));for(var i=0;i<c.length;i++)c[i].hidden=i!==n%c.length;}catch(e){}})();</script>`;

// The row of tiles: the featured products, then the live tracker
// (siteStatsHtml, below) as the last tile.
function heroFeaturedInnerHtml(cardsHtml, statsHtml) {
  return `<div class="hx-head"><h2 class="hx-title tone-h">Featured <span class="tone-2">products.</span></h2><a class="hx-head-link" href="/products/?sort=days-desc">See all longest waits <span aria-hidden="true">&rarr;</span></a></div><div class="hero-stack-cards">${cardsHtml}${statsHtml || ''}</div>`;
}

function earningsPage({ earnings, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const today = new Date().toISOString().slice(0, 10);
  const next = nextEarnings(earnings, today);
  const past = (earnings || []).filter((e) => e !== next && e.report_date < today)
    .sort((a, b) => (a.report_date < b.report_date ? 1 : -1));
  const years = [...new Set(past.map((e) => e.fiscal_year))];
  const nextHtml = next
    ? `<section class="earnings-next-box">
  ${countdownHtml({ label: `Apple ${earningsQuarter(next)} results`, date: next.report_date, time: next.report_time || null, href: '#archive', kicker: 'Next results' })}
  <p class="earnings-next-note">${next.quarter_end ? `Covers the quarter that ended ${formatDate(next.quarter_end)}. ` : ''}${next.call_time ? `Apple discusses the results on a call at ${escapeHtml(next.call_time)}, streamed at <a href="https://investor.apple.com/" rel="noopener" target="_blank">investor.apple.com</a>.` : ''}</p>
</section>`
    : '';
  const row = (e) => `<tr>
      <th scope="row">${earningsQuarter(e)}</th>
      <td>${formatDate(e.report_date)}</td>
      <td>${e.quarter_end ? formatDate(e.quarter_end) : ''}</td>
      <td>${e.headline ? escapeHtml(e.headline) : ''}</td>
      <td>${e.press_release_url ? `<a href="${escapeHtml(e.press_release_url)}" rel="noopener" target="_blank">Press release <span aria-hidden="true">&#8599;</span></a>` : ''}</td>
    </tr>`;
  const archive = years.map((y) => `<h2 class="earnings-year tone-h">${twoTone('Fiscal ' + y)}</h2>
<div class="earnings-table-wrap"><table class="earnings-table">
  <thead><tr><th scope="col">Quarter</th><th scope="col">Results</th><th scope="col">Quarter ended</th><th scope="col">Headline</th><th scope="col"><span class="sr-only">Link</span></th></tr></thead>
  <tbody>${past.filter((e) => e.fiscal_year === y).map(row).join('')}</tbody>
</table></div>`).join('\n');
  const body = `
<div class="page-header-row">
  <h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Apple earnings'))}</h1>
  <a class="admin-edit-link" data-admin-href="/admin/" data-admin-label="Admin" style="display:none;"></a>
</div>
${pageStandardLine(pageContent, `<p class="page-intro">When Apple next reports its quarterly results, and every past quarter with a link to Apple&rsquo;s own press release.</p>`)}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
${nextHtml}
<div id="archive">${archive || '<p class="page-intro">No past results yet.</p>'}</div>
<p class="earnings-footnote">Apple&rsquo;s fiscal year ends in late September, so Q1 is the October to December holiday quarter. Figures are as Apple reported them.</p>`;
  return shell({
    title: 'Apple Sunset: Apple Earnings Dates & Results Archive',
    description: next
      ? `Apple reports ${earningsQuarter(next)} results on ${formatDate(next.report_date)}. Every past quarter's results date, headline figure and press release.`
      : 'Every Apple quarterly results date, headline figure and press release, newest first.',
    siteUrl,
    path: '/earnings/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

function siteStats(products) {
  const list = products || [];
  const today = new Date().toISOString().slice(0, 10);
  const onSale = list.filter(isOnSaleNow);
  let latest = null;
  onSale.forEach((p) => {
    (p.refresh_history || []).forEach((d) => {
      if (d <= today && d !== p.discontinued_date && (!latest || d > latest.date)) latest = { date: d, name: p.name, slug: p.slug };
    });
  });
  // Everything on sale that came out that same day: the tile names the
  // first (A to Z) and counts the rest ("iPhone 18 Pro +1").
  if (latest) {
    const sameDay = onSale.filter((p) => (p.refresh_history || []).indexOf(latest.date) !== -1)
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    if (sameDay.length) latest = { date: latest.date, name: sameDay[0].name, slug: sameDay[0].slug, others: sameDay.slice(1).map((p) => p.name) };
  }
  return {
    total: list.length,
    onSale: onSale.length,
    discontinued: list.filter((p) => p.discontinued).length,
    latest,
    latestDays: latest ? Math.round((new Date(today) - new Date(latest.date)) / 86400000) : null,
  };
}

// The live tracker, the last tile in the Featured products row: what the
// site tracks in big figures (each a link), how much of it is still on
// sale, and the time since Apple's last release. Must match
// siteStatsHtmlJS() in public/app.js.
function liveBarLatestHtml(latest, days) {
  const others = latest.others || [];
  const name = `${escapeHtml(latest.name)}${others.length ? ` <span class="live-bar-more" title="${escapeHtml('Also: ' + others.join(', '))}">+${others.length}</span>` : ''}`;
  // One product: its page. Several released together ("+2"): the
  // on sale list showing just those (app.js, ?released=). (It used
  // to go to the first of them only.)
  const href = others.length && latest.date ? `/products/?released=${escapeHtml(latest.date)}` : `/products/${escapeHtml(latest.slug)}/`;
  const lead = days === 0
    ? `<span class="live-tile-latest-count"><strong>New</strong> today</span> <span class="live-tile-latest-text">from Apple</span>`
    : `<span class="live-tile-latest-count"><strong data-count>${days}</strong> ${days === 1 ? 'day' : 'days'}</span> <span class="live-tile-latest-text">since Apple&rsquo;s last release</span>`;
  return `<a class="live-tile-latest" href="${href}">${lead} <span class="live-tile-latest-name">${name} <span class="live-tile-go" aria-hidden="true">&rarr;</span></span></a>`;
}
function siteStatsHtml(s) {
  if (!s || !s.total) return '';
  return `<nav class="live-tile" id="site-stats" aria-label="Apple Sunset at a glance">
    <span class="live-tile-sun" aria-hidden="true"></span>
    <p class="live-tile-head">Live tracker</p>
    <a class="live-tile-total" href="/a-z/"><strong data-count>${s.total}</strong> <span>Apple products tracked</span></a>
    <div class="live-tile-pair">
      <a href="/products/"><strong data-count>${s.onSale}</strong> <span>on sale now</span></a>
      <a href="/discontinued/"><strong data-count>${s.discontinued}</strong> <span>discontinued</span></a>
    </div>
    ${s.latest ? liveBarLatestHtml(s.latest, s.latestDays) : ''}
  </nav>`;
}

function homePage({ heroItems, overdueItems, categoryLinks, totalCount, galleryPicks, productsBySlug, activeEvent, dailyFact, pageContent, countdown, earningsNext, stats, banner, products, siteUrl, supabaseUrl, supabaseAnonKey }) {
  // The advertising banner (admin's Banner tab), just above the featured
  // products: nothing at all until a banner is set.
  let siteHost = '';
  try { siteHost = new URL(siteUrl).hostname; } catch (e) { /* no site address */ }
  // More than three banners: three show (the pinned ones, then others at
  // random), and the browser picks a fresh three on each visit.
  const bannerViews = FactsKit.bannerViews(banner, products || Object.values(productsBySlug || {}), Date.now(), siteHost);
  const bannerHtml = FactsKit.bannerHtml(FactsKit.bannerPick(bannerViews, Math.random), { pool: bannerViews });
  // The hero, "Up next" (see heroLaunchSpotHtml above): the spotlight is
  // the Apple Event when there is one (#hero-event, redrawn live by
  // app.js), else the next launch, else the next earnings; everything
  // after it goes in the "Coming up" strip; then the three featured
  // products (build.js picks them; app.js redraws #hero-cards).
  const stackItems = heroItems || [];
  const heroBoxes = stackItems.length;
  const eventBoxHtml = activeEvent ? eventHeroTileHtml(activeEvent, productsBySlug) : '';
  // The Featured tile holds every marked product, one showing: the
  // script after the section moves on to the next one on each visit
  // (FEATURED_TURN_SCRIPT). Must match renderHeroCards() in app.js.
  const featuredCardsHtml = stackItems.map((i) => (i.turns && i.turns.length > 1
    ? i.turns.map((t) => featuredCardHtml(t.product, t.status, productsBySlug, t.role, { hidden: t.product.slug !== i.product.slug })).join('\n')
    : featuredCardHtml(i.product, i.status, productsBySlug, i.role))).join('\n');
  const hasTurns = stackItems.some((i) => i.turns && i.turns.length > 1);
  const countdowns = groupCountdowns(countdown);
  const spotItem = !activeEvent && countdowns.length ? countdowns[0] : null;
  const spotHtml = spotItem ? heroLaunchSpotHtml(spotItem)
    : !activeEvent && earningsNext ? heroEarningsSpotHtml(earningsNext)
    : '';
  const railItems = (spotItem ? countdowns.slice(1) : countdowns)
    .flatMap((item) => (item.group && item.group.length > 1 ? item.group : [item]));
  const railHtml = heroRailHtml(railItems, activeEvent || spotItem ? earningsNext : null);

  // Pills on desktop, a native picker on mobile: thirteen families wrap
  // into five rows on a phone, and a scrolling row would hide most of
  // them off the edge.
  const categoryLinksHtml = categoryLinks && categoryLinks.length
    ? `<div class="filter-bar homepage-category-links">
  ${categoryLinks.map((c) => `<a class="filter-btn" href="/categories/${slugify(c.category)}/">${escapeHtml(c.category)} <span class="filter-btn-count">(${c.count})</span></a>`).join('\n')}
</div>
<details class="homepage-category-select">
  <summary>Browse by category</summary>
  <nav class="homepage-category-menu" aria-label="Browse by category">
    ${categoryLinks.map((c) => `<a href="/categories/${slugify(c.category)}/">${escapeHtml(c.category)} <span>${c.count}</span></a>`).join('\n')}
  </nav>
</details>`
    : '';

  const gallerySection = galleryPicks && galleryPicks.length
    ? `<section class="homepage-section homepage-section--divided">
  <h2 class="tone-h">${twoTone('From the gallery')}</h2>
  <div class="gallery-strip" id="gallery-strip">
    ${galleryPicks.map(galleryStripItemHtml).join('\n')}
  </div>
  <p class="see-all"><a href="/gallery/" class="intro-cta">Full gallery &rarr;</a></p>
</section>`
    : '';

  // The day's fact, picked by the build (FactsKit.pickDailyFact). app.js
  // re-renders it with the same FactsKit.dailyFactBoxHtml.
  const factSection = `<section class="homepage-section homepage-section--divided" id="fact-section" style="display:${dailyFact ? '' : 'none'};">
  <h2 class="tone-h">${twoTone('Did you know?')}</h2>
  <div class="fact-box" id="fact-box">
    ${FactsKit.dailyFactBoxHtml(dailyFact, (html) => sanitizeRichText(html, siteUrl))}
  </div>
</section>`;

  const body = `
<section class="intro-hero">
  <div class="hx">
    <div class="hx-words">
      <h1 class="intro-heading tone-h">${twoTone(pageHeading(pageContent, 'Apple Sunset'))}</h1>
      ${pageIntroHtml(pageContent, siteUrl, 'intro') || `<p class="intro-subtitle">Apple Sunset tracks how long it&rsquo;s been since every Apple product was last refreshed or discontinued.</p>
      <p class="intro-subtitle">See the latest refresh cycles, release timelines, and what&rsquo;s still current, all in one place.</p>`}
    </div>
    <section class="hx-upnext" aria-labelledby="hx-upnext-title">
      ${eventBoxHtml || spotHtml || railHtml ? '<div class="hx-head"><h2 class="hx-title tone-h" id="hx-upnext-title">Coming <span class="tone-2">up.</span></h2><a class="hx-head-link" href="/coming-soon/">Everything coming soon <span aria-hidden="true">&rarr;</span></a></div>' : ''}
      <div class="hx-event" id="hero-event">${eventBoxHtml}</div>
      ${spotHtml}
      ${railHtml}
    </section>
    ${bannerHtml}
    <section class="hx-featured" id="hero-cards" data-count="${heroBoxes}">${heroBoxes ? heroFeaturedInnerHtml(featuredCardsHtml, siteStatsHtml(stats)) : emptyState('products')}</section>${hasTurns ? FEATURED_TURN_SCRIPT : ''}
  </div>
</section>
${categoryLinksHtml}
${factSection}
${gallerySection}
${pageIntroHtml(pageContent, siteUrl, 'footer')}`;
  return shell({
    title: 'Apple Sunset: Apple Release Dates & Product Refresh Tracker',
    description: `Release dates, countdowns and days since the last update for ${totalCount} Apple products, with refresh cycles, release histories and every discontinued model.`,
    siteUrl,
    path: '/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    // facts-kit.js re-renders the day's fact and drafts its X post.
    scripts: [`<script src="${assetUrl('facts-kit.js')}" defer></script>`].concat(DEFAULT_SCRIPTS),
  });
}

// The little drawings on the search page: the built-in family shapes, so
// the row reads as one set (families' own uploaded icons vary in style).
const LINE_ICON_EXTRA = {
  Classic: '<rect x="11" y="6" width="18" height="24" rx="2.5"/><rect x="14.5" y="9.5" width="11" height="9" rx="1.5"/><path d="M21 23.5h4.5"/><path d="M13 34h14"/>',
  More: '<circle cx="12" cy="20" r="1.6"/><circle cx="20" cy="20" r="1.6"/><circle cx="28" cy="20" r="1.6"/>',
};
function lineIcon(key) {
  const shape = LINE_ICON_EXTRA[key] || CATEGORY_ICONS[key] || CATEGORY_ICONS.Other;
  return `<svg viewBox="0 0 40 40" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;
}

// A search field drawn to be noticed: a magnifying glass on orange, and
// a sunset-coloured edge. inputHtml is the field itself.
function searchBoxHtml(inputHtml, extraClass) {
  return `<div class="search-box${extraClass ? ' ' + extraClass : ''}"><span class="search-box-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg></span>${inputHtml}</div>`;
}

// The dividing line on the A to Z page: the logo's half sun between two rules.
const SUNSET_DIVIDER = `<div class="az-divider" aria-hidden="true"><span></span><svg viewBox="0 0 46 23" width="60" height="30"><defs><linearGradient id="az-sun" x2="0" y2="1"><stop stop-color="#ffd166"/><stop offset="1" stop-color="#f29a3b"/></linearGradient></defs><path d="M8 15.5a15 15 0 0 1 30 0z" fill="url(#az-sun)"/><path d="M2 21h42" stroke="#133f66" stroke-width="2.6" stroke-linecap="round"/></svg><span></span></div>`;

// Names in dictionary order, with the numbers in them read as numbers
// (iPhone 4 before iPhone 11).
const azOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;

// Every category, then every product, as thin alphabetical lists on one
// page, with a search over both (app.js). Rebuilt whenever a product is
// saved, so it has no live redraw of its own.
function azPage({ items, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const products = items.map((i) => i.product).sort((a, b) => azOrder(a.name, b.name));
  const families = {};
  products.forEach((p) => { if (p.category) (families[p.category] = families[p.category] || []).push(p); });
  const letters = {};
  products.forEach((p) => {
    const first = String(p.name).trim().charAt(0).toUpperCase();
    const key = /[A-Z]/.test(first) ? first : '#';
    (letters[key] = letters[key] || []).push(p);
  });
  const keys = Object.keys(letters).sort();
  const productRow = (p) => {
    const year = String(launchDate(p) || '').slice(0, 4);
    return `<li data-search="${escapeHtml([p.name, p.category, year].filter(Boolean).join(' '))}"><a href="/products/${p.slug}/"><span class="az-name">${escapeHtml(p.name)}${isOnSaleNow(p) ? '<span class="sr-only"> (on sale now)</span>' : ''}</span>${isOnSaleNow(p) ? '<span class="az-dot" title="On sale now"></span>' : p.discontinued ? '' : '<span class="az-soon">Soon</span>'}${year ? `<span class="az-year">${year}</span>` : ''}</a></li>`;
  };
  const body = `
<h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Products A to Z'))}</h1>
${pageStandardLine(pageContent, '<p class="page-intro">Every category and every product on the site, on one page, in alphabetical order.</p>')}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
<div class="az-search" role="search">
  ${searchBoxHtml('<input type="search" id="az-search" class="search-input" placeholder="Find a category or product…" aria-label="Find a category or product" autocomplete="off">', 'search-box--large')}
  <p class="az-count" id="az-count" role="status">${products.length} products in ${Object.keys(families).length} categories</p>
</div>
<p class="page-intro" id="az-none" hidden>Nothing matches that. Try fewer letters.</p>
<section class="az-section" data-az-section aria-labelledby="az-categories">
  <h2 class="tone-h" id="az-categories">Categories</h2>
  <ul class="az-list az-list--categories">
    ${Object.keys(families).sort(azOrder).map((c) => `<li data-search="${escapeHtml(c)}"><a href="/categories/${slugify(c)}/"><span class="az-icon">${categoryIcon(c, 18)}</span><span class="az-name">${escapeHtml(c)}</span><span class="az-year">${families[c].length}</span></a></li>`).join('\n    ')}
  </ul>
</section>
${SUNSET_DIVIDER}
<section class="az-section" data-az-section aria-labelledby="az-products">
  <div class="az-head">
    <h2 class="tone-h" id="az-products">All <span class="tone-2">products.</span></h2>
    <p class="az-key"><span class="az-dot"></span> On sale now</p>
    <nav class="az-letters" aria-label="Jump to a letter">${keys.map((k) => `<a href="#az-${k === '#' ? 'other' : k.toLowerCase()}">${k}</a>`).join('')}</nav>
  </div>
  ${keys.map((k) => `<div class="az-group" data-az-group id="az-${k === '#' ? 'other' : k.toLowerCase()}">
    <h3 class="az-letter">${k}</h3>
    <ul class="az-list">
      ${letters[k].map(productRow).join('\n      ')}
    </ul>
  </div>`).join('\n  ')}
</section>
${pageIntroHtml(pageContent, siteUrl, 'footer')}`;
  return shell({
    title: 'Apple Sunset: Every Apple Product, A to Z',
    description: `All ${products.length} Apple products on the site in ${Object.keys(families).length} categories, current and discontinued, in one alphabetical list you can search.`,
    siteUrl,
    path: '/a-z/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

// What Apple sells today. (What is still to come is on Coming soon, and
// everything there has ever been on the A to Z.) The A to Z link carries
// whatever has been typed in the search (app.js).
function onSalePage({ items, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const head = `
<h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Currently on sale'))}</h1>`;
  const body = items.length
    ? `${head}
${pageStandardLine(pageContent, '<p class="page-intro">The products Apple sells today, and how long each has gone without an update.</p>')}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
<div class="browse-panel">
  <div class="browse-tools">
    ${searchBoxHtml('<input type="search" id="search-input" class="search-input" placeholder="Search what’s on sale…" aria-label="Search products on sale" autocomplete="off">')}
    ${sortSelect(PRODUCT_SORT_OPTIONS)}
  </div>
</div>
<p class="browse-index-link">Looking for something older? <a href="/a-z/" data-az-link>Search every product, A to Z <span aria-hidden="true">&rarr;</span></a></p>
<h2 id="sort-heading" class="sort-heading">Longest since a refresh first</h2>
<p id="no-results" class="page-intro" style="display:none;">Nothing on sale matches that. It may be discontinued: <a href="/a-z/" data-az-link>search every product</a>.</p>
<div class="card-grid product-list" id="grid" data-mode="onsale">
  ${items.map((i) => cardHtml(i.product, i.status)).join('\n')}
</div>
<div id="pagination" class="pagination"></div>
${pageIntroHtml(pageContent, siteUrl, 'footer')}`
    : `${head}
${emptyState('products')}`;
  return shell({
    title: 'Apple Sunset: Apple Products Currently on Sale',
    description: `Apple products on sale today${items.length ? ` (${items.length} of them)` : ''}, with how long it has been since each was last updated.`,
    siteUrl,
    path: '/products/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

function discontinuedPage({ items, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const decades = [...new Set(items.map((p) => p.discontinued_date ? `${Math.floor(new Date(p.discontinued_date).getFullYear() / 10) * 10}s` : '').filter(Boolean))].sort();
  const decadeCounts = decades.map((d) => items.filter((p) => p.discontinued_date && `${Math.floor(new Date(p.discontinued_date).getFullYear() / 10) * 10}s` === d).length);
  const body = items.length
    ? `
<h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Discontinued products'))}</h1>
${pageStandardLine(pageContent, `<p class="page-intro">The products Apple no longer sells, when they launched, when they went, and what took their place.</p>`)}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
<div class="controls-row">
  <input type="search" id="search-input" class="search-input" placeholder="Search discontinued products…" aria-label="Search discontinued products">
  ${sortSelect(DISCONTINUED_SORT_OPTIONS)}
</div>
${filterBar('decade', decades, null, decadeCounts, items.length)}
<p id="no-results" class="page-intro" style="display:none;">No products match your search.</p>
<div class="card-grid product-list" id="grid" data-mode="discontinued">
  ${items.map((p) => cardHtml(p, null)).join('\n')}
</div>
<div id="pagination" class="pagination"></div>`
    : `
<h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Discontinued products'))}</h1>
<p class="page-intro">No discontinued products yet.</p>`;
  return shell({
    title: 'Apple Sunset: Discontinued Apple Products',
    description: 'An archive of the Apple products that have been discontinued: when they launched, when they went, how long they lasted, and what replaced them.',
    siteUrl,
    path: '/discontinued/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

// --- Coming soon: every product with a release date still to come ---

// { date, products } for each launch day still ahead (today included, so
// a launch-day visit sees it arrive), soonest first. Products sharing a
// day share an entry. A product's coming date is its newest release
// when that is still ahead, as its own page and badge show it.
function comingSoonGroups(products, today) {
  const day = today || new Date().toISOString().slice(0, 10);
  // One group per launch day, whatever time each product lands: the
  // group's clock counts to the earliest, and when the day's products
  // have different times (mixedTimes) each shows its own.
  const byDay = {};
  (products || []).forEach((p) => {
    if (p.discontinued) return;
    const due = (p.refresh_history || []).slice().sort().pop();
    if (!due || due < day) return;
    (byDay[due] = byDay[due] || { date: due, products: [] }).products.push(p);
  });
  return Object.values(byDay)
    .map((g) => {
      const at = (p) => { const ms = comingTargetMs(g.date, p.release_time || null); return isNaN(ms) ? Infinity : ms; };
      const first = g.products.slice().sort((a, b) => at(a) - at(b))[0];
      const time = first.release_time || null;
      const mixedTimes = new Set(g.products.map((p) => p.release_time || '')).size > 1;
      return { ...g, time, mixedTimes, at: comingTargetMs(g.date, time), products: g.products.sort((a, b) => a.name.localeCompare(b.name)) };
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// The moment a release lands: its release time ("9am ET") when it has
// one, else 8am UK on the day.
function comingTargetMs(date, time) {
  return time ? FactsKit.eventStartMs({ event_date: date, event_time: time }) : Date.parse(date + 'T07:00:00Z');
}

// The day in full ("Friday 30 October 2026"); a month or year alone
// (an expected date) as the site writes it elsewhere.
// "6 November 2026"
function longDayText(date) {
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function comingDateText(date) {
  if (datePrecision(date) !== 'day') return formatDate(date);
  const d = new Date(date + 'T12:00:00Z');
  const part = (o) => d.toLocaleDateString('en-GB', Object.assign({ timeZone: 'UTC' }, o));
  return `${part({ weekday: 'long' })} ${part({ day: 'numeric' })} ${part({ month: 'long' })} ${part({ year: 'numeric' })}`;
}

// The clock: ticks in app.js (data-countdown, to 8am UK on the day, as
// the homepage countdown does); whole days until then.
function comingClockHtml(date, time, href) {
  const target = comingTargetMs(date, time);
  const days = Math.max(0, Math.floor((target - Date.now()) / 86400000));
  return target <= Date.now()
    ? doneBadgeHtml('🎉 Available now', href)
    : `<span class="countdown-unit"><span class="countdown-value">${days}</span> <span class="countdown-unit-label">${days === 1 ? 'day' : 'days'}</span></span>`;
}

// How far off a launch day is ("in 10 days", "tomorrow"), kept current in
// the browser by app.js. Only for an exact day.
function comingAwayHtml(date) {
  if (datePrecision(date) !== 'day') return '';
  const away = FactsKit.daysUntilText(date);
  return away ? `<span class="coming-away"> &middot; <span data-days-until="${escapeHtml(date)}">${escapeHtml(away)}</span></span>` : '';
}

// Pre-orders still to open for a coming release: when, as a line.
function comingPreorderHtml(product, date) {
  const info = (product.generation_details && product.generation_details[date]) || {};
  const today = new Date().toISOString().slice(0, 10);
  if (!info.preorder || info.preorder < today) return '';
  return `<span class="coming-card-preorder">Pre-orders ${escapeHtml(formatDate(info.preorder))}${product.preorder_time ? ` &middot; ${timeWithUk(info.preorder, product.preorder_time)}` : ''}</span>`;
}

// What the clock turns into on the day (app.js, data-done-*).
function comingDoneAttrs(date) {
  return `data-done-kicker="Launch day" data-done-text="🎉 Available now" data-done-date="Released ${escapeHtml(formatDate(date))}"`;
}

// Sort for the Coming soon page. Soonest first is the default; app.js
// does the sorting in the page. Only shown once there are three products
// or more on at least two launch days: with one day there is nothing to
// put in a different order. (There was a "Show" row of family pills too:
// with only ever a handful of products coming, each pill pointed at one
// you could already see, so it went.)
const COMING_SORTS = [['soon', 'Soonest first'], ['late', 'Latest first'], ['az', 'A\u2013Z'], ['family', 'By family']];
function comingControlsHtml(groups) {
  const all = groups.flatMap((g) => g.products);
  if (all.length < 3 || groups.length < 2) return '';
  const chip = (attr, value, label, on) => `<button type="button" class="coming-chip${on ? ' is-on' : ''}" ${attr}="${escapeHtml(value)}" aria-pressed="${on ? 'true' : 'false'}">${escapeHtml(label)}</button>`;
  return `<div class="coming-controls" data-coming-controls>
  <div class="coming-control-group" role="group" aria-label="Sort">
    <span class="coming-control-label">Sort</span>
    <div class="coming-chips">${COMING_SORTS.map(([v, l], i) => chip('data-coming-sort', v, l, i === 0)).join('')}</div>
  </div>
</div>`;
}

// The picture for an empty Coming soon page: the sun going down over an
// empty horizon, in the site's own sunset colours, as wide as the page.
// Drawn here (an SVG, moved gently by styles.css) rather than a GIF, so
// it is sharp on every screen, a few hundred bytes, and still when a
// visitor asks for less motion. The scene is wide (1200 x 340) with the
// sun in the middle: a laptop shows all of it, and a narrower screen
// (tablet, phone) shows the middle of it at the same height, the sides
// trimmed (preserveAspectRatio "slice"), so the sun is never squashed.
function comingEmptyArtHtml() {
  const HORIZON = 222;
  const glints = [[234, 168], [249, 128], [265, 92], [282, 60], [300, 34]];
  const stars = [[46, 44, 1.5], [128, 92, 1.1], [205, 30, 1.6], [286, 74, 1.2], [352, 38, 1.4], [418, 96, 1.1], [476, 26, 1.6], [545, 58, 1.2], [662, 34, 1.4], [731, 84, 1.1], [790, 22, 1.6], [858, 66, 1.2], [934, 40, 1.5], [1012, 96, 1.1], [1088, 30, 1.6], [1160, 72, 1.2]];
  // Thin clouds catching the light, out to the sides.
  const clouds = [[70, 148, 250, 6], [150, 163, 150, 5], [300, 132, 120, 4], [860, 138, 260, 6], [930, 154, 160, 5], [800, 168, 110, 4]];
  const birds = (y) => `<g transform="translate(0 ${y})" fill="none" stroke="#102a43" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M0 0q4-5 8 0q4-5 8 0"/><path d="M24 12q3-4 6 0q3-4 6 0"/><path d="M-20 16q3-4 6 0q3-4 6 0"/></g>`;
  return `<svg class="coming-empty-svg" viewBox="0 0 1200 340" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="ce-sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${HORIZON}"><stop offset="0" stop-color="#0f2238"/><stop offset="0.45" stop-color="#1b4468"/><stop offset="0.78" stop-color="#2f74a6"/><stop offset="1" stop-color="#8fc0de"/></linearGradient>
    <linearGradient id="ce-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd166"/><stop offset="1" stop-color="#f29a3b"/></linearGradient>
    <linearGradient id="ce-sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#173a5a"/><stop offset="1" stop-color="#0b1a2c"/></linearGradient>
    <radialGradient id="ce-glow"><stop offset="0" stop-color="#ffc46b" stop-opacity="0.55"/><stop offset="1" stop-color="#ffc46b" stop-opacity="0"/></radialGradient>
    <clipPath id="ce-above"><rect width="1200" height="${HORIZON}"/></clipPath>
  </defs>
  <rect width="1200" height="${HORIZON}" fill="url(#ce-sky)"/>
  <g fill="#fff">${stars.map(([x, y, r]) => `<circle class="ce-star" cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>
  <g clip-path="url(#ce-above)">
    <ellipse cx="600" cy="205" rx="430" ry="200" fill="url(#ce-glow)"/>
    <g fill="#cfe6f3" opacity="0.26">${clouds.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}"/>`).join('')}</g>
    <g class="ce-sun">
      <circle cx="600" cy="190" r="96" fill="url(#ce-sun)"/>
    </g>
    <g class="ce-birds">${birds(118)}</g>
    <g class="ce-birds ce-birds--two">${birds(88)}</g>
  </g>
  <rect y="${HORIZON}" width="1200" height="${340 - HORIZON}" fill="url(#ce-sea)"/>
  <rect y="${HORIZON - 0.5}" width="1200" height="1" fill="#ffd9a0" opacity="0.55"/>
  <g fill="#ff9d47">${glints.map(([y, w]) => `<rect class="ce-glint" x="${600 - w / 2}" y="${y}" width="${w}" height="5" rx="2.5"/>`).join('')}</g>
</svg>`;
}

// Products released in the last 30 days (not discontinued), newest
// first: the "Just launched" row on an empty Coming soon page.
function justLaunchedProducts(products, today) {
  const day = today || new Date().toISOString().slice(0, 10);
  const since = new Date(Date.parse(day + 'T12:00:00Z') - 30 * 86400000).toISOString().slice(0, 10);
  return (products || [])
    .filter((p) => !p.discontinued)
    .map((p) => ({ product: p, date: (p.refresh_history || []).filter((d) => datePrecision(d) === 'day' && d <= day).sort().pop() }))
    .filter((x) => x.date && x.date >= since)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.product.name.localeCompare(b.product.name)));
}

function comingSoonPage({ products, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const groups = comingSoonGroups(products);
  const exact = (g) => datePrecision(g.date) === 'day';
  let body;
  if (!groups.length) {
    // Nothing to count down to: the picture, as wide as the page, and a
    // line saying so, then anything that came out in the last 30 days
    // (the same tiles, each with its "Did you know?").
    const launched = justLaunchedProducts(products);
    const launchedTile = ({ product: p, date }) => {
      const fact = FactsKit.leadSentences(FactsKit.plainText(p.did_you_know), 170) || FactsKit.productFactCandidates(p, products)[0] || '';
      return `<a class="coming-tile" href="/products/${p.slug}/">
      <span class="coming-tile-main">
        <span class="coming-tile-icon">${productIcon(p, 44)}</span>
        <span class="coming-tile-text">
          <span class="coming-tile-name">${escapeHtml(p.name)}</span>
          <span class="coming-tile-family">${escapeHtml(p.category || '')}</span>
          <span class="coming-tile-date">Released ${escapeHtml(formatDate(date))}</span>
          ${p.price ? `<span class="coming-tile-meta">From ${escapeHtml(formatPrice(p.price))}</span>` : ''}
        </span>
        <span class="coming-tile-go" aria-hidden="true">&rsaquo;</span>
      </span>
      ${fact ? `<span class="coming-tile-fact"><span class="coming-tile-fact-label">Did you know?</span> <span class="coming-tile-fact-text">${escapeHtml(fact)}</span></span>` : ''}
    </a>`;
    };
    body = `
<h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Coming soon'))}</h1>
${pageIntroHtml(pageContent, siteUrl, 'intro')}
<section class="coming-empty" aria-labelledby="coming-empty-title">
  <div class="coming-empty-art">${comingEmptyArtHtml()}</div>
  <div class="coming-empty-copy">
    <h2 class="coming-empty-title tone-h" id="coming-empty-title">${twoTone('Nothing on the horizon just yet')}</h2>
    <p class="coming-empty-text">No Apple product has a release date at the moment. When Apple announces one, it shows here with a countdown to the day it reaches shops.</p>
    <p class="coming-empty-cta"><a class="intro-cta" href="/events/">See Apple Events</a></p>
  </div>
</section>
${launched.length ? `<section class="coming-day coming-day--plain coming-launched" aria-labelledby="coming-launched-title">
  <header class="coming-day-head">
    <div class="coming-day-when">
      <span class="coming-day-kicker">Just launched</span>
      <h2 class="coming-day-date" id="coming-launched-title">Out in the last 30 days</h2>
    </div>
  </header>
  <div class="coming-tiles">
    ${launched.map(launchedTile).join('\n    ')}
  </div>
</section>` : ''}
${pageIntroHtml(pageContent, siteUrl, 'footer')}`;
  } else {
    // One panel per launch day, soonest first: a header with the date and
    // the day's one countdown clock, then a tile for each product landing
    // that day. The clock counts to the day's first product; when their
    // times differ (mixedTimes), each tile says its own.
    let order = 0;
    // When the whole day was announced together, the header says so once;
    // otherwise each tile gives its own announcement date.
    const sharedAnnounced = (g) => {
      const dates = g.products.map((p) => upcomingExtras(p).announced || '');
      return dates[0] && dates.every((d) => d === dates[0]) ? dates[0] : null;
    };
    const tileHtml = (p, g, flat) => {
      const extras = upcomingExtras(p);
      const ownTime = exact(g) && p.release_time && (flat || g.mixedTimes) ? timeWithUk(g.date, p.release_time) : '';
      const meta = [
        ownTime,
        extras.announced && (flat || !sharedAnnounced(g)) ? `Announced ${escapeHtml(formatDate(extras.announced))}` : '',
        p.price ? `From ${escapeHtml(formatPrice(p.price))}` : '',
      ].filter(Boolean);
      // A "Did you know?" on every tile, with nothing to fill in: the
      // product's own fact (as plain text, whole sentences only, never
      // cut mid-sentence; all of it is on its page), or one worked out
      // from its dates (FactsKit.comingFact).
      const fact = FactsKit.leadSentences(FactsKit.plainText(p.did_you_know), 170) || FactsKit.comingFact(p, products);
      return `<a class="coming-tile" href="/products/${p.slug}/" data-order="${order++}" data-name="${escapeHtml(p.name.toLowerCase())}" data-family="${escapeHtml(p.category || '')}">
      <span class="coming-tile-main">
        <span class="coming-tile-icon">${productIcon(p, 44)}</span>
        <span class="coming-tile-text">
          <span class="coming-tile-name">${escapeHtml(p.name)}</span>
          <span class="coming-tile-family">${escapeHtml(p.category || '')}</span>
          ${flat ? `<span class="coming-tile-date">${exact(g) ? 'Coming ' : 'Expected '}${escapeHtml(formatDate(g.date))}${comingAwayHtml(g.date)}</span>` : ''}
          ${meta.length ? `<span class="coming-tile-meta">${meta.join(' &middot; ')}</span>` : ''}
          ${comingPreorderHtml(p, g.date)}
        </span>
        <span class="coming-tile-go" aria-hidden="true">&rsaquo;</span>
      </span>
      ${fact ? `<span class="coming-tile-fact"><span class="coming-tile-fact-label">Did you know?</span> <span class="coming-tile-fact-text">${escapeHtml(fact)}</span></span>` : ''}
    </a>`;
    };
    // Under the date: the time, when the day's products share one, and
    // when they were announced, when they share that. (How far off it is
    // is the clock's job.)
    const dayNoteHtml = (g) => {
      const parts = [
        exact(g) && g.time && !g.mixedTimes ? timeWithUk(g.date, g.time) : '',
        sharedAnnounced(g) ? `Announced ${escapeHtml(formatDate(sharedAnnounced(g)))}` : '',
      ].filter(Boolean);
      return parts.length ? `<span class="coming-day-note">${parts.join(' &middot; ')}</span>` : '';
    };
    const dayHtml = (g, gi) => `<section class="coming-day${gi === 0 ? ' coming-day--next' : ''}${exact(g) ? '' : ' coming-day--expected'}" data-coming-day data-order="${gi}"${exact(g) ? ` data-countdown="${escapeHtml(g.date)}"${g.time ? ` data-countdown-time="${escapeHtml(g.time)}"` : ''} ${comingDoneAttrs(g.date)}` : ''}>
  <header class="coming-day-head">
    <div class="coming-day-when">
      <span class="coming-day-kicker countdown-label">${gi === 0 ? 'Next to launch' : 'Also on the way'}</span>
      <h2 class="coming-day-date countdown-date">${exact(g) ? '' : 'Expected '}${escapeHtml(comingDateText(g.date))}</h2>
      ${dayNoteHtml(g)}
    </div>
    ${exact(g) ? `<span class="coming-clock${gi === 0 ? '' : ' coming-clock--small'}" data-countdown-clock role="timer">${comingClockHtml(g.date, g.time)}</span>` : ''}
  </header>
  <div class="coming-tiles">
    ${g.products.map((p) => tileHtml(p, g, false)).join('\n    ')}
  </div>
</section>`;
    const daysHtml = groups.map(dayHtml).join('\n');
    // The same products again, each with its own date, for the A–Z and
    // by-family sorts (app.js shows one view or the other).
    order = 0;
    const flatHtml = groups.flatMap((g) => g.products.map((p) => tileHtml(p, g, true))).join('\n  ');
    body = `
<h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Coming soon'))}</h1>
${pageStandardLine(pageContent, '<p class="page-intro">Every Apple product with a release date still to come, soonest first, counting down to the day it reaches shops.</p>')}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
${comingControlsHtml(groups)}
<div class="coming-days" data-coming-days>
${daysHtml}
</div>
<h2 class="coming-flat-title" hidden>Everything coming soon</h2>
<div class="coming-tiles coming-tiles--flat" data-coming-flat hidden>
  ${flatHtml}
</div>
${pageIntroHtml(pageContent, siteUrl, 'footer')}`;
  }
  const names = groups.flatMap((g) => g.products.map((p) => p.name));
  return shell({
    title: 'Apple Sunset: Upcoming Apple Products & Release Dates',
    description: names.length
      ? `Countdowns to Apple's next releases: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ' and more' : ''}.`
      : 'Countdowns to Apple products with a release date still to come.',
    siteUrl,
    path: '/coming-soon/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    // facts-kit.js: keeps the "in 10 days" notes current (app.js).
    scripts: [`<script src="${assetUrl('facts-kit.js')}" defer></script>`].concat(DEFAULT_SCRIPTS),
  });
}

// How far off an estimated date is, in words. Keep in step with
// aboutHowLongJS() in app.js.
function aboutHowLong(ms) {
  const months = Math.round((ms - Date.now()) / 86400000 / 30.44);
  if (months < 1) return 'within a month';
  if (months < 24) return `in about ${plural(months, 'month', 'months')}`;
  return `in about ${Math.round(months / 12)} years`;
}

// The mark on a line whose expected date has passed: the sun gone down.
const CROW_PAST_SUN = '<svg class="crow-past-sun" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M5.5 14.5a6.500 6.500 0 0 1 13 0z" fill="#f68b2c"/><path d="M2.500 14.500h19M7 19h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

// One row per family still going on the Next expected page. Where a product row asks
// "how long has it been?", this asks "what's next for the family?": the
// latest release, a New tag for 30 days after one, and when the next is
// due, from the same family-wide average gap the category page quotes.
// Keep in step with categoryRowHtmlJS() in app.js, which redraws the list
// in the browser, so the day counts are right between publishes.
function categoryRowHtml({ category, items }) {
  const today = new Date().toISOString().slice(0, 10);
  const products = items.map((i) => i.product);
  const current = products.filter((p) => !p.discontinued);
  const total = products.length;
  const gone = total - current.length;
  const past = Array.from(new Set(products.flatMap((p) => p.refresh_history || []))).filter((d) => d <= today).sort();
  const lastDate = past[past.length - 1] || null;
  const cad = familyCadence(items);
  const sinceLast = lastDate ? Math.round((new Date(today) - new Date(lastDate)) / 86400000) : null;
  const isNew = sinceLast != null && sinceLast <= 30;

  let latest = 'No releases recorded yet';
  if (lastDate) {
    const names = products.filter((p) => (p.refresh_history || []).indexOf(lastDate) !== -1).map((p) => p.name).sort((a, b) => a.localeCompare(b));
    const who = names.length > 2 ? `${names[0]} and ${names.length - 1} others` : names.join(' and ');
    const ago = `<span class="crow-nowrap">${sinceLast === 0 ? 'today' : `${sinceLast.toLocaleString('en-GB')} ${sinceLast === 1 ? 'day' : 'days'} ago`}</span>`;
    latest = `Latest: <strong>${escapeHtml(who)}</strong> &middot; ${ago}`;
  }
  const count = gone === 0 ? plural(total, 'product', 'products')
    : `${plural(total, 'product', 'products')} &middot; ${gone} discontinued`;

  const monthYear = (ms) => new Date(ms).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', timeZone: 'UTC' });
  const upcoming = current.flatMap((p) => p.refresh_history || []).filter((d) => d > today).sort()[0];
  let next;
  if (upcoming) {
    next = { kind: 'coming', value: formatDate(upcoming), caption: 'date announced' };
  } else if (!cad || cad.releases < 3) {
    // One gap is not a pattern: a date needs three releases behind it.
    next = { kind: 'early', value: 'Too early to tell', caption: `${plural(past.length, 'release', 'releases')} on record` };
  } else {
    const due = new Date(lastDate).getTime() + cad.avg * 86400000;
    const why = `Based on ${cad.releases} release dates, about every ${plural(cad.avg, 'day', 'days')}`;
    if (due > new Date(today).getTime()) next = { kind: 'next', value: monthYear(due), caption: aboutHowLong(due), why };
    else if (sinceLast <= cad.avg * 1.25) next = { kind: 'due', value: 'Due now', caption: `expected ${monthYear(due)}`, why };
    else next = { kind: 'overdue', value: 'Overdue', caption: `was expected ${monthYear(due)}`, why };
  }
  // Sort keys for the search and sort controls above the list.
  const nextAt = next.kind === 'coming' ? new Date(upcoming).getTime()
    : next.kind === 'next' || next.kind === 'due' || next.kind === 'overdue' ? new Date(lastDate).getTime() + cad.avg * 86400000 : '';
  const sortData = `data-name="${escapeHtml(category)}" data-search="${escapeHtml([category].concat(products.map((p) => p.name)).join(' '))}" data-next="${nextAt}" data-latest="${lastDate ? new Date(lastDate).getTime() : ''}"`;
  // A line whose expected date has passed is marked: a tinted row and the
  // sun gone down beside the words.
  const datePassed = next.kind === 'due' || next.kind === 'overdue';
  const html = `<a class="crow${datePassed ? ` crow--${next.kind}` : ''}" href="/categories/${slugify(category)}/" data-category="${escapeHtml(category)}" ${sortData}>
  <span class="crow-icon">${categoryIcon(category, 28)}</span>
  <span class="crow-main">
    <span class="crow-name">${escapeHtml(category)}${isNew ? ' <span class="crow-new">New</span>' : ''}</span>
    <span class="crow-latest">${latest}</span>
    <span class="crow-count">${count}</span>
  </span>
  <span class="crow-next crow-next--${next.kind}"${next.why ? ` title="${escapeHtml(next.why)}"` : ''}><span class="crow-next-value">${datePassed ? CROW_PAST_SUN : ''}${escapeHtml(next.value)}</span><span class="crow-next-caption">${escapeHtml(next.caption)}</span></span>
</a>`;
  return { category, nextAt, html };
}

// When each line still going is next due, soonest first. Lines that have
// ended are on the A to Z. (It was at /categories/, from when it listed
// every category; build.js redirects that. Each category's own page is
// still under /categories/.)
function nextExpectedPage({ groups, pageContent, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const rows = groups.filter((g) => g.items.some((i) => !i.product.discontinued)).map(categoryRowHtml)
    .sort((a, b) => (a.nextAt === '' ? Infinity : a.nextAt) - (b.nextAt === '' ? Infinity : b.nextAt) || a.category.localeCompare(b.category));
  const body = `
<h1 class="tone-h">${twoTone(pageHeading(pageContent, 'Next expected'))}</h1>
${pageStandardLine(pageContent, `<p class="page-intro">When each Apple product line is next due an update, soonest first. These are our estimates from past releases, not dates from Apple.</p>`)}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
<div class="browse-panel">
  <div class="browse-tools">
    ${searchBoxHtml('<input type="search" id="category-search" class="search-input" placeholder="Find a product line…" aria-label="Find a product line" autocomplete="off">')}
    <span class="sort-select-wrap"><select id="category-sort" class="sort-select" aria-label="Sort product lines">
      <option value="next">Expected soonest</option>
      <option value="wait">Longest since a release</option>
      <option value="latest">Most recently updated</option>
      <option value="name">A to Z</option>
    </select></span>
  </div>
</div>
<p id="category-no-results" class="page-intro category-no-results" hidden>No line still being made matches that. It may have ended: <a href="/a-z/" data-az-link>search every product</a>.</p>
<div class="category-list" id="category-list">${rows.map((r) => r.html).join('\n')}</div>
<p class="category-list-note">Each estimate is the line&rsquo;s latest release plus its average gap between releases, given only once a line has had at least three. Once Apple announces a date, that shows instead. Lines that have ended are on the <a href="/a-z/">A to Z</a>.</p>
${pageIntroHtml(pageContent, siteUrl, 'footer')}`;
  return shell({
    title: 'Apple Sunset: When Is the Next Apple Release Expected?',
    description: 'When the next iPhone, iPad, Mac, Apple Watch, AirPods and more are expected, estimated from how often Apple has updated each line.',
    siteUrl,
    path: '/next-expected/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

// One product on a family page, as a card-like row. Under its name: when
// it was on sale and for how long, and for a discontinued product a
// small bar showing its time on sale against the longest-lived in the
// family (longest, in days). Must match leagueRowHtmlJS() in app.js.
function leagueRowHtml(product, statusInfo, rank, endOfLine, longest, familyCycle) {
  const status = productStatusKey(product);
  const launch = launchDate(product);
  const days = statusInfo && status === 'current' ? statusInfo.daysSince : '';
  const launchTs = launch ? new Date(launch).getTime() : '';
  const discTs = product.discontinued && product.discontinued_date ? new Date(product.discontinued_date).getTime() : '';
  const lifespanDays = launch && product.discontinued && product.discontinued_date ? daysBetween(launch, product.discontinued_date) : '';
  const decade = product.discontinued && product.discontinued_date ? `${Math.floor(new Date(product.discontinued_date).getFullYear() / 10) * 10}s` : '';
  const today = new Date().toISOString().slice(0, 10);
  let sub = '';
  if (product.discontinued) {
    sub = launch && product.discontinued_date && lifespanDays > 0
      ? `On sale for ${lifespanText(launch, product.discontinued_date)}`
      : launch ? `Released ${formatDate(launch)}` : '';
  } else if (launch) {
    sub = launch > today ? `Arrives ${formatDate(launch)}` : `On sale since ${formatDate(launch)}`;
  }
  const share = lifespanDays > 0 && longest > 0 ? Math.max(4, Math.round((lifespanDays / longest) * 100)) : 0;
  let meter = share ? `<span class="league-meter" aria-hidden="true"><span class="league-meter-fill" style="width:${share}%"></span></span>` : '';
  // On sale: how far it is through the usual gap between updates (its
  // own when it has had more than one release, else the family's), in
  // the colour of its state, with the usual gap beside it.
  const cycle = status === 'current' && statusInfo && launch && launch <= today ? (statusInfo.hasCycle ? statusInfo.avgCycleDays : familyCycle || 0) : 0;
  if (cycle > 0) {
    const through = statusInfo.daysSince / cycle;
    const tone = through < 0.5 ? 'fresh' : through < 1 ? 'aging' : 'overdue';
    meter = `<span class="league-cycle"><span class="league-meter league-meter--${tone}" aria-hidden="true"><span class="league-meter-fill" style="width:${Math.max(4, Math.min(100, Math.round(through * 100)))}%"></span></span><span class="league-cycle-note">Updated about every ${cycle.toLocaleString('en-GB')} days</span></span>`;
  }
  return `<tr class="league-row${status === 'discontinued' ? ' league-row--discontinued' : ''}${endOfLine ? ' league-row--end' : ''}" data-href="/products/${product.slug}/" data-category="${escapeHtml(product.category)}" data-status="${status}" data-days="${days}" data-wait="${days !== '' ? statusInfo.ratio.toFixed(3) : ''}" data-launch="${launchTs}" data-discontinued="${discTs}" data-lifespan="${lifespanDays}" data-decade="${decade}">
  <td class="league-rank">${rank}</td>
  <td class="league-name"><a href="/products/${product.slug}/" class="league-name-link">${productIcon(product, 28)}<div class="league-name-words"><span>${escapeHtml(product.name)}</span>${sub ? `<small class="league-sub">${sub}${meter}</small>` : ''}</div></a></td>
  <td class="league-status">${productBadge(product, statusInfo)}${endOfLine ? ' <span class="badge badge--end">End of the line</span>' : ''}</td>
  <td class="league-launch">${launch ? formatDate(launch) : '—'}</td>
  <td class="league-price${product.price ? '' : ' league-price--none'}">${product.price ? escapeHtml(formatPrice(product.price)) : '—'}</td>
</tr>`;
}

// The longest any discontinued product in a list was on sale, in days.
function longestLifespan(products) {
  return (products || []).reduce((max, p) => {
    const launch = launchDate(p);
    const d = launch && p.discontinued && p.discontinued_date ? daysBetween(launch, p.discontinued_date) : 0;
    return d > max ? d : max;
  }, 0);
}

function leagueTableHtml(items, category) {
  const longest = longestLifespan(items.map((i) => i.product));
  const cadence = familyCadence(items);
  const familyCycle = cadence ? cadence.avg : 0;
  return `<table class="league-table" id="grid" data-mode="category" data-category-name="${escapeHtml(category)}">
  <thead>
    <tr>
      <th class="league-rank">#</th>
      <th class="league-name">Product</th>
      <th class="league-status">Status</th>
      <th class="league-launch">Launched</th>
      <th class="league-price">Price</th>
    </tr>
  </thead>
  <tbody>
    ${items.map((i, idx) => leagueRowHtml(i.product, i.status, idx + 1, isEndOfLine(i.product, items.map((x) => x.product)), longest, familyCycle)).join('\n')}
  </tbody>
</table>`;
}

function categoryPage({ category, items, pageContent, ogImage, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const slug = slugify(category);
  const currentCount = items.filter((i) => !i.product.discontinued).length;
  const discontinuedCount = items.length - currentCount;
  const statusCounts = STATUS_VALUES.map((v) => items.filter((i) => {
    const s = i.product.discontinued ? 'discontinued' : 'current';
    return s === v;
  }).length);
  // The family page is the combined overview, so every line in it shares
  // one timeline here, whatever each product's own page is set to show.
  const allProductsInCategory = items.map((i) => ({ ...i.product, timeline_name: null }));
  const seedProduct = allProductsInCategory[0];
  const timelinePoints = seedProduct ? categoryTimelinePoints(seedProduct, allProductsInCategory) : [];
  const releaseHistorySection = timelinePoints.length
    ? `<h2 class="tone-h">${releaseHistoryHeading(category)}</h2>
  ${verticalTimelineHtml(seedProduct, allProductsInCategory)}`
    : '';
  // How many are on sale and how many have gone, as pills: green for
  // on sale (grey when there are none), dark for discontinued.
  const countPills = `<ul class="family-counts">
  <li class="count-pill count-pill--current${currentCount ? '' : ' is-none'}"><strong>${currentCount}</strong> current product${currentCount === 1 ? '' : 's'}</li>
  ${discontinuedCount ? `<li class="count-pill count-pill--gone"><strong>${discontinuedCount}</strong> discontinued</li>` : ''}
</ul>`;
  // A finished family: the dusk banner, with the sentence built from
  // its dates straight under it, then the counts. Otherwise the counts
  // come first and the sentence follows the intro, as before.
  const endBanner = familyEndBannerHtml(category, items);
  const statsSentence = !pageContent || pageContent.show_stats !== false ? categoryStatsSentence(category, items) : '';
  // Title, main heading and description (SeoKit): a buy-or-wait page for
  // a family with something on sale, a history page for one that ended.
  // A heading typed in admin's Page text still wins.
  const seo = SeoKit.category({ category, year: String(new Date().getFullYear()), currentCount });
  const pageUrl = `${siteUrl}/categories/${slug}/`;
  const body = `
${breadcrumbsHtml([
  { label: 'Home', href: '/' },
  { label: 'A to Z', href: '/a-z/' },
  { label: category },
])}
<div class="category-page-heading" data-category="${escapeHtml(category)}">${categoryIcon(category, 36)}${pageContent && pageContent.heading && pageContent.heading.trim() ? `<h1 class="tone-plain">${pageHeading(pageContent, category)}</h1>` : seo.h1Html}</div>
${endBanner}
${endBanner ? statsSentence : ''}
${SeoKit.generationsHtml(category, items.map((i) => i.product))}
${pageStandardLine(pageContent, countPills)}
${pageIntroHtml(pageContent, siteUrl, 'intro')}
${endBanner ? '' : statsSentence}
${SeoKit.nextModelHtml(category, items.map((i) => i.product), new Date().toISOString().slice(0, 10))}
<div class="controls-row">
  <input type="search" id="search-input" class="search-input" placeholder="Search ${escapeHtml(category)} or any product…" aria-label="Search">
  ${sortSelect(PRODUCT_SORT_OPTIONS)}
</div>
<div class="filter-row">
  ${filterBar('status', STATUS_VALUES, STATUS_LABELS, statusCounts, items.length)}
  ${timelinePoints.length ? jumpPillHtml('#category-timeline-section') : ''}
</div>
<p id="no-results" class="page-intro" style="display:none;">No products match your search.</p>
${leagueTableHtml(items, category)}
<section id="other-families" data-category-name="${escapeHtml(category)}" style="display:none;">
  <h2 class="sort-heading tone-h">${twoTone('In other families')}</h2>
  <div id="other-families-grid" class="card-grid product-list"></div>
</section>
<!-- The products come straight under the filters that change them, so
     tapping Current or Discontinued shows the result; the long timeline
     follows, a tap away on "Release history". -->
<div id="category-timeline-section" class="category-timeline-section" style="display:${timelinePoints.length ? '' : 'none'};">
  ${releaseHistorySection}
</div>
${pageIntroHtml(pageContent, siteUrl, 'footer')}`;
  return shell({
    title: seo.title,
    description: seo.description,
    siteUrl,
    path: `/categories/${slug}/`,
    ogImage,
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    extraJsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          '@id': `${pageUrl}#webpage`,
          name: seo.h1Text,
          url: pageUrl,
          description: seo.description,
          about: { '@type': 'Thing', name: `Apple ${category}` },
          breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
          mainEntity: { '@id': `${pageUrl}#list` },
        },
        {
          '@type': 'ItemList',
          '@id': `${pageUrl}#list`,
          name: `${category} models`,
          numberOfItems: items.length,
          itemListElement: items.map((i, n) => ({ '@type': 'ListItem', position: n + 1, name: i.product.name, url: `${siteUrl}/products/${i.product.slug}/` })),
        },
        {
          '@type': 'BreadcrumbList',
          '@id': `${pageUrl}#breadcrumb`,
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'A to Z', item: `${siteUrl}/a-z/` },
            { '@type': 'ListItem', position: 3, name: category, item: pageUrl },
          ],
        },
      ],
    },
  });
}

// The structured data already described these; this puts them on the
// page, where they help people as well as search results.
function breadcrumbsHtml(trail) {
  const parts = trail.map((step, i) => {
    const last = i === trail.length - 1;
    return last
      ? `<li aria-current="page">${escapeHtml(step.label)}</li>`
      : `<li><a href="${step.href}">${escapeHtml(step.label)}</a></li>`;
  }).join('<li class="crumb-sep" aria-hidden="true">&rsaquo;</li>');
  return `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${parts}</ol></nav>`;
}

// Other products in the same family, so a page is never a dead end for
// a reader or for a crawler.
function relatedProductsHtml(product, productsBySlug, statusBySlug, jumpToHistory) {
  if (!productsBySlug) return '';
  const siblings = Object.keys(productsBySlug)
    .map((slug) => productsBySlug[slug])
    .filter((p) => p.slug !== product.slug && (p.category || '') === (product.category || ''))
    // Newest first, by when each was first released.
    .sort((a, b) => {
      const da = launchDate(a);
      const db = launchDate(b);
      if (da !== db) return !da ? 1 : !db ? -1 : da < db ? 1 : -1;
      return a.name.localeCompare(b.name);
    })
    .slice(0, 6);
  if (!siblings.length) return '';
  const rows = siblings.map((p) => cardHtml(p, statusBySlug ? statusBySlug[p.slug] : null)).join('\n');
  // Models on sale are deep blue in this list, always (styles.css:
  // .related-list--sale). Must match public/app.js.
  const mixed = siblings.some((p) => !p.discontinued);
  return `<section class="related-section">
    <div class="related-head"><h2 class="tone-h">More in ${toneName(escapeHtml(product.category || 'this category') + '.')}</h2>${jumpToHistory ? jumpPillHtml('#release-history') : ''}</div>
    <div class="card-grid product-list related-list${mixed ? ' related-list--sale' : ''}">${rows}</div>
    <p class="see-all"><a class="intro-cta" href="/categories/${slugify(product.category || 'other')}/">All ${escapeHtml(product.category || 'products')} &rarr;</a></p>
  </section>`;
}

// "Release history" pill: a jump down the page to the timeline, used on
// family pages (beside the filters) and product pages (beside "More in").
function jumpPillHtml(href) {
  return `<a class="jump-pill" href="${href}">Release history <span aria-hidden="true">&darr;</span></a>`;
}

// Each key fact tile has a small icon: what kind of fact it is at a
// glance. Keep in step with KEY_FACT_ICONS_JS in public/app.js.
const KEY_FACT_ICONS = {
  announced: '<path d="M3.5 10v4h3l9 5V5l-9 5h-3z"/><path d="M18.5 9.2a3.2 3.2 0 0 1 0 5.6"/><path d="M7.5 14.5 9 19.5h2.6l-1.3-4.3"/>',
  preorder: '<circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/><path d="M3 4.5h2.2l2.3 10.6a1.5 1.5 0 0 0 1.5 1.2h7.7a1.5 1.5 0 0 0 1.5-1.1L20 8.5H6"/>',
  release: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="m9 15 2 2 4-4"/>',
  price: '<path d="M20.4 13.4 13.4 20.4a2 2 0 0 1-2.8 0L3.5 13.3V3.5h9.8l7.1 7.1a2 2 0 0 1 0 2.8z"/><circle cx="8" cy="8" r="1.5"/>',
  first: '<path d="M12 3.5l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2z"/><path d="M19 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  cycle: '<path d="M19.5 12a7.5 7.5 0 0 1-13.4 4.6"/><path d="M4.5 12a7.5 7.5 0 0 1 13.4-4.6"/><path d="M18.2 3.5v4.2H14"/><path d="M5.8 20.5v-4.2H10"/>',
  expected: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  discontinued: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 13h4"/>',
  lifespan: '<path d="M6.5 3.5h11M6.5 20.5h11"/><path d="M7.5 3.5c0 5 4.5 6 4.5 8.5s-4.5 3.5-4.5 8.5"/><path d="M16.5 3.5c0 5-4.5 6-4.5 8.5s4.5 3.5 4.5 8.5"/>',
  count: '<path d="M12 3.5 3.5 8l8.5 4.5L20.5 8 12 3.5z"/><path d="m3.5 12 8.5 4.5 8.5-4.5"/><path d="m3.5 16 8.5 4.5 8.5-4.5"/>',
  end: '<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2.2 4 2.2 4h-11"/>'
};
function keyFactIcon(icon) {
  return KEY_FACT_ICONS[icon] ? `<span class="key-fact-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${KEY_FACT_ICONS[icon]}</svg></span>` : '';
}
function keyFact(label, value, icon) {
  return value ? `<div class="key-fact"><div class="key-fact-body">${keyFactIcon(icon)}<div class="key-fact-text"><p class="key-fact-label">${label}</p><p class="key-fact-value">${value}</p></div></div></div>` : '';
}

// apple.com/uk/x/ and apple.com/x/ are the same page, as are
// support.apple.com/en-gb/123 and /en-us/123.
function normaliseAppleLink(url) {
  if (!url) return '';
  const parts = String(url).trim().toLowerCase()
    .replace(/^https?:\/\//, '').replace(/^www\./, '')
    .split(/[?#]/)[0].replace(/\/+$/, '').split('/');
  if (parts.length > 1 && /^[a-z]{2}(-[a-z]{2})?$/.test(parts[1]) && parts[1] !== 'kb' && parts[1] !== 'tv') parts.splice(1, 1);
  return parts.join('/');
}

// When Apple replaces a product it usually reuses the address
// (apple.com/homepod-mini/ moved on to the second generation), so the
// old product's link would open the new one. Returns the current
// product now using this link, if there is one.
function linkTakenOverBy(product, field, productsBySlug) {
  const own = normaliseAppleLink(product[field]);
  if (!own || !product.discontinued || !productsBySlug) return null;
  return Object.values(productsBySlug).find((p) => p.slug !== product.slug && !p.discontinued && normaliseAppleLink(p[field]) === own) || null;
}

// The value for an Apple link in the details: the link, what became of
// it, or '' when none was ever recorded. Must match appleLinkHtmlJS().
function appleLinkHtml(product, field, linkText, goneText, productsBySlug) {
  if (product[field + '_unavailable']) return `<span class="detail-gone">${goneText}</span>`;
  const newer = linkTakenOverBy(product, field, productsBySlug);
  if (newer) return `Apple\u2019s page now shows the <a href="/products/${newer.slug}/">${escapeHtml(newer.name)}</a>`;
  return product[field] ? `<a href="${product[field]}" target="_blank" rel="noopener">${linkText}&nbsp;&#8599;</a>` : '';
}

// One line of the details cards. Every product shows the same lines in
// the same places; one with nothing to show says so in grey rather than
// disappearing. A long value (a sentence on why it went, a video's
// label) drops under its label. Must match detailRowJS() in public/app.js.
// icon: which small drawing leads the line (SeoKit.detailIcon).
function detailRow(label, valueHtml, noneText, icon) {
  const long = valueHtml && (/video-label/.test(valueHtml) || (!/<a /.test(valueHtml) && String(valueHtml).replace(/<[^>]*>/g, '').length > 60));
  return `<div class="detail-row${valueHtml ? '' : ' is-empty'}${long ? ' detail-row--stack' : ''}${icon ? ` detail-row--${icon}` : ''}">${SeoKit.detailIcon(icon)}<dt>${label}</dt><dd>${valueHtml || `<span class="detail-none">${noneText}</span>`}</dd></div>`;
}
// "Obsolete (Apple no longer services it)" as a value with its note on
// a smaller line under it, so a long value never wraps mid-phrase.
// Must match detailNoteJS() in public/app.js.
function detailNote(text) {
  const m = /^(.*?)\s*\((.+)\)$/.exec(String(text || ''));
  return m ? `${m[1]}<span class="detail-sub">${m[2].charAt(0).toUpperCase()}${m[2].slice(1)}</span>` : String(text || '');
}
const DETAIL_ICONS = {
  about: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6v.2"/></svg>',
  line: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 8h14"/><path d="M14 4l4 4-4 4"/><path d="M20 16H6"/><path d="M10 12l-4 4 4 4"/></svg>',
  links: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg>',
};
// The card's lines as a <dl>, or (the Before and after card) whatever
// HTML it is given. Must match detailCardJS() in public/app.js.
function detailCard(icon, title, rows) {
  const inner = Array.isArray(rows) ? `<dl class="detail-list detail-list--${icon}">${rows.filter(Boolean).join('')}</dl>` : rows;
  return `<section class="detail-card detail-card--${icon}"><h2 class="detail-card-title"><span class="detail-card-icon" aria-hidden="true">${DETAIL_ICONS[icon]}</span>${title}</h2>${inner}</section>`;
}

function heroCycle(product, status, sortedDates, allProducts) {
  // The product's own gaps when it has enough history, otherwise the
  // family's real gaps, labelled so it is clear which is being shown.
  // Never the built-in category default, which is a guess.
  // Must match heroCycleJS() in public/app.js.
  // With the models it replaced, a successor's line has its own cycle.
  if (status && status.hasCycle) return { days: status.avgCycleDays, family: null };
  const fam = familyCadence((allProducts || []).filter((p) => (p.category || '') === (product.category || '')).map((p) => ({ product: p })));
  if (!fam) return null;
  // One release: the product has no gaps of its own, so the family's are
  // quoted, in numbers, beside its latest release. Not as a bar: one
  // model ageing past the family's gap is not a missed update when the
  // family itself has moved on (the iPhone 16 after the iPhone 17).
  if (sortedDates.length <= 1) {
    const latestNames = (allProducts || [])
      .filter((p) => (p.category || '') === (product.category || '') && (p.refresh_history || []).indexOf(fam.lastDate) !== -1)
      .map((p) => p.name).sort((a, b) => a.localeCompare(b));
    return { days: fam.avg, family: product.category || null, single: true, lastDate: fam.lastDate, sinceLast: fam.sinceLast, latestNames };
  }
  return { days: fam.avg, family: product.category || null };
}

// The years a line ran, for its last product: from the family's first
// release to the year this one went. null when either isn't known.
// Must match lineYearsJS() in public/app.js.
function lineYears(product, allProducts) {
  const family = (product.category || '').trim().toLowerCase();
  const starts = (allProducts || []).filter((p) => (p.category || '').trim().toLowerCase() === family)
    .flatMap((p) => [p.original_launch_date].concat(p.refresh_history || []))
    .filter(Boolean).map((d) => String(d).slice(0, 4)).filter((y) => /^\d{4}$/.test(y)).sort();
  const end = String(product.discontinued_date || '').slice(0, 4);
  if (!starts.length || !/^\d{4}$/.test(end) || starts[0] > end) return null;
  return { from: starts[0], to: end };
}

// The last product of its line: the dark half of the Discontinued box,
// with the setting sun as its emblem (the sun going down on the line),
// who it was the last of, and the years the line ran. Must match
// endOfLineHalfHtmlJS() in public/app.js.
const END_LINE_EMBLEM = '<svg viewBox="0 0 64 64" width="64" height="64" focusable="false"><defs><linearGradient id="eol-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7c653"/><stop offset="0.5" stop-color="#ee8130"/><stop offset="1" stop-color="#de4f3a"/></linearGradient></defs><circle cx="32" cy="27" r="24" fill="url(#eol-sun)"/><g fill="#1d1b19"><rect x="4" y="25" width="56" height="1.8"/><rect x="4" y="31" width="56" height="2.8"/><rect x="4" y="37.5" width="56" height="3.8"/><rect x="4" y="44.5" width="56" height="8"/></g><g fill="none" stroke-linecap="round" stroke-width="2.4"><path d="M6 50h52" stroke="#ee8130"/><path d="M17 56h30" stroke="#de4f3a" opacity="0.75"/><path d="M26 61.5h12" stroke="#de4f3a" opacity="0.45"/></g></svg>';
function endOfLineHalfHtml(product, allProducts) {
  const family = escapeHtml(product.category || '');
  const years = lineYears(product, allProducts);
  const ran = !years ? '' : years.from === years.to
    ? `The ${family} line began and ended in ${years.to}.`
    : `The ${family} line ran from ${years.from} to&nbsp;${years.to}.`;
  return `<span class="end-line-half"><span class="end-line-emblem" aria-hidden="true">${END_LINE_EMBLEM}</span><span class="end-line-words"><span class="end-line-label">End of the line</span><span class="end-line-title">The last ${family || 'of its line'}</span>${ran ? `<span class="end-line-sub">${ran}</span>` : ''}</span></span>`;
}

function heroStatHtml(product, statusInfo, cycleDays, endOfLine, allProducts) {
  // Discontinued: the answer under the heading and the tiles below
  // already give the date and the time on sale, so there is no bar
  // repeating them. The last of a line still gets its split bar, with
  // the sunset half saying the line ended. Keep in step with
  // heroStatHtmlJS().
  if (product.discontinued) {
    if (!endOfLine) return '';
    const end = product.discontinued_date || null;
    const releases = (product.refresh_history || []).filter((d) => !end || d <= periodEnd(end)).sort();
    const first = releases[0] || null;
    const span = first && end && datePrecision(first) === 'day' && datePrecision(end) === 'day' ? lifespanText(first, end) : null;
    const days = span ? daysBetween(first, end) : null;
    const caption = span
      ? `On sale for ${days.toLocaleString('en-GB')} ${days === 1 ? 'day' : 'days'} (${span})${releases.length > 1 ? ` across ${releases.length} releases` : ''}, from ${formatDate(first)}.`
      : first ? `First released ${formatDate(first)}.` : '';
    const words = `<span class="days-hero-label">Discontinued</span>${end ? ` <span class="days-hero-soon">${formatDate(end)}</span>` : ''}${caption ? `<span class="days-hero-caption">${caption}</span>` : ''}`;
    return endOfLine
      ? `<p class="days-hero days-hero--discontinued days-hero--end"><span class="days-hero-main">${words}</span>${endOfLineHalfHtml(product, allProducts)}</p>`
      : `<p class="days-hero days-hero--discontinued">${words}</p>`;
  }
  if (!statusInfo) return '';
  const info = badgeDaysInfo(product, statusInfo);
  if (info.days < 0) {
    // Coming soon: the date, and a live countdown to it (filled in and
    // kept ticking by app.js; the day count is the fallback without it).
    // Keep in step with heroStatHtmlJS() in public/app.js.
    const due = (product.refresh_history || []).slice().sort().pop();
    const away = due ? daysUntil(due) : null;
    const fallback = away !== null && away > 0
      ? `<span class="countdown-unit countdown-unit--wide"><span class="countdown-value">${away}</span> <span class="countdown-unit-label">${away === 1 ? 'day' : 'days'}</span></span>`
      : '';
    return `<p class="days-hero days-hero--upcoming"${due ? ` data-product-countdown="${due}"${product.release_time ? ` data-product-countdown-time="${escapeHtml(product.release_time)}"` : ''}` : ''}><span class="days-hero-label">Coming soon</span> <span class="days-hero-soon">${due ? formatDate(due) + (product.release_time ? ` &middot; ${timeWithUk(due, product.release_time)}` : '') : 'soon'}</span>${due ? `<span class="product-countdown-clock days-hero-clock" data-product-countdown-clock>${fallback}</span>` : ''}</p>`;
  }
  // A bar showing how far through the family's usual gap this product is
  // gives the big number something to be measured against, and uses the
  // space the number alone leaves empty.
  let bar = '';
  const first = (product.refresh_history || []).slice().sort()[0];
  const when = first ? formatDate(first) : null;
  // One release: its age, then the family's cycle in numbers, the same
  // figures the family paragraph further down gives.
  if (cycleDays && cycleDays.single && cycleDays.days > 0) {
    const fam = escapeHtml(cycleDays.family || 'this family');
    const latestIsThis = first && first === cycleDays.lastDate;
    // The newest in the family, by name, so the reader can see the line
    // has moved on (the only place this is said on a product page).
    const names = cycleDays.latestNames || [];
    const who = names.length > 2 ? `the ${names[0]} and others` : names.length ? `the ${names.join(' and the ')}` : '';
    const ago = cycleDays.sinceLast === 0 ? 'today' : `${plural(cycleDays.sinceLast, 'day', 'days')} ago`;
    const text = `${when ? `Released ${when}` : 'Released'}${latestIsThis ? `, the latest ${fam} release` : ', its only release recorded here'}. ` +
      `Across the family, Apple updates ${fam} about every ${plural(cycleDays.days, 'day', 'days')} (${roughCadence(cycleDays.days)}).` +
      (latestIsThis ? '' : ` The latest${who ? `, ${escapeHtml(who)},` : ''} came out ${ago}.`);
    bar = `<span class="days-hero-caption">${text}</span>`;
  } else if (cycleDays && cycleDays.days > 0) {
    const gap = cycleDays.days;
    const pct = Math.max(2, Math.min(100, Math.round((info.days / gap) * 100)));
    const over = info.days > gap;
    const whose = cycleDays.family ? `the ${escapeHtml(cycleDays.family)} line's usual` : 'its usual';
    const caption = over
      ? `${plural(info.days - gap, 'day', 'days')} past ${whose} ${plural(gap, 'day', 'days')} between updates`
      : `about ${plural(gap - info.days, 'day', 'days')} until ${whose} ${plural(gap, 'day', 'days')} between updates`;
    // Past its usual gap, the bar is the whole wait so far: --usual marks
    // where the usual gap ended, and everything after it is the overrun.
    const usual = over ? ` style="--usual:${Math.max(4, Math.min(96, Math.round((gap / info.days) * 100)))}%"` : '';
    bar = `<span class="days-hero-track${over ? ' is-over' : ''}" role="img" aria-label="${escapeHtml(caption)}"${usual}><span class="days-hero-fill${over ? ' is-over' : ''}" style="width:${pct}%"></span></span>
      <span class="days-hero-caption">${caption}</span>`;
  }
  // Nothing to measure against: say so plainly rather than leave the box
  // half empty or invent a cycle.
  if (!bar) {
    // With only one release recorded there is no cycle to measure. How
    // that reads depends on age: a week-old product is simply new, while
    // one sitting untouched for years is a genuine wait. Neither claims
    // Apple has skipped an update, since earlier releases may just not be
    // recorded here yet.
    const text = info.days < 365
      ? `Released ${when || 'recently'}. This is the only release recorded here, so there is nothing yet to measure a refresh cycle against.`
      : `${when ? `Released ${when}, and no` : 'No'} update has been recorded since, so there is nothing yet to measure a refresh cycle against.`;
    // The answer beside it already says so: kept for readers of the
    // page's text, not shown (see .days-hero-caption--none).
    bar = `<span class="days-hero-caption days-hero-caption--none">${text}</span>`;
  }
  // One release has never been refreshed: its days count from release.
  const suffix = info.suffix === 'since refresh' && (product.line_history || product.refresh_history || []).length <= 1 ? 'since release' : info.suffix;
  // Its status in words leads the tile (the same words as the lists).
  const statusLabel = ROW_STATUS_LABELS[statusInfo.status];
  return `<p class="days-hero days-hero--${statusInfo.status}">${statusLabel ? `<span class="days-hero-status">${statusLabel}</span>` : ''}<span class="days-hero-count"><span class="days-hero-number">${info.days}</span> <span class="days-hero-unit">${info.days === 1 ? 'day' : 'days'} ${suffix}</span></span>${bar}</p>`;
}

// A Wikipedia link is named after the article it opens: Wikipedia often
// covers several models in one ("iPhone 7" for the iPhone 7 Plus too).
// Keep in step with externalLinkLabelJS() in public/app.js.
function wikiArticleTitle(url) {
  const m = String(url || '').match(/wikipedia\.org\/wiki\/([^#?]+)/i);
  if (!m) return null;
  let title;
  try { title = decodeURIComponent(m[1]); } catch (err) { title = m[1]; }
  return title.replace(/_/g, ' ').replace(/^I(Phone|Pad|Pod|Mac|Book|OS|Cloud|Tunes|Watch|Sight)/, 'i$1').trim() || null;
}

function externalLinkLabel(product) {
  const isWiki = /wikipedia\.org/i.test(product.external_link || '');
  if (!isWiki) return product.name;
  return `${wikiArticleTitle(product.external_link) || product.name} on Wikipedia`;
}

function productPage({ product, status, history, productsBySlug, statusBySlug, galleryPhotos, ogImage, siteUrl, supabaseUrl, supabaseAnonKey }) {
  // Apple's own release, an archive copy of it, or someone else's
  // coverage: the row says which (FactsKit.pressRow).
  const pressRow = FactsKit.pressRow(product.press_release_url);
  const sortedDates = history.slice().sort();
  const launch = product.original_launch_date || sortedDates[0] || null;
  const latest = sortedDates[sortedDates.length - 1] || null;

  const allProducts = productsBySlug ? Object.values(productsBySlug) : [product];
  const cycle = heroCycle(product, status, sortedDates, allProducts);
  const timelinePoints = categoryTimelinePoints(product, allProducts);
  const timelineHtml = verticalTimelineHtml(product, allProducts, product.slug);
  // When the timeline above already lists exactly this product's own
  // dates, a Generations table underneath is the same data twice, unless
  // it carries announced dates the timeline doesn't show.
  // The table used to be the only place an announced date appeared, so it
  // was shown for single-generation products too. Announced and pre-order
  // now have their own tiles, so with one generation the table only
  // repeats what is already above it and in the timeline.
  const timelineCoversOnlyThisProduct = productGenerations(product).length < 2;

  // An uploaded file plays beside the details. A YouTube or Vimeo video
  // is a small card under them that plays where it is when pressed
  // (SeoKit.videoCard). Any other video link is a button with the other
  // links (see FactsKit.videoInfo).
  const video = FactsKit.videoInfo(product.video_url);
  // Whose video it is (official, Apple-made, independent), under it.
  const videoLabel = FactsKit.videoLabelHtml(product.video_url);
  const videoMeta = video && video.kind === 'embed' ? videoTitles[video.src.split('?')[0]] || {} : {};
  const videoCard = video && video.kind === 'embed' ? SeoKit.videoCard({
    src: video.src, host: video.host, vertical: video.vertical, name: product.name, title: videoMeta.title || '', thumb: videoMeta.thumb || '',
    labelHtml: videoLabel, watchUrl: FactsKit.videoPlain(String(product.video_url).trim()),
  }) : '';
  const videoBlock = !video || video.kind !== 'file'
    ? ''
    : video.kind === 'file'
    ? `<video class="product-video" src="${escapeHtml(video.src)}" controls></video>`
    : `<div class="product-video product-video--embed${video.vertical ? ' product-video--vertical' : ''}"><iframe src="${escapeHtml(video.src)}" title="${escapeHtml(product.name)} video on ${video.host}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`;

  const successor = product.replaced_by && productsBySlug ? productsBySlug[product.replaced_by] : null;
  const predecessor = product.previous_model && productsBySlug ? productsBySlug[product.previous_model] : null;

  const daysInfo = status ? badgeDaysInfo(product, status) : null;

  // Related gallery photos: an exact (case-insensitive) match between one
  // of a photo's tags and this product's name. This only surfaces
  // something when you've actually tagged a photo with the product name,
  // so it stays a bonus rather than a guess, and the section below is
  // fully hidden when nothing matches.
  const productNameLower = product.name.trim().toLowerCase();
  // The album about this product has a banner of its own, above.
  const album = SeoKit.albumFor(product, galleryPhotos, productsBySlug ? Object.values(productsBySlug) : []);
  const relatedPhotos = (galleryPhotos || []).filter((photo) => photo !== album &&
    (photo.tags || []).some((tag) => tag.trim().toLowerCase() === productNameLower)
  );

  // The six facts people come for, as a card grid, then everything else
  // in a smaller list underneath. Nothing is hidden, but the page no
  // longer gives "Days counted from" the same weight as the price.
  // In the order things happened: announced, pre-orders, released (then
  // discontinued and how long it lasted), followed by the rest.
  const today = new Date().toISOString().slice(0, 10);
  const newestInfo = latest ? (generationDetails(product)[latest] || {}) : {};
  const keyFacts = [
    // Announcement and pre-order dates are recorded against the newest
    // release, so they lead into it.
    newestInfo.announced ? keyFact('Announced', formatDate(newestInfo.announced), 'announced') : '',
    newestInfo.preorder ? keyFact(newestInfo.preorder > today ? 'Pre-orders open' : 'Pre-orders opened', formatDate(newestInfo.preorder), 'preorder') : '',
    (() => {
      const releases = releaseDates(product);
      const newest = releases[releases.length - 1] || latest;
      // A date still ahead isn't "Released" yet.
      const ahead = newest && newest > today;
      const label = ahead ? (releases.length > 1 ? 'Next release' : 'Release date') : (releases.length > 1 ? 'Latest release' : 'Released');
      return keyFact(label, newest ? formatDate(newest) : (launch ? formatDate(launch) : null), 'release');
    })(),
    keyFact('Discontinued', product.discontinued && product.discontinued_date ? formatDate(product.discontinued_date) : null, 'discontinued'),
    // How long it was on sale: in days (the site's measure), with the
    // years and months under it.
    keyFact('Lifespan', launch && product.discontinued && product.discontinued_date
      ? (datePrecision(launch) === 'day' && datePrecision(product.discontinued_date) === 'day'
        ? `${daysBetween(launch, product.discontinued_date).toLocaleString('en-GB')} days<span class="key-fact-note">${lifespanText(launch, product.discontinued_date)}</span>`
        : lifespanText(launch, product.discontinued_date).replace(/^[a-z]/, (c) => c.toUpperCase()))
      : null, 'lifespan'),
    keyFact('Launch price from', product.price ? escapeHtml(formatPrice(product.price)) : null, 'price'),
    keyFact('First release', product.original_launch_date && product.original_launch_date !== latest ? formatDate(product.original_launch_date) : null, 'first'),
    // The product's own cycle is said in the sentence above and drawn in
    // the answer tiles below, so it is not a key fact as well. With one
    // release there is no cycle of its own: the family's is shown here,
    // said to be the family's, as nothing else on the page gives it.
    keyFact('Typical cycle', status && !product.discontinued && status.hasCycle ? null
      : !product.discontinued && cycle && cycle.single ? `About every ${plural(cycle.days, 'day', 'days')}<span class="key-fact-note">across ${escapeHtml(cycle.family || 'the family')}</span>` : null, 'cycle'),
    (() => {
      if (!status || !status.hasCycle || product.discontinued) return '';
      if (!status.canForecast) return keyFact('Next expected', 'Too early to tell', 'expected');
      const due = new Date(new Date(status.lastRefresh).getTime() + status.avgCycleDays * 86400000);
      const label = due.getTime() < Date.now() ? 'Was expected' : 'Next expected';
      return keyFact(label, due.toLocaleDateString('en-GB', { year: 'numeric', month: 'short' }), 'expected');
    })(),
    // On sale, the answer tiles give the number of releases; once
    // discontinued they do not, so it is a key fact only then.
    keyFact('Releases recorded', product.discontinued && sortedDates.length > 1 ? String(sortedDates.length) : null, 'count'),
  ].filter(Boolean).slice(0, 6)
    .join('\n');

  // What came before and after it, as one card. (What it is, and where
  // to read and watch more, are in the quick answers above: SeoKit.)
  // Must match public/app.js.
  const endOfLine = isEndOfLine(product, allProducts);
  // A video playing at the top of the page: its own page on YouTube or
  // Vimeo, for anyone who would rather watch it there.
  const videoRow = !video ? ''
    : video.kind === 'link' ? `<a href="${escapeHtml(video.src)}" target="_blank" rel="noopener">Watch on ${escapeHtml(video.host)}&nbsp;&#8599;</a>${videoLabel}`
    : video.kind === 'embed' ? `<a href="${escapeHtml(FactsKit.videoPlain(String(product.video_url).trim()))}" target="_blank" rel="noopener">View on ${escapeHtml(video.host)}&nbsp;&#8599;</a>`
    : 'Playing at the top of this page';
  // Before and after, as three stops on a line: the model it replaced,
  // this one, and what replaced it (or that it is still current, or
  // that the line ended with it).
  const seo = SeoKit.product(productSeoFacts(product, status, productsBySlug, {
    launch, latest, endOfLine, announced: newestInfo.announced, hasTimeline: timelinePoints.length > 0,
    pressLabel: pressRow ? pressRow.short : '',
    // A video that cannot play here, as a button with the other links.
    // (One that can has its own card, with its own link out.)
    video: video && video.kind === 'link' ? { label: `Watch on ${video.host}`, url: video.src } : null,
  }));
  const todayIso = new Date().toISOString().slice(0, 10);
  const lineStop = (linked, raw) => linked
    ? { href: `/products/${linked.slug}/`, name: escapeHtml(linked.name), icon: productIcon(linked, 48), note: SeoKit.stopDate(linked.original_launch_date || launchDate(linked), todayIso) }
    : { name: readableSlugFallback(raw), icon: categoryIcon(product.category, 48) };
  const lineage = SeoKit.lineageHtml({
    before: predecessor || (product.previous_model && product.previous_model !== '__new__')
      ? lineStop(predecessor, product.previous_model)
      : sortedDates.length && releaseType(product) === 'First of the line' ? { mark: 'first', name: 'None: first of the line' } : { mark: 'unknown', name: 'Not recorded' },
    now: { name: escapeHtml(product.name), icon: productIcon(product, 48), note: SeoKit.stopDate(launch, todayIso) },
    after: successor || product.replaced_by
      ? lineStop(successor, product.replaced_by)
      : endOfLine ? { mark: 'end', name: 'Nothing: end of the line' } : product.discontinued ? { mark: 'unknown', name: 'Not recorded' } : seo.nextStop ? { mark: 'next', name: escapeHtml(seo.nextStop.name), note: escapeHtml(seo.nextStop.note) } : { mark: 'current', name: isOnSaleNow(product) ? 'Still current' : 'Nothing newer' },
  });
  const specs = [
    detailCard('line', seo.lineQ ? escapeHtml(seo.lineQ) : 'Before and after', lineage),
  ].join('\n');

  // Named after what the timeline shows: the family, or the product's own
  // line when it is set to show that alone.
  const releaseHistorySection = timelinePoints.length
    ? `<h2 class="tone-h">${releaseHistoryHeading(product.timeline_name || product.category)}</h2>
  ${timelineHtml}`
    : '';

  // Notes run the page's full width. Long ones are set in two columns
  // on a wide screen, so the lines stay a comfortable length to read.
  // Must match public/app.js.
  const notesLong = String(product.rumor_note || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().length > 700;
  // What the page says to a search engine: title, main heading, the
  // answer under it and the question headings (SeoKit, shared with
  // productBodyHtmlJS() in public/app.js, which must pass the same facts).
  const body = `
<article class="product-page" data-name="${escapeHtml(product.name)}">
  ${breadcrumbsHtml([
    { label: 'Home', href: '/' },
    { label: product.category || 'Products', href: `/categories/${slugify(product.category || 'other')}/` },
    { label: product.name },
  ])}
  <div class="product-top${videoBlock ? ' product-top--video' : ' product-top--no-media'}">
    ${videoBlock ? `<div class="product-media">
      ${videoBlock}${videoLabel}
    </div>` : ''}
    <div class="product-info">
      <div class="product-header">
        <div>
          <div class="product-title-row" data-category="${escapeHtml(product.category || '')}">
            <span class="product-title-icon">${productIcon(product, 40)}</span>
            ${seo.h1Html}
          </div>
        </div>
        <div class="admin-tools">
          <a class="admin-edit-link" data-admin-href="/admin/?edit=${product.slug}" data-admin-label="Edit this product" style="display:none;"></a>
          <button type="button" class="admin-edit-link tweet-btn" data-slug="${product.slug}" style="display:none;" data-admin-label="Draft a post for X"></button>
        </div>
      </div>
      <div class="product-facts">${SeoKit.verdictPanel(seo.answerHtml, heroStatHtml(product, status, cycle, isEndOfLine(product, allProducts), allProducts))}
        <div class="key-facts-row" data-facts="${(keyFacts.match(/key-fact-label/g) || []).length}">${keyFacts}</div>
      </div>


      ${product.did_you_know ? `<aside class="did-you-know"><p class="did-you-know-label">Did you know?</p><div class="did-you-know-text">${sanitizeRichText(product.did_you_know, siteUrl)}</div>${product.did_you_know_date ? `<p class="did-you-know-date">As of ${formatDate(String(product.did_you_know_date).slice(0, 7))}</p>` : ''}</aside>` : ''}

    </div>
  </div>

  ${videoCard}

  ${product.rumor_note ? `<div class="callout"><div class="callout-head"><h2 class="callout-label tone-h">${twoTone('Notes')}</h2>${releaseHistorySection ? jumpPillHtml('#release-history') : ''}</div><div class="callout-body${notesLong ? ' callout-body--cols' : ''}">${sanitizeRichText(product.rumor_note, siteUrl)}</div></div>` : ''}

  ${album ? `<div class="product-album" id="photo-album">${galleryPinHtml(album, true)}</div>` : ''}

  ${seo.qaHtml}

  <div class="detail-cards">
    ${specs}
  </div>



  ${relatedProductsHtml(product, productsBySlug, statusBySlug, !!releaseHistorySection && !product.rumor_note)}

  ${releaseHistorySection ? `<div id="release-history" class="category-timeline-section">${releaseHistorySection}</div>` : ''}

  ${timelineCoversOnlyThisProduct ? '' : generationsSectionHtml(product)}

  ${relatedPhotos.length ? `<h2 class="tone-h">${twoTone('From the gallery')}</h2>
  <div class="gallery-strip">
    ${relatedPhotos.map(galleryStripItemHtml).join('\n')}
  </div>` : ''}

  <p class="report-line"><a class="report-link" href="/contact/#topic=Correction&amp;page=${encodeURIComponent(product.name)}&amp;url=${encodeURIComponent(`/products/${product.slug}/`)}">Something not right on this page? Tell us</a></p>
</article>`;

  const pageUrl = `${siteUrl}/products/${product.slug}/`;
  const faq = seo.qa.filter((item) => item.question);

  return shell({
    title: seo.title,
    description: seo.description,
    ogImage,
    siteUrl,
    path: `/products/${product.slug}/`,
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    // seo-kit.js before app.js: the browser's redraw uses it too.
    scripts: [`<script src="${assetUrl('seo-kit.js')}" defer></script>`].concat(DEFAULT_SCRIPTS),
    extraJsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          '@id': `${pageUrl}#webpage`,
          name: seo.h1Text,
          url: pageUrl,
          description: seo.description,
          mainEntity: { '@id': `${pageUrl}#product` },
          breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
          dateModified: changedOn('product', product),
        },
        // What the page is about. Not marked as a Product: Google takes
        // that to be something for sale or reviewed here and reports an
        // error on every page without offers or ratings. Apple Sunset
        // tracks products and sells none, so it has neither to give.
        {
          '@type': 'Thing',
          '@id': `${pageUrl}#product`,
          name: product.name,
          description: seo.answerText || seo.description,
          url: pageUrl,
          // Search engines get the picture's plain, lasting address.
          image: ogImage ? ogImage.split('?')[0] : `${siteUrl}/logo.png`,
          sameAs: product.apple_url && !product.apple_url_unavailable && /^https:\/\//.test(product.apple_url) ? product.apple_url : undefined,
        },
        ...(faq.length ? [{
          '@type': 'FAQPage',
          '@id': `${pageUrl}#faq`,
          mainEntity: faq.map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.text } })),
        }] : []),
        {
          '@type': 'BreadcrumbList',
          '@id': `${pageUrl}#breadcrumb`,
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
            { '@type': 'ListItem', position: 2, name: product.category || 'Products', item: `${siteUrl}/categories/${slugify(product.category || 'other')}/` },
            { '@type': 'ListItem', position: 3, name: product.name, item: pageUrl },
          ],
        },
      ],
    },
  });
}

// The facts SeoKit.product() words a product page from. Keep in step
// with productSeoFactsJS() in public/app.js: the two must hand SeoKit
// the same facts, or the built page and the redrawn one would differ.
function productSeoFacts(product, status, productsBySlug, known) {
  const today = new Date().toISOString().slice(0, 10);
  const linked = (slug) => (slug && slug !== '__new__' && productsBySlug && productsBySlug[slug]) || null;
  const successor = linked(product.replaced_by);
  const predecessor = linked(product.previous_model);
  // A successor's own release date is only stated when its record holds
  // a single release: with several, the first belongs to an older model.
  const successorDates = successor ? (successor.refresh_history || []).slice().sort() : [];
  const successorFirst = successorDates.length === 1 ? successorDates[0] : null;
  const successorOut = successorDates.some((d) => d <= today);
  const link = (url, gone) => (!gone && /^https?:\/\//.test(String(url || '')) ? String(url) : '');
  const sorted = (product.refresh_history || []).slice().sort();
  return {
    product,
    year: String(new Date().getFullYear()),
    today,
    status: product.discontinued ? null : status,
    launch: known.launch,
    latest: known.latest,
    comingOn: !product.discontinued && status && status.daysSince < 0 ? sorted[sorted.length - 1] || null : null,
    announced: known.announced || null,
    successor: successor ? { name: successor.name, slug: successor.slug, out: successorOut, released: successorFirst && successorFirst <= today ? successorFirst : null, due: !successorOut && successorFirst && successorFirst > today ? successorFirst : null } : null,
    predecessor: predecessor ? { name: predecessor.name, slug: predecessor.slug } : null,
    endOfLine: !!known.endOfLine,
    categoryHref: product.category ? `/categories/${slugify(product.category)}/` : '',
    lineCount: (product.line_history || sorted).length,
    lineDates: (product.line_history || sorted).slice().sort(),
    hasTimeline: !!known.hasTimeline,
    specsUrl: link(product.specs_url, product.specs_url_unavailable),
    appleUrl: link(product.apple_url, product.apple_url_unavailable),
    pressUrl: link(product.press_release_url),
    pressLabel: known.pressLabel || '',
    // A discontinued product: whether Apple still services it.
    support: product.discontinued ? appleSupportStatus(product) || '' : '',
    video: known.video && link(known.video.url) ? { label: known.video.label, url: link(known.video.url) } : null,
    more: link(product.external_link) ? { label: externalLinkLabel(product), url: link(product.external_link) } : null,
    names: productsBySlug ? Object.values(productsBySlug).map((p) => p.name) : [],
  };
}

// The About page's own numbers, worked out at each build (the site
// rebuilds daily). Deliberately not the homepage's "at a glance" counts,
// so the page says something the homepage doesn't.
function aboutCounts({ products, events, photos }) {
  const today = new Date().toISOString().slice(0, 10);
  const list = products || [];
  const past = list.flatMap((p) => releaseDates(p).filter((d) => d <= today));
  return {
    families: new Set(list.map((p) => p.category).filter(Boolean)).size,
    releases: past.length,
    since: past.length ? past.slice().sort()[0].slice(0, 4) : '',
    discontinued: list.filter((p) => p.discontinued).length,
    events: (events || []).length,
    photos: (photos || []).length,
    asOf: formatDate(today),
  };
}

function aboutGuideHtml(c) {
  const stat = (href, num, label, sub) => `<a class="about-stat" href="${href}"><span class="about-stat-num">${num}</span><span class="about-stat-label">${label}</span>${sub ? `<span class="about-stat-sub">${sub}</span>` : ''}</a>`;
  const stats = [
    c.families ? stat('/a-z/', c.families, c.families === 1 ? 'product family' : 'product families') : '',
    c.releases ? stat('/a-z/', c.releases, c.releases === 1 ? 'release recorded' : 'releases recorded', c.since ? `going back to ${c.since}` : '') : '',
    c.discontinued ? stat('/discontinued/', c.discontinued, c.discontinued === 1 ? 'discontinued product archived' : 'discontinued products archived') : '',
    c.events ? stat('/events/', c.events, c.events === 1 ? 'Apple Event' : 'Apple Events', 'and what each announced') : '',
    c.photos ? stat('/gallery/', c.photos, c.photos === 1 ? 'gallery photo' : 'gallery photos') : '',
  ].filter(Boolean).join('\n    ');
  return `<section class="about-section">
  <h2 class="tone-h">${twoTone('What&rsquo;s on Apple Sunset')}</h2>
  ${stats ? `<div class="about-stats">
    ${stats}
  </div>
  <p class="about-asof">Counts as of ${escapeHtml(c.asOf)}, updated every day.</p>` : ''}
</section>
<section class="about-section">
  <h2 class="tone-h">${twoTone('How to read the numbers')}</h2>
  <dl class="about-guide">
    <dt>Days since refresh</dt>
    <dd>How long it has been since Apple last released a new version of a product, counted from its most recent release date.</dd>
    <dt>The usual wait</dt>
    <dd>The average gap between a product&rsquo;s past releases, shown once it has at least two. &ldquo;1.2&times; the usual wait&rdquo; means this wait is already 20% longer than its average.</dd>
    <dt>The colours</dt>
    <dd>Each product is measured against its own usual wait, not a fixed number of days: <span class="badge badge--fresh">green</span> for under half of it, <span class="badge badge--aging">amber</span> from half to the full wait, and <span class="badge badge--overdue">red</span> once it has gone past it. A product with only one release so far is measured against a typical gap for its family.</dd>
    <dt>Release history</dt>
    <dd>Every recorded release of a product and its family, on a timeline on each product and family page.</dd>
    <dt>Discontinued</dt>
    <dd>Products Apple no longer sells stay on the site in a searchable archive, with their full release history.</dd>
  </dl>
  <p class="about-contact">Spotted something wrong or missing? <a href="/contact/">Get in touch</a>.</p>
</section>`;
}

function aboutPage({ content, counts, siteUrl, supabaseUrl, supabaseAnonKey }) {
  const paragraphs = (content.body || '')
    .split('\n\n')
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('\n');
  const c = counts || {};

  const body = `
<article class="about-page">
  <h1 class="tone-h">${twoTone(escapeHtml(content.heading || 'About Apple Sunset'))}</h1>
  ${content.image_url ? `<div class="about-image">${cdnImgHtml(content.image_url, 1200, ' alt=""')}</div>` : ''}
  <div class="about-body">${paragraphs}</div>
  ${aboutGuideHtml(c)}
</article>`;

  return shell({
    title: 'Apple Sunset: About Us',
    description: c.families && c.releases
      ? `About Apple Sunset: ${c.families} Apple product families and ${c.releases} releases${c.since ? ` since ${c.since}` : ''}, and how to read its numbers: days since refresh, the usual wait and the colours.`
      : 'About Apple Sunset, and how to read its numbers: days since refresh, the usual wait and the colours.',
    siteUrl,
    path: '/about/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
  });
}

// The years for the admin's month-only and year-only dates: newest first,
// from two years ahead (announced releases) back to Apple's first, 1976.
function adminYearOptions() {
  const last = new Date().getFullYear() + 2;
  let html = '<option value="">Year</option>';
  for (let y = last; y >= 1976; y--) html += `<option value="${y}">${y}</option>`;
  return html;
}

function datePrecisionFieldHtml(prefix, label, hint) {
  return `<div class="admin-subfield" id="${prefix}_field">
  <span class="admin-subfield-label">${label}</span>
  <div class="date-precision-radios">
    <label><input type="radio" name="${prefix}_precision" value="day" checked> Full date</label>
    <label><input type="radio" name="${prefix}_precision" value="month"> Month &amp; year</label>
    <label><input type="radio" name="${prefix}_precision" value="year"> Year only</label>
  </div>
  <div class="date-precision-row">
    <input type="text" id="${prefix}_text" class="date-precision-text" placeholder="e.g. 15 Oct 2024 or 15/10/2024" autocomplete="off" spellcheck="false" aria-describedby="${prefix}_echo">
    <span class="date-precision-picker" id="${prefix}_picker">
      <input type="date" id="${prefix}_day" class="date-precision-input" autocomplete="off" tabindex="-1" aria-hidden="true">
      <button type="button" class="date-precision-calendar" data-prefix="${prefix}" aria-label="Choose ${label.toLowerCase()} from a calendar" title="Choose from a calendar"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12.5" rx="2"/><line x1="3" y1="8.5" x2="17" y2="8.5"/><line x1="7" y1="2.5" x2="7" y2="6"/><line x1="13" y1="2.5" x2="13" y2="6"/></svg></button>
    </span>
    <input type="month" id="${prefix}_month" class="date-precision-input" style="display:none;">
    <input type="number" id="${prefix}_year" class="date-precision-input" style="display:none;" placeholder="YYYY" min="1970" max="2035" autocomplete="off">
    <button type="button" class="date-precision-clear" data-prefix="${prefix}">Clear</button>
  </div>
  <p class="date-precision-echo" id="${prefix}_echo" aria-live="polite"></p>
  ${hint ? `<p class="admin-hint">${hint}</p>` : ''}
</div>`;
}

function adminPage({ siteUrl, supabaseUrl, supabaseAnonKey }) {
  const body = `
<script>if (window.parent !== window) document.documentElement.classList.add('admin-embed');</script>
<h1>Admin</h1>

<section id="login-section">
  <form id="login-form" class="admin-form">
    <label>Email<input type="email" id="email" required></label>
    <label>Password<input type="password" id="password" required></label>
    <button type="submit" class="admin-btn">Log in</button>
    <p id="login-error" class="form-error"></p>
  </form>
</section>

<section id="dashboard" style="display:none;">
  <div class="publish-bar" id="publish-bar">
    <div class="publish-bar-text" aria-live="polite">
      <p class="publish-bar-title" id="publish-bar-title">Checking what&rsquo;s waiting&hellip;</p>
      <p class="publish-bar-line" id="publish-bar-line"></p>
    </div>
    <button type="button" id="publish-btn" class="publish-bar-btn">Publish changes</button>
  </div>
  <div class="admin-topbar">
    <div class="admin-tabs">
      ${ADMIN_TABS.map(([id, label], i) => `<button type="button" class="admin-tab-btn${i ? '' : ' active'}" data-tab="${id}">${label}</button>`).join('\n      ')}
    </div>
    <div class="admin-topbar-actions">
      <button id="logout-btn" class="admin-btn">Log out</button>
    </div>
  </div>
  <p id="publish-status" class="admin-hint admin-publish-status"></p>

  <div id="tab-products" class="admin-tab-panel">
    <div class="admin-search-bar">
      <button type="button" id="admin-home-btn" class="admin-btn admin-btn--ghost admin-search-bar-btn" title="Back to the start: every family" aria-label="Admin home">&#8962;<span class="admin-search-bar-btn-text"> Home</span></button>
      <input type="search" id="product-search-input" class="admin-search-input" placeholder="Search every product by name…" aria-label="Search products" autocomplete="off">
      <button type="button" id="admin-new-btn" class="admin-btn admin-btn--primary admin-search-bar-btn" title="Add a new product (in the family you are in)" aria-label="New product">+<span class="admin-search-bar-btn-text"> New product</span></button>
      <button type="button" id="admin-import-btn" class="admin-btn admin-search-bar-btn" title="Fill in a new product from your chat&rsquo;s product card" aria-label="Import a product" aria-expanded="false" aria-controls="import-box">&#8615;<span class="admin-search-bar-btn-text"> Import</span></button>
    </div>
    <div id="import-box" class="admin-import-box" hidden>
      <h3>Import a product from your chat</h3>
      <p class="admin-hint">Paste what &ldquo;Copy all for Apple Sunset&rdquo; gave you (or the card&rsquo;s link). The New product form opens filled in. Nothing is saved until you press Save product there.</p>
      <textarea id="import-text" rows="5" aria-label="The product, as copied from your chat" spellcheck="false"></textarea>
      <p id="import-error" class="form-error" role="alert"></p>
      <div class="admin-import-btns">
        <button type="button" id="import-go-btn" class="admin-btn admin-btn--primary">Fill in the form</button>
        <button type="button" id="import-cancel-btn" class="admin-btn">Cancel</button>
        <button type="button" id="import-howto-btn" class="admin-btn admin-btn--ghost">Copy the instructions for your chat</button>
      </div>
      <p id="import-howto-note" class="admin-hint" hidden></p>
    </div>
    <div id="search-screen" style="display:none;">
      <div id="search-results" class="line-card-grid"></div>
    </div>
    <div id="product-list-view">
      <div id="retire-check" class="retire-check" hidden></div>
      <div id="homepage-strip" class="homepage-strip" hidden></div>
      <div id="family-screen">
        <h2 class="admin-screen-title"><span class="admin-step-num">1</span> Pick a family</h2>
        <div id="family-tiles" class="family-tiles" aria-label="Families"></div>
      </div>
      <div id="products-screen" style="display:none;">
        <button type="button" id="back-to-families-btn" class="admin-back-link">&larr; All families</button>
        <h2 class="admin-screen-title"><span class="admin-step-num">2</span> Pick a product <span id="products-screen-family" class="admin-screen-family"></span></h2>
        <div class="admin-sort-row" role="group" aria-label="Sort products">
          <span class="admin-sort-label">Sort</span>
          <button type="button" class="admin-sort-btn" data-product-sort="newest">Newest</button>
          <button type="button" class="admin-sort-btn" data-product-sort="oldest">Oldest</button>
          <button type="button" class="admin-sort-btn" data-product-sort="added">Recently added</button>
          <button type="button" class="admin-sort-btn" data-product-sort="name">A&ndash;Z</button>
        </div>
        <p id="line-ended-note" class="admin-line-ended" hidden></p>
        <div id="product-list" class="line-card-grid"></div>
      </div>
      <div id="coming-screen" style="display:none;">
        <button type="button" id="coming-back-btn" class="admin-back-link">&larr; All families</button>
        <h2 class="admin-screen-title">&#9201; Coming soon <span id="coming-count" class="admin-screen-family"></span></h2>
        <p class="admin-hint">Every product with a release date still ahead, soonest first. &#9201; Countdown puts one in the homepage countdown (up to ten).</p>
        <div id="coming-list" class="line-card-grid"></div>
      </div>
      <button type="button" id="new-product-btn" hidden></button>
    </div>

    <div id="product-form-view" style="display:none;">
      <button type="button" id="back-to-list-btn" class="admin-back-link">&larr; Back to products</button>
      <h2 id="form-title" class="admin-form-title">New product line</h2>
      <div id="import-note" class="admin-import-note" role="status" hidden></div>
      <form id="product-form" class="admin-form admin-form--steps" novalidate autocomplete="off">

        <section class="admin-step" id="step-family">
          <h3 class="admin-step-title"><span class="admin-step-num">1</span> Family</h3>
          <p id="family-import-note" class="admin-family-note" role="status" hidden></p>
          <div id="family-picker" class="family-picker" role="radiogroup" aria-label="Family"></div>
          <div id="new-family-wrap" class="admin-subfield" style="display:none;">
            <label>New family name<input type="text" id="category" placeholder="e.g. Vision Pro" autocomplete="off"></label>
          </div>
          <div class="admin-subfield">
            <span class="admin-subfield-label">Family icon <span class="admin-optional">Optional</span></span>
            <div class="admin-icon-row">
              <div id="category-icon-thumb" class="admin-thumbs"></div>
              <label for="category-icon-upload" class="admin-btn admin-btn--small admin-btn--primary">Upload family icon</label>
              <input type="file" id="category-icon-upload" accept="image/*" class="admin-file-input">
              <button type="button" class="admin-btn admin-btn--small admin-btn--ghost" data-icon-library="category">Choose from library</button>
              <button type="button" id="category-icon-removebg" class="admin-btn admin-btn--small admin-btn--ghost" style="display:none">Remove background</button>
            </div>
            <p class="admin-hint">Replaces the built-in shape for every product in this family.</p>
          </div>
          <p id="family-error" class="form-error"></p>
        </section>

        <section class="admin-step" id="step-line">
          <h3 class="admin-step-title"><span class="admin-step-num">2</span> Product</h3>
          <label>Name<input type="text" id="name" placeholder="e.g. AirPods Pro" autocomplete="off"></label>
          <p id="name-error" class="form-error"></p>
          <label class="admin-feature-slot">&#9733; Feature on the homepage
            <select id="featured_slot">
              <option value="0">Not featured</option>
              <option value="1">Slot 1</option>
              <option value="2">Slot 2</option>
              <option value="3">Slot 3</option>
            </select>
          </label>
          <p class="admin-hint">The featured products take turns in the homepage&rsquo;s &ldquo;Featured&rdquo; tile, a different one on each visit. One that is already showing as &ldquo;Most recently updated&rdquo; or &ldquo;Longest wait&rdquo; sits its turn out. With nothing featured, the tile shows a random product each day.</p>
          <div class="admin-subfield">
            <span class="admin-subfield-label">Icon for this product <span class="admin-optional">Optional</span></span>
            <div class="admin-icon-row">
              <div id="product-icon-thumb" class="admin-thumbs"></div>
              <label for="product-icon-upload" class="admin-btn admin-btn--small admin-btn--primary">Upload icon</label>
              <input type="file" id="product-icon-upload" accept="image/*" class="admin-file-input">
              <button type="button" class="admin-btn admin-btn--small admin-btn--ghost" data-icon-library="product">Choose from library</button>
              <button type="button" id="product-icon-removebg" class="admin-btn admin-btn--small admin-btn--ghost" style="display:none">Remove background</button>
              <label class="checkbox-label icon-autobg"><input type="checkbox" id="icon-auto-removebg"> Remove the background automatically when I upload an icon</label>
            </div>
            <p class="admin-hint">Leave blank to use the family icon.</p>
          </div>
          <p class="admin-hint" id="timeline-group-note" style="display:none;"></p>

          <div class="admin-subfield admin-subfield--price">
            <span class="admin-subfield-label">Launch price <span class="admin-required">Required</span> <span class="admin-optional">the price this version launched at</span><span class="price-missing-tag" aria-hidden="true">Not added yet</span></span>
            <div class="price-currency-row">
              <div class="segmented segmented--small" role="radiogroup" aria-label="Currency">
                <label><input type="radio" name="price_currency" value="&pound;"><span>&pound;</span></label>
                <label><input type="radio" name="price_currency" value="$" checked><span>$</span></label>
              </div>
              <!-- No suggested figure: the field starts empty. The blank
                   placeholder lets the box show orange while it's empty. -->
              <input type="text" id="price" placeholder=" " autocomplete="off" aria-label="Launch price, or N/A if it never had one" title="The number only, e.g. 999. Type N/A if it never had a launch price." aria-required="true" aria-describedby="price-error">
            </div>
            <p id="price-error" class="form-error" role="alert"></p>
          </div>

          <div class="admin-subfield">
            <span class="admin-subfield-label">Did you know? <span class="admin-optional">Optional, shown near the top of the product page</span></span>
            <div class="richtext-toolbar">
              <button type="button" data-editor="did_you_know_editor" data-cmd="bold"><b>B</b></button>
              <button type="button" data-editor="did_you_know_editor" data-cmd="italic"><i>I</i></button>
              <button type="button" data-editor="did_you_know_editor" data-cmd="underline"><u>U</u></button>
              <button type="button" data-editor="did_you_know_editor" data-cmd="insertParagraph">&para;</button>
              <button type="button" data-link-for="did_you_know_editor">&#128279;</button>
              <button type="button" data-editor="did_you_know_editor" data-cmd="removeFormat" class="richtext-clear">&times;</button>
              <button type="button" id="did-you-know-clear-all-btn" class="richtext-clear-all">Clear all formatting</button>
            </div>
            <div id="did_you_know_editor" class="richtext-editor richtext-editor--short" contenteditable="true" data-placeholder="One short, surprising fact about this product."></div>
            <div class="fact-meta-row">
              <p class="admin-hint" id="did-you-know-count"></p>
              <label class="fact-asof" title="Shown under the fact as &ldquo;As of&rdquo; month and year. Set to today whenever the fact changes.">As of <input type="date" id="did_you_know_date" aria-label="As of date for this fact"></label>
            </div>
            <p class="admin-hint" id="did-you-know-date-note" hidden>The &ldquo;As of&rdquo; date isn&rsquo;t switched on yet, so it won&rsquo;t be saved. Run <code>supabase-schema-update-28.sql</code> in the Supabase SQL editor, then reload this page.</p>
            <details class="fact-helper">
              <summary>Help me write one</summary>
              <button type="button" id="fact-suggest-btn" class="admin-btn admin-btn--small admin-btn--ghost">Suggest 3 from its dates</button>
              <div id="fact-suggestions" class="fact-suggestions"></div>
              <div class="fact-research">
                <input type="text" id="fact-seed" placeholder="Or an idea for Claude, e.g. its battery or the name" autocomplete="off" aria-label="Idea for a fact">
                <button type="button" id="fact-research-btn" class="admin-btn admin-btn--small">Research with Claude</button>
              </div>
              <p class="admin-hint" id="fact-helper-note">Claude finds 3 checked facts (free in the Claude app); paste the one you like into the box above.</p>
            </details>
          </div>

          <div class="admin-subfield">
            <span class="admin-subfield-label">Notes <span class="admin-optional">Optional, shown on the product page</span></span>
            <div class="richtext-toolbar">
              <button type="button" data-cmd="bold"><b>B</b></button>
              <button type="button" data-cmd="italic"><i>I</i></button>
              <button type="button" data-cmd="underline"><u>U</u></button>
              <button type="button" data-cmd="insertParagraph">&para;</button>
              <button type="button" id="richtext-link-btn">&#128279;</button>
              <button type="button" data-cmd="removeFormat" class="richtext-clear">&times;</button>
              <button type="button" id="richtext-clear-all-btn" class="richtext-clear-all">Clear all formatting</button>
            </div>
            <div id="rumor_note_editor" class="richtext-editor" contenteditable="true"></div>
            <details class="fact-helper">
              <summary>Help me write them</summary>
              <div class="fact-research">
                <input type="text" id="notes-seed" placeholder="Optional focus, e.g. what changed from the last model" autocomplete="off" aria-label="What the notes should focus on">
                <button type="button" id="notes-research-btn" class="admin-btn admin-btn--small">Research notes with Claude</button>
              </div>
              <p class="admin-hint" id="notes-helper-note">Claude drafts short notes with every point checked against two sources, and lists them so you can check too. Paste into the box above, edit, then save.</p>
            </details>
          </div>
        </section>

        <section class="admin-step" id="step-generations">
          <h3 class="admin-step-title"><span class="admin-step-num">3</span> Dates</h3>
          <p class="admin-hint">One line for each date, in the order they happen. Pick the day, month and year. If you only know the month, leave the day on &ldquo;Day&rdquo;; if you only know the year, leave the month too. Or type or paste the date into the box beside the menus, written any usual way. A pale date is only a starting point, copied from the line above or the last release: change it, or press &ldquo;&#10003; Use&rdquo; to keep it.</p>
          <div class="dates-panel" id="generation-add-panel">
            <div id="dates-panel"></div>
            <div class="dates-add" id="dates-add">
              <button type="button" class="admin-btn admin-btn--small" id="dates-add-release">+ Another release</button>
              <button type="button" class="admin-btn admin-btn--small" id="dates-add-dropped">+ A model discontinued separately</button>
            </div>
            <p id="generation-add-error" class="form-error"></p>
            <div id="in-countdown-wrap" class="admin-date-countdown">
              <label class="checkbox-label"><input type="checkbox" id="in_countdown"> &#9201; Show in the homepage countdown</label>
              <p id="in-countdown-hint" class="admin-hint">More than one product can be counted down at once, and each drops off by itself once its date passes.</p>
            </div>
            <div id="dates-parked" hidden>
              <span class="dates-time" id="preorder-time-wrap">
                <input type="time" id="preorder_time_clock" aria-label="Pre-order time" title="Blank: 1pm UK, when Apple&rsquo;s pre-orders usually open">
                <select id="preorder_time_zone" aria-label="Pre-order time zone"><option value="UK">UK (GMT/BST)</option><option value="ET">ET (New York)</option><option value="CT">CT (Chicago)</option><option value="PT">PT (California)</option><option value="CET">CET (Paris)</option></select>
              </span>
              <span class="dates-time" id="release-time-wrap">
                <input type="time" id="release_time_clock" aria-label="Release time" title="Blank: 8am on the day, when Apple Stores open">
                <select id="release_time_zone" aria-label="Time zone"><option value="UK">UK (GMT/BST)</option><option value="ET">ET (New York)</option><option value="CT">CT (Chicago)</option><option value="PT">PT (California)</option><option value="CET">CET (Paris)</option></select>
                <button type="button" id="release_time_clear" class="admin-btn admin-btn--small admin-btn--ghost">Clear time</button>
              </span>
              <button type="button" class="admin-btn admin-btn--small admin-end-line-btn" id="end_of_line_btn" aria-pressed="false" hidden>End of the line</button>
              <p class="admin-hint dates-line-note" id="last-in-line-text" hidden></p>
            </div>
          </div>
          <div class="admin-subfield" id="days-basis-wrap">
            <span class="admin-subfield-label">The big number on this product counts days since</span>
            <div class="segmented segmented--small" role="radiogroup" aria-label="Badge basis">
              <label><input type="radio" name="days_basis" id="days_basis_refresh" value="refresh" checked><span>Latest date</span></label>
              <label><input type="radio" name="days_basis" id="days_basis_launch" value="launch"><span>First launch</span></label>
            </div>
          </div>
        </section>

        <section class="admin-step" id="step-status">
          <h3 class="admin-step-title"><span class="admin-step-num">4</span> Replacement <span class="admin-optional">Optional</span></h3>
          <p class="admin-status-readout" id="status-readout"></p>
          <input type="checkbox" id="discontinued" hidden>
          <p id="discontinued-error" class="form-error"></p>
          <label><span class="admin-label-row">This product replaces <span class="admin-optional">Optional</span></span><select id="previous_model"></select></label>
          <div id="previous-model-choice" class="admin-subfield" style="display:none;">
            <span class="admin-subfield-label">Is that older product still on sale?</span>
            <div class="segmented segmented--small" role="radiogroup" aria-label="Older product status">
              <label><input type="radio" name="previous_model_action" value="keep" checked><span>Still on sale, leave it</span></label>
              <label><input type="radio" name="previous_model_action" value="discontinue"><span>Mark it discontinued</span></label>
            </div>
            <p class="admin-hint">&ldquo;Mark it discontinued&rdquo; sets its discontinued date to the day this product was announced (its release date if no announced date is recorded in step 3) and points it here. A discontinued date already on it is never changed.</p>
          </div>
          <label><span class="admin-label-row">Replaced by <span class="admin-optional">Optional</span></span><select id="replaced_by"></select></label>
          <p class="admin-hint">Setting this also tells the newer product that this one came before it, so there is no need to go and edit that one too. A product can be replaced while still on sale, so this is here whatever its status.</p>
          <div id="replaced-by-choice" class="admin-subfield" style="display:none;">
            <span class="admin-subfield-label">Is this product still on sale?</span>
            <div class="segmented segmented--small" role="radiogroup" aria-label="This product's status">
              <label><input type="radio" name="replaced_by_action" value="keep" checked><span>Still on sale, leave it</span></label>
              <label><input type="radio" name="replaced_by_action" value="discontinue"><span>Retire it</span></label>
            </div>
            <p class="admin-hint" id="replaced-by-choice-hint"></p>
          </div>
          <div id="discontinued-fields" hidden>
            <input type="checkbox" id="last_in_line" hidden>
          </div>
        </section>

        <section class="admin-step" id="step-links">
          <h3 class="admin-step-title"><span class="admin-step-num">5</span> Links <span class="admin-optional">All optional</span></h3>
          <p class="admin-hint">Tap a Find button to open a search for this product in a new tab, then paste the address back into the box. Searches are set to Apple's US site. Wikipedia can still fill itself in automatically.</p>
          <label>Apple product page<input type="url" id="apple_url" placeholder="https://www.apple.com/airpods-pro/" autocomplete="off"></label>
          <div><button type="button" class="admin-btn admin-btn--small admin-btn--ghost" data-find-link="apple">Find on apple.com</button></div>
          <label class="checkbox-label"><input type="checkbox" id="apple_url_unavailable"> Apple has taken this page down</label>
          <label>Apple specs page<input type="url" id="specs_url" placeholder="https://support.apple.com/en-us/111854" autocomplete="off"></label>
          <div><button type="button" class="admin-btn admin-btn--small admin-btn--ghost" data-find-link="specs">Find tech specs</button></div>
          <label class="checkbox-label"><input type="checkbox" id="specs_url_unavailable"> Apple no longer has a specs page for this</label>
          <p class="admin-hint">To remove a link, empty its box. On a discontinued product, a link that a current product also uses (Apple reused the address for the newer model) is swapped automatically for a link to that newer model.</p>
          <label>Wikipedia page<input type="url" id="external_link" placeholder="https://en.wikipedia.org/wiki/AirPods" autocomplete="off"></label>
          <div>
            <button type="button" class="admin-btn admin-btn--small admin-btn--ghost" data-find-link="wikipedia">Find on Wikipedia</button>
            <button type="button" class="admin-btn admin-btn--small admin-btn--primary" id="wikipedia-auto-btn">Fill automatically</button>
          </div>
          <p class="admin-hint" id="wikipedia-auto-status"></p>
          <label>Press release<input type="url" id="press_release_url" placeholder="https://www.apple.com/newsroom/..." autocomplete="off"></label>
          <fieldset class="video-kind" id="press-kind" hidden>
            <legend>Whose page is it? <span class="admin-optional">Shown beside the link</span></legend>
            <label><input type="radio" name="press_kind" value="official"> <span><strong>Apple&rsquo;s press release</strong> on Apple&rsquo;s own site</span></label>
            <label><input type="radio" name="press_kind" value="apple"> <span><strong>Apple&rsquo;s press release, an archive copy</strong> kept on someone else&rsquo;s site</span></label>
            <label><input type="radio" name="press_kind" value="independent"> <span><strong>Not from Apple</strong> news coverage of the launch (TechRadar, MacRumors&hellip;)</span></label>
            <p class="admin-hint" id="press-kind-note"></p>
          </fieldset>
          <div><button type="button" class="admin-btn admin-btn--small admin-btn--ghost" data-find-link="newsroom">Find in Apple Newsroom</button></div>
          <p class="admin-hint">Apple&rsquo;s own press releases usually only exist for recent products. With none, a link to coverage elsewhere is fine: the page then names the site and says it is not from Apple.</p>
        </section>

        <section class="admin-step" id="step-extras">
          <h3 class="admin-step-title"><span class="admin-step-num">6</span> Video <span class="admin-optional">Optional</span></h3>
          <div id="video-status" class="admin-video-status">No video yet.</div>
          <div>
            <label for="video-upload" class="admin-btn admin-btn--small admin-btn--primary">Upload a video</label>
            <input type="file" id="video-upload" accept="video/*" class="admin-file-input">
          </div>
          <label>Or link to a video<input type="url" id="video_link" placeholder="https://www.youtube.com/watch?v=..." autocomplete="off"></label>
          <p class="admin-hint">YouTube and Vimeo play right on the product page. A link anywhere else shows as &ldquo;Watch on &hellip;&rdquo; in the details.</p>
          <fieldset class="video-kind" id="video-kind">
            <legend>Whose video is it? <span class="admin-optional">Shown as a label under the video</span></legend>
            <label><input type="radio" name="video_kind" value="official"> <span><strong>Official Apple video</strong> from Apple&rsquo;s own channel</span></label>
            <label><input type="radio" name="video_kind" value="apple"> <span><strong>Original Apple video</strong> made by Apple, uploaded by someone else</span></label>
            <label><input type="radio" name="video_kind" value="independent"> <span><strong>Independent video</strong> not made by Apple (a review, a collector&rsquo;s walkthrough)</span></label>
            <label><input type="radio" name="video_kind" value="" checked> <span>No label</span></label>
          </fieldset>
          <div>
            <button type="button" id="video-find-btn" class="admin-btn admin-btn--small">Find a video with Claude</button>
          </div>
          <p class="admin-hint" id="video-find-note">Claude looks for Apple&rsquo;s own video first. It may suggest someone else&rsquo;s too, but marks each as not official and gives the link, so you can watch it before using it.</p>
          <p id="video-error" class="form-error"></p>
        </section>

        <div class="admin-save-bar">
          <button type="submit" id="save-product-btn" class="admin-btn admin-btn--primary">Save product</button>
          <button type="button" id="cancel-product-btn" class="admin-btn admin-btn--ghost">Cancel</button>
          <p id="save-error" class="form-error admin-save-error" role="alert"></p>
          <button type="button" id="delete-product-btn" class="admin-btn admin-btn--danger" style="display:none;">Delete</button>
        </div>
      </form>
    </div>
  </div>

  <div id="tab-families" class="admin-tab-panel" style="display:none;">
    <h2>Product families</h2>
    <p class="admin-hint">Every family, with the icon used on cards and category pages. A new family shows on the site once it has its first product.</p>
    <button type="button" id="new-family-btn" class="admin-btn admin-btn--primary family-admin-new-btn" aria-expanded="false" aria-controls="new-family-form">+ New family</button>
    <form id="new-family-form" class="family-admin-new" hidden>
      <label>Family name<input type="text" id="new-family-name" placeholder="e.g. eMac" autocomplete="off" maxlength="60"></label>
      <div>
        <label for="new-family-icon">Icon <span class="admin-optional">Optional</span></label>
        <input type="file" id="new-family-icon" accept="image/*">
      </div>
      <p id="new-family-error" class="form-error" role="alert"></p>
      <div class="family-admin-new-actions">
        <button type="submit" id="new-family-save" class="admin-btn admin-btn--primary">Create family</button>
        <button type="button" id="new-family-cancel" class="admin-btn admin-btn--ghost">Cancel</button>
      </div>
    </form>
    <div id="family-admin-list" class="family-admin-list">Loading families...</div>
  </div>

  <div id="tab-gallery" class="admin-tab-panel" style="display:none;">
    <div id="gallery-list-view">
      <button id="new-photo-btn" class="admin-btn admin-btn--primary">Add new photo</button>
      <p class="admin-hint" id="gallery-pin-hint"><strong>Pin to top</strong> spreads one album across the top of the Gallery page as a wide banner. Pinning another moves the banner to it; <strong>Unpin</strong> takes the banner away.</p>
      <div id="gallery-speed" class="gallery-speed" hidden>
        <p id="gallery-speed-text"></p>
        <button type="button" id="gallery-speed-btn" class="admin-btn">Make quick-loading copies</button>
      </div>
      <div id="gallery-list" class="admin-list"></div>
    </div>

    <div id="gallery-form-view" style="display:none;">
      <button type="button" id="gallery-back-to-list-btn" class="admin-back-link">&larr; Back to gallery</button>
      <h3 id="gallery-form-title">Add photo</h3>
      <form id="gallery-form" class="admin-form">
        <div class="admin-subfield">
          <span class="admin-subfield-label">Photos (up to 24 in one album; the first is the main one)</span>
          <div id="gallery-image-thumbs" class="admin-thumbs"></div>
          <p class="admin-hint admin-thumbs-hint" id="gallery-image-order-hint" hidden>To change the order, press a photo&rsquo;s arrows or drag it onto another. The number is its place; &#9733; makes it the main photo.</p>
          <p class="admin-hint admin-thumbs-hint" id="gallery-image-upload-status" role="status" hidden></p>
          <label for="gallery-image-upload" class="admin-btn admin-btn--small admin-btn--primary">Add photos</label>
          <input type="file" id="gallery-image-upload" accept="image/*" multiple class="admin-file-input">
        </div>

        <label>Caption (optional)<input type="text" id="gallery-caption" placeholder="e.g. iPhone 17 Pro in Cosmic Orange" autocomplete="off"></label>
        <label>Story (optional)<textarea id="gallery-story" rows="5" placeholder="Your own story, or rough notes for Claude to write up. e.g. busy Cardiff store, day after iPhone Duo launch, everyone round the Duo table"></textarea></label>
        <p class="admin-hint story-count" id="gallery-story-count" aria-live="off"></p>
        <p class="admin-hint">A few lines of context, shown in full on the album&rsquo;s page and in Google results. Gallery tiles show its first sentence or two, never cut off mid-sentence. There&rsquo;s no limit, but under 600 characters reads best.</p>
        <div class="admin-ask-row">
          <button type="button" id="gallery-reword-story" class="admin-btn admin-btn--small admin-btn--primary">Write up my words</button>
          <button type="button" id="gallery-ask-story" class="admin-btn admin-btn--small">Start from scratch</button>
        </div>
        <p class="admin-hint" id="gallery-ask-story-note" role="status"><strong>Write up my words:</strong> type rough notes in the Story box and Claude turns them into a finished line. <strong>Start from scratch:</strong> leave it empty and Claude finds something surprising about the place or product, checked against two sources.</p>

        ${datePrecisionFieldHtml('gallery_date_taken', 'Date taken')}

        <label>Location
          <input type="text" id="gallery-location" list="gallery-location-options" placeholder="e.g. Cardiff" autocomplete="off">
          <datalist id="gallery-location-options"></datalist>
        </label>

        <label>Country
          <input type="text" id="gallery-country" list="gallery-country-options" placeholder="e.g. United Kingdom" autocomplete="off">
          <datalist id="gallery-country-options"></datalist>
        </label>

        <div class="admin-subfield">
          <span class="admin-subfield-label">Tags</span>
          <ul id="gallery-tags-list" class="refresh-history-list"></ul>
          <div class="refresh-history-add">
            <input type="text" id="new-gallery-tag" placeholder="e.g. iPhone 17, Space Grey" autocomplete="off">
            <button type="button" id="add-gallery-tag-btn" class="admin-btn admin-btn--small">Add tag</button>
          </div>
        </div>

        <button type="submit" class="admin-btn admin-btn--primary">Save photo</button>
      </form>
    </div>
  </div>

  <div id="tab-event" class="admin-tab-panel" style="display:none;">
    <p class="admin-hint">The next event takes the big tile on the homepage on its own: it counts down to the start, shows <strong>Live now</strong> with a Watch live button while it&rsquo;s on, then <strong>Just announced</strong> with the products you add here, linking to the event&rsquo;s page, for 48 hours after it starts. Then the featured products come back. Nothing to remove by hand. Saving here updates the site in about a minute.</p>
    <p class="admin-hint" id="event-status" aria-live="polite"></p>
    <div id="event-list-view">
      <button id="new-event-btn" class="admin-btn admin-btn--primary">Add new event</button>
      <div id="event-list" class="admin-list"></div>
    </div>

    <div id="event-form-view" style="display:none;">
      <button type="button" id="event-back-to-list-btn" class="admin-back-link">&larr; Back to events</button>
      <h3 id="event-form-title">Add event</h3>
      <form id="event-form" class="admin-form">
        <label>Title<input type="text" id="event_heading" placeholder="e.g. Apple Event: It's Glowtime" autocomplete="off"></label>
        <div class="admin-subfield">
          <span class="admin-subfield-label">Image</span>
          <div id="event-image-thumb" class="admin-thumbs"></div>
          <label for="event-image-upload" class="admin-btn admin-btn--small admin-btn--primary">Choose image</label>
          <input type="file" id="event-image-upload" accept="image/*" class="admin-file-input">
        </div>
        <input type="hidden" id="event_image_url">
        <label>Event date<input type="date" id="event_date" autocomplete="off"></label>
        <label class="checkbox-label"><input type="checkbox" id="event_featured"> &#9733; Feature this event on the homepage</label>
        <p class="admin-hint">Only needed if two events overlap: a featured one goes first. Either way an event leaves the homepage 48 hours after it starts.</p>
        <label>Event time, with its time zone, e.g. "10am PT" (the countdown and the UK time are worked out from it; with no time, 10am PT is assumed)<input type="text" id="event_time" placeholder="10am PT" autocomplete="off"></label>
        <label>Link to Apple's event page (optional)<input type="url" id="event_url" placeholder="https://www.apple.com/apple-events/" autocomplete="off"></label>
        <p class="admin-hint">Add it when there's a live stream: the homepage then shows <strong>Watch live</strong> while it's on. Leave it empty when there's nothing to watch (news by press release).</p>
        <div class="admin-subfield">
          <span class="admin-subfield-label">Summary <span class="admin-optional">Optional, a line or two on what happened, shown on the event page and in Google results</span></span>
          <div class="richtext-toolbar">
            <button type="button" data-editor="event_summary_editor" data-cmd="bold" aria-label="Bold"><b>B</b></button>
            <button type="button" data-editor="event_summary_editor" data-cmd="italic" aria-label="Italic"><i>I</i></button>
            <button type="button" data-editor="event_summary_editor" data-cmd="underline" aria-label="Underline"><u>U</u></button>
            <button type="button" data-editor="event_summary_editor" data-cmd="insertParagraph" aria-label="New paragraph">&para;</button>
            <button type="button" data-link-for="event_summary_editor" aria-label="Add a link">&#128279;</button>
            <button type="button" data-editor="event_summary_editor" data-cmd="removeFormat" class="richtext-clear" aria-label="Remove formatting from the selection">&times;</button>
            <button type="button" id="event-summary-clear-all-btn" class="richtext-clear-all">Clear all formatting</button>
          </div>
          <div id="event_summary_editor" class="richtext-editor richtext-editor--short" contenteditable="true" data-placeholder="e.g. Apple unveiled iPhone 18 Pro with a new camera system, alongside Apple Watch Series 12."></div>
          <p class="admin-hint" id="event-summary-count"></p>
        </div>
        <div class="admin-subfield">
          <span class="admin-subfield-label">Announced products (optional, add once you know what was revealed)</span>
          <ul id="event-products-list" class="refresh-history-list"></ul>
          <div class="refresh-history-add">
            <input type="text" id="new-event-product" placeholder="e.g. iPhone 17, Apple Watch Series 11" autocomplete="off">
            <button type="button" id="add-event-product-btn" class="admin-btn admin-btn--small">Add</button>
          </div>
        </div>
        <button type="submit" class="admin-btn admin-btn--primary">Save event</button>
      </form>
    </div>
  </div>


  <div id="tab-earnings" class="admin-tab-panel" style="display:none;">
    <p class="admin-hint">Apple&rsquo;s quarterly results. The next date shows on the homepage under the countdown (or as the countdown when nothing else is coming up) and at the top of the <a href="/earnings/" target="_blank" rel="noopener">Earnings page</a>. After the call, add Apple&rsquo;s press release link and a one-line headline. Saving publishes the site.</p>
    <div id="earnings-list-view">
      <button type="button" id="new-earnings-btn" class="admin-btn admin-btn--primary">Add a quarter</button>
      <div id="earnings-list" class="admin-list"></div>
    </div>
    <div id="earnings-form-view" style="display:none;">
      <button type="button" id="earnings-back-btn" class="admin-back-link">&larr; Back to earnings</button>
      <h3 id="earnings-form-title">Add a quarter</h3>
      <form id="earnings-form" class="admin-form">
        <div class="earnings-form-row">
          <label>Fiscal year<input type="number" id="earn_year" min="2000" max="2100" required></label>
          <label>Quarter<select id="earn_quarter" required><option value="1">Q1 (Oct&ndash;Dec)</option><option value="2">Q2 (Jan&ndash;Mar)</option><option value="3">Q3 (Apr&ndash;Jun)</option><option value="4">Q4 (Jul&ndash;Sep)</option></select></label>
        </div>
        <div class="earnings-form-row">
          <label>Results date<input type="date" id="earn_date" required></label>
          <label>Results time<input type="text" id="earn_time" value="1:30pm PT" autocomplete="off"></label>
          <label>Call time<input type="text" id="earn_call" value="2pm PT" autocomplete="off"></label>
        </div>
        <label>Quarter ended (optional)<input type="date" id="earn_qend"></label>
        <label>Apple&rsquo;s press release link (after the call)<input type="url" id="earn_url" placeholder="https://www.apple.com/newsroom/2026/11/apple-reports-fourth-quarter-results/" autocomplete="off"></label>
        <label>Headline (optional, one line)<input type="text" id="earn_headline" placeholder="e.g. Revenue $112.4bn, up 10%" autocomplete="off"></label>
        <p id="earnings-error" class="form-error"></p>
        <button type="submit" class="admin-btn admin-btn--primary">Save and publish</button>
        <span id="earnings-status" class="admin-hint"></span>
      </form>
    </div>
  </div>

  <div id="tab-x" class="admin-tab-panel" style="display:none;">
    <div class="x-views-head">
      <h3 class="x-views-title">X posts: what would you like to do?</h3>
      <div class="x-views" role="tablist" aria-label="X posts">
        <button type="button" class="x-view-btn" role="tab" aria-selected="false" aria-controls="x-compose" data-x-view="compose">
          <span class="x-view-name">Create a post</span>
          <span class="x-view-sub">Write your own, or start from an idea</span>
        </button>
        <button type="button" class="x-view-btn active" role="tab" aria-selected="true" aria-controls="x-drafts" data-x-view="drafts">
          <span class="x-view-name">Review drafts</span>
          <span class="x-view-sub" id="x-view-drafts-sub">Made for you each morning</span>
        </button>
        <button type="button" class="x-view-btn" role="tab" aria-selected="false" aria-controls="x-sched" data-x-view="sched">
          <span class="x-view-name">Scheduled</span>
          <span class="x-view-sub" id="x-view-sched-sub">Waiting in Buffer to go out</span>
        </button>
        <button type="button" class="x-view-btn" role="tab" aria-selected="false" aria-controls="x-replies" data-x-view="replies">
          <span class="x-view-name">Reply ideas</span>
          <span class="x-view-sub" id="x-view-replies-sub">Replies to today&rsquo;s news</span>
        </button>
        <button type="button" class="x-view-btn" role="tab" aria-selected="false" aria-controls="x-people" data-x-view="people">
          <span class="x-view-name">People</span>
          <span class="x-view-sub" id="x-view-people-sub">Accounts you can tag</span>
        </button>
      </div>
      <p class="admin-hint x-intro">Posts for the Apple Sunset X account only. Nothing here is saved or shown on the website.</p>
    </div>

    <section class="x-sched" id="x-sched" data-x-panel="sched" aria-labelledby="x-sched-title" hidden>
      <div class="x-sched-top">
        <div class="x-sched-head">
          <h3 class="x-sched-title" id="x-sched-title">Scheduled on X</h3>
          <div class="x-sched-tools">
            <button type="button" id="x-sched-refresh" class="x-sched-tool" aria-label="Refresh the list from Buffer" title="Refresh">&#8635;</button>
            <a class="x-sched-tool x-sched-tool--text" href="https://publish.buffer.com/" target="_blank" rel="noopener">Open Buffer <span aria-hidden="true">&#8599;</span></a>
          </div>
        </div>
        <div class="x-sched-stats" id="x-sched-stats"><p class="x-sched-msg">Checking Buffer&hellip;</p></div>
      </div>
      <div class="x-sched-body" id="x-sched-body"></div>
    </section>

    <section class="x-drafts" id="x-drafts" data-x-panel="drafts" aria-labelledby="x-drafts-title">
      <div class="x-drafts-head">
        <h3 class="admin-form-section" id="x-drafts-title">Drafts to review</h3>
        <button type="button" id="x-drafts-make" class="admin-btn admin-btn--small">Make drafts now</button>
      </div>
      <p class="admin-hint" id="x-drafts-status">Each morning: posts from your data, and researched ones from Claude, ready to send to Buffer or reject.</p>
      <div id="x-drafts-list" class="x-drafts-list"></div>
    </section>

    <section class="x-drafts x-replies" id="x-replies" data-x-panel="replies" aria-labelledby="x-replies-title" hidden>
      <div class="x-drafts-head">
        <h3 class="admin-form-section" id="x-replies-title">Reply ideas</h3>
      </div>
      <p class="admin-hint" id="x-replies-status">Each morning: news stories about products on the site, each with a reply made from your own figures. Nothing is sent from here: you post each reply yourself on X.</p>
      <div id="x-replies-list" class="x-drafts-list"></div>
    </section>

    <section class="x-people" id="x-people" data-x-panel="people" aria-labelledby="x-people-title" hidden>
      <h3 class="admin-form-section" id="x-people-title">People on X</h3>
      <p class="admin-hint">Everyone offered when you tag a post. Add or remove someone here and every post&rsquo;s tag box follows.</p>
      <div class="x-people-find">
        <input type="text" id="x-people-input" placeholder="Name or @handle" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search your list, or type an @handle to add" aria-describedby="x-people-note">
        <button type="button" class="admin-btn" id="x-people-search">Search X</button>
        <button type="button" class="admin-btn admin-btn--primary" id="x-people-add">Add</button>
      </div>
      <p class="x-people-note" id="x-people-note" aria-live="polite"></p>
      <ul class="x-people-list" id="x-people-list"></ul>
    </section>

    <div class="x-compose" id="x-compose" data-x-panel="compose" hidden>
      <div class="x-editing" id="x-editing" hidden>
        <button type="button" id="x-editing-back" class="x-editing-back">&lsaquo; Back to drafts</button>
      </div>

      <section class="x-box x-begin" id="x-step-start" aria-label="Start a post">
        <div class="x-begin-bar">
          <input type="text" id="x-topic" placeholder="Type an idea, or paste an article&rsquo;s link" autocomplete="off" aria-label="An idea for Claude, or an article&rsquo;s link">
          <select id="x-ask-count" class="x-ask-count" aria-label="How many posts">
            <option value="1">1 post</option>
            <option value="3" selected>3 posts</option>
            <option value="5">5 posts</option>
          </select>
          <button type="button" id="x-ask-btn" class="admin-btn admin-btn--primary">Write it</button>
        </div>
        <div class="x-ask-photos x-photos" id="x-ask-photos">
          <ul class="x-photos-list" id="x-ask-photos-list" hidden></ul>
          <div class="x-photos-row">
            <button type="button" class="admin-btn admin-btn--small" id="x-ask-photos-btn">Add photos</button>
            <span class="admin-hint" id="x-ask-photos-hint">Claude looks at them before writing.</span>
            <input type="file" id="x-ask-photos-input" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" multiple hidden>
          </div>
          <p class="form-error" id="x-ask-photos-error" aria-live="polite"></p>
        </div>
        <p class="x-begin-more">
          <button type="button" class="x-link-btn" id="x-ideas-btn">Ideas from my data</button>
          <button type="button" class="x-link-btn" id="x-begin-more-btn" aria-expanded="false" aria-controls="x-begin-extra">More</button>
        </p>
        <div class="x-begin-extra" id="x-begin-extra" hidden>
          <p class="admin-hint x-bookmarklet-row">Drag <a id="x-bookmarklet" class="x-bookmarklet" href="#">&#8599; Tweet this</a> to your bookmarks bar, then click it on any article to make its post here.</p>
          <p class="admin-hint x-ask-other"><button type="button" class="x-link-btn x-ask-app" id="x-claude-btn">Write it in the Claude app instead</button> <span id="x-ask-connected" hidden><button type="button" class="x-link-btn" id="x-ask-reconnect">Change Claude&rsquo;s token</button></span> <span id="x-claude-note"></span></p>
          <textarea id="x-claude-request" class="x-chat-request" rows="5" readonly hidden aria-label="The request for Claude"></textarea>
            <div class="x-chat" id="x-chat" hidden>
              <p class="admin-hint x-chat-line"><span id="x-chat-status">Opens a new Claude chat each time.</span> <button type="button" class="x-chat-toggle" id="x-chat-edit" aria-expanded="false" aria-controls="x-chat-form">Use one chat</button></p>
              <div class="x-chat-form" id="x-chat-form" hidden>
                <label class="x-chat-label" for="x-chat-link">Link to your &ldquo;Social Media Posts&rdquo; chat in Claude</label>
                <div class="x-start-field">
                  <input type="url" id="x-chat-link" placeholder="https://claude.ai/chat/&hellip;" autocomplete="off" spellcheck="false">
                  <button type="button" class="admin-btn" id="x-chat-save">Save</button>
                  <button type="button" class="admin-btn admin-btn--ghost" id="x-chat-clear" hidden>Clear</button>
                </div>
                <p class="admin-hint">In Claude, start a chat and rename it &ldquo;Social Media Posts&rdquo;, then copy its address from the top of the browser and paste it here. From then on the Write button opens that chat with the request copied: paste it in and press Enter. The phone app uses the same chat.</p>
                <p class="form-error" id="x-chat-error"></p>
              </div>
            </div>
        </div>
        <p class="x-begin-note" id="x-article-note" aria-live="polite"></p>
            <div class="x-ask-connect" id="x-ask-connect" hidden>
              <p class="x-ask-connect-title">Connect Claude (once)</p>
              <p class="admin-hint x-ask-where">The token is a long code that Claude makes for you. It isn&rsquo;t on this page yet: you get it from Claude in steps 1 and 2.</p>
              <ol class="x-ask-steps">
                <li><a class="admin-btn admin-btn--primary x-ask-open" href="https://claude.ai/code/routines/trig_011iuYA7DGagAsiEgsM4YXHy" target="_blank" rel="noopener">Open the task in Claude &#8599;</a> It opens in a new tab: the task is called &ldquo;Write X posts on request&rdquo;. Open the menu next to its name and choose <b>Edit</b>.</li>
                <li>In the <b>Trigger</b> row press <b>+</b> and choose <b>API</b>, then press <b>Generate token</b>. Claude shows the token, a long code starting <b>sk-ant-</b>. Copy it (it is shown once).</li>
                <li>Come back to this tab and paste it here:</li>
              </ol>
              <div class="x-start-field">
                <input type="password" id="x-ask-token" placeholder="sk-ant-&hellip;" autocomplete="off" spellcheck="false" aria-label="The task&rsquo;s API token">
                <button type="button" class="admin-btn admin-btn--primary" id="x-ask-connect-btn">Connect</button>
              </div>
              <p class="admin-hint">It is kept encrypted on the site, never shown again, and can only start that one task. It runs on your own Claude plan: there is nothing extra to pay.</p>
              <p class="form-error" id="x-ask-connect-error"></p>
            </div>
        <div class="x-ask-status" id="x-ask-status" hidden>
          <span class="x-ask-status-text" id="x-ask-status-text" aria-live="polite"></span>
          <a class="x-ask-watch" id="x-ask-watch" href="#" target="_blank" rel="noopener" hidden>Watch Claude work</a>
          <button type="button" class="x-link-btn x-ask-new" id="x-ask-new" hidden>Start a new idea</button>
        </div>
        <div id="x-ideas" class="fact-suggestions"></div>
        <div class="x-ask-results" id="x-ask-results"></div>
      </section>

      <section class="x-box x-post" aria-label="Your post">
        <div class="x-post-words">
          <h3 class="x-post-title"><label for="x-preview">Your post</label></h3>
          <textarea id="x-preview" class="x-preview" rows="8" placeholder="Write your post here"></textarea>
          <textarea id="x-text" hidden aria-hidden="true" tabindex="-1"></textarea>
          <div class="x-post-tools">
            <button type="button" class="x-tool" data-x-tool="x-emoji-row" aria-expanded="false" aria-controls="x-emoji-row">Emoji</button>
            <button type="button" class="x-tool" data-x-tool="x-tag-box" aria-expanded="false" aria-controls="x-tag-box">Tag</button>
            <button type="button" class="x-tool" data-x-tool="x-link-row" aria-expanded="false" aria-controls="x-link-row">Link</button>
            <span id="x-count" class="x-count"></span>
          </div>
          <div class="x-emoji-row" id="x-emoji-row" hidden><button type="button" class="x-emoji" data-emoji="🍎" aria-label="Add 🍎">🍎</button><button type="button" class="x-emoji" data-emoji="🍏" aria-label="Add 🍏">🍏</button><button type="button" class="x-emoji" data-emoji="📱" aria-label="Add 📱">📱</button><button type="button" class="x-emoji" data-emoji="💻" aria-label="Add 💻">💻</button><button type="button" class="x-emoji" data-emoji="🖥️" aria-label="Add 🖥️">🖥️</button><button type="button" class="x-emoji" data-emoji="⌚" aria-label="Add ⌚">⌚</button><button type="button" class="x-emoji" data-emoji="🎧" aria-label="Add 🎧">🎧</button><button type="button" class="x-emoji" data-emoji="📺" aria-label="Add 📺">📺</button><button type="button" class="x-emoji" data-emoji="⌨️" aria-label="Add ⌨️">⌨️</button><button type="button" class="x-emoji" data-emoji="🖱️" aria-label="Add 🖱️">🖱️</button><button type="button" class="x-emoji" data-emoji="🔋" aria-label="Add 🔋">🔋</button><button type="button" class="x-emoji" data-emoji="🔌" aria-label="Add 🔌">🔌</button><button type="button" class="x-emoji" data-emoji="📸" aria-label="Add 📸">📸</button><button type="button" class="x-emoji" data-emoji="🎮" aria-label="Add 🎮">🎮</button><button type="button" class="x-emoji" data-emoji="🎵" aria-label="Add 🎵">🎵</button><button type="button" class="x-emoji" data-emoji="💡" aria-label="Add 💡">💡</button><button type="button" class="x-emoji" data-emoji="📅" aria-label="Add 📅">📅</button><button type="button" class="x-emoji" data-emoji="🗓️" aria-label="Add 🗓️">🗓️</button><button type="button" class="x-emoji" data-emoji="⏳" aria-label="Add ⏳">⏳</button><button type="button" class="x-emoji" data-emoji="⏰" aria-label="Add ⏰">⏰</button><button type="button" class="x-emoji" data-emoji="🆕" aria-label="Add 🆕">🆕</button><button type="button" class="x-emoji" data-emoji="🔜" aria-label="Add 🔜">🔜</button><button type="button" class="x-emoji" data-emoji="💰" aria-label="Add 💰">💰</button><button type="button" class="x-emoji" data-emoji="💷" aria-label="Add 💷">💷</button><button type="button" class="x-emoji" data-emoji="💵" aria-label="Add 💵">💵</button><button type="button" class="x-emoji" data-emoji="📈" aria-label="Add 📈">📈</button><button type="button" class="x-emoji" data-emoji="📉" aria-label="Add 📉">📉</button><button type="button" class="x-emoji" data-emoji="🛒" aria-label="Add 🛒">🛒</button><button type="button" class="x-emoji" data-emoji="📦" aria-label="Add 📦">📦</button><button type="button" class="x-emoji" data-emoji="🎉" aria-label="Add 🎉">🎉</button><button type="button" class="x-emoji" data-emoji="🥳" aria-label="Add 🥳">🥳</button><button type="button" class="x-emoji" data-emoji="🔥" aria-label="Add 🔥">🔥</button><button type="button" class="x-emoji" data-emoji="👀" aria-label="Add 👀">👀</button><button type="button" class="x-emoji" data-emoji="🤔" aria-label="Add 🤔">🤔</button><button type="button" class="x-emoji" data-emoji="🤯" aria-label="Add 🤯">🤯</button><button type="button" class="x-emoji" data-emoji="😮" aria-label="Add 😮">😮</button><button type="button" class="x-emoji" data-emoji="😍" aria-label="Add 😍">😍</button><button type="button" class="x-emoji" data-emoji="😂" aria-label="Add 😂">😂</button><button type="button" class="x-emoji" data-emoji="👏" aria-label="Add 👏">👏</button><button type="button" class="x-emoji" data-emoji="🙌" aria-label="Add 🙌">🙌</button><button type="button" class="x-emoji" data-emoji="👍" aria-label="Add 👍">👍</button><button type="button" class="x-emoji" data-emoji="❤️" aria-label="Add ❤️">❤️</button><button type="button" class="x-emoji" data-emoji="💯" aria-label="Add 💯">💯</button><button type="button" class="x-emoji" data-emoji="⭐" aria-label="Add ⭐">⭐</button><button type="button" class="x-emoji" data-emoji="🏆" aria-label="Add 🏆">🏆</button><button type="button" class="x-emoji" data-emoji="🚀" aria-label="Add 🚀">🚀</button><button type="button" class="x-emoji" data-emoji="✨" aria-label="Add ✨">✨</button><button type="button" class="x-emoji" data-emoji="⚡" aria-label="Add ⚡">⚡</button><button type="button" class="x-emoji" data-emoji="👇" aria-label="Add 👇">👇</button><button type="button" class="x-emoji" data-emoji="👉" aria-label="Add 👉">👉</button><button type="button" class="x-emoji" data-emoji="➡️" aria-label="Add ➡️">➡️</button><button type="button" class="x-emoji" data-emoji="✅" aria-label="Add ✅">✅</button><button type="button" class="x-emoji" data-emoji="❌" aria-label="Add ❌">❌</button><button type="button" class="x-emoji" data-emoji="⚠️" aria-label="Add ⚠️">⚠️</button><button type="button" class="x-emoji" data-emoji="📣" aria-label="Add 📣">📣</button><button type="button" class="x-emoji" data-emoji="🔔" aria-label="Add 🔔">🔔</button><button type="button" class="x-emoji" data-emoji="📰" aria-label="Add 📰">📰</button><button type="button" class="x-emoji" data-emoji="🧵" aria-label="Add 🧵">🧵</button><button type="button" class="x-emoji" data-emoji="🔗" aria-label="Add 🔗">🔗</button><button type="button" class="x-emoji" data-emoji="🇬🇧" aria-label="Add 🇬🇧">🇬🇧</button><button type="button" class="x-emoji" data-emoji="🇺🇸" aria-label="Add 🇺🇸">🇺🇸</button></div>
          <div class="x-tag-box" id="x-tag-box" hidden>
            <label class="checkbox-label"><input type="checkbox" id="x-tags" checked> #Apple and the product as hashtags</label>
            <div class="x-tag-row" id="x-tag-row"></div>
          </div>
          <div class="x-link-row" id="x-link-row" hidden>
            <input type="text" id="x-link" placeholder="https://applesunset.com/" autocomplete="off" aria-label="Link">
            <select id="x-link-where" aria-label="Where the link goes">
              <option value="reply">as a reply under the post</option>
              <option value="post">in the post</option>
              <option value="none">left out</option>
            </select>
          </div>
          <p id="x-over" class="x-over" hidden><span id="x-over-text"></span> <button type="button" id="x-over-tags" class="admin-btn admin-btn--small">Remove the hashtags</button></p>
          <div id="x-reply-note" class="x-reply-note" hidden>
            <p class="x-reply-words"><span class="x-reply-lead" id="x-reply-lead">Then, as a reply under it:</span> <span id="x-reply-text"></span></p>
            <button type="button" id="x-reply-toggle" class="admin-btn admin-btn--small">Remove reply</button>
          </div>
          <p id="x-link-note" class="admin-hint x-card-note" hidden></p>
        </div>

        <div class="x-post-pic">
          <div class="x-pic-stage" id="x-pic-stage">
            <img id="x-card" class="x-card" alt="The picture on this post" hidden>
            <div id="x-art" class="x-art" role="img" aria-label="The picture on this post, with your words" hidden></div>
            <canvas id="x-made" class="x-made" width="960" height="540" role="img" aria-label="The picture Claude made" hidden></canvas>
            <div id="x-photo-preview" class="x-photo-preview" hidden></div>
            <p class="x-pic-empty" id="x-pic-empty"></p>
          </div>
          <div class="x-pic-choices x-pic-kinds" id="x-pic-kinds" role="group" aria-label="The picture on this post">
            <button type="button" class="x-pic-choice" data-pic="claude" hidden>Claude&rsquo;s picture</button>
            <button type="button" class="x-pic-choice" data-pic="card">Card</button>
            <button type="button" class="x-pic-choice" data-pic="made">Describe one</button>
            <button type="button" class="x-pic-choice" data-pic="photos">My photos</button>
            <button type="button" class="x-pic-choice" data-pic="none">None</button>
          </div>

          <details class="x-card-edit" id="x-art-edit" hidden>
            <summary>Change the words</summary>
            <div class="x-art-lines" id="x-art-lines"></div>
            <p class="x-make-note" id="x-art-note" aria-live="polite" hidden></p>
          </details>
          <p class="admin-hint x-art-none" id="x-art-none" hidden>The words on this one are part of the picture. Choose Card to write your own.</p>

          <div class="x-make" id="x-make" hidden>
            <textarea id="x-make-words" rows="2" maxlength="400" placeholder="e.g. an iMac G3 on a beach at sunrise. Leave it empty and Claude picks something for your post." aria-label="Describe the picture or video"></textarea>
            <div class="x-make-row">
              <button type="button" class="admin-btn admin-btn--primary" id="x-make-still">Make a picture</button>
              <button type="button" class="admin-btn admin-btn--primary" id="x-make-film">Make a video</button>
            </div>
            <p class="x-make-note" id="x-make-note" aria-live="polite" hidden></p>
            <input type="text" id="x-make-title" maxlength="60" placeholder="Words across the top (optional)" autocomplete="off" aria-label="Words across the top" hidden>
            <div class="x-make-before" id="x-make-before" hidden></div>
          </div>

          <div class="x-photos" id="x-photos" hidden>
            <div class="x-pic-choices" id="x-photos-how" role="group" aria-label="How the photos go out" hidden>
              <button type="button" class="x-pic-choice" data-how="card">On a card</button>
              <button type="button" class="x-pic-choice" data-how="alone">On their own</button>
            </div>
            <ul class="x-photos-list" id="x-photos-list" hidden></ul>
            <button type="button" class="admin-btn admin-btn--small" id="x-photos-btn">Add photos</button>
            <input type="file" id="x-photos-input" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" multiple hidden>
            <p class="form-error" id="x-photos-error"></p>
          </div>

          <div class="x-card-photo" id="x-card-photo" hidden>
            <img id="x-card-photo-thumb" class="x-card-photo-thumb" alt="" hidden>
            <label class="checkbox-label" id="x-card-photo-on-label" hidden><input type="checkbox" id="x-card-photo-on" checked> Use this photo on the card</label>
            <button type="button" class="admin-btn admin-btn--small" id="x-card-photo-pick">Choose a photo</button>
            <input type="file" id="x-card-photo-file" accept="image/*" hidden>
            <span class="admin-hint" id="x-card-photo-note"></span>
          </div>
          <p id="x-card-note" class="admin-hint x-card-note" hidden></p>
          <details class="x-card-edit" id="x-card-edit">
            <summary>Change the card</summary>
            <div class="x-card-fields" id="x-card-fields">
            <p class="admin-hint x-card-news-hint" id="x-card-news-hint" hidden>Main text is the story&rsquo;s headline. Headline is your own figure for the product: leave it empty for none.</p>
            <label for="x-card-label">Heading <span class="admin-hint">the small line at the top, e.g. Did you know?</span></label>
            <input type="text" id="x-card-label" value="Did you know?" autocomplete="off">
            <label for="x-card-title">Title <span class="admin-hint">optional, e.g. iPhone 16</span></label>
            <input type="text" id="x-card-title" autocomplete="off" maxlength="40">
            <label for="x-card-headline">Headline <span class="admin-hint">the big text: a figure like 1,433 days, or a few words</span></label>
            <input type="text" id="x-card-headline" autocomplete="off" maxlength="60">
            <label for="x-card-line">Main text <span class="admin-hint">select words, then B or I; &bull; starts a list</span></label>
            <div class="x-format" role="toolbar" aria-label="Format the main text">
              <button type="button" class="x-format-btn" data-format="bold" aria-label="Bold" title="Bold"><b>B</b></button>
              <button type="button" class="x-format-btn" data-format="italic" aria-label="Italic" title="Italic"><i>I</i></button>
              <button type="button" class="x-format-btn x-format-btn--wide" data-format="bullet" aria-label="Bullet points" title="Bullet points">&bull; List</button>
            </div>
            <textarea id="x-card-line" rows="4"></textarea>
            <label for="x-card-source">Source <span class="admin-hint">small text at the bottom, e.g. Source: 9to5Mac</span></label>
            <input type="text" id="x-card-source" autocomplete="off" maxlength="60">
            <label for="x-card-style">Style <span class="admin-hint" id="x-card-style-auto">each kind of post has its own look</span></label>
            <select id="x-card-style">
              <option value="auto">Automatic (follows the heading)</option>
              <option value="sunset">Sunset: facts and anything else</option>
              <option value="sunshine">Sunshine: yellow, for a fact that should stand out</option>
              <option value="deep">Deep blue: facts, more room for words</option>
              <option value="night">Night: On this day</option>
              <option value="ember">Long wait: Still waiting</option>
              <option value="dawn">Daybreak: Coming soon, just launched</option>
              <option value="dusk">Last light: Discontinued, end of the line</option>
              <option value="paper">Blueprint: By the numbers</option>
            </select>
            <details class="x-icon-box">
              <summary>Icon <span class="admin-hint">automatic unless you pick one; tap to change</span></summary>
              <select id="x-card-icon" hidden><option value="auto">Automatic</option></select>
              <div class="icon-picker" id="x-card-icon-picker"></div>
              <p class="admin-hint icon-picker-auto" id="x-card-icon-auto"></p>
              <input type="text" id="x-card-emoji" autocomplete="off" maxlength="16" placeholder="Or type or paste any emoji" aria-label="Any other emoji for the card">
            </details>
            </div>
          </details>
        </div>

        <div class="x-post-send">
          <div class="x-send-row">
            <button type="button" id="x-share-btn" class="admin-btn admin-btn--primary" hidden>Share to X</button>
            <button type="button" id="x-buffer-now-btn" class="admin-btn admin-btn--primary">Post now</button>
            <button type="button" id="x-buffer-queue-btn" class="admin-btn">Add to queue</button>
            <button type="button" id="x-buffer-schedule-btn" class="admin-btn">Schedule&hellip;</button>
          </div>
          <div id="x-buffer-when" class="x-buffer-when" hidden>
            <input type="datetime-local" id="x-buffer-at" aria-label="When to post">
            <button type="button" id="x-buffer-at-btn" class="admin-btn admin-btn--primary">Schedule</button>
            <span class="admin-hint x-buffer-when-note" aria-live="polite"></span>
          </div>
          <p id="x-buffer-note" class="x-send-note" aria-live="polite" hidden></p>
          <button type="button" id="x-sent-done" class="x-sent-done" hidden>
            <span class="x-sent-done-what" id="x-sent-what"></span>
            <span class="x-sent-done-next" id="x-sent-next">Done: start a new post</span>
          </button>
          <div class="x-send-more" id="x-done-row">
            <button type="button" id="x-post-btn" class="x-link-btn" title="Takes the words only: add the picture in X">Open in X (words only)</button>
            <button type="button" id="x-copy-btn" class="x-link-btn">Copy text</button>
            <button type="button" id="x-card-btn" class="x-link-btn" hidden>Download picture</button>
            <button type="button" id="x-reject-btn" class="x-link-btn" hidden>Delete this draft</button>
            <button type="button" id="x-done-btn" class="x-link-btn x-send-clear">Start again</button>
          </div>
          <div id="x-after" class="x-after" hidden>
            <p><strong>Your post is open in X.</strong> <span id="x-after-pic">Add the picture there: use Download picture.</span></p>
            <p id="x-after-reply" class="x-after-reply" hidden>Once it&rsquo;s posted, reply to it with the link: <button type="button" id="x-reply-copy" class="admin-btn admin-btn--small">Copy the reply</button></p>
            <div class="x-actions">
              <button type="button" id="x-another-btn" class="admin-btn admin-btn--primary">Start a new post</button>
              <button type="button" id="x-edit-btn" class="admin-btn">Keep editing this one</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>

  <!-- The week on Google and what was added: drawn by public/results.js. -->
  <div id="tab-results" class="admin-tab-panel" style="display:none;"><div id="results-root" class="rs"></div></div>

  <div id="tab-facts" class="admin-tab-panel" style="display:none;">
    <h3 class="admin-form-section">On the homepage</h3>
    <p class="admin-hint">The homepage &ldquo;Did you know?&rdquo; changes every morning, taking turns through every product&rsquo;s own fact, the statistics below and your published facts (skipping the products in the big featured tile). Here&rsquo;s today&rsquo;s and the next few, if nothing changes. Post to X opens it in the X posts tab, ready to send.</p>
    <div id="fact-rotation" class="admin-fact-list">Loading&hellip;</div>

    <h3 class="admin-form-section">Make a fact</h3>
    <p class="admin-hint"><strong>Publish</strong> adds a fact to the Facts page and the homepage rotation. <strong>Post to X only</strong> sends it to the X posts tab without saving it anywhere on the site.</p>
    <p class="admin-hint">Computed from your current product data (release dates, categories, refresh cycles). Only patterns with a reasonable sample size behind them are shown, small datasets won't produce a fact until there's enough to say something real. Regenerate any time you've added more products.</p>
    <button type="button" id="generate-facts-btn" class="admin-btn admin-btn--primary">Generate facts</button>
    <div id="fact-candidates" class="admin-fact-list"></div>

    <h3 class="admin-form-section">Research a fact with Claude</h3>
    <p class="admin-hint">Say what it should be about. Claude opens in a new tab with a request to find little-known facts, check each against two reliable sources, and skip any you've already published. Copy the one you like into the box below.</p>
    <div class="admin-fact-row">
      <input type="text" id="fact-topic" class="admin-fact-textarea" placeholder="e.g. the original iPod" aria-label="What the fact should be about" autocomplete="off">
      <button type="button" id="ask-claude-btn" class="admin-btn admin-btn--small admin-btn--primary">Ask Claude</button>
    </div>
    <p class="admin-hint" id="ask-claude-note"></p>

    <h3 class="admin-form-section">Add your own fact</h3>
    <div class="admin-fact-row">
      <textarea id="own-fact" class="admin-fact-textarea" rows="2" placeholder="Paste or type a fact" aria-label="Your fact"></textarea>
      <button type="button" id="own-fact-btn" class="admin-btn admin-btn--small admin-btn--primary">Publish</button>
      <button type="button" id="own-fact-x-btn" class="admin-btn admin-btn--small">Post to X only</button>
    </div>
    <div class="fact-when-row">
      <label>On the homepage
        <select id="own-fact-when">
          <option value="rotation">Take its turn in the daily rotation</option>
          <option value="today">Show it today</option>
          <option value="date">Show it on a date&hellip;</option>
        </select>
      </label>
      <input type="date" id="own-fact-date" hidden aria-label="Day to show it on the homepage">
    </div>
    <p class="admin-hint" id="own-fact-note"></p>

    <h3 class="admin-form-section">Published facts</h3>
    <div id="published-facts" class="admin-fact-list"></div>
  </div>

  <div id="tab-pagetext" class="admin-tab-panel" style="display:none;">
    <h2 class="admin-screen-title">Page text</h2>
    <p class="admin-hint">Words on the homepage and family pages. This is what Google reads, so a few plain sentences about what the page covers is worth more than anything else you can add.</p>
    <form id="pagetext-form" class="admin-form admin-form--steps">
      <section class="admin-step">
        <h3 class="admin-step-title">Which page?</h3>
        <label>Page<select id="pagetext_target"></select></label>
        <p class="admin-hint" id="pagetext-preview-link"></p>
      </section>

      <section class="admin-step">
        <h3 class="admin-step-title">Heading and first line</h3>
        <label><span class="admin-label-row">Heading <span class="admin-optional">Leave blank to keep the standard one</span></span><input type="text" id="pagetext_heading" autocomplete="off"></label>
        <label><span class="admin-label-row">Line under the heading <span class="admin-optional">Leave blank to keep the standard one</span></span><input type="text" id="pagetext_subheading" autocomplete="off"></label>
        <label class="checkbox-label"><input type="checkbox" id="pagetext_hide_default_line"> Hide that line completely</label>
      </section>

      <section class="admin-step">
        <h3 class="admin-step-title">Intro <span class="admin-optional">Shown under the heading, above the products</span></h3>
        <div class="richtext-toolbar">
          <button type="button" data-cmd="bold" data-editor="pagetext_intro"><b>B</b></button>
          <button type="button" data-cmd="italic" data-editor="pagetext_intro"><i>I</i></button>
          <button type="button" data-cmd="insertParagraph" data-editor="pagetext_intro">&para;</button>
          <button type="button" data-link-for="pagetext_intro">&#128279;</button>
        </div>
        <div id="pagetext_intro" class="richtext-editor" contenteditable="true"></div>
        <p class="admin-hint">Two or three sentences is plenty. Say what the page covers in the words someone would search for.</p>
      </section>

      <section class="admin-step" id="pagetext-stats-step">
        <h3 class="admin-step-title">Automatic stats line</h3>
        <label class="checkbox-label"><input type="checkbox" id="pagetext_show_stats" checked> Add a sentence built from this family&rsquo;s own dates</label>
        <p class="admin-hint">For example: &ldquo;Apple refreshes iPhone about every year on average. The most recently updated is iPhone 17 Pro, 365 days ago.&rdquo; It rewrites itself on every build, so it never goes stale.</p>
      </section>

      <section class="admin-step">
        <h3 class="admin-step-title">Extra text <span class="admin-optional">Shown at the bottom, below the products</span></h3>
        <div class="richtext-toolbar">
          <button type="button" data-cmd="bold" data-editor="pagetext_footer"><b>B</b></button>
          <button type="button" data-cmd="italic" data-editor="pagetext_footer"><i>I</i></button>
          <button type="button" data-cmd="insertParagraph" data-editor="pagetext_footer">&para;</button>
          <button type="button" data-link-for="pagetext_footer">&#128279;</button>
        </div>
        <div id="pagetext_footer" class="richtext-editor" contenteditable="true"></div>
        <p class="admin-hint">Room for the longer explanation: how Apple has handled this family over the years, what to expect next. Keeps the products at the top where people want them.</p>
      </section>

      <div class="admin-save-bar">
        <button type="submit" class="admin-btn admin-btn--primary">Save page text</button>
        <span id="pagetext-status" class="admin-hint"></span>
      </div>
    </form>
  </div>

  <div id="tab-banner" class="admin-tab-panel" style="display:none;">
    <div class="admin-form banner-admin">
      <p class="admin-hint banner-admin-intro">A banner for each product you want to advertise: as many as you like. The home page shows three at a time, just above Featured products, picked afresh on each visit (pin one and it is always among them). Paste a link (Apple&rsquo;s page for a product, or a shop) and its title and picture are pulled in; the Apple Sunset product it matches adds the tracking facts. Each banner below looks exactly as it will on the site. Nothing changes on the site until you press Save banner.</p>
      <div id="banner-cover" class="banner-cover"></div>
      <div id="banner-slots" class="banner-slots"></div>
      <p class="banner-add-row"><button type="button" id="banner-add" class="admin-btn">+ Add a banner</button></p>
      <div class="admin-save-bar">
        <button type="button" id="banner-save" class="admin-btn admin-btn--primary banner-save-btn">Save all banners</button>
        <span id="banner-status" class="admin-hint" role="status"></span>
      </div>
    </div>
  </div>

  <div id="tab-about" class="admin-tab-panel" style="display:none;">
    <form id="about-form" class="admin-form">
      <label>Heading<input type="text" id="about_heading" autocomplete="off"></label>
      <label>Body text (leave a blank line between paragraphs)<textarea id="about_body" rows="6"></textarea></label>
      <div class="admin-subfield">
        <span class="admin-subfield-label">Image</span>
        <label for="about-image-upload" class="admin-btn admin-btn--small admin-btn--primary">Choose image</label>
        <input type="file" id="about-image-upload" accept="image/*" class="admin-file-input">
      </div>
      <input type="hidden" id="about_image_url">
      <button type="submit" class="admin-btn admin-btn--primary">Save about page</button>
    </form>
  </div>
</section>`;

  return shell({
    title: 'Apple Sunset: Admin',
    description: 'Manage products and site content.',
    siteUrl,
    path: '/admin/',
    bodyHtml: body,
    supabaseUrl,
    supabaseAnonKey,
    noindex: true,
    scripts: [
      '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js"></script>',
      `<script src="${assetUrl('facts-kit.js')}" defer></script>`,
      `<script src="${assetUrl('banner-lines.js')}" defer></script>`,
      `<script src="${assetUrl('film-kit.js')}" defer></script>`,
      `<script src="${assetUrl('words-kit.js')}" defer></script>`,
      `<script src="${assetUrl('photo-kit.js')}" defer></script>`,
      `<script src="${assetUrl('results.js')}" defer></script>`,
      `<script src="${assetUrl('publish-kit.js')}" defer></script>`,
      `<script src="${assetUrl('admin.js')}" defer></script>`,
    ],
  });
}

// Phone upload page: a standalone, Home Screen-friendly page for adding a
// gallery photo set on the go. It signs in with the same Supabase account
// as the admin panel, so the database's "signed-in users only" write rule
// is what keeps it secure.
// The admin panel's sections, in the order of its tabs. The phone web app
// opens these same sections (in a frame), so a new one added here is in
// both: phoneMenuHtml puts any it has no place for under "More".
const ADMIN_TABS = [
  ['products', 'Products'], ['families', 'Families'], ['gallery', 'Gallery'], ['event', 'Apple Event'], ['earnings', 'Earnings'],
  ['facts', 'Facts'], ['banner', 'Banner'], ['x', 'X posts'], ['results', 'Results'], ['pagetext', 'Page text'], ['about', 'About page'],
];

const PHONE_ICONS = {
  products: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M10.5 18h3"/>',
  families: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  notes: '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/>',
  camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  gallery: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>',
  banner: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10.5h6M7 13.5h4M17 10v4"/>',
  events: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  earnings: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  pagetext: '<path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6"/>',
  about: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8v.2"/>',
  x: '<path d="M4 4l16 16M20 4L4 20"/>',
  results: '<path d="M4 17l5-5 4 3.500 7-8"/><path d="M15.500 7.500H20V12"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
};
const phoneIcon = (name) => `<span class="up-home-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PHONE_ICONS[name] || PHONE_ICONS.more}</svg></span>`;

// The phone web app's menu. A tile with a tab opens that section of the
// admin panel; one with an id opens a screen made for the phone.
function phoneMenuHtml() {
  const groups = [
    ['Products', [
      { tab: 'products', icon: 'products', title: 'Products' },
      { tab: 'families', icon: 'families', title: 'Families' },
      { id: 'up-go-products', icon: 'notes', title: 'Facts & notes' },
    ]],
    ['Photos', [
      { id: 'up-go-add', icon: 'camera', title: 'Add photos' },
      { id: 'up-go-edit', icon: 'edit', title: 'Edit albums' },
      { tab: 'gallery', icon: 'gallery', title: 'Pin an album' },
    ]],
    ['Homepage', [
      { tab: 'banner', icon: 'banner', title: 'Banner' },
      { id: 'up-go-events', icon: 'events', title: 'Apple Events', covers: 'event' },
      { tab: 'earnings', icon: 'earnings', title: 'Earnings' },
    ]],
    ['Words', [
      { id: 'up-go-facts', icon: 'bulb', title: 'Did you know?', covers: 'facts' },
      { tab: 'pagetext', icon: 'pagetext', title: 'Page text' },
      { tab: 'about', icon: 'about', title: 'About page' },
    ]],
  ];
  const placed = ['x', 'results'].concat(...groups.map(([, tiles]) => tiles.map((t) => t.tab || t.covers)));
  const rest = ADMIN_TABS.filter(([id]) => !placed.includes(id));
  if (rest.length) groups.push(['More', rest.map(([tab, title]) => ({ tab, title, icon: tab }))]);
  const tile = (t) => `<button type="button" class="up-home-tile"${t.id ? ` id="${t.id}"` : ''}${t.tab ? ` data-panel="${t.tab}" data-title="${escapeHtml(t.title)}"` : ''}>${phoneIcon(t.icon)}<span class="up-home-title">${escapeHtml(t.title)}</span></button>`;
  return `<div class="up-publish" id="up-publish-bar">
      <div class="up-publish-text" aria-live="polite">
        <p class="up-publish-title" id="up-publish-title">Checking what&rsquo;s waiting&hellip;</p>
        <p class="up-publish-line" id="up-publish-line"></p>
      </div>
      <button type="button" class="up-publish-btn" id="up-publish-all">Publish changes</button>
    </div>
    <button type="button" class="up-home-x" id="up-go-x">${phoneIcon('x')}<span class="up-home-x-text"><span class="up-home-title">X posts</span><span class="up-home-desc">Write one, review drafts, see what&rsquo;s scheduled</span></span></button>
    <button type="button" class="up-home-x" data-panel="results" data-title="Results">${phoneIcon('results')}<span class="up-home-x-text"><span class="up-home-title">Results</span><span class="up-home-desc">Your week on Google, and what to do next</span></span></button>
    ${groups.map(([name, tiles]) => `<h2 class="up-home-group">${name}</h2>
    <div class="up-home-grid">${tiles.map(tile).join('')}</div>`).join('\n    ')}
    <div class="up-home-site">
      <a class="gallery-action" id="up-go-site" href="/">View the site</a>
    </div>
`;
}

function uploadPage({ siteUrl, supabaseUrl, supabaseAnonKey }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Apple Sunset: Admin</title>
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#14375a">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Apple Sunset">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="/upload.webmanifest">
<link rel="apple-touch-icon" href="/icon.png">
<link rel="icon" type="image/png" href="/favicon.png?v=2">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
${supabaseUrl ? `<link rel="preconnect" href="${escapeHtml(supabaseUrl)}" crossorigin>` : ''}
<link rel="stylesheet" href="${assetUrl('upload.css')}">
</head>
<body>
<main class="up">
  <header class="up-header">
    <button type="button" id="up-home-btn" class="up-home-btn" hidden>&lsaquo; Menu</button>
    <img src="/icon.png" alt="" class="up-logo" id="up-logo" width="44" height="44">
    <h1 id="up-heading">Add to gallery</h1>
    <button type="button" id="up-panel-publish" class="up-header-btn" hidden>Publish</button>
  </header>

  <section id="up-loading" class="up-card"><p class="up-muted">Loading…</p></section>

  <section id="up-login" class="up-card" hidden>
    <p class="up-muted">Sign in with your admin account. Save the password to iCloud Keychain when asked, and Face ID fills it in next time.</p>
    <form id="up-login-form" class="up-form">
      <label>Email<input type="email" id="up-email" autocomplete="username" inputmode="email" autocapitalize="off" required></label>
      <label>Password<input type="password" id="up-password" autocomplete="current-password" required></label>
      <button type="submit" class="gallery-action gallery-action--primary">Sign in</button>
      <p id="up-login-error" class="up-error" role="alert"></p>
    </form>
  </section>

  <section id="up-home" hidden>
    ${phoneMenuHtml()}
  </section>

  <section id="up-panel" class="up-panel" hidden>
    <p class="up-muted up-panel-loading" id="up-panel-loading">Loading&hellip;</p>
    <iframe id="up-panel-frame" class="up-panel-frame" title="Admin panel"></iframe>
  </section>

  <section id="up-products" hidden>
    <div class="up-card">
      <input type="search" id="up-product-search" class="up-search" placeholder="Search products" autocomplete="off" aria-label="Search products">
      <p class="up-hint" id="up-product-count"></p>
    </div>
    <div id="up-product-list" class="up-library-list"></div>
  </section>

  <section id="up-product" hidden>
    <div class="up-editing">
      <button type="button" id="up-product-back" class="up-link">&larr; All products</button>
      <h2 id="up-product-name"></h2>
      <p class="up-muted" id="up-product-meta"></p>
    </div>
    <div class="up-card">
      <h2>Did you know?</h2>
      <textarea id="up-pf-fact" class="up-fact-edit" placeholder="One short, surprising fact about this product" aria-label="Did you know? fact"></textarea>
      <p class="up-fact-count" id="up-pf-fact-count"></p>
      <label class="up-label" id="up-pf-date-wrap">Fact date (shown as &ldquo;As of&rdquo;)<input type="date" id="up-pf-date" class="up-search"></label>
      <button type="button" id="up-pf-suggest" class="gallery-action gallery-action--block">Suggest 3 from its dates</button>
      <div id="up-pf-suggestions" class="up-fact-list"></div>
      <textarea id="up-pf-fact-idea" class="up-fact-edit up-fact-edit--short" placeholder="Idea to research, e.g. its colours" aria-label="Idea for a fact"></textarea>
      <button type="button" id="up-pf-fact-claude" class="gallery-action gallery-action--block">Research a fact with Claude</button>
      <p class="up-hint" id="up-pf-fact-note"></p>
    </div>
    <div class="up-card">
      <h2>Notes</h2>
      <textarea id="up-pf-notes" class="up-fact-edit up-fact-edit--tall" placeholder="Short notes shown on the product page" aria-label="Notes"></textarea>
      <p class="up-hint" id="up-pf-notes-format"></p>
      <textarea id="up-pf-notes-idea" class="up-fact-edit up-fact-edit--short" placeholder="Optional focus, e.g. what changed from the last model" aria-label="What the notes should focus on"></textarea>
      <button type="button" id="up-pf-notes-claude" class="gallery-action gallery-action--block">Research notes with Claude</button>
      <p class="up-hint" id="up-pf-notes-note"></p>
    </div>
    <div class="up-card">
      <button type="button" id="up-pf-save" class="gallery-action gallery-action--primary gallery-action--block">Save</button>
      <p class="up-status" id="up-pf-status" aria-live="polite"></p>
    </div>
  </section>

  <section id="up-events" hidden>
    <div class="up-card">
      <button type="button" id="up-ev-new" class="gallery-action gallery-action--primary gallery-action--block">Add an event</button>
      <p class="up-hint" id="up-ev-count"></p>
      <p class="up-status" id="up-ev-list-status" aria-live="polite"></p>
    </div>
    <div id="up-ev-list" class="up-library-list"></div>
  </section>

  <section id="up-event" hidden>
    <div class="up-editing">
      <button type="button" id="up-ev-back" class="up-link">&larr; All events</button>
      <h2 id="up-ev-form-title">Add an event</h2>
    </div>
    <form id="up-ev-form" class="up-form" novalidate>
      <div class="up-card">
        <div class="up-ev-art" id="up-ev-art" hidden><img id="up-ev-art-img" alt=""></div>
        <label for="up-ev-file" class="gallery-action gallery-action--primary gallery-action--block" id="up-ev-file-label">Choose the event artwork</label>
        <input type="file" id="up-ev-file" accept="image/*" class="up-file-input">
        <p class="up-hint" id="up-ev-art-note">Apple&rsquo;s invite artwork. It shows on the homepage, the event page and its X card.</p>
      </div>

      <div class="up-card">
        <label>Title<input type="text" id="up-ev-heading" placeholder="e.g. Apple Event: It&rsquo;s Glowtime" autocomplete="off" enterkeyhint="next"></label>
        <label>Date<input type="date" id="up-ev-date"></label>
        <label>Time, with its time zone<input type="text" id="up-ev-time" placeholder="e.g. 10am PT" autocomplete="off" spellcheck="false" enterkeyhint="next"></label>
        <p class="up-hint" id="up-ev-time-echo" aria-live="polite"></p>
        <label>Apple&rsquo;s event page (optional)<input type="url" id="up-ev-url" placeholder="https://www.apple.com/apple-events/" autocomplete="off" spellcheck="false" enterkeyhint="done"></label>
        <p class="up-hint">Only when there&rsquo;s a live stream: the homepage then shows Watch live. Leave empty if there&rsquo;s nothing to watch.</p>
        <span class="up-label">Summary (optional)</span>
        <div class="up-rt-toolbar" role="toolbar" aria-label="Summary formatting">
          <button type="button" data-cmd="bold" aria-label="Bold"><b>B</b></button>
          <button type="button" data-cmd="italic" aria-label="Italic"><i>I</i></button>
          <button type="button" data-cmd="underline" aria-label="Underline"><u>U</u></button>
          <button type="button" data-cmd="link" aria-label="Add a link">Link</button>
          <button type="button" data-cmd="clear" class="up-rt-clear" aria-label="Clear all formatting">Clear</button>
        </div>
        <div id="up-ev-summary" class="up-rt-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Summary" data-placeholder="A line or two on what Apple announced"></div>
        <p class="up-hint" id="up-ev-summary-count">Shown on the event page and in Google results. Select words, then tap B to make them bold.</p>
      </div>

      <div class="up-card">
        <span class="up-label">Announced products (optional)</span>
        <div id="up-ev-products" class="up-ev-products"></div>
        <div class="up-add-tag">
          <input type="text" id="up-ev-new-product" list="up-ev-product-options" placeholder="e.g. iPhone 18 Pro" autocomplete="off" enterkeyhint="done" aria-label="Announced product">
          <button type="button" id="up-ev-add-product" class="gallery-action">Add</button>
        </div>
        <datalist id="up-ev-product-options"></datalist>
        <p class="up-hint">Add them once Apple reveals them. Tap the star to show a product on the event&rsquo;s card.</p>
      </div>

      <div class="up-card">
        <label class="up-check"><input type="checkbox" id="up-ev-featured"> Put this event first on the homepage</label>
        <p class="up-hint">Only matters if two events overlap. Every event leaves the homepage 48 hours after it starts.</p>
        <button type="submit" class="gallery-action gallery-action--primary gallery-action--block" id="up-ev-save">Save and publish</button>
        <p class="up-status" id="up-ev-status" aria-live="polite"></p>
      </div>

      <div class="up-card" id="up-ev-more" hidden>
        <button type="button" id="up-ev-x" class="gallery-action gallery-action--block">Post to X</button>
        <button type="button" id="up-ev-delete" class="gallery-action gallery-action--danger gallery-action--block">Delete this event</button>
      </div>
    </form>
  </section>

  <nav class="up-tabs" id="up-tabs" role="tablist" hidden>
    <button type="button" role="tab" class="up-tab up-tab--on" id="up-tab-new" aria-selected="true">Add</button>
    <button type="button" role="tab" class="up-tab" id="up-tab-edit" aria-selected="false">Edit</button>
    <button type="button" role="tab" class="up-tab" id="up-tab-facts" aria-selected="false">Did you know?</button>
  </nav>

  <section id="up-facts" hidden>
    <p class="up-muted up-home-intro">Three parts: <strong>1</strong> what the homepage shows each day, <strong>2</strong> making a new fact, <strong>3</strong> your published facts. Every <strong>Post to X</strong> opens X posts with the card ready.</p>

    <h2 class="up-section-title"><span class="up-step">1</span>On the homepage</h2>
    <p class="up-muted up-step-intro">It changes every morning, taking turns through product facts, statistics and your published facts. Today&rsquo;s and the next six days:</p>
    <div id="up-fact-rotation" class="up-fact-list"><p class="up-muted">Loading&hellip;</p></div>

    <h2 class="up-section-title"><span class="up-step">2</span>Make a fact</h2>
    <div class="up-card">
      <span class="up-label">When you publish one, on the homepage</span>
      <select id="up-fact-when" class="up-select">
        <option value="rotation">Take its turn in the daily rotation</option>
        <option value="today">Show it today</option>
        <option value="date">Show it on a date&hellip;</option>
      </select>
      <input type="date" id="up-fact-date" class="up-select" hidden aria-label="Day to show it on the homepage">
    </div>
    <div class="up-card">
      <span class="up-label">From your product data</span>
      <button type="button" id="up-generate-facts" class="gallery-action gallery-action--primary gallery-action--block">Generate facts</button>
      <p class="up-status" id="up-facts-status" aria-live="polite"></p>
    </div>
    <div id="up-fact-choices" class="up-fact-list"></div>

    <div class="up-card">
      <span class="up-label">Research a fact with Claude</span>
      <p class="up-muted">Say what it should be about. Claude checks each fact against two reliable sources and skips ones you&rsquo;ve published. Copy the one you like into the box below.</p>
      <textarea id="up-fact-topic" class="up-fact-edit up-fact-edit--short" placeholder="e.g. the original iPod" aria-label="What the fact should be about"></textarea>
      <button type="button" id="up-ask-claude" class="gallery-action gallery-action--primary gallery-action--block">Ask Claude</button>
      <p class="up-hint" id="up-ask-claude-note"></p>
    </div>

    <div class="up-card">
      <span class="up-label">Write your own</span>
      <textarea id="up-own-fact" class="up-fact-edit" placeholder="Paste or type a fact" aria-label="Your fact"></textarea>
      <p class="up-fact-count" id="up-own-fact-count"></p>
      <div class="up-fact-actions">
        <button type="button" id="up-own-fact-use" class="gallery-action gallery-action--primary">Publish</button>
        <button type="button" id="up-own-fact-x" class="gallery-action">Post to X only</button>
      </div>
      <p class="up-hint"><strong>Publish</strong> puts it on the site (homepage as chosen above, and the Facts page). <strong>Post to X only</strong> doesn&rsquo;t save it anywhere.</p>
    </div>

    <h2 class="up-section-title"><span class="up-step">3</span>Published facts</h2>
    <div id="up-fact-published" class="up-fact-list"></div>
  </section>

  <section id="up-library" hidden>
    <div class="up-card">
      <input type="search" id="up-search" class="up-search" placeholder="Search title, tag or place" autocomplete="off" aria-label="Search photo sets">
      <p class="up-hint" id="up-library-count"></p>
    </div>
    <div id="up-library-list" class="up-library-list"></div>
  </section>

  <section id="up-main" hidden>
    <div class="up-editing" id="up-editing" hidden>
      <button type="button" id="up-cancel-edit" class="up-link">&larr; Back to all sets</button>
      <h2 id="up-editing-title">Editing</h2>
    </div>
    <form id="up-form" class="up-form">
      <div class="up-card">
        <div class="up-photos" id="up-photos"></div>
        <label for="up-file" class="gallery-action gallery-action--primary gallery-action--block" id="up-file-label">Choose photos</label>
        <input type="file" id="up-file" accept="image/*" multiple class="up-file-input">
        <p class="up-hint">Up to 24 in one set. The first photo is the main one; tap a photo&rsquo;s arrows to change the order. Location data is removed from the files before upload.</p>
      </div>

      <div class="up-card">
        <label>Title<input type="text" id="up-title" placeholder="e.g. iPhone 17 Pro in Cosmic Orange" autocomplete="off" enterkeyhint="next"></label>
        <label>Story <span class="up-optional">optional</span><textarea id="up-story" rows="4" placeholder="Your own story, or rough notes for Claude to write up. e.g. busy Cardiff store, day after iPhone Duo launch, everyone round the Duo table"></textarea></label>
        <p class="up-hint" id="up-story-count"></p>
        <div class="up-ask-row">
          <button type="button" id="up-reword-story" class="gallery-action gallery-action--primary">Write up my words</button>
          <button type="button" id="up-ask-story" class="gallery-action">Start from scratch</button>
        </div>
        <p class="up-hint" id="up-ask-story-note" aria-live="polite"><strong>Write up my words:</strong> type rough notes in the Story box and Claude turns them into a finished line. <strong>Start from scratch:</strong> leave it empty and Claude finds something surprising, checked against two sources.</p>
        <label>Date taken
          <input type="text" id="up-date" placeholder="e.g. 15 Oct 2024, or Oct 2024" autocomplete="off" spellcheck="false" enterkeyhint="next">
        </label>
        <p class="up-hint" id="up-date-echo" aria-live="polite"></p>
        <label>Location<input type="text" id="up-location" list="up-location-options" placeholder="e.g. Cardiff" autocomplete="off" enterkeyhint="next"></label>
        <datalist id="up-location-options"></datalist>
        <label>Country<input type="text" id="up-country" list="up-country-options" placeholder="e.g. United Kingdom" autocomplete="off" enterkeyhint="done"></label>
        <datalist id="up-country-options"></datalist>
      </div>

      <div class="up-card">
        <span class="up-label">Tags</span>
        <div class="up-pills" id="up-selected-tags"></div>
        <div class="up-add-tag">
          <input type="text" id="up-new-tag" list="up-tag-options" placeholder="Add a tag" autocomplete="off" enterkeyhint="done" aria-label="New tag">
          <button type="button" id="up-add-tag-btn" class="gallery-action">Add</button>
        </div>
        <datalist id="up-tag-options"></datalist>
        <p class="up-hint">Tap to add. A tag that matches a product name also shows the photo on that product's page.</p>
        <div class="up-pills up-pills--suggest" id="up-suggested-tags"></div>
        <button type="button" id="up-more-tags" class="up-link" hidden>Show all tags</button>
      </div>

      <div class="up-card">
        <button type="submit" class="gallery-action gallery-action--primary gallery-action--block" id="up-submit">Upload</button>
        <p id="up-status" class="up-status" aria-live="polite"></p>
      </div>

      <div class="up-card" id="up-remove-card" hidden>
        <button type="button" id="up-remove-set" class="gallery-action gallery-action--danger gallery-action--block">Delete this photo set</button>
        <p class="up-hint">Removes it from the gallery. This can't be undone.</p>
      </div>
    </form>
  </section>

  <section id="up-done" class="up-card" hidden>
    <h2 id="up-done-title">Uploaded</h2>
    <p id="up-done-text" class="up-muted"></p>
    <button type="button" id="up-again" class="gallery-action gallery-action--primary gallery-action--block">Upload another</button>
    <button type="button" id="up-edit-saved" class="gallery-action gallery-action--block">Edit this set</button>
    <button type="button" id="up-to-library" class="gallery-action gallery-action--block">All my photo sets</button>
    <a href="/gallery/" class="gallery-action gallery-action--block">View gallery on the site</a>
  </section>

  <footer class="up-footer" id="up-footer" hidden>
    <span id="up-user"></span>
    <button type="button" id="up-logout" class="up-link">Sign out</button>
  </footer>
  <p class="up-version">Version ${assetUrl('upload.js').split('v=')[1].slice(0, 6)}</p>
</main>
<script>
  window.SUPABASE_URL = ${JSON.stringify(supabaseUrl || '')};
  window.SUPABASE_ANON_KEY = ${JSON.stringify(supabaseAnonKey || '')};
</script>
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.113.0/dist/umd/supabase.js" defer></script>
<script src="${assetUrl('facts-kit.js')}" defer></script>
<script src="${assetUrl('publish-kit.js')}" defer></script>
<script src="${assetUrl('upload.js')}" defer></script>
<script>
  // Keeps the page's files on the phone so it opens instantly from the
  // Home Screen; updates are fetched in the background.
  if ('serviceWorker' in navigator) {
    // When a new version of the app takes over just after opening, reload
    // once so it shows straight away (never later, so it can't interrupt
    // an upload in progress).
    var openedAt = Date.now();
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (hadController && Date.now() - openedAt < 8000 && !sessionStorage.getItem('upload-sw-reloaded')) {
        sessionStorage.setItem('upload-sw-reloaded', '1');
        location.reload();
      }
    });
    navigator.serviceWorker.register('/upload-sw.js', { scope: '/upload/', updateViaCache: 'none' }).catch(function () {});
  }
</script>
</body>
</html>
`;
}

module.exports = {
  setDefaultShareImage,
  isOnSaleNow,
  aboutCounts,
  earningsPage,
  nextEarnings,
  earningsQuarter,
  appleName,
  sanitizeRichText,
  categoryTimelinePoints,
  launchDate,
  galleryPage,
  galleryPhotoPage,
  galleryPhotoImages,
  siteStats,
  siteStatsHtml,
  photoLicencePage,
  factRelatedLink,
  galleryPhotoCardHtml,
  galleryPinHtml,
  setServedPhotos,
  setEventTints,
  setVideoTitles,
  setLinkProducts,
  missingProductLinks,
  eventsPage,
  eventDetailPage,
  factsPage,
  factsMonthPage,
  factsYearPage,
  factPage,
  setCustomCategoryIcons,
  homePage,
  onSalePage,
  azPage,
  discontinuedPage,
  comingSoonPage,
  nextExpectedPage,
  categoryPage,
  productPage,
  aboutPage,
  contactPage,
  searchPage,
  contactThanksPage,
  notFoundPage,
  adminPage,
  uploadPage,
  cardHtml,
  productBadge,
  slugify,
  eventSlug,
  galleryPhotoSlug,
  rssFeedXml,
  changedOn,
  REWORDED,
};
