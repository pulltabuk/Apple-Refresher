// Social share images, one per product, drawn at build time.
//
// These are what people see when a link is pasted into WhatsApp, Slack
// or X. A card showing the product name and its days-since number beats
// the same logo appearing on every link.
//
// Everything here is best effort: if the image library is missing, or a
// build machine can't rasterise text, generate() returns an empty map
// and every page falls back to the logo. A share image is never worth
// failing a deploy over.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const WIDTH = 1200;
const HEIGHT = 630;
const FONT_STACK = 'DejaVu Sans, Liberation Sans, Helvetica, Arial, sans-serif';

function escapeXml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Rough wrap: real font metrics aren't known here, so this estimates
// from character count. The font size steps down for longer names, so
// an estimate that runs slightly long still fits the card.
function wrap(text, maxChars) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  words.forEach((word) => {
    const candidate = line ? line + ' ' + word : word;
    if (candidate.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  });
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

function formatLongDate(value) {
  // Only the year, or the month and year, when that is all that's known.
  if (/^\d{4}$/.test(String(value))) return String(value);
  if (/^\d{4}-\d{2}$/.test(String(value))) {
    const [y, m] = String(value).split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function cardContent(product, status) {
  if (product.discontinued) {
    return {
      name: product.name,
      headline: 'Discontinued',
      sub: product.discontinued_date ? formatLongDate(product.discontinued_date) : 'No longer sold by Apple',
    };
  }
  if (!status) {
    return { name: product.name, headline: 'Tracked', sub: 'Release history on Apple Sunset' };
  }
  const days = status.daysSince;
  return {
    name: product.name,
    headline: `${days} ${days === 1 ? 'day' : 'days'}`,
    sub: 'since Apple last updated it',
  };
}

function cardSvg({ name, headline, sub }) {
  const nameSize = name.length > 26 ? 62 : name.length > 18 ? 74 : 88;
  const nameLines = wrap(name, name.length > 26 ? 24 : 20);
  const nameY = nameLines.length > 1 ? 200 : 240;
  const afterName = nameY + (nameLines.length - 1) * (nameSize + 10);
  const headlineSize = headline.length > 12 ? 78 : 104;
  // The site's evening sky: deep blue down to a horizon, the logo's
  // sun half set on it, and the ground carrying the address.
  const line = 512;
  const sunX = 1010;
  const R = 116;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0f2c48"/>
      <stop offset="55%" stop-color="#1f5c8f"/>
      <stop offset="100%" stop-color="#4f8fc0"/>
    </linearGradient>
    <linearGradient id="sun" gradientUnits="userSpaceOnUse" x1="0" y1="${line - R}" x2="0" y2="${line}">
      <stop offset="0%" stop-color="#ffd166"/>
      <stop offset="50%" stop-color="#f29a3b"/>
      <stop offset="100%" stop-color="#e8752c"/>
    </linearGradient>
    <radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${sunX}" cy="${line}" r="400">
      <stop offset="0%" stop-color="#ffd166" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#ffd166" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="above"><rect width="${WIDTH}" height="${line}"/></clipPath>
  </defs>
  <rect width="${WIDTH}" height="${line}" fill="url(#sky)"/>
  <rect width="${WIDTH}" height="${line}" fill="url(#glow)"/>
  <circle cx="${sunX}" cy="${line}" r="${R}" fill="url(#sun)" clip-path="url(#above)"/>
  <rect y="${line}" width="${WIDTH}" height="${HEIGHT - line}" fill="#0b2138"/>
  <g stroke="#f29a3b" stroke-width="7" stroke-linecap="round">
    <line x1="${sunX - 105}" x2="${sunX + 105}" y1="${line + 26}" y2="${line + 26}"/>
    <line x1="${sunX - 70}" x2="${sunX + 70}" y1="${line + 50}" y2="${line + 50}" opacity="0.65"/>
    <line x1="${sunX - 38}" x2="${sunX + 38}" y1="${line + 74}" y2="${line + 74}" opacity="0.38"/>
  </g>
  ${nameLines.map((text, i) => `<text x="80" y="${nameY - 60 + i * (nameSize + 10)}" font-family="${FONT_STACK}" font-size="${nameSize}" font-weight="bold" fill="#ffffff">${escapeXml(text)}</text>`).join('\n  ')}
  <text x="80" y="${afterName + 70}" font-family="${FONT_STACK}" font-size="${headlineSize}" font-weight="bold" fill="#ffd166">${escapeXml(headline)}</text>
  <text x="80" y="${afterName + 130}" font-family="${FONT_STACK}" font-size="38" fill="#ffffff">${escapeXml(sub)}</text>
  <g transform="translate(80 ${line + 42}) scale(1.42)"><path d="M8 15.5a15 15 0 0 1 30 0z" fill="#f5b942"/><path d="M2 21h42" stroke="#fff" stroke-width="3" stroke-linecap="round"/></g>
  <text x="160" y="${line + 71}" font-family="${FONT_STACK}" font-size="30" font-weight="bold" fill="#ffffff" opacity="0.88">applesunset.com</text>
</svg>`;
}

// X and the like keep a picture by its address, and these are redrawn as
// the day count moves on. The address therefore carries a mark of what is
// drawn: a changed picture is a new address, and the old one still loads.
function addressOf(name, svg) {
  return `/share/${name}.png?v=${crypto.createHash('sha256').update(svg).digest('hex').slice(0, 8)}`;
}

// Pictures for pages about more than one product: { name (the file's),
// title, headline, sub }. Returns { name: its address }; one that
// can't be drawn is left out, and its page keeps the logo.
async function generatePages(cards, distDir) {
  let sharp;
  try { sharp = require('sharp'); } catch (err) { return {}; }
  const outDir = path.join(distDir, 'share');
  fs.mkdirSync(outDir, { recursive: true });
  const paths = {};
  for (const card of cards) {
    try {
      const svg = cardSvg({ name: card.title, headline: card.headline, sub: card.sub });
      await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(path.join(outDir, `${card.name}.png`));
      paths[card.name] = addressOf(card.name, svg);
    } catch (err) { /* the logo, then */ }
  }
  return paths;
}

// A family's picture: how many models it has had, and what its page tells.
function familyCard(category, slug, items) {
  const going = items.some((i) => !i.product.discontinued);
  return { name: `family-${slug}`, title: category, headline: `${items.length} ${items.length === 1 ? 'model' : 'models'}`,
    sub: going ? 'Every release date, and what\u2019s next' : 'Every release date, and when each ended' };
}

async function generate(items, distDir) {
  let sharp;
  try {
    sharp = require('sharp');
  } catch (err) {
    console.log('Share images skipped (image library unavailable), the logo is used instead.');
    return {};
  }
  const outDir = path.join(distDir, 'share');
  fs.mkdirSync(outDir, { recursive: true });
  const paths = {};
  let failures = 0;
  for (const item of items) {
    const product = item.product;
    try {
      const svg = cardSvg(cardContent(product, item.status));
      await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(path.join(outDir, `${product.slug}.png`));
      paths[product.slug] = addressOf(product.slug, svg);
    } catch (err) {
      failures += 1;
    }
  }
  console.log(`Share images: ${Object.keys(paths).length} written${failures ? `, ${failures} fell back to the logo` : ''}.`);
  return paths;
}

module.exports = { generate, generatePages, familyCard, cardSvg, cardContent };
