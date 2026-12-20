(function () {
  // --- Shared helpers: a JS port of src/status.js and the card/badge/spec
  // markup from src/templates.js, used to render live data client-side.
  // Keep these in sync with those files if the logic there changes.

  var CATEGORY_DEFAULT_CYCLE_DAYS = {
    iPhone: 365, Mac: 500, iPad: 450, 'Apple Watch': 365, AirPods: 730, Other: 400,
  };

  // Must match lineHistory() in src/status.js: a product's releases with
  // those of the models it replaced, so a successor (HomePod mini 2) has
  // a cycle to measure.
  function lineHistoryJS(product, bySlug) {
    var own = (product.refresh_history || []).slice().sort();
    var last = own[own.length - 1];
    var seen = {};
    var dates = {};
    own.forEach(function (d) { dates[d] = true; });
    var prev = product.previous_model;
    while (prev && prev !== '__new__' && bySlug[prev] && !seen[prev]) {
      seen[prev] = true;
      (bySlug[prev].refresh_history || []).forEach(function (d) { if (!last || d <= last) dates[d] = true; });
      prev = bySlug[prev].previous_model;
    }
    return Object.keys(dates).sort();
  }
  function withLineHistoryJS(products) {
    if (!Array.isArray(products)) return products;
    var bySlug = {};
    products.forEach(function (p) { bySlug[p.slug] = p; });
    products.forEach(function (p) {
      var line = lineHistoryJS(p, bySlug);
      if (line.length > (p.refresh_history || []).length) p.line_history = line;
    });
    return products;
  }

  function computeStatusJS(product) {
    var history = (product.line_history || product.refresh_history || [])
      .map(function (d) { return new Date(d); })
      .sort(function (a, b) { return a - b; });
    var lastRefresh = history[history.length - 1];
    if (!lastRefresh) return null;
    var daysSince = Math.floor((new Date() - lastRefresh) / 86400000);
    var avgCycleDays;
    if (history.length >= 2) {
      var totalGapMs = 0;
      for (var i = 1; i < history.length; i++) totalGapMs += history[i] - history[i - 1];
      avgCycleDays = Math.round(totalGapMs / (history.length - 1) / 86400000);
    } else {
      avgCycleDays = CATEGORY_DEFAULT_CYCLE_DAYS[product.category] || CATEGORY_DEFAULT_CYCLE_DAYS.Other;
    }
    var ratio = daysSince / avgCycleDays;
    var status = ratio < 0.5 ? 'fresh' : ratio < 1.0 ? 'aging' : 'overdue';
    // Must match computeStatus() in src/status.js.
    return { daysSince: daysSince, avgCycleDays: avgCycleDays, ratio: ratio, status: status, lastRefresh: lastRefresh, hasCycle: history.length >= 2 };
  }

  // Quotes too: the result often goes inside an attribute (alt, title,
  // href), where a name like MacBook Pro 14" would otherwise end it early.
  function escapeHtmlJS(str) {
    if (str == null) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function readableSlugFallbackJS(value) {
    return escapeHtmlJS(String(value || '').replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }));
  }

  function slugifyJS(str) {
    return String(str || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '');
  }

  // Must stay in step with eventSlug() in src/templates.js, or a card
  // rendered client-side will link to a page the build never wrote.
  // Must stay in step with galleryPhotoSlug() in src/templates.js.
  function galleryPhotoSlugJS(photo) {
    var base = photo.caption || (photo.tags && photo.tags[0]) || '';
    var slug = slugifyJS(String(base).replace(/['\u2019]/g, ''));
    if (slug.length > 70) slug = slug.slice(0, 70).replace(/-[^-]*$/, '');
    if (photo.date_taken && !/\d{4}/.test(slug)) {
      var d = new Date(photo.date_taken);
      if (!isNaN(d)) {
        var months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
        slug = [slug, months[d.getUTCMonth()] + '-' + d.getUTCFullYear()].filter(Boolean).join('-');
      }
    }
    return slug || String(photo.id);
  }

  function eventSlugJS(event) {
    var heading = slugifyJS(String(event.heading || '').replace(/['\u2019]/g, ''));
    var datePart = '';
    if (event.event_date) {
      var d = new Date(event.event_date);
      if (!isNaN(d)) {
        var months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
        datePart = months[d.getUTCMonth()] + '-' + d.getUTCFullYear();
      }
    }
    var slug = [heading, datePart].filter(Boolean).join('-');
    return slug || String(event.id);
  }

  function datePrecisionJS(str) {
    if (!str) return null;
    if (/^\d{4}$/.test(str)) return 'year';
    if (/^\d{4}-\d{2}$/.test(str)) return 'month';
    return 'day';
  }

  function formatDateJS(str) {
    if (!str) return '';
    var precision = datePrecisionJS(str);
    if (precision === 'year') return str;
    if (precision === 'month') {
      var parts = str.split('-');
      return new Date(Number(parts[0]), Number(parts[1]) - 1, 1).toLocaleDateString('en-GB', { year: 'numeric', month: 'short' });
    }
    return new Date(str).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function sortedHistoryJS(product) {
    return (product.refresh_history || []).slice().sort();
  }

  // Mirrors releaseDates() in src/templates.js.
  function releaseDatesJS(product) {
    var notReleases = {};
    if (product.discontinued && product.discontinued_date) notReleases[product.discontinued_date] = true;
    var details = product.generation_details && typeof product.generation_details === 'object' && !Array.isArray(product.generation_details) ? product.generation_details : {};
    Object.keys(details).forEach(function (k) {
      var info = details[k];
      if (info && info.announced) notReleases[info.announced] = true;
      if (info && info.preorder) notReleases[info.preorder] = true;
    });
    var all = sortedHistoryJS(product);
    var releases = all.filter(function (d) { return !notReleases[d]; });
    return releases.length ? releases : all;
  }

  // Must match releaseType() in src/templates.js: what kind of release
  // one of a product's release dates was (its first one, with no date).
  function releaseTypeJS(product, date) {
    var releases = releaseDatesJS(product);
    var first = releases[0] || null;
    var when = date || first;
    var startsLine = product.is_new_launch || product.previous_model === '__new__';
    if (when && (when === product.original_launch_date || (startsLine && when === first))) return 'First of the line';
    if (when && first && when !== first) return 'Refresh of an existing model';
    return product.previous_model && product.previous_model !== '__new__' ? 'Successor model' : 'New model';
  }

  function launchDateJS(product) {
    var h = sortedHistoryJS(product);
    return h.length ? h[0] : null;
  }

  // Must match periodEnd() in src/templates.js: the last day a
  // month-only or year-only date can mean.
  function periodEndJS(str) {
    if (!str) return str;
    if (datePrecisionJS(str) === 'year') return str + '-12-31';
    if (datePrecisionJS(str) === 'month') {
      var parts = str.split('-');
      var last = new Date(Number(parts[0]), Number(parts[1]), 0).getDate();
      return str + '-' + (last < 10 ? '0' : '') + last;
    }
    return str;
  }

  function monthsBetweenJS(a, b) {
    var days = (new Date(b) - new Date(a)) / 86400000;
    return Math.max(0, Math.round(days / 30.4375));
  }

  function normaliseGroupKeyJS(value) {
    return (value || '').trim().toLowerCase();
  }

  // --- Generations: mirrors the helpers in src/templates.js so the live
  // refresh of a product page shows exactly what the build produced.

  function ordinalJS(n) {
    var suffixes = ['th', 'st', 'nd', 'rd'];
    var v = n % 100;
    return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
  }

  function generationDetailsJS(product) {
    var d = product && product.generation_details;
    return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  }

  // Must match releaseUpdates() and timelineUpdatesHtml() in src/templates.js.
  function releaseUpdatesJS(product, date) {
    var info = generationDetailsJS(product)[date];
    var list = info && Array.isArray(info.updates) ? info.updates : [];
    return list
      .filter(function (u) { return u && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(u.date || ''); })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })
      .slice(0, 10);
  }
  var UPDATE_KIND_LABELS_JS = { release: ['Released', 'Release'], update: ['Updated', 'Update'], colour: ['New colour', 'New colour'], price: ['Price change', 'Price change'], dropped: ['Discontinued', 'Discontinued'] };
  function updateKindLabelJS(u) {
    var today = new Date().toISOString().slice(0, 10);
    return (UPDATE_KIND_LABELS_JS[u.kind] || UPDATE_KIND_LABELS_JS.update)[u.date > today ? 1 : 0];
  }

  function autoGenerationNameJS(product, index, total) {
    if (total <= 1) return product.name;
    return product.name + ' (' + ordinalJS(index + 1) + ' generation)';
  }

  function storedGenerationNameJS(product, date) {
    var info = generationDetailsJS(product)[date];
    return info && info.name && String(info.name).trim() ? String(info.name).trim() : null;
  }

  function productGenerationsJS(product) {
    var details = generationDetailsJS(product);
    var seen = {};
    var dates = (product.refresh_history || []).filter(function (d) {
      if (seen[d]) return false;
      seen[d] = true;
      return true;
    }).sort();
    var today = new Date().toISOString().slice(0, 10);
    return dates.map(function (date, i) {
      var info = details[date] || {};
      var next = dates[i + 1] || null;
      // Mirrors productGenerations(): "still on sale" keeps an older release current.
      var stillOnSale = !product.discontinued && !!info.still_on_sale;
      var end = stillOnSale ? today : next || (product.discontinued ? product.discontinued_date || null : today);
      var stored = storedGenerationNameJS(product, date);
      return {
        date: date,
        name: stored || autoGenerationNameJS(product, i, dates.length),
        hasStoredDetails: !!(stored || info.announced),
        announced: info.announced || null,
        end: end,
        isCurrent: (!next || stillOnSale) && !product.discontinued,
      };
    });
  }

  function generationsSectionHtmlJS(product) {
    var gens = productGenerationsJS(product);
    if (!gens.length) return '';
    if (gens.length < 2 && !gens.some(function (g) { return g.hasStoredDetails; })) return '';
    var showAnnounced = gens.some(function (g) { return g.announced; });
    var rows = gens.slice().reverse().map(function (g) {
      var onMarket = g.end ? lifespanTextJS(g.date, g.end) + (g.isCurrent ? ' so far' : '') : '\u2013';
      return '<tr class="generation-row' + (g.isCurrent ? ' generation-row--current' : '') + '">' +
        '<td class="generation-name">' + escapeHtmlJS(g.name) + (g.isCurrent ? ' <span class="generation-current-pill">Current</span>' : '') + '</td>' +
        (showAnnounced ? '<td data-label="Announced">' + (g.announced ? formatDateJS(g.announced) : '\u2013') + '</td>' : '') +
        '<td data-label="Released">' + formatDateJS(g.date) + '</td>' +
        '<td data-label="Time on market">' + onMarket + '</td>' +
        '</tr>';
    }).join('');
    return '<h2 class="tone-h">' + twoToneJS('Generations') + '</h2><div class="generations-table-wrap"><table class="generations-table">' +
      '<thead><tr><th>Generation</th>' + (showAnnounced ? '<th>Announced</th>' : '') + '<th>Released</th><th>Time on market</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>';
  }

  // Must match releaseHistoryHeading() in templates.js.
  // Two-tone capital headings; keep in step with twoTone() and
  // toneName() in src/templates.js.
  function twoToneJS(escaped) {
    var words = String(escaped || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    var last = words[words.length - 1];
    var stop = /[.?!:]$/.test(last) ? '' : '.';
    if (words.length === 1) return stop ? last + '<span class="tone-2">.</span>' : last;
    var shortLast = last.replace(/&[a-z0-9#]+;/gi, 'x').replace(/[.?!:]$/, '').length <= 3;
    var take = words.length >= 4 || (words.length === 3 && shortLast) ? 2 : 1;
    return words.slice(0, -take).join(' ') + ' <span class="tone-2">' + words.slice(-take).join(' ') + stop + '</span>';
  }
  // Keep in step with keepAppleNames() in src/templates.js.
  function keepAppleNamesJS(escaped) {
    return String(escaped || '').replace(/\b(?:i(?:Phone|Pad|Mac|Pod|Book|Cloud|Tunes|Sight|Life|Work|Message|Movie|OS|PadOS)|(?:mac|watch|tv|vision)OS|eMac|eMate)\b/g, function (m) { return '<span class="tone-name">' + m + '</span>'; });
  }
  function toneNameJS(escapedName) {
    return '<span class="tone-2 tone-name">' + escapedName + '</span>';
  }

  function releaseHistoryHeadingJS(name) {
    var n = String(name || '').trim();
    return !n || n.toLowerCase() === 'other' ? twoToneJS('Release history') : toneNameJS(escapeHtmlJS(n)) + ' release history.';
  }

  // Must match isEndOfLine() in src/templates.js.
  function isEndOfLineJS(product, allProducts) {
    if (!product || !product.last_in_line || !product.discontinued) return false;
    var family = (product.category || '').trim().toLowerCase();
    return !(allProducts || []).some(function (p) { return (p.category || '').trim().toLowerCase() === family && !p.discontinued; });
  }

  function categoryTimelinePointsJS(product, allProducts) {
    var groupKey = normaliseGroupKeyJS(product.timeline_name || product.category);
    var sameCategory = (allProducts || []).filter(function (p) { return normaliseGroupKeyJS(p.timeline_name || p.category) === groupKey; });

    var singleLine = sameCategory.length === 1;
    var pointNameJS = function (p, d) {
      if (!singleLine) return storedGenerationNameJS(p, d);
      var gen = productGenerationsJS(p).filter(function (g) { return g.date === d; })[0];
      return gen ? gen.name : storedGenerationNameJS(p, d);
    };
    var seenKeys = {};
    var dateEntries = [];
    sameCategory.forEach(function (p) {
      (p.refresh_history || []).forEach(function (d) {
        var key = d + '|' + p.name;
        if (seenKeys[key]) return;
        seenKeys[key] = true;
        dateEntries.push({ date: d, productName: p.name, displayName: pointNameJS(p, d) });
      });
    });
    var sortedEntries = dateEntries.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });

    var launchCandidates = sameCategory.map(function (p) { return p.original_launch_date; }).filter(Boolean);
    // Must stay in step with categoryTimelinePoints() in src/templates.js:
    // no launch is assumed when none has been recorded.
    var lineLaunch = launchCandidates.length
      ? launchCandidates.reduce(function (earliest, d) { return d < earliest ? d : earliest; })
      : null;
    var launchOwnerFromField = sameCategory.filter(function (p) { return p.original_launch_date === lineLaunch; })[0];
    var launchEntry = sortedEntries.filter(function (e) { return e.date === lineLaunch; })[0];
    var launchOwnerName = launchOwnerFromField ? launchOwnerFromField.name : (launchEntry ? launchEntry.productName : null);

    var points = [];
    var launchOwner = sameCategory.filter(function (p) { return p.name === (launchOwnerName || product.name); })[0];
    if (lineLaunch) points.push({ date: lineLaunch, label: 'Launch', type: 'launch', productName: launchOwnerName || product.name, displayName: launchOwner ? pointNameJS(launchOwner, lineLaunch) : null });
    var launchConsumed = false;
    sortedEntries.forEach(function (e) {
      if (!launchConsumed && e.date === lineLaunch && e.productName === (launchOwnerName || product.name)) {
        launchConsumed = true;
        return;
      }
      points.push({ date: e.date, label: 'Refresh', type: 'refresh', productName: e.productName, displayName: e.displayName });
    });

    sameCategory.forEach(function (p) {
      if (p.discontinued && p.discontinued_date) {
        points.push({ date: p.discontinued_date, label: 'Discontinued', type: 'discontinued', productName: p.name, endOfLine: isEndOfLineJS(p, allProducts) });
      }
    });
    // Must stay in step with categoryTimelinePoints() in src/templates.js.
    var todayStr = new Date().toISOString().slice(0, 10);
    sameCategory.forEach(function (p) {
      if (p.discontinued) return;
      var mine = points.filter(function (pt) {
        return pt.productName === p.name && pt.type !== 'discontinued' && pt.date <= todayStr;
      }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var newest = mine[mine.length - 1];
      if (newest) newest.isCurrent = true;
      var details = p.generation_details && typeof p.generation_details === 'object' ? p.generation_details : {};
      mine.forEach(function (pt) { if (details[pt.date] && details[pt.date].still_on_sale) pt.isCurrent = true; });
    });

    // Updates to a release are entries of their own, on their own dates,
    // named after the release they changed. Must match src/templates.js.
    sameCategory.forEach(function (p) {
      var history = p.refresh_history || [];
      Object.keys(generationDetailsJS(p)).filter(function (d) { return history.indexOf(d) !== -1; }).forEach(function (rd) {
        releaseUpdatesJS(p, rd).forEach(function (u) {
          points.push({ date: u.date, type: 'update', kind: u.kind || 'update', note: u.note || '', productName: p.name, displayName: pointNameJS(p, rd) });
        });
      });
    });

    // Must match src/templates.js: no product Discontinued entry on a day a
    // model line already covers.
    var dropDays = {};
    points.forEach(function (pt) { if (pt.type === 'update' && pt.kind === 'dropped') dropDays[pt.productName + '|' + pt.date] = pt; });
    for (var di = points.length - 1; di >= 0; di--) {
      var dpt = points[di];
      var line = dpt.type === 'discontinued' && dropDays[dpt.productName + '|' + dpt.date];
      if (line) {
        if (dpt.endOfLine) line.endOfLine = true;
        points.splice(di, 1);
      }
    }

    var typePriority = { discontinued: 0, launch: 1, refresh: 1, update: 2 };
    points.sort(function (a, b) { return a.date !== b.date ? (a.date < b.date ? -1 : 1) : typePriority[a.type] - typePriority[b.type]; });
    return points;
  }

  var TIMELINE_ICONS_JS = {
    launch: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.5 14 13H2z" fill="currentColor"/></svg>',
    refresh: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="5" fill="currentColor"/></svg>',
    update: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 2.5 13.5 8 8 13.5 2.5 8z" fill="currentColor"/></svg>',
    discontinued: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>'
  };

  function pluralJS(count, one, many) {
    return count + ' ' + (count === 1 ? one : many);
  }

  function timelineGapTextJS(earlier, later) {
    var days = daysBetweenJS(earlier, later);
    if (days < 45) return '';
    var years = Math.round(days / 365.25);
    if (years >= 1 && Math.abs(days - years * 365.25) <= 45) {
      return 'about ' + years + ' year' + (years === 1 ? '' : 's') + ' later';
    }
    var months = monthsBetweenJS(earlier, later);
    if (months < 12) return months + ' month' + (months === 1 ? '' : 's') + ' later';
    return lifespanTextJS(earlier, later) + ' later';
  }

  // Mirrors verticalTimelineHtml in src/templates.js.
  function verticalTimelineHtmlJS(product, allProducts) {
    var points = categoryTimelinePointsJS(product, allProducts);
    if (!points.length) return '';
    var byDate = {};
    var dates = [];
    points.forEach(function (pt) {
      if (!byDate[pt.date]) { byDate[pt.date] = []; dates.push(pt.date); }
      byDate[pt.date].push(pt);
    });
    dates.sort().reverse();
    var today = new Date().toISOString().slice(0, 10);
    var isRelease = function (pt) { return pt.type === 'launch' || pt.type === 'refresh'; };
    var newestRelease = dates.filter(function (d) {
      return byDate[d].some(isRelease);
    })[0];
    var sinceDays = newestRelease ? daysBetweenJS(newestRelease, today) : null;
    var nowNode = !product.discontinued && sinceDays !== null && sinceDays >= 0
      ? '<li class="tl-now"><span class="tl-marker tl-marker--now" aria-hidden="true">&#9679;</span>' +
        '<div class="tl-body"><p class="tl-now-text">Today &middot; ' + pluralJS(sinceDays, 'day', 'days') + ' since the last release</p></div></li>'
      : '';
    var lastYear = null;
    var rows = dates.map(function (date, i) {
      var entries = byDate[date];
      var type = entries.some(isRelease)
        ? (entries.some(function (e) { return e.type === 'launch'; }) ? 'launch' : 'refresh')
        : entries.some(function (e) { return e.type === 'discontinued'; }) ? 'discontinued' : 'update';
      var allDropped = type === 'update' && entries.every(function (e) { return e.kind === 'dropped'; });
      var year = String(date).slice(0, 4);
      var yearRow = year !== lastYear ? '<li class="tl-year"><span>' + year + '</span></li>' : '';
      lastYear = year;
      var nextDate = dates[i + 1];
      var gap = nextDate ? timelineGapTextJS(nextDate, date) : '';
      var gapRow = gap ? '<li class="tl-gap"><span class="tl-gap-text">&#8593; ' + gap + '</span></li>' : '';
      // Must match verticalTimelineHtml(): releases first, then A to Z.
      var ordered = entries.slice().sort(function (a, b) {
        var rank = function (e) { return e.type === 'discontinued' ? 2 : e.type === 'update' ? 1 : 0; };
        return rank(a) - rank(b) || String(a.displayName || a.productName).localeCompare(String(b.displayName || b.productName), 'en', { numeric: true, sensitivity: 'base' });
      });
      var lines = ordered.map(function (e) {
        if (e.type === 'update') {
          return '<p class="tl-entry tl-entry--update"><span class="tl-entry-name">' + escapeHtmlJS(e.displayName || e.productName) + '</span>' +
            '<span class="tl-entry-tags"><span class="tl-entry-type tl-entry-type--update' + (e.kind === 'dropped' ? ' tl-entry-type--update-dropped' : '') + '">' + updateKindLabelJS(e) + '</span>' +
            (e.endOfLine ? '<span class="tl-entry-type tl-entry-type--end">End of the line</span>' : '') + '</span></p>' +
            (e.note ? '<p class="tl-update-note">' + escapeHtmlJS(e.note) + '</p>' : '');
        }
        return '<p class="tl-entry"><span class="tl-entry-name">' + escapeHtmlJS(e.displayName || e.productName) + '</span>' +
          (function () {
            // Must stay in step with src/templates.js.
            var tags = '<span class="tl-entry-type tl-entry-type--' + e.type + '">' +
              (e.type === 'refresh' ? (String(date) > new Date().toISOString().slice(0, 10) ? 'Release' : 'Released') : e.label) + '</span>' +
              (e.isCurrent ? '<span class="tl-entry-type tl-entry-type--current">Current</span>' : '') +
              (e.endOfLine ? '<span class="tl-entry-type tl-entry-type--end">End of the line</span>' : '');
            return tags ? '<span class="tl-entry-tags">' + tags + '</span>' : '';
          })() + '</p>';
      }).join('');
      return yearRow + '<li class="tl-item tl-item--' + type + '">' +
        '<span class="tl-marker tl-marker--' + type + (allDropped ? ' tl-marker--dropped' : '') + '">' + (allDropped ? TIMELINE_ICONS_JS.discontinued : TIMELINE_ICONS_JS[type] || TIMELINE_ICONS_JS.refresh) + '</span>' +
        '<div class="tl-body"><p class="tl-date">' + formatDateJS(date) +
          (date > new Date().toISOString().slice(0, 10) ? ' <span class="tl-upcoming">Upcoming</span>' : '') +
        '</p>' + lines + '</div></li>' + gapRow;
    }).join('');
    return '<ol class="tl">' + nowNode + rows + '</ol>';
  }

  function horizontalTimelineHtmlJS(product, allProducts) {
    var points = categoryTimelinePointsJS(product, allProducts).filter(function (pt) { return pt.type !== 'update'; });
    if (!points.length) return '';

    var groups = [];
    var gi = 0;
    while (gi < points.length) {
      var gj = gi + 1;
      while (gj < points.length && points[gj].date === points[gi].date) gj++;
      groups.push(points.slice(gi, gj));
      gi = gj;
    }

    var entryHtmlJS = function (pt) {
      return '<div class="timeline-point-entry">' +
        '<p class="timeline-point-name">' + escapeHtmlJS(pt.displayName || pt.productName) + '</p>' +
        '<p class="timeline-point-label">' + pt.label + '</p>' +
        '<p class="timeline-point-date">' + formatDateJS(pt.date) + '</p>' +
      '</div>';
    };

    var POINTS_PER_ROW = 4;
    var rows = [];
    for (var ri = 0; ri < groups.length; ri += POINTS_PER_ROW) {
      rows.push(groups.slice(ri, ri + POINTS_PER_ROW));
    }

    var rowsHtml = rows.map(function (row, rowIndex) {
      var maxStack = 1;
      row.forEach(function (group) {
        if (group.length >= 2) {
          var aboveCount2 = group.filter(function (e) { return e.type !== 'discontinued'; }).length;
          var belowCount2 = group.filter(function (e) { return e.type === 'discontinued'; }).length;
          maxStack = Math.max(maxStack, aboveCount2, belowCount2);
        }
      });
      var rowPadding = 100 + (maxStack - 1) * 60;

      var items = row.map(function (group, i) {
        var leftLine = i > 0 ? '<span class="timeline-point-line-half timeline-point-line-half--left"></span>' : '';
        var rightLine = i < row.length - 1 ? '<span class="timeline-point-line-half timeline-point-line-half--right"></span>' : '';
        if (group.length >= 2) {
          var aboveEntries = group.filter(function (e) { return e.type !== 'discontinued'; });
          var belowEntries = group.filter(function (e) { return e.type === 'discontinued'; });
          return '<div class="timeline-point timeline-point--merged">' +
            leftLine + rightLine +
            '<span class="timeline-dot"></span>' +
            '<div class="timeline-point-content timeline-point-content--above">' + aboveEntries.map(entryHtmlJS).join('') + '</div>' +
            '<div class="timeline-point-content timeline-point-content--below">' + belowEntries.map(entryHtmlJS).join('') + '</div>' +
          '</div>';
        }
        var pt = group[0];
        var side = pt.type === 'discontinued' ? 'below' : 'above';
        return '<div class="timeline-point timeline-point--' + pt.type + ' timeline-point--' + side + '">' +
          leftLine + rightLine +
          '<span class="timeline-dot"></span>' +
          '<div class="timeline-point-content">' + entryHtmlJS(pt) + '</div>' +
        '</div>';
      }).join('');
      var continues = rowIndex < rows.length - 1 ? ' timeline-horizontal--continues' : '';
      return '<div class="timeline-horizontal' + continues + '" style="padding-top:' + rowPadding + 'px;padding-bottom:' + rowPadding + 'px;">' + items + '</div>';
    }).join('');
    return rows.length > 1 ? '<div class="timeline-rows">' + rowsHtml + '</div>' : rowsHtml;
  }

  function appleSupportStatusJS(product) {
    if (!product.discontinued || !product.discontinued_date) return null;
    var years = daysBetweenJS(periodEndJS(product.discontinued_date), new Date().toISOString().slice(0, 10)) / 365.25;
    if (years >= 7) return 'Obsolete (Apple no longer services it)';
    if (years >= 5) return 'Vintage (limited repairs, subject to parts)';
    return 'Discontinued, not yet Vintage';
  }

  // Must match lifespanText() in src/templates.js: no more exact than
  // its two dates.
  function lifespanTextJS(start, end) {
    var ps = datePrecisionJS(start), pe = datePrecisionJS(end);
    if (ps === 'year' || pe === 'year') {
      var n = Number(String(end).slice(0, 4)) - Number(String(start).slice(0, 4));
      return n < 1 ? 'under a year' : 'about ' + n + ' year' + (n === 1 ? '' : 's');
    }
    var days = Math.max(0, Math.round((new Date(end) - new Date(start)) / 86400000));
    if (days < 31 && ps === 'day' && pe === 'day') return days + ' day' + (days === 1 ? '' : 's');
    var months = ps === 'month' || pe === 'month'
      ? Math.max(0, (Number(String(end).slice(0, 4)) - Number(String(start).slice(0, 4))) * 12 + Number(String(end).slice(5, 7)) - Number(String(start).slice(5, 7)))
      : monthsBetweenJS(start, end);
    if (!months) return 'under a month';
    var years = Math.floor(months / 12), rem = months % 12, parts = [];
    if (years) parts.push(years + ' year' + (years === 1 ? '' : 's'));
    if (rem || !years) parts.push(rem + ' month' + (rem === 1 ? '' : 's'));
    return parts.join(', ');
  }

  function daysBetweenJS(a, b) {
    return Math.floor((new Date(b) - new Date(a)) / 86400000);
  }

  function formatPriceJS(price) {
    if (!price) return null;
    var trimmed = String(price).trim();
    return /^[£$€]/.test(trimmed) ? trimmed : '£' + trimmed;
  }

  function statusKeyJS(product) {
    if (product.discontinued) return 'discontinued';
    return 'current';
  }

  var CATEGORY_ICON_SHAPES = {
    iPhone: '<rect x="13" y="4" width="14" height="32" rx="3"/><line x1="17" y1="31" x2="23" y2="31"/>',
    Mac: '<rect x="8" y="9" width="24" height="16" rx="1.5"/><path d="M5 30h30l-2.5-3h-25z"/>',
    iPad: '<rect x="7" y="8" width="26" height="24" rx="3"/><line x1="19" y1="27" x2="21" y2="27"/>',
    'Apple Watch': '<rect x="10.5" y="11" width="18" height="18" rx="5.5"/><path d="M14.5 11l1.2-6.5h7.6l1.2 6.5M14.5 29l1.2 6.5h7.6l1.2-6.5"/><rect x="28.5" y="17" width="2.8" height="6" rx="1"/>',
    AirPods: '<path d="M18 13V31a2.25 2.25 0 0 1-4.5 0V19.2A6.5 6.5 0 1 1 18 13Z"/><path d="M22 13V31a2.25 2.25 0 0 0 4.5 0V19.2A6.5 6.5 0 1 0 22 13Z"/>',
    'Vision Pro': '<path d="M6 18c0-4 3-6 14-6s14 2 14 6-3 6-14 6S6 22 6 18z"/><circle cx="15" cy="18" r="2.5"/><circle cx="25" cy="18" r="2.5"/>',
    'Apple TV': '<rect x="9" y="9" width="22" height="22" rx="4"/><text x="20" y="24" font-size="9" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">TV</text>',
    AirTag: '<circle cx="20" cy="20" r="14"/><circle cx="20" cy="20" r="10.5"/>',
    'Apple Pencil': '<path d="M17 6c0-1.5 1.3-2.5 3-2.5s3 1 3 2.5v22l-3 8-3-8V6z"/><line x1="20" y1="9" x2="20" y2="14"/>',
    HomePod: '<path d="M9 17c0-6.5 5-10 11-10s11 3.5 11 10v5c0 7-5 11-11 11S9 29 9 22z"/><ellipse cx="20" cy="12" rx="6" ry="2"/>',
    iPod: '<rect x="11" y="4" width="18" height="32" rx="3"/><rect x="14" y="7.5" width="12" height="10" rx="1.2"/><circle cx="20" cy="26.5" r="5"/><circle cx="20" cy="26.5" r="1.5"/>',
    Other: '<rect x="8" y="8" width="24" height="24" rx="4"/>',
  };

  var CUSTOM_CATEGORY_ICONS = {};

  function refreshCustomIconsInDomJS() {
    document.querySelectorAll('[data-category]').forEach(function (el) {
      var category = el.getAttribute('data-category');
      var iconEl = el.querySelector('.placeholder-icon');
      if (!iconEl || iconEl.tagName === 'IMG') return;
      var customKey = Object.keys(CUSTOM_CATEGORY_ICONS).find(function (k) { return k.toLowerCase() === String(category || '').toLowerCase(); });
      if (!customKey) return;
      var size = Number(iconEl.getAttribute('width')) || 40;
      var holder = document.createElement('span');
      holder.innerHTML = cdnImgHtmlJS(CUSTOM_CATEGORY_ICONS[customKey], iconPixelsJS(size), ' class="placeholder-icon" alt="" width="' + size + '" height="' + size + '" style="object-fit:contain;"');
      iconEl.replaceWith(holder.firstChild);
    });
  }

  function fetchCustomCategoryIconsJS() {
    if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return;
    fetch(window.SUPABASE_URL + '/rest/v1/category_icons?select=*', {
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
    })
      .then(function (res) { return res.json(); })
      .then(function (rows) {
        if (!Array.isArray(rows)) return;
        rows.forEach(function (row) { CUSTOM_CATEGORY_ICONS[row.category] = row.icon_url; });
        refreshCustomIconsInDomJS();
      })
      .catch(function () {});
  }
  fetchCustomCategoryIconsJS();

  // Everyday words for Apple's names: "laptop" finds MacBook.
  var SEARCH_SYNONYMS_JS = {
    laptop: 'macbook', notebook: 'macbook', tablet: 'ipad', phone: 'iphone', smartphone: 'iphone', mobile: 'iphone',
    headphones: 'airpods', headphone: 'airpods', earbuds: 'airpods', earphones: 'airpods', buds: 'airpods',
    speaker: 'homepod', smartwatch: 'watch', desktop: 'mac', computer: 'mac', television: 'tv',
    mp3: 'ipod', headset: 'vision', glasses: 'vision', stylus: 'pencil', tracker: 'airtag',
  };
  // A typed word and the forms it may appear in: "ipods" as "ipod",
  // "watches" as "watch", "batteries" as "battery", plus any everyday word.
  function searchWordFormsJS(word) {
    var forms = [word];
    if (/'s$/.test(word)) forms.push(word.slice(0, -2));
    if (word.length > 4 && /ies$/.test(word)) forms.push(word.slice(0, -3) + 'y');
    if (word.length > 4 && /(ches|shes|xes|sses)$/.test(word)) forms.push(word.slice(0, -2));
    if (word.length > 3 && /s$/.test(word) && !/ss$/.test(word)) forms.push(word.slice(0, -1));
    forms.slice().forEach(function (f) { if (SEARCH_SYNONYMS_JS[f]) forms.push(SEARCH_SYNONYMS_JS[f]); });
    return forms;
  }
  // Letters apart (a swap counts as one), stopping once past the limit.
  function editDistanceJS(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    var prev2 = null;
    var prev = [];
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      var cur = [i];
      var best = i;
      for (var k = 1; k <= b.length; k++) {
        var cost = a[i - 1] === b[k - 1] ? 0 : 1;
        var v = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
        if (prev2 && i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1]) v = Math.min(v, prev2[k - 2] + 1);
        cur[k] = v;
        if (v < best) best = v;
      }
      if (best > limit) return limit + 1;
      prev2 = prev;
      prev = cur;
    }
    return prev[b.length];
  }
  // Every word must appear somewhere, in any order, so "Watch 12" finds
  // "Apple Watch Series 12". A word may be plural ("ipods"), spaced
  // differently ("air pods"), or an everyday word ("laptop"). With
  // `fuzzy`, a word may also be a letter out ("iphnoe"), for when nothing
  // matches exactly. Used by the header dropdown and the filters.
  function matchesSearchJS(haystack, query, fuzzy) {
    var words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    var text = String(haystack || '').toLowerCase();
    var squashed = text.replace(/[^a-z0-9]+/g, '');
    var textWords = fuzzy ? text.split(/[^a-z0-9]+/).filter(Boolean) : null;
    var squashedQuery = words.join('');
    // "air pods" typed as two words, "AirPods" in the name.
    if (words.length > 1 && squashedQuery.length > 4 && squashed.indexOf(squashedQuery) !== -1) return true;
    return words.every(function (word) {
      var forms = searchWordFormsJS(word);
      if (forms.some(function (f) { return text.indexOf(f) !== -1 || (f.length > 3 && squashed.indexOf(f.replace(/[^a-z0-9]+/g, '')) !== -1); })) return true;
      if (!fuzzy || word.length < 4) return false;
      var limit = word.length >= 8 ? 2 : 1;
      return forms.some(function (f) {
        return textWords.some(function (tw) { return tw.length >= 3 && editDistanceJS(tw, f, limit) <= limit; });
      });
    });
  }

  // How closely a name fits what was typed, best first: 0 the name
  // itself, 1 each word typed is a whole word of it ("air" in "iPad
  // Air"), 2 the name starts with it ("AirPods"), 3 a word in it starts
  // with each word typed, 4 anywhere. Groups are capped, so without this
  // "air" filled the families with AirPods and never reached iPad Air.
  function searchRankJS(name, query) {
    var n = String(name || '').toLowerCase().trim();
    var q = String(query || '').toLowerCase().trim();
    if (n === q) return 0;
    var nameWords = n.split(/[^a-z0-9]+/).filter(Boolean);
    // Each typed word as the form that's in the name ("ipods" as "ipod").
    var typed = q.split(/\s+/).filter(Boolean).map(function (w) {
      return searchWordFormsJS(w).filter(function (f) { return n.indexOf(f) !== -1; })[0] || w;
    });
    q = typed.join(' ');
    if (n === q) return 0;
    if (typed.every(function (w) { return nameWords.indexOf(w) !== -1; })) return 1;
    if (n.indexOf(q) === 0) return 2;
    if (typed.every(function (w) { return nameWords.some(function (nw) { return nw.indexOf(w) === 0; }); })) return 3;
    return 4;
  }

  // --- Site-wide header search dropdown ---

  var siteSearchForm = document.querySelector('.site-search');
  if (siteSearchForm) {
    var siteSearchInput = siteSearchForm.querySelector('input');
    var searchProductsCache = null;
    var searchProductsPromise = null;
    var activeDropdown = null;
    var activeDropdownIndex = -1;

    function fetchSearchProducts() {
      if (searchProductsPromise) return searchProductsPromise;
      // Products and events in one request each, so the dropdown can
      // answer "AirPods" with the family, the products, and the event
      // where they were announced.
      var headers = { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY };
      searchProductsPromise = window.SUPABASE_URL && window.SUPABASE_ANON_KEY
        ? Promise.all([
            fetch(window.SUPABASE_URL + '/rest/v1/products?select=id,name,slug,category,icon_url,discontinued,discontinued_date,generation_details,refresh_history', { headers })
              .then(function (res) { return res.json(); }).then(appleNamesJS).catch(function () { return []; }),
            fetch(window.SUPABASE_URL + '/rest/v1/apple_events?select=*', { headers })
              .then(function (res) { return res.json(); }).catch(function () { return []; }),
            fetch(window.SUPABASE_URL + '/rest/v1/gallery_photos?select=id,caption,tags,location,country,date_taken,image_url,image_urls', { headers })
              .then(function (res) { return res.json(); }).catch(function () { return []; }),
          ]).then(function (all) {
            searchProductsCache = {
              products: Array.isArray(all[0]) ? all[0] : [],
              events: Array.isArray(all[1]) ? all[1] : [],
              albums: Array.isArray(all[2]) ? all[2] : [],
            };
            return searchProductsCache;
          })
        : Promise.resolve({ products: [], events: [], albums: [] });
      return searchProductsPromise;
    }

    function closeSearchDropdown() {
      if (activeDropdown) {
        activeDropdown.remove();
        activeDropdown = null;
      }
      activeDropdownIndex = -1;
    }

    function renderSearchDropdown(matches, query, closest, total) {
      closeSearchDropdown();
      var dropdown = document.createElement('div');
      dropdown.className = 'site-search-dropdown';
      if (closest) {
        var near = document.createElement('div');
        near.className = 'site-search-dropdown-near';
        near.textContent = 'Nothing exactly matches "' + query + '". Closest:';
        dropdown.appendChild(near);
      }
      if (!matches.length) {
        var empty = document.createElement('div');
        empty.className = 'site-search-dropdown-empty';
        empty.textContent = query ? 'Nothing on the site matches "' + query + '"' : 'Search products, events and photos';
        dropdown.appendChild(empty);
      } else {
        var lastKind = null;
        matches.forEach(function (m) {
          if (m.kind !== lastKind) {
            var head = document.createElement('p');
            head.className = 'site-search-dropdown-head';
            head.textContent = SEARCH_GROUP_LABELS_JS[m.kind] || '';
            dropdown.appendChild(head);
            lastKind = m.kind;
          }
          var link = document.createElement('a');
          link.href = m.href;
          link.innerHTML = m.iconHtml + '<span>' + escapeHtmlJS(m.label) + '</span>' +
            (m.note ? '<span class="site-search-note">' + escapeHtmlJS(m.note) + '</span>' : '');
          wireSearchThumbJS(link.querySelector('img.site-search-thumb'));
          dropdown.appendChild(link);
        });
        // The same search as a page of its own: every result, and still
        // there after Back from one of them.
        var typed = siteSearchInput.value.trim();
        var all = document.createElement('a');
        all.className = 'site-search-all';
        all.href = searchPageHrefJS(typed);
        all.innerHTML = SEARCH_ALL_ICON_JS + '<span>All results for \u201c' + escapeHtmlJS(typed) + '\u201d</span>' +
          '<span class="site-search-note">' + (total || matches.length) + ' found</span><span class="site-search-all-arrow" aria-hidden="true">\u2192</span>';
        dropdown.appendChild(all);
      }
      siteSearchForm.appendChild(dropdown);
      activeDropdown = dropdown;
    }

    // An album's cover, small and square from the image CDN. If the CDN
    // can't serve it, the original; if that fails too, a photo icon
    // rather than a broken image.
    var SEARCH_ALL_ICON_JS = '<span class="site-search-all-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M20.5 20.5 16 16"/></svg></span>';
    var SEARCH_PHOTO_ICON_JS = '<span class="site-search-thumb site-search-thumb--none" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg></span>';
    function searchThumbHtmlJS(url) {
      var cdn = cdnImageJS(url, 96);
      var src = cdn === url ? url : cdn + '&h=96&fit=cover';
      return '<img class="site-search-thumb" src="' + escapeHtmlJS(src) + '" data-full="' + escapeHtmlJS(url) + '" alt="">';
    }
    function wireSearchThumbJS(img) {
      if (!img) return;
      img.addEventListener('error', function () {
        if (img.getAttribute('src') !== img.getAttribute('data-full')) {
          img.setAttribute('src', img.getAttribute('data-full'));
          return;
        }
        var holder = document.createElement('span');
        holder.innerHTML = SEARCH_PHOTO_ICON_JS;
        img.replaceWith(holder.firstChild);
      });
    }

    // The header search covers the whole site. Each group is capped so
    // one busy group can't push the others out of sight.
    var SEARCH_GROUP_LABELS_JS = { category: 'Categories', product: 'Products', event: 'Apple Events', album: 'Photo albums', page: 'Pages' };
    var SEARCH_GROUP_CAPS_JS = { category: 6, product: 6, event: 4, album: 4, page: 3 };
    var SEARCH_PAGES_JS = [
      { label: 'All products', href: '/products/', words: 'every product list tracker refresh' },
      { label: 'Discontinued products', href: '/discontinued/', words: 'discontinued retired ended' },
      { label: 'Browse by category', href: '/categories/', words: 'categories families lines' },
      { label: 'Photo Gallery', href: '/gallery/', words: 'photos gallery albums pictures' },
      { label: 'Apple Events', href: '/events/', words: 'events keynote wwdc launch special event' },
      { label: 'Facts', href: '/facts/', words: 'facts did you know statistics stats' },
      { label: 'Apple earnings', href: '/earnings/', words: 'earnings results revenue quarter financial' },
      { label: 'About Apple Sunset', href: '/about/', words: 'about who' },
      { label: 'Contact', href: '/contact/', words: 'contact email get in touch message' },
    ];

    siteSearchInput.addEventListener('input', function () {
      var query = siteSearchInput.value.trim().toLowerCase();
      if (!query) {
        closeSearchDropdown();
        return;
      }
      fetchSearchProducts().then(function (data) {
        // Typing on while the data loads: answer only the latest query.
        if (siteSearchInput.value.trim().toLowerCase() !== query) return;
        var found = findSearchJS(data, query);
        renderSearchDropdown(capSearchJS(found.matches), query, found.closest, found.matches.length);
      });
    });

    // Everything that matches: exact matches or, if there are none, the
    // closest (a letter out).
    function findSearchJS(data, query) {
      var matches = searchMatchesJS(data, query, false);
      var closest = false;
      if (!matches.length) {
        matches = searchMatchesJS(data, query, true);
        closest = matches.length > 0;
      }
      return { matches: matches, closest: closest };
    }
    // The dropdown's share: each group capped, so one busy group can't
    // push the others out of sight. The results page shows them all.
    function capSearchJS(matches) {
      var perKind = {};
      return matches.filter(function (m) {
        perKind[m.kind] = (perKind[m.kind] || 0) + 1;
        return perKind[m.kind] <= SEARCH_GROUP_CAPS_JS[m.kind];
      });
    }
    function searchPageHrefJS(query) { return '/search/?q=' + encodeURIComponent(query); }

    function searchMatchesJS(data, query, fuzzy) {
      var matchesSearch = function (text, q) { return matchesSearchJS(text, q, fuzzy); };
      {
        var products = data.products || [];
        var events = data.events || [];
        var albums = data.albums || [];
        var matches = [];

        // Families first: one row that covers every product in it.
        var families = {};
        products.forEach(function (p) {
          var name = (p.category || '').trim();
          if (name) families[name.toLowerCase()] = name;
        });
        Object.keys(families).filter(function (key) { return matchesSearch(families[key], query); })
          .sort(function (a, b) { return searchRankJS(a, query) - searchRankJS(b, query) || a.localeCompare(b); })
          .forEach(function (key) {
          var name = families[key];
          var count = products.filter(function (p) { return (p.category || '').toLowerCase() === key; }).length;
          matches.push({ kind: 'category', label: name, href: '/categories/' + slugifyJS(name) + '/',
            iconHtml: categoryIconJS(name, 22), note: count + (count === 1 ? ' product' : ' products') });
        });

        // Current products first, then the most recently released.
        var today = new Date().toISOString().slice(0, 10);
        var lastOut = function (p) { return (p.refresh_history || []).filter(function (d) { return d <= today; }).sort().pop() || ''; };
        products.filter(function (p) { return matchesSearch(p.name + ' ' + (p.category || ''), query); })
          .sort(function (a, b) {
            if (!!a.discontinued !== !!b.discontinued) return a.discontinued ? 1 : -1;
            // The exact name first, loose mid-word matches last; otherwise
            // newest first, as families already show the close matches.
            var fit = function (p) { var r = searchRankJS(p.name, query); return r === 0 ? 0 : r < 4 ? 1 : 2; };
            return fit(a) - fit(b) || lastOut(b).localeCompare(lastOut(a)) || a.name.localeCompare(b.name);
          })
          .forEach(function (p) {
            matches.push({ kind: 'product', label: p.name, href: '/products/' + p.slug + '/',
              iconHtml: productIconJS(p, 22), note: p.discontinued ? 'Discontinued' : '' });
          });

        // An event matches on its title, its date or anything announced there.
        events.slice().sort(function (a, b) { return String(b.event_date || '').localeCompare(String(a.event_date || '')); }).forEach(function (ev) {
          var announced = (ev.announced_products || []).map(function (a) { return typeof a === 'string' ? a : a.name; });
          var when = ev.event_date ? formatDateJS(ev.event_date) + ' ' + String(ev.event_date).slice(0, 4) : '';
          if (!matchesSearch((ev.heading || '') + ' ' + announced.join(' ') + ' ' + when + ' ' + String(ev.summary || '').replace(/<[^>]+>/g, ' '), query)) return;
          matches.push({ kind: 'event', label: ev.heading || 'Apple Event', href: '/events/' + eventSlugJS(ev) + '/',
            iconHtml: ev.image_url ? searchThumbHtmlJS(ev.image_url) : '<span class="site-search-event-dot" aria-hidden="true"></span>',
            note: ev.event_date ? formatDateJS(ev.event_date) : '' });
        });

        // A photo album matches on its caption, tags, place or year. The
        // id address redirects to the album's own page.
        albums.slice().sort(function (a, b) { return String(b.date_taken || '').localeCompare(String(a.date_taken || '')); }).forEach(function (al) {
          var text = [al.caption, al.location, al.country, String(al.date_taken || '').slice(0, 4)].concat(al.tags || []).filter(Boolean).join(' ');
          if (!matchesSearch(text, query)) return;
          var cover = (al.image_urls && al.image_urls[0]) || al.image_url;
          matches.push({ kind: 'album', label: al.caption || (al.tags && al.tags[0]) || 'Photo album', href: '/gallery/' + al.id + '/',
            iconHtml: cover ? searchThumbHtmlJS(cover) : SEARCH_PHOTO_ICON_JS,
            note: al.location || (al.date_taken ? String(al.date_taken).slice(0, 4) : '') });
        });

        SEARCH_PAGES_JS.forEach(function (pg) {
          if (!matchesSearch(pg.label + ' ' + pg.words, query)) return;
          matches.push({ kind: 'page', label: pg.label, href: pg.href,
            iconHtml: '<span class="site-search-page-dot" aria-hidden="true">&rarr;</span>', note: '' });
        });

        return matches;
      }
    }

    siteSearchInput.addEventListener('focus', function () {
      if (siteSearchInput.value.trim()) siteSearchInput.dispatchEvent(new Event('input'));
    });

    // The header shows a magnifying glass; the field opens when it is
    // pressed (computers and phones alike), and closes on its own X,
    // Escape, or a click anywhere else.
    var searchToggleBtn = document.getElementById('search-toggle');
    var searchCloseBtn = siteSearchForm.querySelector('.site-search-close');
    var searchClosing = null;
    function setSearchOpen(open, refocus, quietly) {
      var wasOpen = siteSearchForm.classList.contains('is-open');
      if (searchClosing) { clearTimeout(searchClosing); searchClosing = null; }
      siteSearchForm.classList.remove('is-closing');
      // The field draws back to the glass (site-search-close in
      // styles.css) rather than vanishing; it leaves the page once that
      // is done. The times match the animations there.
      var gently = !open && wasOpen && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var closeMs = gently && window.matchMedia('(min-width: 861px)').matches ? 340 : 280;
      if (gently) {
        siteSearchForm.classList.add('is-closing');
        searchClosing = setTimeout(function () {
          searchClosing = null;
          siteSearchForm.classList.remove('is-open', 'is-closing');
        }, closeMs);
      } else {
        siteSearchForm.classList.toggle('is-open', open);
      }
      // The bar's links step aside while the field is open (computers).
      var bar = siteSearchForm.closest('.site-header');
      if (bar) bar.classList.toggle('search-open', open);
      if (searchToggleBtn) searchToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        var nav = document.getElementById('site-nav');
        var navBtn = document.getElementById('nav-toggle');
        if (nav && nav.classList.contains('is-open')) {
          nav.classList.remove('is-open');
          if (navBtn) navBtn.setAttribute('aria-expanded', 'false');
        }
        if (!quietly) siteSearchInput.focus();
      } else {
        closeSearchDropdown();
        if (refocus && searchToggleBtn) searchToggleBtn.focus();
      }
    }
    if (searchToggleBtn) {
      searchToggleBtn.addEventListener('click', function () {
        setSearchOpen(!siteSearchForm.classList.contains('is-open') || siteSearchForm.classList.contains('is-closing'), false);
      });
      if (searchCloseBtn) {
        searchCloseBtn.addEventListener('click', function () {
          siteSearchInput.value = '';
          setSearchOpen(false, true);
        });
      }
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && siteSearchForm.classList.contains('is-open') && !siteSearchForm.classList.contains('is-closing')) setSearchOpen(false, true);
      });
      document.addEventListener('click', function (e) {
        if (!siteSearchForm.classList.contains('is-open') || siteSearchForm.classList.contains('is-closing')) return;
        if (siteSearchForm.contains(e.target) || searchToggleBtn.contains(e.target)) return;
        setSearchOpen(false, false);
      });
    }

    siteSearchInput.addEventListener('keydown', function (e) {
      if (!activeDropdown) return;
      var links = activeDropdown.querySelectorAll('a');
      if (!links.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeDropdownIndex = Math.min(activeDropdownIndex + 1, links.length - 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeDropdownIndex = Math.max(activeDropdownIndex - 1, 0);
      } else if (e.key === 'Enter') {
        // Enter opens the highlighted result, or the top one.
        e.preventDefault();
        rememberSearchJS();
        window.location.href = links[Math.max(activeDropdownIndex, 0)].getAttribute('href');
        return;
      } else if (e.key === 'Escape') {
        closeSearchDropdown();
        return;
      } else {
        return;
      }
      links.forEach(function (l, i) { l.classList.toggle('is-active', i === activeDropdownIndex); });
    });

    document.addEventListener('click', function (e) {
      if (!siteSearchForm.contains(e.target)) closeSearchDropdown();
    });

    // The form's own submit only reaches the products page, so keep
    // people on the results instead.
    siteSearchForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var first = activeDropdown && activeDropdown.querySelector('a');
      if (first) { rememberSearchJS(); window.location.href = first.getAttribute('href'); }
    });

    // Back from a result brings the search back as it was left: the
    // words are kept when a result is opened, and the field reopens
    // with its list when this page is returned to with Back.
    var SEARCH_BACK_KEY = 'as-search-back';
    function rememberSearchJS() {
      var typed = siteSearchInput.value.trim();
      try {
        if (typed) sessionStorage.setItem(SEARCH_BACK_KEY, JSON.stringify({ q: typed, path: window.location.pathname, at: Date.now() }));
      } catch (e) { /* private window: Back just shows the page */ }
    }
    siteSearchForm.addEventListener('click', function (e) {
      var link = e.target && e.target.closest ? e.target.closest('.site-search-dropdown a') : null;
      if (link && !link.classList.contains('site-search-all')) rememberSearchJS();
    });
    window.addEventListener('pageshow', function (e) {
      var nav = window.performance && performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
      var cameBack = e.persisted || (nav && nav.type === 'back_forward');
      var kept = null;
      try {
        kept = JSON.parse(sessionStorage.getItem(SEARCH_BACK_KEY) || 'null');
        // Kept for the page it was typed on, and used once: arriving
        // there any other way starts clean.
        if (!kept || kept.path !== window.location.pathname) return;
        sessionStorage.removeItem(SEARCH_BACK_KEY);
      } catch (err) { kept = null; }
      if (!cameBack || !kept || !kept.q || Date.now() - kept.at > 30 * 60000) return;
      // The results page keeps its own search in its address.
      if (document.getElementById('search-page-results')) return;
      siteSearchInput.value = kept.q;
      // No keyboard sliding up over the list on a phone.
      setSearchOpen(true, false, window.matchMedia && window.matchMedia('(hover: none)').matches);
      siteSearchInput.dispatchEvent(new Event('input'));
    });

    // --- The search results page (/search/?q=...) ---
    var searchPageResults = document.getElementById('search-page-results');
    if (searchPageResults) {
      var searchPageInput = document.getElementById('search-page-input');
      var searchPageSummary = document.getElementById('search-page-summary');
      var searchPageTimer = null;
      var showSearchPage = function () {
        var typed = searchPageInput.value.trim();
        var query = typed.toLowerCase();
        document.title = (typed ? '\u201c' + typed + '\u201d \u00b7 ' : '') + 'Search \u00b7 Apple Sunset';
        if (!query) {
          searchPageSummary.textContent = 'Type above to search products, families, Apple Events, photo albums and pages.';
          searchPageResults.innerHTML = '';
          return;
        }
        fetchSearchProducts().then(function (data) {
          // Typing on while the data loads: answer only the latest words.
          if (searchPageInput.value.trim().toLowerCase() !== query) return;
          var found = findSearchJS(data, query);
          var n = found.matches.length;
          searchPageSummary.textContent = !n ? 'Nothing on the site matches \u201c' + typed + '\u201d. Try fewer letters, or another spelling.'
            : found.closest ? 'Nothing exactly matches \u201c' + typed + '\u201d. The closest ' + (n === 1 ? 'is' : n + ' are') + ':'
            : n + (n === 1 ? ' result' : ' results') + ' for \u201c' + typed + '\u201d';
          var groups = [];
          found.matches.forEach(function (m) {
            var g = groups[groups.length - 1];
            if (!g || g.kind !== m.kind) { g = { kind: m.kind, rows: [] }; groups.push(g); }
            g.rows.push(m);
          });
          searchPageResults.innerHTML = groups.map(function (g) {
            return '<section class="search-page-group"><h2>' + escapeHtmlJS(SEARCH_GROUP_LABELS_JS[g.kind] || '') + ' <span class="search-page-count">' + g.rows.length + '</span></h2>' +
              '<div class="search-page-list">' + g.rows.map(function (m) {
                return '<a class="search-page-row" href="' + escapeHtmlJS(m.href) + '">' + m.iconHtml + '<span class="search-page-label">' + escapeHtmlJS(m.label) + '</span>' +
                  (m.note ? '<span class="site-search-note">' + escapeHtmlJS(m.note) + '</span>' : '') + '</a>';
              }).join('') + '</div></section>';
          }).join('');
          Array.prototype.forEach.call(searchPageResults.querySelectorAll('img.site-search-thumb'), wireSearchThumbJS);
        });
      };
      // The words live in the address, so Back from a result (or a
      // shared link) shows the same list again.
      var searchPageAddress = function () {
        var typed = searchPageInput.value.trim();
        var url = '/search/' + (typed ? '?q=' + encodeURIComponent(typed) : '');
        if (window.history && window.history.replaceState && url !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, '', url);
      };
      searchPageInput.value = new URLSearchParams(window.location.search).get('q') || '';
      showSearchPage();
      searchPageInput.addEventListener('input', function () {
        clearTimeout(searchPageTimer);
        searchPageTimer = setTimeout(function () { searchPageAddress(); showSearchPage(); }, 160);
      });
      document.getElementById('search-page-form').addEventListener('submit', function (e) {
        e.preventDefault();
        clearTimeout(searchPageTimer);
        searchPageAddress();
        showSearchPage();
        searchPageInput.blur();
      });
      window.addEventListener('pageshow', function (e) {
        if (!e.persisted) return;
        searchPageInput.value = new URLSearchParams(window.location.search).get('q') || '';
        showSearchPage();
      });
    }
  }

  function categoryIconJS(category, size) {
    var s = size || 40;
    var customKey = Object.keys(CUSTOM_CATEGORY_ICONS).find(function (k) { return k.toLowerCase() === String(category || '').toLowerCase(); });
    if (customKey) {
      return cdnImgHtmlJS(CUSTOM_CATEGORY_ICONS[customKey], iconPixelsJS(s), ' class="placeholder-icon" alt="" width="' + s + '" height="' + s + '" style="object-fit:contain;"');
    }
    var key = Object.keys(CATEGORY_ICON_SHAPES).find(function (k) { return k.toLowerCase() === String(category || '').toLowerCase(); });
    var shape = (key && CATEGORY_ICON_SHAPES[key]) || CATEGORY_ICON_SHAPES.Other;
    return '<svg class="placeholder-icon" viewBox="0 0 40 40" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + shape + '</svg>';
  }

  // Mirrors productIcon in src/templates.js: a product line's own icon,
  // falling back to its family (category) icon.
  function productIconJS(product, size) {
    if (product && product.icon_url) {
      var s = size || 40;
      return cdnImgHtmlJS(String(product.icon_url).replace(/"/g, '%22'), iconPixelsJS(s), ' class="placeholder-icon placeholder-icon--product" alt="" width="' + s + '" height="' + s + '" style="object-fit:contain;"');
    }
    return categoryIconJS(product && product.category, size);
  }

  function pillJS(category) {
    return '<a class="pill" href="/categories/' + slugifyJS(category) + '/">' + escapeHtmlJS(category) + '</a>';
  }

  function badgeDaysInfoJS(product, statusInfo) {
    if (!statusInfo) return null;
    if (product.days_basis === 'launch') {
      var launch = launchDateJS(product);
      if (launch) {
        return { days: daysBetweenJS(launch, new Date().toISOString().slice(0, 10)), suffix: 'since launch' };
      }
    }
    return { days: statusInfo.daysSince, suffix: 'since refresh' };
  }

  function badgeExplanationJS(statusInfo) {
    if (!statusInfo) return '';
    if (!statusInfo.hasCycle) return 'Only one release recorded so far';
    var cycle = pluralJS(statusInfo.avgCycleDays, 'day', 'days');
    if (statusInfo.status === 'overdue') return 'Overdue: this one is usually updated every ' + cycle;
    if (statusInfo.status === 'aging') return 'Getting on: this one is usually updated every ' + cycle;
    return 'Recently updated: this one is usually updated every ' + cycle;
  }

  function badgeHtmlJS(product, statusInfo) {
    if (product.discontinued) {
      var date = product.discontinued_date ? ' ' + formatDateJS(product.discontinued_date) : '';
      return '<span class="badge badge--discontinued">Discontinued' + date + '</span>';
    }
    if (!statusInfo) return '';
    var info = badgeDaysInfoJS(product, statusInfo);
    if (info.days < 0) {
      var upcoming = (product.refresh_history || []).slice().sort().pop();
      return '<span class="badge badge--upcoming">Coming ' + (upcoming ? formatDateJS(upcoming) : 'soon') + '</span>';
    }
    return '<span class="badge badge--' + statusInfo.status + '" title="' + escapeHtmlJS(badgeExplanationJS(statusInfo)) + '">' + pluralJS(info.days, 'day', 'days') + ' ' + info.suffix + '</span>';
  }

  // Must match productGroup() in src/templates.js.
  function productGroupJS(product, statusInfo) {
    if (product.discontinued) return 'discontinued';
    return statusInfo && badgeDaysInfoJS(product, statusInfo).days < 0 ? 'coming' : 'current';
  }

  function cardHtmlJS(product, statusInfo) {
    var status = statusKeyJS(product);
    var launch = launchDateJS(product);
    var days = statusInfo && status === 'current' ? statusInfo.daysSince : '';
    var launchTs = launch ? new Date(launch).getTime() : '';
    var discTs = product.discontinued && product.discontinued_date ? new Date(product.discontinued_date).getTime() : '';
    var lifespanDays = launch && product.discontinued && product.discontinued_date ? daysBetweenJS(launch, product.discontinued_date) : '';
    var decade = product.discontinued && product.discontinued_date ? Math.floor(new Date(product.discontinued_date).getFullYear() / 10) * 10 + 's' : '';
    // Must match cardHtml() in src/templates.js: the day an on-sale
    // product last came out (for /products/?released=).
    var todayIso = new Date().toISOString().slice(0, 10);
    var lastRelease = product.discontinued ? '' : ((product.refresh_history || []).filter(function (d) { return d <= todayIso && d !== product.discontinued_date; }).sort().pop() || '');
    return (
      '<article class="card' + (status === 'discontinued' ? ' card--discontinued' : '') + '" data-released="' + escapeHtmlJS(lastRelease) + '" data-category="' + escapeHtmlJS(product.category) + '" data-status="' + status + '" data-group="' + productGroupJS(product, statusInfo) + '" data-days="' + days + '" data-wait="' + (days !== '' ? statusInfo.ratio.toFixed(3) : '') + '" data-launch="' + launchTs + '" data-discontinued="' + discTs + '" data-lifespan="' + lifespanDays + '" data-decade="' + decade + '">' +
        productRowInnerJS(product, statusInfo) +
      '</article>'
    );
  }

  // Must match productRowInner() in src/templates.js.
  var ROW_STATUS_LABELS_JS = { fresh: 'Recently updated', aging: 'Getting on', overdue: 'Overdue' };
  function productRowInnerJS(product, statusInfo) {
    var launch = launchDateJS(product);
    var releases = (product.refresh_history || []).slice().sort();
    var todayIso = new Date().toISOString().slice(0, 10);
    var lastDone = releases.filter(function (d) { return d <= todayIso; }).pop();
    var meta = [escapeHtmlJS(product.category || '')];
    var figure = '';
    var status = '';
    var bar = '';
    if (product.discontinued) {
      if (launch && product.discontinued_date) meta.push('Lived ' + lifespanTextJS(launch, product.discontinued_date));
      if (launch) meta.push('Released ' + formatDateJS(launch));
      var year = product.discontinued_date ? String(product.discontinued_date).slice(0, 4) : '';
      figure = year
        ? '<span class="prow-num">' + year + '</span> <span class="prow-unit">discontinued' + (datePrecisionJS(product.discontinued_date) === 'year' ? '' : ' ' + escapeHtmlJS(formatDateJS(product.discontinued_date).replace(/ \d{4}$/, ''))) + '</span>' +
          '<span class="prow-ended">' + escapeHtmlJS(formatDateJS(product.discontinued_date)) + '</span>'
        : '<span class="prow-unit">Discontinued</span>';
      status = '<span class="prow-status prow-status--discontinued">Discontinued</span>';
    } else if (statusInfo) {
      var info = badgeDaysInfoJS(product, statusInfo);
      if (info.days < 0) {
        var due = releases[releases.length - 1];
        meta.push(lastDone ? 'Last released ' + formatDateJS(lastDone) : 'New product');
        figure = '<span class="prow-unit">Coming</span> <span class="prow-num prow-num--date">' + (due ? escapeHtmlJS(formatDateJS(due)) : 'soon') + '</span>';
        status = '<span class="prow-status prow-status--upcoming">Coming soon</span>';
      } else {
        meta.push(statusInfo.hasCycle ? 'Last released ' + formatDateJS(lastDone || launch) : 'Only release ' + formatDateJS(lastDone || launch));
        figure = '<span class="prow-num">' + info.days.toLocaleString('en-GB') + '</span> <span class="prow-unit">' + (info.days === 1 ? 'day' : 'days') + ' ' + info.suffix + '</span>';
        if (statusInfo.hasCycle) {
          status = '<span class="prow-status prow-status--' + statusInfo.status + '">' + (ROW_STATUS_LABELS_JS[statusInfo.status] || '') + '</span>';
          bar = '<span class="prow-bar prow-bar--' + statusInfo.status + '" title="' + escapeHtmlJS(badgeExplanationJS(statusInfo)) + '"><span style="width:' + Math.min(100, Math.round(statusInfo.ratio * 100)) + '%"></span></span>';
        }
      }
    } else {
      meta.push('No release date yet');
    }
    return '<a class="card-link prow" href="/products/' + product.slug + '/">' +
      '<span class="prow-icon">' + productIconJS(product, 32) + '</span>' +
      '<span class="prow-main">' +
        '<span class="card-name">' + escapeHtmlJS(product.name) + '</span>' +
        '<span class="prow-meta">' + meta.filter(Boolean).join(' &middot; ') + '</span>' +
        bar +
      '</span>' +
      status +
      '<span class="prow-figure">' + figure + '</span>' +
    '</a>';
  }

  // Must match leagueRowHtml() and longestLifespan() in src/templates.js.
  function leagueRowHtmlJS(product, statusInfo, rank, endOfLine, longest, familyCycle) {
    var status = statusKeyJS(product);
    var launch = launchDateJS(product);
    var days = statusInfo && status === 'current' ? statusInfo.daysSince : '';
    var launchTs = launch ? new Date(launch).getTime() : '';
    var discTs = product.discontinued && product.discontinued_date ? new Date(product.discontinued_date).getTime() : '';
    var lifespanDays = launch && product.discontinued && product.discontinued_date ? daysBetweenJS(launch, product.discontinued_date) : '';
    var decade = product.discontinued && product.discontinued_date ? Math.floor(new Date(product.discontinued_date).getFullYear() / 10) * 10 + 's' : '';
    var today = new Date().toISOString().slice(0, 10);
    var sub = '';
    if (product.discontinued) {
      sub = launch && product.discontinued_date && lifespanDays > 0
        ? 'On sale for ' + lifespanTextJS(launch, product.discontinued_date)
        : launch ? 'Released ' + formatDateJS(launch) : '';
    } else if (launch) {
      sub = launch > today ? 'Arrives ' + formatDateJS(launch) : 'On sale since ' + formatDateJS(launch);
    }
    var share = lifespanDays > 0 && longest > 0 ? Math.max(4, Math.round((lifespanDays / longest) * 100)) : 0;
    var meter = share ? '<span class="league-meter" aria-hidden="true"><span class="league-meter-fill" style="width:' + share + '%"></span></span>' : '';
    var cycle = status === 'current' && statusInfo && launch && launch <= today ? (statusInfo.hasCycle ? statusInfo.avgCycleDays : familyCycle || 0) : 0;
    if (cycle > 0) {
      var through = statusInfo.daysSince / cycle;
      var tone = through < 0.5 ? 'fresh' : through < 1 ? 'aging' : 'overdue';
      meter = '<span class="league-cycle"><span class="league-meter league-meter--' + tone + '" aria-hidden="true"><span class="league-meter-fill" style="width:' + Math.max(4, Math.min(100, Math.round(through * 100))) + '%"></span></span><span class="league-cycle-note">Updated about every ' + cycle.toLocaleString('en-GB') + ' days</span></span>';
    }
    return (
      '<tr class="league-row' + (status === 'discontinued' ? ' league-row--discontinued' : '') + (endOfLine ? ' league-row--end' : '') + '" data-href="/products/' + product.slug + '/" data-category="' + escapeHtmlJS(product.category) + '" data-status="' + status + '" data-days="' + days + '" data-wait="' + (days !== '' ? statusInfo.ratio.toFixed(3) : '') + '" data-launch="' + launchTs + '" data-discontinued="' + discTs + '" data-lifespan="' + lifespanDays + '" data-decade="' + decade + '">' +
        '<td class="league-rank">' + rank + '</td>' +
        '<td class="league-name"><a href="/products/' + product.slug + '/" class="league-name-link">' + productIconJS(product, 28) + '<div class="league-name-words"><span>' + escapeHtmlJS(product.name) + '</span>' + (sub ? '<small class="league-sub">' + sub + meter + '</small>' : '') + '</div></a></td>' +
        '<td class="league-status">' + badgeHtmlJS(product, statusInfo) + (endOfLine ? ' <span class="badge badge--end">End of the line</span>' : '') + '</td>' +
        '<td class="league-launch">' + (launch ? formatDateJS(launch) : '—') + '</td>' +
        '<td class="league-price' + (product.price ? '' : ' league-price--none') + '">' + (product.price ? escapeHtmlJS(formatPriceJS(product.price)) : '—') + '</td>' +
      '</tr>'
    );
  }
  function longestLifespanJS(products) {
    return (products || []).reduce(function (max, p) {
      var launch = launchDateJS(p);
      var d = launch && p.discontinued && p.discontinued_date ? daysBetweenJS(launch, p.discontinued_date) : 0;
      return d > max ? d : max;
    }, 0);
  }

  // Must match KEY_FACT_ICONS / keyFact() in src/templates.js.
  var KEY_FACT_ICONS_JS = {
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
  function keyFactIconJS(icon) {
    return KEY_FACT_ICONS_JS[icon] ? '<span class="key-fact-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + KEY_FACT_ICONS_JS[icon] + '</svg></span>' : '';
  }
  function keyFactJS(label, value, icon) {
    return value ? '<div class="key-fact"><div class="key-fact-body">' + keyFactIconJS(icon) + '<div class="key-fact-text"><p class="key-fact-label">' + label + '</p><p class="key-fact-value">' + value + '</p></div></div></div>' : '';
  }

  // Must stay in step with FactsKit.videoInfo() in public/facts-kit.js.
  // Must match VIDEO_KINDS, videoPlain() and videoLabelHtml() in
  // public/facts-kit.js: whose video it is, kept on the end of its
  // address ("#as=official") and said under it.
  var VIDEO_KINDS_JS = {
    official: ['Official Apple video', 'From Apple\u2019s own channel'],
    apple: ['Original Apple video', 'Made by Apple, from an archive copy'],
    independent: ['Independent video', 'Not made by Apple']
  };
  function videoPlainJS(url) {
    return String(url || '').replace(/([#&])as=(?:official|apple|independent)(&|$)/, function (all, a, b) { return a === '#' && b ? '#' : ''; }).replace(/#$/, '');
  }
  function videoLabelHtmlJS(url) {
    var m = /#(?:[^#]*&)?as=(official|apple|independent)(?:&|$)/.exec(String(url || ''));
    if (!m) return '';
    var k = VIDEO_KINDS_JS[m[1]];
    return '<p class="video-label video-label--' + m[1] + '"><span class="video-label-pill">' + (m[1] === 'independent' ? '' : '\u2713 ') + k[0] + '</span><span class="video-label-note">' + k[1] + '</span></p>';
  }
  // Must match PRESS_SITES, linkSite(), pressKind() and pressRow() in
  // public/facts-kit.js: a press release link says whether it is Apple's
  // own, an archive copy of Apple's, or someone else's coverage.
  var PRESS_SITES_JS = {
    'techradar.com': 'TechRadar', 'macrumors.com': 'MacRumors', '9to5mac.com': '9to5Mac', 'theverge.com': 'The Verge',
    'appleinsider.com': 'AppleInsider', 'bloomberg.com': 'Bloomberg', 'macworld.com': 'Macworld', 'engadget.com': 'Engadget', 'cnet.com': 'CNET',
    'wired.com': 'Wired', 'arstechnica.com': 'Ars Technica', 'techcrunch.com': 'TechCrunch', 'bbc.co.uk': 'BBC', 'bbc.com': 'BBC',
    'theguardian.com': 'The Guardian', 'nytimes.com': 'The New York Times', 'wikipedia.org': 'Wikipedia', 'everymac.com': 'EveryMac',
    'lowendmac.com': 'Low End Mac', 'archive.org': 'the Internet Archive', 'tech-insider.org': 'Tech Insider', 'apple.com': 'Apple',
    'cultofmac.com': 'Cult of Mac', 'macstories.net': 'MacStories', 'sixcolors.com': 'Six Colors', 'daringfireball.net': 'Daring Fireball',
    'macobserver.com': 'The Mac Observer', 'idownloadblog.com': 'iDownloadBlog', 'tomsguide.com': 'Tom\u2019s Guide', 'zdnet.com': 'ZDNET',
    'theregister.com': 'The Register', 'gizmodo.com': 'Gizmodo', 'pcmag.com': 'PCMag', 'ifixit.com': 'iFixit',
    'theinformation.com': 'The Information', 'reuters.com': 'Reuters', 'cnbc.com': 'CNBC', 'ft.com': 'the Financial Times',
    'wsj.com': 'The Wall Street Journal', 'nikkei.com': 'Nikkei Asia', 'axios.com': 'Axios'
  };
  function pressRowJS(url) {
    var raw = String(url || '').trim();
    var href = videoPlainJS(raw);
    if (!/^https?:\/\//i.test(href)) return null;
    var host = '';
    try { host = new URL(href).hostname.toLowerCase(); } catch (e) { return null; }
    var m = /#(?:[^#]*&)?as=(official|apple|independent)(?:&|$)/.exec(raw);
    var kind = m ? m[1] : /(^|\.)apple\.com$/.test(host) ? 'official' : /(^|\.)(archive\.org|tech-insider\.org)$/.test(host) ? 'apple' : 'independent';
    var bare = host.replace(/^www\./, '');
    var known = Object.keys(PRESS_SITES_JS).filter(function (d) { return bare === d || bare.slice(-d.length - 1) === '.' + d; })[0];
    var site = known ? PRESS_SITES_JS[known] : bare;
    var ownSite = site === 'Apple';
    var link = function (words) { return '<a href="' + escapeHtmlJS(href) + '" target="_blank" rel="noopener">' + escapeHtmlJS(words) + '&nbsp;&#8599;</a>'; };
    if (kind === 'official') return { label: 'Press release', html: link(ownSite ? 'Apple Newsroom' : 'Apple press release') };
    if (kind === 'apple') return { label: 'Press release', html: link('Apple press release') + (ownSite ? '' : ' <span class="source-tag source-tag--apple">Archive copy' + (site ? ' on ' + escapeHtmlJS(site) : '') + '</span>') };
    return { label: 'Press release', html: link(site ? 'Coverage on ' + site : 'Read the coverage') + ' <span class="source-tag source-tag--independent">Not from Apple</span>' };
  }
  function videoInfoJS(url) {
    var u = videoPlainJS(String(url || '').trim());
    if (!/^https?:\/\//i.test(u)) return null;
    var m = u.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
    if (m) {
      var start = u.match(/[?&#](?:t|start)=(\d+)s?(?:[&#]|$)/);
      return { kind: 'embed', host: 'YouTube', vertical: /\/shorts\//i.test(u), src: 'https://www.youtube-nocookie.com/embed/' + m[1] + (start ? '?start=' + start[1] : '') };
    }
    m = u.match(/vimeo\.com\/(?:video\/)?(\d{6,})/i);
    if (m) return { kind: 'embed', host: 'Vimeo', vertical: false, src: 'https://player.vimeo.com/video/' + m[1] };
    if (/\.(mp4|m4v|mov|webm|ogv)(?:[?#]|$)/i.test(u) || /\/storage\/v1\/object\/public\//.test(u)) return { kind: 'file', src: u };
    var host = '';
    try { host = new URL(u).hostname.replace(/^www\./i, ''); } catch (e) { return null; }
    return { kind: 'link', host: host, src: u };
  }

  // Must stay in step with normaliseAppleLink() in src/templates.js.
  function normaliseAppleLinkJS(url) {
    if (!url) return '';
    var parts = String(url).trim().toLowerCase()
      .replace(/^https?:\/\//, '').replace(/^www\./, '')
      .split(/[?#]/)[0].replace(/\/+$/, '').split('/');
    if (parts.length > 1 && /^[a-z]{2}(-[a-z]{2})?$/.test(parts[1]) && parts[1] !== 'kb' && parts[1] !== 'tv') parts.splice(1, 1);
    return parts.join('/');
  }

  // Must match appleLinkHtml() in src/templates.js.
  function appleLinkHtmlJS(product, field, linkText, goneText, productsBySlug) {
    if (product[field + '_unavailable']) return '<span class="detail-gone">' + goneText + '</span>';
    var own = normaliseAppleLinkJS(product[field]);
    var newer = own && product.discontinued && productsBySlug
      ? Object.keys(productsBySlug).map(function (k) { return productsBySlug[k]; }).filter(function (p) {
          return p.slug !== product.slug && !p.discontinued && normaliseAppleLinkJS(p[field]) === own;
        })[0]
      : null;
    if (newer) return 'Apple’s page now shows the <a href="/products/' + newer.slug + '/">' + escapeHtmlJS(newer.name) + '</a>';
    return product[field] ? '<a href="' + product[field] + '" target="_blank" rel="noopener">' + linkText + '&nbsp;&#8599;</a>' : '';
  }

  // Must match detailRow(), DETAIL_ICONS and detailCard() in
  // src/templates.js: the details cards, the same lines on every product.
  function detailRowJS(label, valueHtml, noneText) {
    var long = valueHtml && (/video-label/.test(valueHtml) || (!/<a /.test(valueHtml) && String(valueHtml).replace(/<[^>]*>/g, '').length > 60));
    return '<div class="detail-row' + (valueHtml ? '' : ' is-empty') + (long ? ' detail-row--stack' : '') + '"><dt>' + label + '</dt><dd>' + (valueHtml || '<span class="detail-none">' + noneText + '</span>') + '</dd></div>';
  }
  // Must match detailNote() in src/templates.js.
  function detailNoteJS(text) {
    var m = /^(.*?)\s*\((.+)\)$/.exec(String(text || ''));
    return m ? m[1] + '<span class="detail-sub">' + m[2].charAt(0).toUpperCase() + m[2].slice(1) + '</span>' : String(text || '');
  }
  var DETAIL_ICONS_JS = {
    about: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6v.2"/></svg>',
    line: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 8h14"/><path d="M14 4l4 4-4 4"/><path d="M20 16H6"/><path d="M10 12l-4 4 4 4"/></svg>',
    links: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg>'
  };
  function detailCardJS(icon, title, rows) {
    return '<section class="detail-card"><h2 class="detail-card-title"><span class="detail-card-icon" aria-hidden="true">' + DETAIL_ICONS_JS[icon] + '</span>' + title + '</h2><dl class="detail-list">' + rows.filter(Boolean).join('') + '</dl></section>';
  }

  // Must stay in step with productKey() in src/templates.js.
  function productKeyJS(text) {
    return String(text || '').toLowerCase()
      .replace(/<[^>]*>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\b(\d+)(?:st|nd|rd|th)[\s-]+gen(?:eration)?\b/g, ' $1')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/ 1$/, '');
  }

  // Every product, once fetched, for repairing links in written text.
  var linkProductsJS = [];

  // Must stay in step with fixProductLinks() in src/templates.js.
  function fixProductLinksJS(html, siteHost) {
    if (!linkProductsJS.length) return html;
    var known = {};
    var byKey = {};
    linkProductsJS.forEach(function (p) {
      known[p.slug] = true;
      [productKeyJS(p.name), productKeyJS(p.slug)].forEach(function (k) {
        if (!k) return;
        byKey[k] = byKey[k] || {};
        byKey[k][p.slug] = true;
      });
    });
    function only(k) {
      var slugs = byKey[k] ? Object.keys(byKey[k]) : [];
      return slugs.length === 1 ? slugs[0] : null;
    }
    return html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, function (whole, attrs, inner) {
      var m = attrs.match(/href\s*=\s*(["'])([^"']*)\1/i);
      if (!m) return whole;
      var url;
      try { url = new URL(m[2]); } catch (e) { return whole; }
      if (!siteHost || url.host.replace(/^www\./, '') !== siteHost.replace(/^www\./, '')) return whole;
      var slug = (url.pathname.match(/^\/products\/([^/]+)\/?$/) || [])[1];
      if (!slug || known[slug]) return whole;
      var target = only(productKeyJS(slug)) || only(productKeyJS(inner));
      if (!target) return whole;
      url.pathname = '/products/' + target + '/';
      return '<a' + attrs.replace(m[0], 'href="' + url.href + '"') + '>' + inner + '</a>';
    });
  }

  // "[words](https://address)" in written text becomes a real link.
  // Must stay in step with mdLinks() in public/facts-kit.js.
  function mdLinksJS(html) {
    return String(html == null ? '' : html).replace(/\[([^\[\]<>]{1,200})\]\((https?:\/\/[^\s<>\"'()]+(?:\([^\s<>\"'()]*\)[^\s<>\"'()]*)*)\)/g, function (whole, words, url) {
      return '<a href="' + url + '">' + words + '</a>';
    });
  }

  function sanitizeRichTextJS(html) {
    if (!html) return '';
    var allowed = { p: 1, b: 1, strong: 1, i: 1, em: 1, u: 1, br: 1, a: 1 };
    var siteHost = window.location.host;
    var out = fixProductLinksJS(mdLinksJS(html), siteHost);
    out = out.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '');
    out = out.replace(/<div([^>]*)>/gi, '<p>').replace(/<\/div>/gi, '</p>');
    out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, function (match, tag, attrs) {
      var lower = tag.toLowerCase();
      var isClosing = match.charAt(1) === '/';
      if (!allowed[lower]) return '';
      if (lower === 'a') {
        if (isClosing) return '</a>';
        var hrefMatch = attrs.match(/href\s*=\s*"([^"]*)"/i) || attrs.match(/href\s*=\s*'([^']*)'/i);
        var href = hrefMatch ? hrefMatch[1] : '';
        var isHttp = /^https?:\/\//i.test(href);
        var safeHref = isHttp ? href.replace(/"/g, '&quot;') : '#';
        var isInternal = false;
        if (isHttp) {
          try { isInternal = new URL(href).host === siteHost; } catch (e) { isInternal = false; }
        }
        return isInternal ? '<a href="' + safeHref + '">' : '<a href="' + safeHref + '" target="_blank" rel="noopener">';
      }
      return isClosing ? '</' + lower + '>' : '<' + lower + '>';
    });
    return out;
  }

  function wikiArticleTitleJS(url) {
    var m = String(url || '').match(/wikipedia\.org\/wiki\/([^#?]+)/i);
    if (!m) return null;
    var title;
    try { title = decodeURIComponent(m[1]); } catch (err) { title = m[1]; }
    return title.replace(/_/g, ' ').replace(/^I(Phone|Pad|Pod|Mac|Book|OS|Cloud|Tunes|Watch|Sight)/, 'i$1').trim() || null;
  }

  function externalLinkLabelJS(product) {
    var isWiki = /wikipedia\.org/i.test(product.external_link || '');
    if (!isWiki) return product.name;
    return (wikiArticleTitleJS(product.external_link) || product.name) + ' on Wikipedia';
  }

  // Must match roughCadence() in src/templates.js.
  function roughCadenceJS(d) {
    if (d < 330) { var m = Math.max(1, Math.round(d / 30.4)); return m === 1 ? 'about once a month' : 'roughly every ' + m + ' months'; }
    var years = Math.round((d / 365.25) * 2) / 2;
    if (years === 1) return 'about once a year';
    var whole = Math.floor(years);
    return 'roughly every ' + (years % 1 ? whole + '\u00bd' : whole) + ' years';
  }

  // Must stay in step with heroCycle() in src/templates.js.
  function heroCycleJS(product, status, sortedDates, allProducts) {
    if (status && status.hasCycle) return { days: status.avgCycleDays, family: null };
    var family = (allProducts || []).filter(function (p) { return (p.category || '') === (product.category || ''); });
    var avg = familyAvgCycleJS(family);
    if (!avg) return null;
    if (sortedDates.length <= 1) {
      var today = new Date().toISOString().slice(0, 10);
      var lastDate = '';
      family.forEach(function (p) { (p.refresh_history || []).forEach(function (d) { if (d <= today && d > lastDate) lastDate = d; }); });
      var latestNames = family.filter(function (p) { return (p.refresh_history || []).indexOf(lastDate) !== -1; })
        .map(function (p) { return p.name; }).sort(function (a, b) { return a.localeCompare(b); });
      return { days: avg, family: product.category || null, single: true, lastDate: lastDate,
        sinceLast: Math.round((new Date(today) - new Date(lastDate)) / 86400000), latestNames: latestNames };
    }
    return { days: avg, family: product.category || null };
  }

  // Must match lineYears(), END_LINE_EMBLEM and endOfLineHalfHtml() in
  // src/templates.js: the dark half of the Discontinued box for the last
  // product of its line.
  function lineYearsJS(product, allProducts) {
    var family = (product.category || '').trim().toLowerCase();
    var starts = [];
    (allProducts || []).forEach(function (p) {
      if ((p.category || '').trim().toLowerCase() !== family) return;
      [p.original_launch_date].concat(p.refresh_history || []).forEach(function (d) {
        var y = d ? String(d).slice(0, 4) : '';
        if (/^\d{4}$/.test(y)) starts.push(y);
      });
    });
    starts.sort();
    var end = String(product.discontinued_date || '').slice(0, 4);
    if (!starts.length || !/^\d{4}$/.test(end) || starts[0] > end) return null;
    return { from: starts[0], to: end };
  }
  var END_LINE_EMBLEM_JS = '<svg viewBox="0 0 64 64" width="64" height="64" focusable="false"><defs><linearGradient id="eol-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7c653"/><stop offset="0.5" stop-color="#ee8130"/><stop offset="1" stop-color="#de4f3a"/></linearGradient></defs><circle cx="32" cy="27" r="24" fill="url(#eol-sun)"/><g fill="#1d1b19"><rect x="4" y="25" width="56" height="1.8"/><rect x="4" y="31" width="56" height="2.8"/><rect x="4" y="37.5" width="56" height="3.8"/><rect x="4" y="44.5" width="56" height="8"/></g><g fill="none" stroke-linecap="round" stroke-width="2.4"><path d="M6 50h52" stroke="#ee8130"/><path d="M17 56h30" stroke="#de4f3a" opacity="0.75"/><path d="M26 61.5h12" stroke="#de4f3a" opacity="0.45"/></g></svg>';
  function endOfLineHalfHtmlJS(product, allProducts) {
    var family = escapeHtmlJS(product.category || '');
    var years = lineYearsJS(product, allProducts);
    var ran = !years ? '' : years.from === years.to
      ? 'The ' + family + ' line began and ended in ' + years.to + '.'
      : 'The ' + family + ' line ran from ' + years.from + ' to&nbsp;' + years.to + '.';
    return '<span class="end-line-half"><span class="end-line-emblem" aria-hidden="true">' + END_LINE_EMBLEM_JS + '</span><span class="end-line-words"><span class="end-line-label">End of the line</span><span class="end-line-title">The last ' + (family || 'of its line') + '</span>' + (ran ? '<span class="end-line-sub">' + ran + '</span>' : '') + '</span></span>';
  }

  function heroStatHtmlJS(product, statusInfo, cycleDays, endOfLine, allProducts) {
    if (product.discontinued) {
      // Must match heroStatHtml() in src/templates.js: only the last of
      // a line gets a bar.
      if (!endOfLine) return '';
      var end = product.discontinued_date || null;
      var releases = (product.refresh_history || []).filter(function (d) { return !end || d <= periodEndJS(end); }).sort();
      var first = releases[0] || null;
      var isDay = function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || ''); };
      var span = first && end && isDay(first) && isDay(end) ? lifespanTextJS(first, end) : null;
      var lived = span ? daysBetweenJS(first, end) : null;
      var caption = span
        ? 'On sale for ' + lived.toLocaleString('en-GB') + (lived === 1 ? ' day' : ' days') + ' (' + span + ')' + (releases.length > 1 ? ' across ' + releases.length + ' releases' : '') + ', from ' + formatDateJS(first) + '.'
        : first ? 'First released ' + formatDateJS(first) + '.' : '';
      var words = '<span class="days-hero-label">Discontinued</span>' +
        (end ? ' <span class="days-hero-soon">' + formatDateJS(end) + '</span>' : '') +
        (caption ? '<span class="days-hero-caption">' + caption + '</span>' : '');
      return endOfLine
        ? '<p class="days-hero days-hero--discontinued days-hero--end"><span class="days-hero-main">' + words + '</span>' + endOfLineHalfHtmlJS(product, allProducts) + '</p>'
        : '<p class="days-hero days-hero--discontinued">' + words + '</p>';
    }
    if (!statusInfo) return '';
    var info = badgeDaysInfoJS(product, statusInfo);
    if (info.days < 0) {
      // Must match heroStatHtml() in src/templates.js; productCountdown()
      // below fills in and ticks the clock.
      var due = (product.refresh_history || []).slice().sort().pop();
      var at = product.release_time ? escapeHtmlJS(product.release_time) : '';
      return '<p class="days-hero days-hero--upcoming"' + (due ? ' data-product-countdown="' + due + '"' + (at ? ' data-product-countdown-time="' + at + '"' : '') : '') + '><span class="days-hero-label">Coming soon</span> <span class="days-hero-soon">' + (due ? formatDateJS(due) + (at ? ' \u00b7 ' + timeWithUkJS(due, product.release_time) : '') : 'soon') + '</span>' +
        (due ? '<span class="product-countdown-clock days-hero-clock" data-product-countdown-clock></span>' : '') + '</p>';
    }
    var bar = '';
    var first = (product.refresh_history || []).slice().sort()[0];
    var when = first ? formatDateJS(first) : null;
    if (cycleDays && cycleDays.single && cycleDays.days > 0) {
      // Must match heroStatHtml() in src/templates.js.
      var fam = escapeHtmlJS(cycleDays.family || 'this family');
      var latestIsThis = first && first === cycleDays.lastDate;
      var names = cycleDays.latestNames || [];
      var who = names.length > 2 ? 'the ' + names[0] + ' and others' : names.length ? 'the ' + names.join(' and the ') : '';
      var ago = cycleDays.sinceLast === 0 ? 'today' : pluralJS(cycleDays.sinceLast, 'day', 'days') + ' ago';
      var text1 = (when ? 'Released ' + when : 'Released') + (latestIsThis ? ', the latest ' + fam + ' release' : ', its only release recorded here') + '. ' +
        'Across the family, Apple updates ' + fam + ' about every ' + pluralJS(cycleDays.days, 'day', 'days') + ' (' + roughCadenceJS(cycleDays.days) + ').' +
        (latestIsThis ? '' : ' The latest' + (who ? ', ' + escapeHtmlJS(who) + ',' : '') + ' came out ' + ago + '.');
      bar = '<span class="days-hero-caption">' + text1 + '</span>';
    } else if (cycleDays && cycleDays.days > 0) {
      var gap = cycleDays.days;
      var pct = Math.max(2, Math.min(100, Math.round((info.days / gap) * 100)));
      var over = info.days > gap;
      var whose = cycleDays.family ? 'the ' + escapeHtmlJS(cycleDays.family) + " line's usual" : 'its usual';
      var caption = over
        ? pluralJS(info.days - gap, 'day', 'days') + ' past ' + whose + ' ' + pluralJS(gap, 'day', 'days') + ' between updates'
        : 'about ' + pluralJS(gap - info.days, 'day', 'days') + ' until ' + whose + ' ' + pluralJS(gap, 'day', 'days') + ' between updates';
      var usual = over ? ' style="--usual:' + Math.max(4, Math.min(96, Math.round((gap / info.days) * 100))) + '%"' : '';
      bar = '<span class="days-hero-track' + (over ? ' is-over' : '') + '" role="img" aria-label="' + escapeHtmlJS(caption) + '"' + usual + '>' +
        '<span class="days-hero-fill' + (over ? ' is-over' : '') + '" style="width:' + pct + '%"></span></span>' +
        '<span class="days-hero-caption">' + caption + '</span>';
    }
    if (!bar) {
      // Must stay in step with heroStatHtml() in src/templates.js.
      var text = info.days < 365
        ? 'Released ' + (when || 'recently') + '. This is the only release recorded here, so there is nothing yet to measure a refresh cycle against.'
        : (when ? 'Released ' + when + ', and no' : 'No') + ' update has been recorded since, so there is nothing yet to measure a refresh cycle against.';
      bar = '<span class="days-hero-caption days-hero-caption--none">' + text + '</span>';
    }
    var suffix = info.suffix === 'since refresh' && (product.line_history || product.refresh_history || []).length <= 1 ? 'since release' : info.suffix;
    var statusLabel = ROW_STATUS_LABELS_JS[statusInfo.status];
    return '<p class="days-hero days-hero--' + statusInfo.status + '">' + (statusLabel ? '<span class="days-hero-status">' + statusLabel + '</span>' : '') + '<span class="days-hero-count"><span class="days-hero-number">' + info.days + '</span> <span class="days-hero-unit">' + (info.days === 1 ? 'day' : 'days') + ' ' + suffix + '</span></span>' + bar + '</p>';
  }

  // Must stay in step with relatedProductsHtml() in src/templates.js.
  // Without this the live refresh wiped the family section off the page.
  function relatedProductsHtmlJS(product, productsBySlug, jumpToHistory) {
    if (!productsBySlug) return '';
    var siblings = Object.keys(productsBySlug)
      .map(function (k) { return productsBySlug[k]; })
      .filter(function (p) { return p.slug !== product.slug && (p.category || '') === (product.category || ''); })
      // Newest first. Must match relatedProductsHtml() in src/templates.js.
      .sort(function (a, b) {
        var da = launchDateJS(a);
        var db = launchDateJS(b);
        if (da !== db) return !da ? 1 : !db ? -1 : da < db ? 1 : -1;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 6);
    if (!siblings.length) return '';
    var rows = siblings.map(function (p) { return cardHtmlJS(p, p.discontinued ? null : computeStatusJS(p)); }).join('');
    var cat = product.category || 'this category';
    return '<section class="related-section"><div class="related-head"><h2 class="tone-h">More in ' + toneNameJS(escapeHtmlJS(cat) + '.') + '</h2>' +
      (jumpToHistory ? '<a class="jump-pill" href="#release-history">Release history <span aria-hidden="true">&darr;</span></a>' : '') + '</div>' +
      '<div class="card-grid product-list related-list">' + rows + '</div>' +
      '<p class="see-all"><a class="intro-cta" href="/categories/' + slugifyJS(product.category || 'other') + '/">All ' +
      escapeHtmlJS(product.category || 'products') + ' &rarr;</a></p></section>';
  }

  // The facts SeoKit.product() words a product page from. Keep in step
  // with productSeoFacts() in src/templates.js.
  function productSeoFactsJS(product, status, productsBySlug, known) {
    var today = new Date().toISOString().slice(0, 10);
    var linked = function (slug) { return (slug && slug !== '__new__' && productsBySlug && productsBySlug[slug]) || null; };
    var successor = linked(product.replaced_by);
    var predecessor = linked(product.previous_model);
    var successorDates = successor ? (successor.refresh_history || []).slice().sort() : [];
    var successorFirst = successorDates.length === 1 ? successorDates[0] : null;
    var successorOut = successorDates.some(function (d) { return d <= today; });
    var link = function (url, gone) { return !gone && /^https?:\/\//.test(String(url || '')) ? String(url) : ''; };
    var sorted = (product.refresh_history || []).slice().sort();
    return {
      product: product,
      year: String(new Date().getFullYear()),
      today: today,
      status: product.discontinued ? null : status,
      launch: known.launch,
      latest: known.latest,
      comingOn: !product.discontinued && status && status.daysSince < 0 ? sorted[sorted.length - 1] || null : null,
      announced: known.announced || null,
      successor: successor ? { name: successor.name, slug: successor.slug, out: successorOut, released: successorFirst && successorFirst <= today ? successorFirst : null, due: !successorOut && successorFirst && successorFirst > today ? successorFirst : null } : null,
      predecessor: predecessor ? { name: predecessor.name, slug: predecessor.slug } : null,
      endOfLine: !!known.endOfLine,
      categoryHref: product.category ? '/categories/' + slugifyJS(product.category) + '/' : '',
      lineCount: (product.line_history || sorted).length,
      hasTimeline: !!known.hasTimeline,
      specsUrl: link(product.specs_url, product.specs_url_unavailable),
      appleUrl: link(product.apple_url, product.apple_url_unavailable),
      pressUrl: link(product.press_release_url)
    };
  }
  // What the page says to a search engine (seo-kit.js, loaded before
  // this file on product pages): null on a page cached from before it.
  var lastProductSeoJS = null;

  function productBodyHtmlJS(product, status, productsBySlug, galleryPhotos) {
    if (productsBySlug) linkProductsJS = Object.keys(productsBySlug).map(function (k) { return productsBySlug[k]; });
    var sortedDates = sortedHistoryJS(product);
    var launch = product.original_launch_date || sortedDates[0] || null;
    var latest = sortedDates[sortedDates.length - 1] || null;

    var productNameLower = product.name.trim().toLowerCase();
    var relatedPhotos = (galleryPhotos || []).filter(function (photo) {
      return (photo.tags || []).some(function (tag) { return tag.trim().toLowerCase() === productNameLower; });
    });

    // Must match productPage() in src/templates.js.
    var video = videoInfoJS(product.video_url);
    // Whose video it is, under it (as the build's FactsKit.videoLabelHtml).
    var videoLabel = videoLabelHtmlJS(product.video_url);
    var pressRow = pressRowJS(product.press_release_url);
    var videoBlock = !video || video.kind === 'link'
      ? ''
      : video.kind === 'file'
      ? '<video class="product-video" src="' + escapeHtmlJS(video.src) + '" controls></video>'
      : '<div class="product-video product-video--embed' + (video.vertical ? ' product-video--vertical' : '') + '"><iframe src="' + escapeHtmlJS(video.src) + '" title="' + escapeHtmlJS(product.name) + ' video on ' + video.host + '" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>';

    var successor = product.replaced_by && productsBySlug ? productsBySlug[product.replaced_by] : null;
    var replacedByHtml = successor
      ? '<a href="/products/' + successor.slug + '/">' + escapeHtmlJS(successor.name) + '</a>'
      : product.replaced_by ? readableSlugFallbackJS(product.replaced_by) : '';

    var predecessor = product.previous_model && productsBySlug ? productsBySlug[product.previous_model] : null;
    var previousModelHtml = predecessor
      ? '<a href="/products/' + predecessor.slug + '/">' + escapeHtmlJS(predecessor.name) + '</a>'
      : product.previous_model && product.previous_model !== '__new__' ? readableSlugFallbackJS(product.previous_model) : '';

    var daysInfo = status ? badgeDaysInfoJS(product, status) : null;

    // Mirrors the key facts grid plus secondary list in src/templates.js.
    var cycleProducts = productsBySlug ? Object.keys(productsBySlug).map(function (k) { return productsBySlug[k]; }) : [product];
    var cycle = heroCycleJS(product, status, sortedDates, cycleProducts);
    // Must match src/templates.js: in the order things happened.
    var todayKF = new Date().toISOString().slice(0, 10);
    var newestInfo = latest ? (generationDetailsJS(product)[latest] || {}) : {};
    var keyFacts = [
      newestInfo.announced ? keyFactJS('Announced', formatDateJS(newestInfo.announced), 'announced') : '',
      newestInfo.preorder ? keyFactJS(newestInfo.preorder > todayKF ? 'Pre-orders open' : 'Pre-orders opened', formatDateJS(newestInfo.preorder), 'preorder') : '',
      (function () {
        var releases = releaseDatesJS(product);
        var newest = releases[releases.length - 1] || latest;
        var ahead = newest && newest > todayKF;
        var label = ahead ? (releases.length > 1 ? 'Next release' : 'Release date') : (releases.length > 1 ? 'Latest release' : 'Released');
        return keyFactJS(label, newest ? formatDateJS(newest) : (launch ? formatDateJS(launch) : null), 'release');
      })(),
      keyFactJS('Discontinued', product.discontinued && product.discontinued_date ? formatDateJS(product.discontinued_date) : null, 'discontinued'),
      keyFactJS('Lifespan', launch && product.discontinued && product.discontinued_date
        ? (/^\d{4}-\d{2}-\d{2}$/.test(launch) && /^\d{4}-\d{2}-\d{2}$/.test(product.discontinued_date)
          ? daysBetweenJS(launch, product.discontinued_date).toLocaleString('en-GB') + ' days<span class="key-fact-note">' + lifespanTextJS(launch, product.discontinued_date) + '</span>'
          : lifespanTextJS(launch, product.discontinued_date).replace(/^[a-z]/, function (c) { return c.toUpperCase(); }))
        : null, 'lifespan'),
      keyFactJS('Launch price from', product.price ? escapeHtmlJS(formatPriceJS(product.price)) : null, 'price'),
      keyFactJS('First release', product.original_launch_date && product.original_launch_date !== latest ? formatDateJS(product.original_launch_date) : null, 'first'),
      keyFactJS('Typical cycle', status && !product.discontinued && status.hasCycle ? 'About every ' + pluralJS(status.avgCycleDays, 'day', 'days') + (sortedDates.length <= 1 ? '<span class="key-fact-note">counting the models it replaced</span>' : '')
        : !product.discontinued && cycle && cycle.single ? 'About every ' + pluralJS(cycle.days, 'day', 'days') + '<span class="key-fact-note">across ' + escapeHtmlJS(cycle.family || 'the family') + '</span>' : null, 'cycle'),
      (function () {
        if (!status || !status.hasCycle || product.discontinued) return '';
        var due = new Date(new Date(status.lastRefresh).getTime() + status.avgCycleDays * 86400000);
        return keyFactJS(due.getTime() < Date.now() ? 'Was expected' : 'Next expected', due.toLocaleDateString('en-GB', { year: 'numeric', month: 'short' }), 'expected');
      })(),
      keyFactJS('Releases recorded', sortedDates.length > 1 ? String(sortedDates.length) : null, 'count')
    ].filter(Boolean);
    // Must match productPage() in src/templates.js.
    var familyAll = productsBySlug ? Object.keys(productsBySlug).map(function (k) { return productsBySlug[k]; }) : [product];
    var endOfLine = isEndOfLineJS(product, familyAll);
    keyFacts = keyFacts.slice(0, 6).join('');

    // Must match the details cards in productPage() in src/templates.js.
    var videoRow = !video ? ''
      : video.kind === 'link' ? '<a href="' + escapeHtmlJS(video.src) + '" target="_blank" rel="noopener">Watch on ' + escapeHtmlJS(video.host) + '&nbsp;&#8599;</a>' + videoLabel
      : video.kind === 'embed' ? '<a href="' + escapeHtmlJS(videoPlainJS(String(product.video_url).trim())) + '" target="_blank" rel="noopener">View on ' + escapeHtmlJS(video.host) + '&nbsp;&#8599;</a>'
      : 'Playing at the top of this page';
    var specs = [
      detailCardJS('about', 'About', [
        detailRowJS('Family', pillJS(product.category), 'Not recorded'),
        detailRowJS('Status', '<span class="detail-status detail-status--' + (product.discontinued ? 'gone' : 'current') + '">' + (product.discontinued ? 'Discontinued' : 'Current') + '</span>'),
        detailRowJS('Release type', sortedDates.length ? releaseTypeJS(product) : '', 'Not recorded'),
        detailRowJS('Apple support', detailNoteJS(product.discontinued ? appleSupportStatusJS(product) : 'Supported (current product)'), 'Not recorded'),
        detailRowJS('Apple’s page', appleLinkHtmlJS(product, 'apple_url', 'apple.com', 'No longer on Apple’s website', productsBySlug), 'No link recorded'),
        detailRowJS('Specifications', appleLinkHtmlJS(product, 'specs_url', 'Apple’s spec sheet', 'No longer on Apple’s website', productsBySlug), 'No link recorded'),
        daysInfo && daysInfo.days >= 0 ? detailRowJS('Days counted from', detailNoteJS(pluralJS(daysInfo.days, 'day', 'days') + ' (' + (product.days_basis === 'launch' ? 'first release' : 'latest release') + ')')) : '',
        product.discontinued ? '' : detailRowJS('Waiting for a refresh', '<span class="wait-count-value">' + (product.waiting_count || 0) + '</span> <span class="wait-count-word">' + ((product.waiting_count || 0) === 1 ? 'person' : 'people') + '</span>')
      ]),
      detailCardJS('line', 'Before and after', [
        detailRowJS('Previous model', previousModelHtml, sortedDates.length && releaseTypeJS(product) === 'First of the line' ? 'None: first of the line' : 'Not recorded'),
        detailRowJS('Replaced by', replacedByHtml, endOfLine ? 'Nothing: end of the line' : product.discontinued ? 'Not recorded' : 'Still current')
      ]),
      detailCardJS('links', 'Links', [
        detailRowJS('Press release', pressRow ? pressRow.html : '', 'None'),
        detailRowJS('Video', videoRow, 'No video yet'),
        detailRowJS('More information', product.external_link ? '<a href="' + product.external_link + '" target="_blank" rel="noopener">' + escapeHtmlJS(externalLinkLabelJS(product)) + '&nbsp;&#8599;</a>' : '', 'Nothing added yet')
      ])
    ].join('');

    var allProducts = productsBySlug ? Object.keys(productsBySlug).map(function (k) { return productsBySlug[k]; }) : [product];
    var timelinePoints = categoryTimelinePointsJS(product, allProducts);
    var releaseHistorySection = timelinePoints.length ? '<h2 class="tone-h">' + releaseHistoryHeadingJS(product.timeline_name || product.category) + '</h2>' + verticalTimelineHtmlJS(product, allProducts) : '';
    // Must match productPage() in src/templates.js.
    var seo = window.SeoKit ? window.SeoKit.product(productSeoFactsJS(product, status, productsBySlug, {
      launch: launch, latest: latest, endOfLine: endOfLine, announced: newestInfo.announced, hasTimeline: timelinePoints.length > 0
    })) : null;
    lastProductSeoJS = seo;

    return (
      '<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>' +
        '<li><a href="/">Home</a></li><li class="crumb-sep" aria-hidden="true">&rsaquo;</li>' +
        '<li><a href="/categories/' + slugifyJS(product.category || 'other') + '/">' + escapeHtmlJS(product.category || 'Products') + '</a></li>' +
        '<li class="crumb-sep" aria-hidden="true">&rsaquo;</li><li aria-current="page">' + escapeHtmlJS(product.name) + '</li>' +
      '</ol></nav>' +
      // The box for this product's advertising banner (productPromoHtml()
      // in src/templates.js), above the heading: empty here, and filled
      // again after the redraw with what the built page carried.
      '<div class="product-promo" data-product-promo></div>' +
      '<div class="product-top' + (videoBlock ? ' product-top--video' : ' product-top--no-media') + '">' +
        (videoBlock ? '<div class="product-media">' + videoBlock + videoLabel + '</div>' : '') +
        '<div class="product-info">' +
          '<div class="product-header">' +
            '<div>' +
              '<div class="product-title-row" data-category="' + escapeHtmlJS(product.category || '') + '">' +
                '<span class="product-title-icon">' + productIconJS(product, 40) + '</span>' +
                (seo ? seo.h1Html : '<h1 class="tone-plain">' + escapeHtmlJS(product.name) + '</h1>') +
              '</div>' +
            '</div>' +
            '<div class="admin-tools">' +
              '<a class="admin-edit-link" data-admin-href="/admin/?edit=' + product.slug + '" data-admin-label="Edit this product" style="display:none;"></a>' +
              '<button type="button" class="admin-edit-link tweet-btn" data-slug="' + product.slug + '" style="display:none;" data-admin-label="Draft a post for X"></button>' +
            '</div>' +
          '</div>' +
          // The answer and the count share one panel (SeoKit.verdictPanel(),
          // as productPage() in src/templates.js).
          '<div class="product-facts">' + (window.SeoKit && window.SeoKit.verdictPanel
            ? window.SeoKit.verdictPanel(seo ? seo.answerHtml : '', heroStatHtmlJS(product, status, cycle, endOfLine, familyAll))
            : '<div class="verdict verdict--plain">' + heroStatHtmlJS(product, status, cycle, endOfLine, familyAll) + '</div>') +
            '<div class="key-facts-row" data-facts="' + (keyFacts.match(/key-fact-label/g) || []).length + '">' + keyFacts + '</div>' +
          '</div>' +
          (product.did_you_know ? '<aside class="did-you-know"><p class="did-you-know-label">Did you know?</p><div class="did-you-know-text">' + sanitizeRichTextJS(product.did_you_know) + '</div>' + (product.did_you_know_date ? '<p class="did-you-know-date">As of ' + formatDateJS(String(product.did_you_know_date).slice(0, 7)) + '</p>' : '') + '</aside>' : '') +
        '</div>' +
      '</div>' +
      // Under the top block, at the page's full width (as productPage() in
      // src/templates.js).
      (product.rumor_note ? '<div class="callout"><div class="callout-head"><h2 class="callout-label tone-h">' + twoToneJS('Notes') + '</h2>' + (releaseHistorySection ? '<a class="jump-pill" href="#release-history">Release history <span aria-hidden="true">&darr;</span></a>' : '') + '</div><div class="callout-body' + (String(product.rumor_note || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().length > 700 ? ' callout-body--cols' : '') + '">' + sanitizeRichTextJS(product.rumor_note) + '</div></div>' : '') +
      (seo ? seo.qaHtml : '') +
      '<div class="detail-cards">' + specs + '</div>' +
      (product.discontinued ? '' : '<button class="wait-btn wait-btn--large" data-product-id="' + product.id + '" data-slug="' + product.slug + '" data-count="' + (product.waiting_count || 0) + '">Are you looking forward to a new ' + escapeHtmlJS(product.category) + '?</button>') +
      // Must stay in step with productPage() in src/templates.js: more in
      // the family first, then its release history.
      relatedProductsHtmlJS(product, productsBySlug, !!releaseHistorySection && !product.rumor_note) +
      (releaseHistorySection ? '<div id="release-history" class="category-timeline-section">' + releaseHistorySection + '</div>' : '') +
      // One generation means the table only repeats the tiles and the timeline.
      (productGenerationsJS(product).length < 2 ? '' : generationsSectionHtmlJS(product)) +
      (relatedPhotos.length ? '<h2 class="tone-h">' + twoToneJS('From the gallery') + '</h2><div class="gallery-strip">' + relatedPhotos.map(galleryStripItemHtmlJS).join('') + '</div>' : '') +
      '<p class="report-line"><a class="report-link" href="/contact/?topic=Correction&page=' +
        encodeURIComponent(product.name) + '&url=' + encodeURIComponent('/products/' + product.slug + '/') +
        '">Something not right on this page? Tell us</a></p>'
    );
  }

  // Must stay in step with categoryStatsSentence() in src/templates.js.
  function familyAvgCycleJS(familyProducts) {
    var seen = {}, dates = [];
    familyProducts.forEach(function (p) {
      (p.refresh_history || []).forEach(function (d) { if (!seen[d]) { seen[d] = 1; dates.push(d); } });
    });
    dates.sort();
    var today = new Date().toISOString().slice(0, 10);
    var past = dates.filter(function (d) { return d <= today; });
    if (past.length < 2) return null;
    return Math.round((new Date(past[past.length - 1]) - new Date(past[0])) / 86400000 / (past.length - 1));
  }

  // Must match appleName() in src/templates.js.
  var APPLE_WORDS_JS = [
    [/\bairpods\b/gi, 'AirPods'], [/\bairtag(s?)\b/gi, 'AirTag$1'], [/\bimac\b/gi, 'iMac'], [/\bmacbook\b/gi, 'MacBook'],
    [/\bhomepod\b/gi, 'HomePod'], [/\biphone\b/gi, 'iPhone'], [/\bipad\b/gi, 'iPad'], [/\bipod\b/gi, 'iPod'],
    [/\bmac\b/gi, 'Mac'], [/\bapple watch\b/gi, 'Apple Watch'], [/\bapple\b/gi, 'Apple'], [/\bpro\b/gi, 'Pro'], [/\bmax\b/gi, 'Max'], [/\bultra\b/gi, 'Ultra'],
    [/\bair\b/gi, 'Air'], [/\bse\b/gi, 'SE'], [/\btv\b/gi, 'TV'], [/\bhi-?fi\b/gi, function (m) { return m.indexOf('-') !== -1 ? 'Hi-Fi' : 'HiFi'; }],
    [/\b(Mac|iPad|HomePod|iPhone(?: \d+)?) mini\b/gi, function (m, what) { return what + ' mini'; }],
  ];
  function appleNameJS(name) {
    if (name == null) return name;
    return APPLE_WORDS_JS.reduce(function (s, rule) { return s.replace(rule[0], rule[1]); }, String(name));
  }
  // Must match withModelsDiscontinued() in build.js: models discontinued
  // one by one, and no date for the whole product, means discontinued on
  // the last of them.
  function modelsDiscontinuedJS(copy) {
    if (copy.discontinued_date) return;
    var details = copy.generation_details && typeof copy.generation_details === 'object' && !Array.isArray(copy.generation_details) ? copy.generation_details : {};
    var last = null;
    Object.keys(details).forEach(function (d) {
      ((details[d] && details[d].updates) || []).forEach(function (u) {
        if (u && u.kind === 'dropped' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(u.date || '') && (!last || u.date > last)) last = u.date;
      });
    });
    if (last && last <= new Date().toISOString().slice(0, 10)) {
      copy.discontinued = true;
      copy.discontinued_date = last;
    }
  }
  function appleNamesJS(rows) {
    return Array.isArray(rows) ? rows.map(function (p) {
      var copy = {};
      for (var k in p) copy[k] = p[k];
      copy.name = appleNameJS(p.name);
      copy.category = appleNameJS(p.category);
      // "N/A" (never had a launch price) is no price, as in build.js.
      if (/^n\s*\/?\s*a\.?$/i.test(String(p.price || '').trim())) copy.price = null;
      modelsDiscontinuedJS(copy);
      return copy;
    }) : rows;
  }

  function fetchAllProductsJS() {
    return fetch(window.SUPABASE_URL + '/rest/v1/products?select=*', {
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
    }).then(function (res) { return res.json(); }).then(appleNamesJS).then(withLineHistoryJS).then(function (products) {
      if (Array.isArray(products) && products.length) linkProductsJS = products;
      return products;
    });
  }

  // --- Key fact tiles (Announced, Pre-orders opened, Release date, Launch
  // price...): in each row of tiles, every label takes the height of the
  // tallest one, so the values (the dates, the price) all start on the
  // same line whether a label fits on one line or wraps to two. Run when
  // the page loads, when it's re-rendered, when the web font arrives and
  // when the window changes size.
  function alignKeyFacts() {
    Array.prototype.forEach.call(document.querySelectorAll('.key-facts-row'), function (row) {
      var labels = Array.prototype.slice.call(row.querySelectorAll('.key-fact-label'));
      labels.forEach(function (label) { label.style.minHeight = ''; });
      // Tiles side by side share a top edge: one group per line of tiles.
      var lines = {};
      labels.forEach(function (label) {
        var tile = label.closest('.key-fact');
        if (!tile) return;
        var top = Math.round(tile.getBoundingClientRect().top);
        (lines[top] = lines[top] || []).push(label);
      });
      Object.keys(lines).forEach(function (top) {
        var group = lines[top];
        if (group.length < 2) return;
        var heights = group.map(function (label) { return label.getBoundingClientRect().height; });
        var tallest = Math.max.apply(null, heights);
        if (tallest - Math.min.apply(null, heights) < 1) return;
        group.forEach(function (label) { label.style.minHeight = Math.ceil(tallest) + 'px'; });
      });
    });
  }
  (function () {
    alignKeyFacts();
    var timer = null;
    window.addEventListener('resize', function () {
      clearTimeout(timer);
      timer = setTimeout(alignKeyFacts, 120);
    });
    window.addEventListener('load', alignKeyFacts);
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(alignKeyFacts);
  })();

  // --- Waiting button: works whether rendered at build time or injected live.

  function votedKey(slug) { return 'waited_' + slug; }
  function votedCountKey(slug) { return 'waited_count_' + slug; }

  function wireWaitButtons(buttons) {
    buttons.forEach(function (btn) {
      var slug = btn.getAttribute('data-slug');
      var baseCount = parseInt(btn.getAttribute('data-count'), 10) || 0;
      var container = btn.closest('.product-info');
      var countEl = container ? container.querySelector('.wait-count-value') : null;

      function showVoted(count) {
        if (countEl) {
          countEl.textContent = count;
          // The word goes with the number: "1 person", "2 people". (It
          // used to stay as the page was built, so 1 becoming 2 read
          // "2 person".)
          var word = count === 1 ? 'person' : 'people';
          var wordEl = container.querySelector('.wait-count-word');
          if (wordEl) wordEl.textContent = word;
          else if (countEl.nextSibling && countEl.nextSibling.nodeType === 3) countEl.nextSibling.textContent = ' ' + word;
        }
        btn.style.display = 'none';
      }

      if (localStorage.getItem(votedKey(slug))) {
        var storedCount = parseInt(localStorage.getItem(votedCountKey(slug)), 10);
        showVoted(isNaN(storedCount) ? baseCount : storedCount);
      }

      btn.addEventListener('click', function () {
        if (localStorage.getItem(votedKey(slug))) return;
        var newCount = baseCount + 1;
        showVoted(newCount);
        localStorage.setItem(votedKey(slug), '1');
        localStorage.setItem(votedCountKey(slug), String(newCount));
        var productId = btn.getAttribute('data-product-id');
        if (window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
          fetch(window.SUPABASE_URL + '/rest/v1/rpc/increment_waiting', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: window.SUPABASE_ANON_KEY,
              Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY,
            },
            body: JSON.stringify({ product_id_input: productId }),
          }).catch(function () {});
        }
      });
    });
  }

  // --- Filters. Each .filter-bar carries data-filter-key (category,
  // status, decade); cards carry a matching data-* attribute. Any number
  // of bars combine, and search runs on top.

  var searchInput = document.getElementById('search-input');
  var noResults = document.getElementById('no-results');
  var activeFilters = {};
  // Product lines on All products: one row of line chips (iPhone, Mac,
  // iPod...), and a line's families underneath only once it is picked.
  // Keep in step with PRODUCT_LINES and productLine() in src/templates.js.
  var PRODUCT_LINES_JS = [
    ['iPhone', /^iphone/i],
    ['iPad', /^ipad/i],
    ['Mac', /^(imac|emac|mac( |$)|macbook|powerbook|ibook|power mac|xserve)/i],
    ['Watch', /^apple watch/i],
    ['AirPods', /^airpods/i],
    ['iPod', /^ipod/i],
    ['TV & Home', /^(apple tv|homepod|apple home|siri remote|airport|time capsule)/i],
    ['Classic', /^(apple (1|i{1,3}(e|c|gs|\+| plus)?)( |$)|lisa|macintosh|newton|pippin|performa|quadra|centris)/i]
  ];
  function productLineJS(family) {
    var name = String(family || '').trim();
    for (var i = 0; i < PRODUCT_LINES_JS.length; i++) {
      if (PRODUCT_LINES_JS[i][1].test(name)) return PRODUCT_LINES_JS[i][0];
    }
    return 'Other';
  }
  var lineBar = document.querySelector('[data-line-bar]');
  var activeLine = 'all';
  function familyButtons() {
    var bar = document.querySelector('.filter-bar[data-filter-key="category"]');
    return bar ? Array.prototype.slice.call(bar.querySelectorAll('.filter-btn')) : [];
  }
  // Lights a line's chip and shows that line's families under the row
  // (no second row for "All", or for a line with a single family).
  function showLine(line, bringIntoView) {
    if (!lineBar) return;
    var chips = Array.prototype.slice.call(lineBar.querySelectorAll('.line-chip'));
    var chip = chips.filter(function (c) { return !c.hidden && c.getAttribute('data-line') === line; })[0];
    activeLine = chip ? line : 'all';
    chips.forEach(function (c) {
      var on = c.getAttribute('data-line') === activeLine;
      c.classList.toggle('active', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (bringIntoView && chip && lineBar.scrollWidth > lineBar.clientWidth) {
      lineBar.scrollLeft = Math.max(0, chip.offsetLeft - lineBar.offsetLeft - 16);
    }
    var row = document.querySelector('[data-family-row]');
    if (!row) return;
    var families = 0;
    var total = 0;
    familyButtons().forEach(function (b) {
      if (b.getAttribute('data-filter-value') === 'all') return;
      var mine = b.getAttribute('data-line') === activeLine;
      b.hidden = !mine;
      if (!mine) return;
      families++;
      var n = b.querySelector('.filter-btn-count');
      total += n ? (parseInt(n.textContent, 10) || 0) : 0;
    });
    var allBtn = row.querySelector('.filter-btn[data-filter-value="all"]');
    if (allBtn) {
      var label = allBtn.querySelector('[data-family-all-label]');
      var count = allBtn.querySelector('.filter-btn-count');
      if (label) label.textContent = activeLine === 'all' ? 'All' : 'All ' + activeLine;
      if (count) count.textContent = String(total);
    }
    row.hidden = activeLine === 'all' || families < 2;
  }
  if (lineBar) {
    lineBar.addEventListener('click', function (e) {
      var chip = e.target && e.target.closest ? e.target.closest('.line-chip') : null;
      if (!chip) return;
      var line = chip.getAttribute('data-line');
      // Tapping the line you're in goes back to everything.
      if (chip.classList.contains('active')) {
        if (line === 'all') return;
        line = 'all';
      }
      activeFilters.category = 'all';
      familyButtons().forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-filter-value') === 'all'); });
      showLine(line);
      if (searchInput) searchInput.value = '';
      updateStatusBarCounts();
      dropEmptyStatus();
      applyFilters();
    });
  }
  // Moving to a line or family with nothing in the picked status (say
  // "Current" then iPod) goes back to "All" rather than an empty list.
  function dropEmptyStatus() {
    var bar = document.querySelector('.filter-bar[data-filter-key="status"]');
    var on = bar && bar.querySelector('.filter-btn.active');
    if (!on || on.getAttribute('data-filter-value') === 'all') return;
    var n = on.querySelector('.filter-btn-count');
    if (!n || parseInt(n.textContent, 10) > 0) return;
    activeFilters.status = 'all';
    bar.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-filter-value') === 'all'); });
  }
  // /products/?released=2026-11-13: only the products that last came out
  // that day (the homepage's "+2" beside Apple's last release). A
  // note above the list says so, with a way back to the whole list.
  var releasedFilter = '';
  var releasedPillsCleared = false;
  function dropReleasedFromUrl() {
    var params = new URLSearchParams(window.location.search);
    if (!params.has('released')) return;
    params.delete('released');
    var qs = params.toString();
    if (window.history && history.replaceState) history.replaceState(history.state, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
  }
  function clearReleasedFilter() {
    releasedFilter = '';
    dropReleasedFromUrl();
    applyFilters();
  }
  // While the one-day view shows, no "Show" pill is lit: "All" would say
  // the list is everything, which it isn't. Leaving the view lights the
  // pill for whatever the list then shows.
  function syncStatusPills(releasedOn) {
    if (!releasedOn && !releasedPillsCleared) return;
    var bar = document.querySelector('.filter-bar[data-filter-key="status"]');
    if (!bar) return;
    var want = activeFilters.status || 'all';
    bar.querySelectorAll('.filter-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-filter-value') === want && !(releasedOn && want === 'all'));
    });
    releasedPillsCleared = releasedOn;
  }
  function updateReleasedNote(showing, count) {
    var grid = document.getElementById('grid');
    var note = document.getElementById('released-note');
    var on = !!(releasedFilter && showing && grid);
    syncStatusPills(on);
    if (!on) { if (note) note.remove(); return; }
    if (!note) {
      note = document.createElement('p');
      note.id = 'released-note';
      note.className = 'released-note';
      var before = document.getElementById('sort-heading') || grid;
      before.parentNode.insertBefore(note, before);
    }
    // Says these are all of them (so the button can't read as "more of
    // the same"), and the button is plain, not the note's green.
    var which = count > 1 ? 'These are all ' + count + ' products released that day.'
      : count === 1 ? 'This is the only product released that day.'
      : 'No product on sale was last released that day.';
    note.innerHTML = '<span class="released-note-text"><strong>Released ' + escapeHtmlJS(formatDateJS(releasedFilter)) + '</strong><span>' + which + '</span></span>' +
      '<button type="button" class="released-note-clear"><span aria-hidden="true">\u2190</span> Back to the full product list</button>';
    note.querySelector('.released-note-clear').addEventListener('click', clearReleasedFilter);
  }
  // Any filter pill (or the family menu, which clicks one) leaves the
  // one-day view before the pill does its own work, so the list shows
  // what the pills say.
  document.addEventListener('click', function (e) {
    if (!releasedFilter || !e.target || !e.target.closest || !e.target.closest('.filter-bar .filter-btn, .line-chip')) return;
    releasedFilter = '';
    dropReleasedFromUrl();
  }, true);

  if (searchInput) {
    var searchFromUrl = new URLSearchParams(window.location.search).get('search');
    if (searchFromUrl) searchInput.value = searchFromUrl;
  }

  function renumberLeagueRanks() {
    var table = document.querySelector('#grid.league-table');
    if (!table) return;
    var rank = 0;
    table.querySelectorAll('.league-row').forEach(function (row) {
      if (row.style.display === 'none') return;
      rank++;
      var rankCell = row.querySelector('.league-rank');
      if (rankCell) rankCell.textContent = rank;
    });
  }

  var currentPage = 1;
  var PAGE_SIZE = 30;

  // All products and Discontinued: pages of whole rows, with search,
  // sort and filters still covering every product.
  function isPaginatedGrid() {
    var grid = document.getElementById('grid');
    var mode = grid && grid.getAttribute('data-mode');
    return !!((mode === 'all' || mode === 'discontinued') && document.getElementById('pagination'));
  }

  // keepPage: true for a redraw (live refresh, or the page number from the
  // address); anything else is the visitor changing what's shown, which
  // starts again from page 1.
  function applyFilters(keepPage) {
    var query = (searchInput ? searchInput.value : '').trim().toLowerCase();
    var visibleCount = 0;
    var paginated = isPaginatedGrid();
    document.querySelectorAll('#grid .card, #grid .league-row').forEach(function (card) {
      var show = true;
      if (query) {
        // A search term searches everything, regardless of which
        // category/status filter happens to be selected right now.
        var searchAttr = card.getAttribute('data-search');
        var haystack;
        if (searchAttr !== null) {
          haystack = searchAttr.toLowerCase();
        } else {
          var nameEl = card.querySelector('.card-name, .league-name-link span');
          haystack = nameEl ? nameEl.textContent.toLowerCase() : '';
        }
        if (!matchesSearchJS(haystack, query)) show = false;
      } else {
        Object.keys(activeFilters).forEach(function (key) {
          var want = activeFilters[key];
          if (want !== 'all' && card.getAttribute('data-' + key) !== want) show = false;
        });
        if (activeLine !== 'all' && productLineJS(card.getAttribute('data-category')) !== activeLine) show = false;
        if (releasedFilter && card.getAttribute('data-released') !== releasedFilter) show = false;
      }
      if (paginated) {
        card.setAttribute('data-matches-filter', show ? 'true' : 'false');
      } else {
        card.style.display = show ? '' : 'none';
      }
      if (show) visibleCount++;
    });
    if (noResults) noResults.style.display = visibleCount === 0 ? '' : 'none';
    updateReleasedNote(!query, visibleCount);
    applyOtherFamiliesJS(query, visibleCount);
    if (paginated) {
      if (keepPage !== true) {
        currentPage = 1;
        syncPageUrl(false);
      }
      applyPagination();
    } else {
      renumberLeagueRanks();
    }
  }

  // All products and Discontinued keep the page number (and on All
  // products the Show filter) in the address, e.g. /products/?show=current
  // &page=2, so Back steps through pages rather than leaving the list,
  // and a link (the homepage's "on sale now" tile) can open a filter.
  function pageFromUrl() {
    var n = parseInt(new URLSearchParams(window.location.search).get('page'), 10);
    return n > 1 ? n : 1;
  }
  // Filter rows and the address words they use: ?show=current,
  // ?family=HomePod, ?decade=2010s.
  var URL_FILTER_PARAMS = { status: 'show', category: 'family', decade: 'decade' };
  function syncPageUrl(push) {
    if (!isPaginatedGrid() || !window.history || !history.replaceState) return;
    var params = new URLSearchParams(window.location.search);
    if (currentPage > 1) params.set('page', String(currentPage)); else params.delete('page');
    Object.keys(URL_FILTER_PARAMS).forEach(function (key) {
      if (!document.querySelector('.filter-bar[data-filter-key="' + key + '"]')) return;
      var value = activeFilters[key];
      if (value && value !== 'all') params.set(URL_FILTER_PARAMS[key], value); else params.delete(URL_FILTER_PARAMS[key]);
    });
    // A line on its own is ?line=Mac; a family (?family=iMac) says its
    // line already.
    if (lineBar) {
      if (activeLine !== 'all' && (!activeFilters.category || activeFilters.category === 'all')) params.set('line', activeLine); else params.delete('line');
    }
    // The search and the order too, so coming back from a product (Back,
    // or a swipe) finds the list exactly as it was left.
    var typed = searchInput ? searchInput.value.trim() : '';
    if (typed) params.set('search', typed); else params.delete('search');
    var sortEl = document.getElementById('sort-select');
    if (sortEl) { if (sortEl.value) params.set('sort', sortEl.value); else params.delete('sort'); }
    var qs = params.toString();
    var url = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash;
    if (url === window.location.pathname + window.location.search + window.location.hash) return;
    if (push) history.pushState({ page: currentPage }, '', url);
    else history.replaceState(history.state, '', url);
  }
  // The last line was called "More" until it became "Other"; old links
  // (?line=More) still open it.
  function lineFromAddress(line) { return line === 'More' ? 'Other' : line; }
  // Sets the filter buttons from the address (?show=, ?family=,
  // ?decade=), or back to none.
  function filtersFromUrl() {
    var params = new URLSearchParams(window.location.search);
    Object.keys(URL_FILTER_PARAMS).forEach(function (key) {
      var bar = document.querySelector('.filter-bar[data-filter-key="' + key + '"]');
      if (!bar) return;
      var want = params.get(URL_FILTER_PARAMS[key]) || 'all';
      var hit = Array.prototype.filter.call(bar.querySelectorAll('.filter-btn'), function (b) { return b.getAttribute('data-filter-value') === want; })[0];
      if (!hit && want !== 'all') return;
      activeFilters[key] = want;
      bar.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.toggle('active', b === hit); });
    });
    if (lineBar) {
      var family = activeFilters.category;
      showLine(family && family !== 'all' ? productLineJS(family) : (lineFromAddress(params.get('line')) || 'all'), true);
      updateStatusBarCounts();
    }
    var allGrid = document.getElementById('grid');
    var released = params.get('released') || '';
    releasedFilter = allGrid && allGrid.getAttribute('data-mode') === 'all' && /^\d{4}-\d{2}-\d{2}$/.test(released) ? released : '';
  }
  window.addEventListener('popstate', function () {
    if (!isPaginatedGrid()) return;
    filtersFromUrl();
    var params = new URLSearchParams(window.location.search);
    if (searchInput) searchInput.value = params.get('search') || '';
    var sortEl = document.getElementById('sort-select');
    var wantSort = params.get('sort');
    if (sortEl && wantSort && sortEl.value !== wantSort) {
      captureOriginalOrderIfNeeded();
      sortEl.value = wantSort;
      if (sortResetBtn) sortResetBtn.style.display = '';
      applySort(true);
    }
    currentPage = pageFromUrl();
    applyFilters(true);
  });

  // All products: the groups (coming soon, on sale, discontinued) are
  // labelled wherever they show, so every page says what it holds: a
  // heading at the top of each page and where the next group starts.
  // Only while the list is in groups (the default order, or any order
  // that keeps each group together) and holds more than one of them.
  var GROUP_LABELS = { coming: 'Coming soon', current: 'On sale now', discontinued: 'Discontinued' };
  function groupOfCard(c) {
    return c.getAttribute('data-group') || (c.getAttribute('data-status') === 'discontinued' ? 'discontinued' : 'current');
  }
  function groupsInOrder(cards) {
    var seen = [];
    for (var i = 0; i < cards.length; i++) {
      var g = groupOfCard(cards[i]);
      if (!seen.length || seen[seen.length - 1] !== g) {
        if (seen.indexOf(g) !== -1) return null; // a group split up: not grouped
        seen.push(g);
      }
    }
    return seen;
  }
  // Nothing coming soon: the list still opens with its green Coming soon
  // bar, and under it a line saying so beside a small sunset (the picture
  // from the Coming soon page, in miniature).
  var COMING_EMPTY_ART = '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
    '<defs>' +
      '<linearGradient id="pce-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#24162c"/><stop offset="0.5" stop-color="#7a2a26"/><stop offset="1" stop-color="#f0922e"/></linearGradient>' +
      '<linearGradient id="pce-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#ff8a3d"/></linearGradient>' +
      '<clipPath id="pce-frame"><rect width="64" height="64" rx="14"/></clipPath>' +
      '<clipPath id="pce-above"><rect width="64" height="42"/></clipPath>' +
    '</defs>' +
    '<g clip-path="url(#pce-frame)">' +
      '<rect width="64" height="42" fill="url(#pce-sky)"/>' +
      '<g clip-path="url(#pce-above)"><circle cx="32" cy="36" r="17" fill="url(#pce-sun)"/>' +
        '<rect x="14" y="30" width="36" height="1.6" fill="#b1451f"/><rect x="14" y="34.5" width="36" height="2.2" fill="#c9571f"/><rect x="14" y="39" width="36" height="3" fill="#e07a26"/></g>' +
      '<rect y="42" width="64" height="22" fill="#2a1630"/>' +
      '<g fill="#ff9d47"><rect x="21" y="46" width="22" height="2" rx="1"/><rect x="25" y="51" width="14" height="2" rx="1"/><rect x="28.5" y="56" width="7" height="2" rx="1"/></g>' +
    '</g></svg>';
  function comingEmptyHtml() {
    return '<span class="products-coming-empty-art">' + COMING_EMPTY_ART + '</span>' +
      '<span class="products-coming-empty-text">' +
        '<strong>Nothing in the pipeline right now</strong>' +
        '<span>When Apple gives a product a release date, it shows here first, with a countdown.</span>' +
      '</span>' +
      '<a class="products-coming-empty-link" href="/coming-soon/">Coming soon page <span aria-hidden="true">\u2192</span></a>';
  }

  function updateStatusDivider(matching) {
    var grid = document.getElementById('grid');
    if (!grid || grid.getAttribute('data-mode') !== 'all') return;
    grid.querySelectorAll('.products-status-divider, .products-coming-empty').forEach(function (d) { d.remove(); });
    var all = matching || Array.prototype.slice.call(grid.querySelectorAll('.card'));
    var groups = groupsInOrder(all);
    if (!groups || groups.length < 2) return;
    var shown = all.filter(function (c) { return c.style.display !== 'none'; });
    var counts = {};
    all.forEach(function (c) { var g = groupOfCard(c); counts[g] = (counts[g] || 0) + 1; });
    shown.forEach(function (c, i) {
      var g = groupOfCard(c);
      if (i && groupOfCard(shown[i - 1]) === g) return;
      var d = document.createElement('div');
      d.className = 'products-status-divider products-status-divider--' + g + (i ? '' : ' products-status-divider--first');
      d.innerHTML = '<span class="products-status-divider-label">' + GROUP_LABELS[g] + '</span><span class="products-status-divider-count">' + counts[g] + '</span>';
      grid.insertBefore(d, c);
    });
    // The whole list (nothing searched for or filtered out), at its
    // start, with on-sale products first: where Coming soon would be.
    var everyCard = grid.querySelectorAll('.card');
    var first = shown[0];
    if (!first || counts.coming || all.length !== everyCard.length || groups[0] !== 'current' || first !== all[0]) return;
    var onSaleBar = first.previousElementSibling;
    if (!onSaleBar || !onSaleBar.classList.contains('products-status-divider')) return;
    var bar = document.createElement('div');
    bar.className = 'products-status-divider products-status-divider--coming products-status-divider--first';
    bar.innerHTML = '<span class="products-status-divider-label">' + GROUP_LABELS.coming + '</span><span class="products-status-divider-count">0</span>';
    var note = document.createElement('div');
    note.className = 'products-coming-empty';
    note.innerHTML = comingEmptyHtml();
    grid.insertBefore(bar, onSaleBar);
    grid.insertBefore(note, onSaleBar);
    onSaleBar.classList.remove('products-status-divider--first');
  }

  // The number of tiles per row changes with the window, so pages are
  // re-cut when it does.
  var lastPaginationCols = null;
  window.addEventListener('resize', function () {
    var grid = document.getElementById('grid');
    if (!grid || !isPaginatedGrid()) return;
    var cols = (getComputedStyle(grid).gridTemplateColumns || '').split(' ').filter(Boolean).length;
    if (cols !== lastPaginationCols) { lastPaginationCols = cols; applyPagination(); }
    else {
      // Same pages, a different width: as many numbers as now fit.
      var pager = document.getElementById('pagination');
      if (pager && pager.clientWidth !== pagerWidth) renderPager();
    }
  });

  function applyPagination() {
    if (!isPaginatedGrid()) return;
    var grid = document.getElementById('grid');
    var paginationEl = document.getElementById('pagination');
    var matching = Array.prototype.slice.call(grid.querySelectorAll('.card[data-matches-filter="true"]'));
    var nonMatching = Array.prototype.slice.call(grid.querySelectorAll('.card[data-matches-filter="false"]'));
    nonMatching.forEach(function (card) { card.style.display = 'none'; });

    // Pages hold whole rows. When the list is grouped (on sale, then
    // discontinued), a group starts on a fresh row, and only starts on a
    // page that has at least one full row left, so a page never ends with
    // a lone tile under the Discontinued heading.
    var cols = (getComputedStyle(grid).gridTemplateColumns || '').split(' ').filter(Boolean).length || 1;
    var capacity = Math.max(cols, Math.floor(PAGE_SIZE / cols) * cols);
    var statusOf = groupOfCard;
    var order = groupsInOrder(matching);
    var grouped = !!(order && order.length > 1);
    var pageOf = [];
    var page = 1;
    var used = 0;
    matching.forEach(function (card, i) {
      if (grouped && i && statusOf(card) !== statusOf(matching[i - 1])) {
        used = Math.ceil(used / cols) * cols;
        if (capacity - used < cols) { page++; used = 0; }
      }
      if (used >= capacity) { page++; used = 0; }
      pageOf.push(page);
      used++;
    });
    var totalPages = Math.max(1, page);
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    matching.forEach(function (card, i) {
      card.style.display = pageOf[i] === currentPage ? '' : 'none';
    });

    updateStatusDivider(matching);

    if (totalPages <= 1) {
      paginationEl.innerHTML = '';
      return;
    }

    pagerTotal = totalPages;
    renderPager();
  }

  // The page numbers to show in `slots` places: always the first and
  // last, the current page with its neighbours, and "…" for any gap,
  // e.g. 1 2 3 4 5 … 74, or 1 … 9 10 11 … 74.
  function pagerItems(current, total, slots) {
    var list = [];
    var i;
    if (total <= slots) {
      for (i = 1; i <= total; i++) list.push(i);
      return list;
    }
    if (current <= slots - 3) {
      for (i = 1; i <= slots - 2; i++) list.push(i);
      return list.concat(['gap', total]);
    }
    if (current >= total - (slots - 4)) {
      list = [1, 'gap'];
      for (i = total - (slots - 3); i <= total; i++) list.push(i);
      return list;
    }
    var side = slots - 5;
    var from = current - Math.floor(side / 2);
    list = [1, 'gap'];
    for (i = from; i <= from + side; i++) list.push(i);
    return list.concat(['gap', total]);
  }

  // Previous and Next at either end, the page numbers between: as many as
  // fit on one row (seven places on laptops, fewer on a narrow phone).
  var pagerTotal = 1;
  var pagerWidth = 0;
  var CHEVRON_LEFT = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CHEVRON_RIGHT = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function renderPager() {
    var paginationEl = document.getElementById('pagination');
    if (!paginationEl) return;
    var totalPages = pagerTotal;
    if (totalPages <= 1) {
      paginationEl.innerHTML = '';
      return;
    }
    var build = function (slots) {
      var html = '<button type="button" class="page-btn page-btn--arrow" data-page="prev"' + (currentPage === 1 ? ' disabled' : '') + ' aria-label="Previous page">' + CHEVRON_LEFT + '</button>';
      pagerItems(currentPage, totalPages, slots).forEach(function (p) {
        html += p === 'gap'
          ? '<span class="page-ellipsis" aria-hidden="true">…</span>'
          : '<button type="button" class="page-btn' + (p === currentPage ? ' active' : '') + '" data-page="' + p + '" aria-label="Page ' + p + '"' + (p === currentPage ? ' aria-current="page"' : '') + '>' + p + '</button>';
      });
      return html + '<button type="button" class="page-btn page-btn--arrow" data-page="next"' + (currentPage === totalPages ? ' disabled' : '') + ' aria-label="Next page">' + CHEVRON_RIGHT + '</button>';
    };
    // Seven places, fewer if the row would overflow (five at the least:
    // first, …, current, …, last).
    var slots = 7;
    paginationEl.innerHTML = build(slots);
    while (slots > 5 && paginationEl.scrollWidth > paginationEl.clientWidth + 1) {
      slots--;
      paginationEl.innerHTML = build(slots);
    }
    pagerWidth = paginationEl.clientWidth;
    paginationEl.querySelectorAll('.page-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = btn.getAttribute('data-page');
        goToPage(val === 'prev' ? currentPage - 1 : val === 'next' ? currentPage + 1 : parseInt(val, 10));
      });
    });
  }
  function goToPage(n) {
    currentPage = n;
    // Up to the top of the list first, so that is where Back returns
    // to on the page being left; then a history entry for this page.
    var gridEl = document.getElementById('grid');
    if (gridEl) window.scrollTo(0, Math.max(0, gridEl.getBoundingClientRect().top + window.scrollY - 100));
    syncPageUrl(true);
    applyPagination();
  }

  // Whole league-table rows are clickable (not just the product name),
  // delegated on the document so it keeps working after live-refresh
  // replaces the rows. A direct click on a real link inside the row
  // (the product name) is left to navigate normally.
  document.addEventListener('click', function (e) {
    if (e.target.closest('a')) return;
    var row = e.target.closest('.league-row[data-href]');
    if (row) window.location.href = row.getAttribute('data-href');
  });

  function updateStatusBarCounts() {
    var statusBar = document.querySelector('.filter-bar[data-filter-key="status"]');
    if (!statusBar) return;
    var category = activeFilters.category;
    var cards = Array.prototype.slice.call(document.querySelectorAll('#grid .card, #grid .league-row'));
    var scoped = (!category || category === 'all') ? cards : cards.filter(function (c) { return c.getAttribute('data-category') === category; });
    if (activeLine !== 'all') scoped = scoped.filter(function (c) { return productLineJS(c.getAttribute('data-category')) === activeLine; });
    var plain = statusBar.hasAttribute('data-plain-counts');
    var totalCount = scoped.length;
    var currentCount = scoped.filter(function (c) { return c.getAttribute('data-status') === 'current'; }).length;
    var discontinuedCount = scoped.filter(function (c) { return c.getAttribute('data-status') === 'discontinued'; }).length;

    statusBar.querySelectorAll('.filter-btn').forEach(function (btn) {
      var value = btn.getAttribute('data-filter-value');
      var countEl = btn.querySelector('.filter-btn-count');
      if (!countEl) return;
      var count = value === 'all' ? totalCount : (value === 'current' ? currentCount : discontinuedCount);
      countEl.textContent = plain ? String(count) : '(' + count + ')';
    });
  }

  function updateStatusBarVisibility() {
    var wrapper = document.getElementById('status-bar-wrapper');
    var statusBar = document.querySelector('.filter-bar[data-filter-key="status"]');
    if (!wrapper || !statusBar) return;
    var categoryIsAll = !activeFilters.category || activeFilters.category === 'all';
    wrapper.style.display = categoryIsAll ? 'none' : '';
    if (categoryIsAll && activeFilters.status !== 'all') {
      activeFilters.status = 'all';
      statusBar.querySelectorAll('.filter-btn').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-filter-value') === 'all');
      });
    }
    updateStatusBarCounts();
  }

  function wireFilterBars() {
    document.querySelectorAll('.filter-bar[data-filter-key]').forEach(function (bar) {
      var key = bar.getAttribute('data-filter-key');
      if (!(key in activeFilters)) activeFilters[key] = 'all';
      bar.querySelectorAll('.filter-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var value = btn.getAttribute('data-filter-value');
          // Tapping the family you're already in takes you back to all
          // of them, since that row has no "All" button of its own.
          if (btn.classList.contains('active')) {
            if (key !== 'category' || value === 'all') return;
            btn.classList.remove('active');
            activeFilters[key] = 'all';
            var allBtn = bar.querySelector('.filter-btn[data-filter-value="all"]');
            if (allBtn) allBtn.classList.add('active');
          } else {
            bar.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            activeFilters[key] = value;
          }
          // "All" is the reset for the whole row, not just its own group
          // (not on All products, where the lines have an "All" of their own).
          if (key === 'status' && value === 'all' && !lineBar) {
            activeFilters.category = 'all';
            var categoryBar = document.querySelector('.filter-bar[data-filter-key="category"]');
            if (categoryBar) categoryBar.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.remove('active'); });
          }
          if (searchInput) searchInput.value = '';
          updateStatusBarVisibility();
          if (lineBar) { updateStatusBarCounts(); if (key === 'category') dropEmptyStatus(); }
          applyFilters();
        });
      });
    });
    updateStatusBarVisibility();
  }

  wireFilterBars();
  if (isPaginatedGrid()) filtersFromUrl();

  var everythingBtn = document.getElementById('everything-btn');
  if (everythingBtn) {
    everythingBtn.addEventListener('click', function () {
      document.querySelectorAll('.filter-bar[data-filter-key]').forEach(function (bar) {
        var key = bar.getAttribute('data-filter-key');
        activeFilters[key] = 'all';
        bar.querySelectorAll('.filter-btn').forEach(function (b) {
          b.classList.toggle('active', b.getAttribute('data-filter-value') === 'all');
        });
      });
      if (searchInput) searchInput.value = '';
      updateStatusBarVisibility();
      applyFilters();
    });
  }
  // On a family page a search also finds products in other families,
  // listed under the family's own matches, so you never have to go back
  // out to look for something else.
  var otherFamilies = document.getElementById('other-families');
  var otherFamiliesProducts = null;
  function applyOtherFamiliesJS(query, familyMatches) {
    if (!otherFamilies) return;
    var otherGrid = document.getElementById('other-families-grid');
    if (!query) {
      otherFamilies.style.display = 'none';
      otherGrid.innerHTML = '';
      return;
    }
    if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return;
    if (!otherFamiliesProducts) {
      otherFamiliesProducts = fetchAllProductsJS().catch(function () { otherFamiliesProducts = null; return []; });
    }
    otherFamiliesProducts.then(function (products) {
      // A newer search has run while the products were loading.
      if ((searchInput ? searchInput.value : '').trim().toLowerCase() !== query) return;
      var family = String(otherFamilies.getAttribute('data-category-name') || '').trim().toLowerCase();
      var matches = (Array.isArray(products) ? products : []).filter(function (p) {
        return String(p.category || '').trim().toLowerCase() !== family && matchesSearchJS(p.name + ' ' + (p.category || ''), query);
      }).sort(function (a, b) {
        if (!!a.discontinued !== !!b.discontinued) return a.discontinued ? 1 : -1;
        return String(a.name).localeCompare(String(b.name));
      });
      otherGrid.innerHTML = matches.map(function (p) { return cardHtmlJS(p, p.discontinued ? null : computeStatusJS(p)); }).join('');
      refreshCustomIconsInDomJS();
      otherFamilies.style.display = matches.length ? '' : 'none';
      if (noResults) noResults.style.display = familyMatches || matches.length ? 'none' : '';
    });
  }

  if (searchInput) searchInput.addEventListener('input', applyFilters);
  if (isPaginatedGrid()) currentPage = pageFromUrl();
  if (searchFromUrl || isPaginatedGrid()) applyFilters(true);

  // --- Sort. Option values are "<attr>-<dir>": name sorts on the card's
  // name, anything else on a data-<attr> number. Cards missing that
  // number sort to the end whichever direction you pick.

  var sortSelect = document.getElementById('sort-select');
  var sortResetBtn = document.getElementById('sort-reset-btn');
  var originalGridOrder = null;

  function captureOriginalOrderIfNeeded() {
    if (originalGridOrder) return;
    var grid = document.getElementById('grid');
    if (!grid) return;
    var items = grid.querySelectorAll('.card, .league-row');
    if (items.length) originalGridOrder = Array.prototype.slice.call(items);
  }

  // Products page: a heading above the tiles naming the order they're in.
  var SORT_HEADINGS = {
    'wait-desc': 'Most overdue first', 'days-desc': 'Longest since a refresh first', 'days-asc': 'Most recently refreshed first',
    'launch-desc': 'Newest launches first', 'launch-asc': 'Oldest launches first', 'name-asc': 'A to Z', 'name-desc': 'Z to A',
  };
  var sortHeading = document.getElementById('sort-heading');
  var defaultSortHeading = sortHeading ? sortHeading.textContent : '';
  function updateSortHeading() {
    if (!sortHeading) return;
    var value = sortSelect && sortSelect.value;
    sortHeading.textContent = (value && SORT_HEADINGS[value]) || defaultSortHeading;
  }

  function applySort(keepPage) {
    updateSortHeading();
    var grid = document.getElementById('grid');
    if (!grid || !sortSelect || !sortSelect.value) return;
    var parts = sortSelect.value.split('-');
    var dir = parts.pop();
    var attr = parts.join('-');
    var items = Array.prototype.slice.call(grid.querySelectorAll('.card, .league-row'));
    if (!items.length) return;
    var parent = items[0].parentElement;

    items.sort(function (a, b) {
      if (attr === 'name') {
        var nameA = (a.querySelector('.card-name, .league-name-link span') || {}).textContent || '';
        var nameB = (b.querySelector('.card-name, .league-name-link span') || {}).textContent || '';
        var cmp = nameA.localeCompare(nameB);
        return dir === 'asc' ? cmp : -cmp;
      }
      var rawA = a.getAttribute('data-' + attr);
      var rawB = b.getAttribute('data-' + attr);
      var hasA = rawA !== null && rawA !== '';
      var hasB = rawB !== null && rawB !== '';
      if (!hasA && !hasB) return 0;
      if (!hasA) return 1;
      if (!hasB) return -1;
      var diff = parseFloat(rawA) - parseFloat(rawB);
      return dir === 'desc' ? -diff : diff;
    });

    items.forEach(function (item) { parent.appendChild(item); });
    if (isPaginatedGrid()) {
      if (keepPage !== true) {
        currentPage = 1;
        syncPageUrl(false);
      }
      applyPagination();
    } else {
      renumberLeagueRanks();
    }
  }

  // A link can ask for an order, e.g. /products/?sort=wait-desc from the
  // homepage's "waiting longest" list.
  (function () {
    var wanted = new URLSearchParams(window.location.search).get('sort');
    if (!sortSelect || !wanted) return;
    var match = Array.prototype.some.call(sortSelect.options, function (o) { return o.value === wanted && !o.disabled; });
    if (!match) return;
    captureOriginalOrderIfNeeded();
    sortSelect.value = wanted;
    if (sortResetBtn) sortResetBtn.style.display = '';
  })();

  if (sortSelect) {
    sortSelect.addEventListener('change', function () {
      captureOriginalOrderIfNeeded();
      applySort();
      if (sortResetBtn) sortResetBtn.style.display = '';
    });
  }
  applySort(true);

  if (sortResetBtn) {
    sortResetBtn.addEventListener('click', function () {
      if (!originalGridOrder || !originalGridOrder.length) return;
      var parent = originalGridOrder[0].parentElement;
      if (!parent) return;
      originalGridOrder.forEach(function (item) {
        if (item.parentElement) parent.appendChild(item);
      });
      sortSelect.value = '';
      sortResetBtn.style.display = 'none';
      updateSortHeading();
      if (isPaginatedGrid()) {
        currentPage = 1;
        syncPageUrl(false);
        applyPagination();
      } else {
        renumberLeagueRanks();
      }
    });
  }

  // --- Reveal "Edit this product" to the logged-in admin only.

  // When a live redraw changes the height of something above where the
  // reader is, the page would jump. Browsers differ in whether (and how
  // well) they hold the reader's place themselves, so styles.css turns
  // that off everywhere and this does it the same way on every phone:
  // the first thing on screen that survives the change stays where it was.
  function keepPlaceJS(change) {
    if (!(window.scrollY > 0) || !document.elementFromPoint) { change(); return; }
    var x = Math.round(window.innerWidth / 2);
    var probes = [8, Math.round(window.innerHeight / 2), window.innerHeight - 8].map(function (y) {
      var el = document.elementFromPoint(x, y);
      return el ? { el: el, top: el.getBoundingClientRect().top } : null;
    }).filter(Boolean);
    change();
    for (var i = 0; i < probes.length; i++) {
      if (!probes[i].el.isConnected) continue;
      var moved = probes[i].el.getBoundingClientRect().top - probes[i].top;
      if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
      return;
    }
  }

  // Whether the visitor is signed in to the admin, asked once per page:
  // null until known.
  var adminSignedIn = null;
  var adminSessionPromise = null;
  function adminSessionJS() {
    if (!adminSessionPromise) {
      adminSessionPromise = (window.SUPABASE_URL && window.SUPABASE_ANON_KEY && window.supabase
        ? window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY).auth.getSession()
            .then(function (result) { return !!(result.data && result.data.session); })
            .catch(function () { return false; })
        : Promise.resolve(false)).then(function (yes) { adminSignedIn = yes; return yes; });
    }
    return adminSessionPromise;
  }

  function revealAdminEditLinks(links) {
    if (!links.length || !window.SUPABASE_URL || !window.SUPABASE_ANON_KEY || !window.supabase) return;
    // The page carries no admin link or wording until here, so it's
    // never seen (or indexed) by anyone else. Showing them adds height,
    // so the reader's place is kept; once the answer is known, links in a
    // redrawn section appear in the same step instead of a moment later.
    function show() {
      keepPlaceJS(function () {
        Array.prototype.forEach.call(links, function (el) {
          if (el.getAttribute('data-admin-href')) el.setAttribute('href', el.getAttribute('data-admin-href'));
          if (el.getAttribute('data-admin-label') && !el.textContent) el.textContent = el.getAttribute('data-admin-label');
          el.style.display = '';
        });
      });
    }
    if (adminSignedIn === true) { show(); return; }
    if (adminSignedIn === false) return;
    adminSessionJS().then(function (yes) { if (yes) show(); });
  }

  // --- Draft a post for X, admin only ---
  //
  // Builds several ready-to-post angles from what is already on the page,
  // then shows them in a pop-up styled like a real post so it is easy to
  // judge how each will look before posting.

  function readProductFacts(root) {
    var text = function (sel) { var el = root.querySelector(sel); return el ? el.textContent.trim() : ''; };
    var facts = {};
    root.querySelectorAll('.key-fact').forEach(function (f) {
      var label = (f.querySelector('.key-fact-label') || {}).textContent || '';
      var value = (f.querySelector('.key-fact-value') || {}).textContent || '';
      facts[label.trim().toLowerCase()] = value.trim();
    });
    var hero = root.querySelector('.days-hero');
    var status = 'current';
    if (hero) {
      if (hero.className.indexOf('overdue') > -1) status = 'overdue';
      else if (hero.className.indexOf('aging') > -1) status = 'aging';
      else if (hero.className.indexOf('fresh') > -1) status = 'fresh';
      else if (hero.className.indexOf('upcoming') > -1) status = 'upcoming';
    }
    if (facts['discontinued']) status = 'discontinued';
    var crumbs = root.querySelectorAll('.breadcrumbs a, nav[aria-label="Breadcrumb"] a');
    var category = crumbs.length > 1 ? crumbs[1].textContent.trim() : '';
    var days = text('.days-hero-number').replace(/[^0-9]/g, '');
    return {
      name: text('h1'),
      days: days ? Number(days) : null,
      status: status,
      facts: facts,
      category: category,
      fact: text('.did-you-know-text'),
    };
  }

  function hashtag(word) {
    var clean = String(word || '').replace(/[^A-Za-z0-9]/g, '');
    return clean ? '#' + clean : '';
  }

  // Up to three angles per product, chosen to suit its situation.
  function postAngles(d) {
    var n = d.days !== null ? d.days.toLocaleString('en-US') : null;
    var tags = ['#Apple', hashtag(d.category)].filter(function (t, i, a) { return t && a.indexOf(t) === i; }).join(' ');
    var cycle = d.facts['typical cycle'] ? d.facts['typical cycle'].toLowerCase() : '';
    var latest = d.facts['latest release'] || '';
    var angles = [];

    if (d.status === 'discontinued') {
      // "on 9 May 2022", or "in May 2022" / "in 2022" for a vaguer date.
      var whenGone = (/^\d{1,2} /.test(d.facts['discontinued'] || '') ? 'on ' : 'in ') + d.facts['discontinued'];
      angles.push(d.name + ' was discontinued ' + whenGone + (d.facts['lifespan'] ? ', after ' + d.facts['lifespan'].replace(/^(About|Under)\b/, function (w) { return w.toLowerCase(); }) + ' on sale.' : '.') + '\n\nHere\u2019s its full story, from launch to retirement.');
      if (d.fact) angles.push('Did you know? ' + d.fact + '\n\nThe full history of the ' + d.name + ' is here.');
      angles.push('Remember the ' + d.name + '?\n\nIt left Apple\u2019s line-up ' + whenGone + '. Here\u2019s what replaced it.');
    } else if (d.status === 'upcoming') {
      angles.push('The ' + d.name + ' is almost here. \u23F3\n\nEverything we know so far, including the release date and price.');
      if (d.fact) angles.push('Did you know? ' + d.fact + '\n\nThe ' + d.name + ' arrives soon.');
      angles.push('Counting down to the ' + d.name + '. \uD83D\uDC40\n\nRelease date, price and what\u2019s new, all in one place.');
    } else if (d.status === 'fresh') {
      angles.push('Fresh from Apple: the ' + d.name + (n ? ', updated just ' + n + (d.days === 1 ? ' day' : ' days') + ' ago.' : '.') + '\n\nHere\u2019s what changed.');
      if (d.fact) angles.push('Did you know? ' + d.fact + '\n\nMore on the ' + d.name + ' here.');
      angles.push('Thinking about a new ' + (d.category || d.name) + '?\n\nThe ' + d.name + ' is Apple\u2019s newest, so now is a good time to buy.');
    } else {
      var late = d.status === 'overdue';
      angles.push(n + (n === 1 ? ' day' : ' days') + '.\n\nThat\u2019s how long the ' + d.name + ' has gone without an update' + (late ? ', and it\u2019s now past its usual refresh window.' : '.') + '\n\nIs a new one on the way? \uD83D\uDC40');
      angles.push('When did Apple last update the ' + d.name + '?\n\n' + (latest ? latest + '. ' : '') + 'That\u2019s ' + n + (n === 1 ? ' day' : ' days') + ' ago, and counting.' + (late ? '\n\nIt\u2019s overdue.' : ''));
      if (d.fact) angles.push('Did you know? ' + d.fact + '\n\n' + d.name + ': ' + n + (n === 1 ? ' day' : ' days') + ' since its last update.');
      else if (cycle) angles.push('Apple usually refreshes the ' + d.name + ' ' + cycle.replace(/^about /, 'about ') + '.\n\nIt\u2019s now been ' + n + (n === 1 ? ' day' : ' days') + '. ' + (late ? 'Time for a new one?' : 'Worth waiting?'));
    }
    return angles.map(function (body) { return { body: body, tags: tags }; });
  }

  // X counts any link as 23 characters, plus a line break before it.
  function assemblePost(angle, url) {
    var room = 280 - 24;
    var body = angle.body;
    var withTags = angle.tags ? body + '\n\n' + angle.tags : body;
    if (withTags.length <= room) body = withTags;
    else if (body.length > room) body = body.slice(0, room - 1).trim() + '\u2026';
    return body + '\n' + url;
  }

  function postLength(text) {
    var lines = text.split('\n');
    var last = lines[lines.length - 1];
    var isUrl = /^https?:\/\//.test(last);
    return isUrl ? text.length - last.length + 23 : text.length;
  }

  // The homepage "Did you know?" as a post: the fact itself, #Apple plus
  // the product's own tag, and a link to the product (or to /facts/ for
  // a site-wide statistic).
  function factPostAngles(box) {
    var el = box.querySelector('.fact-text');
    var text = el ? (el.getAttribute('data-fact-post') || el.innerText).replace(/\s+/g, ' ').trim() : '';
    var name = el ? el.getAttribute('data-fact-name') : '';
    var tags = ['#Apple', hashtag(name)].filter(function (t, i, a) { return t && a.indexOf(t) === i; }).join(' ');
    return [{ body: 'Did you know? ' + text, tags: tags }];
  }

  function openPostComposer(e) {
    var factBox = e && e.currentTarget && e.currentTarget.closest ? e.currentTarget.closest('.fact-box') : null;
    var root = document.querySelector('.product-page') || document;
    var angles = factBox ? factPostAngles(factBox) : postAngles(readProductFacts(root));
    var factEl = factBox && factBox.querySelector('.fact-text');
    var url = window.location.origin + (factEl ? factEl.getAttribute('data-fact-href') || '/facts/' : window.location.pathname);
    var index = 0;

    var existing = document.querySelector('.post-composer');
    if (existing) existing.remove();

    var overlay = document.createElement('div');
    overlay.className = 'post-composer';
    overlay.innerHTML =
      '<div class="post-composer-card" role="dialog" aria-modal="true" aria-labelledby="post-composer-title">' +
        '<div class="post-composer-head">' +
          '<h2 id="post-composer-title">Draft a post for X</h2>' +
          '<button type="button" class="post-composer-close" aria-label="Close">\u00D7</button>' +
        '</div>' +
        '<div class="post-composer-angles" role="tablist"></div>' +
        '<div class="post-preview">' +
          '<div class="post-preview-avatar"><img src="/logo.png" alt=""></div>' +
          '<div class="post-preview-main">' +
            '<p class="post-preview-who"><strong>Apple Sunset</strong> <span>@applesunset</span></p>' +
            '<textarea class="post-preview-text" rows="7" aria-label="Post text"></textarea>' +
          '</div>' +
        '</div>' +
        '<div class="post-composer-meter"><div class="post-composer-meter-bar"></div></div>' +
        '<p class="post-composer-count"></p>' +
        '<div class="post-composer-actions">' +
          '<button type="button" class="intro-cta intro-cta--ghost post-copy">Copy text</button>' +
          '<a class="intro-cta post-open" target="_blank" rel="noopener">Post on X</a>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);

    var area = overlay.querySelector('.post-preview-text');
    var tabs = overlay.querySelector('.post-composer-angles');
    var bar = overlay.querySelector('.post-composer-meter-bar');
    var count = overlay.querySelector('.post-composer-count');
    var openBtn = overlay.querySelector('.post-open');
    var copyBtn = overlay.querySelector('.post-copy');

    // Grow the box to fit the whole post, so nothing has to be scrolled
    // to read it before posting.
    var fit = function () {
      area.style.height = 'auto';
      area.style.height = area.scrollHeight + 'px';
    };

    var refresh = function () {
      fit();
      var len = postLength(area.value);
      var pct = Math.min(100, Math.round((len / 280) * 100));
      bar.style.width = pct + '%';
      bar.classList.toggle('is-near', len > 250 && len <= 280);
      bar.classList.toggle('is-over', len > 280);
      count.textContent = len + ' / 280' + (len > 280 ? ' \u2013 too long for X' : '');
      count.classList.toggle('is-over', len > 280);
      openBtn.href = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(area.value);
      copyBtn.textContent = 'Copy text';
    };

    var show = function (i) {
      index = i;
      area.value = assemblePost(angles[i], url);
      tabs.querySelectorAll('button').forEach(function (b, j) {
        b.classList.toggle('is-active', j === i);
        b.setAttribute('aria-selected', j === i ? 'true' : 'false');
      });
      refresh();
    };

    var labels = ['Headline', 'Question', 'Did you know', 'Angle 4'];
    angles.forEach(function (a, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.textContent = labels[i] || 'Angle ' + (i + 1);
      b.addEventListener('click', function () { show(i); });
      tabs.appendChild(b);
    });
    if (angles.length < 2) tabs.style.display = 'none';

    area.addEventListener('input', refresh);
    copyBtn.addEventListener('click', function () {
      navigator.clipboard.writeText(area.value).then(function () { copyBtn.textContent = 'Copied \u2713'; });
    });

    var close = function () {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    overlay.querySelector('.post-composer-close').addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey);

    show(0);
    // Focusing on a phone throws the keyboard up over half the preview,
    // so only do it where there is a mouse and room to spare.
    if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) area.focus();
    // Fonts can settle a moment after opening; re-measure once they have.
    setTimeout(fit, 60);
  }

  function wireTweetButtons(buttons) {
    buttons.forEach(function (btn) {
      if (btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.addEventListener('click', openPostComposer);
    });
  }

  // "Release history" pills: a smooth scroll down to the timeline. One
  // listener for the page, so pills the live refresh redraws work too.
  document.addEventListener('click', function (e) {
    var link = e.target.closest ? e.target.closest('.jump-pill') : null;
    if (!link) return;
    var target = document.querySelector(link.getAttribute('href'));
    if (!target) return;
    e.preventDefault();
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  });

  revealAdminEditLinks(document.querySelectorAll('.admin-edit-link'));
  wireTweetButtons(document.querySelectorAll('.tweet-btn'));
  wireWaitButtons(document.querySelectorAll('.wait-btn'));

  // --- Live refresh: homepage hero (3 random cards, one featured) and
  // the random gallery strip. Re-randomised on every page load.

  function pickRandomJS(arr, n) {
    var copy = arr.slice();
    var picked = [];
    while (picked.length < n && copy.length) {
      var idx = Math.floor(Math.random() * copy.length);
      picked.push(copy.splice(idx, 1)[0]);
    }
    return picked;
  }

  // Must match the cycle bar in featuredCardHtml() in src/templates.js.
  // Must match the one-release panel in featuredCardHtml().
  function featuredFirstReleaseHtmlJS(product) {
    var first = (product.refresh_history || []).slice().sort()[0];
    return '<div class="card-featured-cycle card-featured-cycle--single">' +
      '<div class="card-featured-cycle-head"><span>Releases so far</span><strong>1</strong></div>' +
      '<p class="card-featured-cycle-note">The first and only release' + (first ? ', ' + formatDateJS(first) : '') + '. No refresh cycle to go on yet.</p>' +
    '</div>';
  }

  function featuredCycleHtmlJS(product, statusInfo, daysInfo) {
    if (!statusInfo || !daysInfo || daysInfo.days < 0 || product.discontinued) return '';
    if (!statusInfo.hasCycle) return featuredFirstReleaseHtmlJS(product);
    var ratio = statusInfo.ratio;
    return '<div class="card-featured-cycle card-featured-cycle--' + statusInfo.status + '">' +
      '<div class="card-featured-cycle-head"><span>Average refresh cycle</span><strong>' + pluralJS(statusInfo.avgCycleDays, 'day', 'days') + '</strong></div>' +
      '<div class="card-featured-cycle-bar"><span style="width:' + Math.min(100, Math.round(ratio * 100)) + '%"></span></div>' +
      '<p class="card-featured-cycle-note">' + (ratio >= 1 ? ratio.toFixed(1) + '\u00d7 the usual wait' : Math.max(1, Math.round(ratio * 100)) + '% of the usual wait') + '</p>' +
    '</div>';
  }

  // role: the tile's coloured header (FactsKit.pickHeroTiles).
  function featuredCardHtmlJS(product, statusInfo, allProducts, role, turn) {
    var daysInfo = statusInfo ? badgeDaysInfoJS(product, statusInfo) : null;
    var countHtml = daysInfo
      ? (daysInfo.days < 0
          ? (function () {
              var due = (product.refresh_history || []).slice().sort().pop();
              var at = product.release_time ? escapeHtmlJS(product.release_time) : '';
              return '<div class="card-featured-count card-featured-count--upcoming" data-product-countdown="' + due + '"' + (at ? ' data-product-countdown-time="' + at + '"' : '') + '>' +
                '<span class="card-featured-count-due">Coming ' + formatDateJS(due) + (at ? ' \u00b7 ' + timeWithUkJS(due, product.release_time) : '') + '</span>' +
                '<span class="product-countdown-clock" data-product-countdown-clock></span></div>';
            })()
          : '<div class="card-featured-count card-featured-count--' + statusInfo.status + '"><span class="card-featured-count-number">' + daysInfo.days + '</span> <span class="card-featured-count-suffix">days ' + daysInfo.suffix + '</span></div>')
      : product.discontinued && launchDateJS(product) && product.discontinued_date
      // Must match featuredCardHtml(): how long a discontinued one was on sale.
      ? '<span class="card-featured-gone"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor" opacity="0.16"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span>Discontinued ' + formatDateJS(product.discontinued_date) + '</span></span><div class="card-featured-count card-featured-count--discontinued">' +
        (datePrecisionJS(launchDateJS(product)) === 'day' && datePrecisionJS(product.discontinued_date) === 'day'
          ? '<span class="card-featured-count-number">' + daysBetweenJS(launchDateJS(product), product.discontinued_date).toLocaleString('en-GB') + '</span> <span class="card-featured-count-suffix">days on sale, '
          : '<span class="card-featured-count-number card-featured-count-number--words">' + lifespanTextJS(launchDateJS(product), product.discontinued_date) + '</span> <span class="card-featured-count-suffix">on sale, ') +
        formatDateJS(String(launchDateJS(product)).slice(0, 7)) + ' \u2013 ' + formatDateJS(String(product.discontinued_date).slice(0, 7)) + '</span></div>'
      : badgeHtmlJS(product, statusInfo);
    var launch = launchDateJS(product);
    var predecessor = product.previous_model && allProducts ? allProducts.filter(function (p) { return p.slug === product.previous_model; })[0] : null;
    var expectedDate = statusInfo && statusInfo.hasCycle && !product.discontinued
      ? new Date(new Date(statusInfo.lastRefresh).getTime() + statusInfo.avgCycleDays * 86400000)
      : null;
    var expectedPassed = expectedDate ? expectedDate.getTime() < Date.now() : false;
    var nextExpected = expectedDate ? expectedDate.toLocaleDateString('en-GB', { year: 'numeric', month: 'short' }) : null;
    // Must match featuredCardHtml() in src/templates.js.
    var isUpcoming = !!(daysInfo && daysInfo.days < 0);
    var newest = sortedHistoryJS(product).slice(-1)[0];
    var extras = newest ? (generationDetailsJS(product)[newest] || {}) : {};
    var detailRows = [];
    if (product.price) detailRows.push('<div class="card-featured-detail"><span class="card-featured-detail-label">Launch price from</span> ' + escapeHtmlJS(formatPriceJS(product.price)) + '</div>');
    if (extras.announced) detailRows.push('<div class="card-featured-detail"><span class="card-featured-detail-label">Announced</span> ' + formatDateJS(extras.announced) + '</div>');
    if (extras.preorder) detailRows.push('<div class="card-featured-detail"><span class="card-featured-detail-label">Pre-orders open</span> ' + formatDateJS(extras.preorder) + '</div>');
    if (launch && !isUpcoming) detailRows.push('<div class="card-featured-detail"><span class="card-featured-detail-label">Launch date</span> ' + formatDateJS(launch) + '</div>');
    if (product.discontinued && product.discontinued_date) {
      // Said in the label above the count when that shows it.
      if (!launch) detailRows.push('<div class="card-featured-detail"><span class="card-featured-detail-label">Discontinued</span> ' + formatDateJS(product.discontinued_date) + '</div>');
    } else if (nextExpected && !isUpcoming) {
      detailRows.push('<div class="card-featured-detail"><span class="card-featured-detail-label">' + (expectedPassed ? 'Refresh was expected' : 'Next refresh expected') + '</span> ' + nextExpected + '</div>');
    }
    if (predecessor) detailRows.push('<div class="card-featured-detail"><span class="card-featured-detail-label">Previous model</span> ' + escapeHtmlJS(predecessor.name) + '</div>');
    return '<article class="card card--featured' + (role ? ' card--role-' + role.kind : '') + '" data-category="' + escapeHtmlJS(product.category) + '"' +
      (turn ? ' data-featured-turn="' + escapeHtmlJS(product.slug) + '"' + (turn.hidden ? ' hidden' : '') : '') + '>' +
      '<a class="card-link" href="/products/' + product.slug + '/">' +
        (role ? '<span class="card-featured-role">' + escapeHtmlJS(role.label) + '</span>' : '') +
        '<span class="card-featured-label">Featured</span>' +
        '<div class="card-name-row">' + productIconJS(product, 42) + '<p class="card-name">' + escapeHtmlJS(product.name) + '</p></div>' +
        countHtml +
        featuredCycleHtmlJS(product, statusInfo, daysInfo) +
        (detailRows.length ? '<div class="card-featured-details">' + detailRows.join('') + '</div>' : '') +
      '</a>' +
      pillJS(product.category) +
    '</article>';
  }

  // Every event; the hero's pick (FactsKit.pickHeroEvent) is made from these.
  function fetchEventsJS() {
    return fetch(window.SUPABASE_URL + '/rest/v1/apple_events?select=*&order=event_date.asc', {
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
    })
      .then(function (res) { return res.json(); })
      .then(function (rows) { return Array.isArray(rows) ? rows : []; })
      .catch(function () { return []; });
  }

  // Must stay in step with siteStats() / siteStatsHtml() in src/templates.js.
  function siteStatsJS(products) {
    var today = new Date().toISOString().slice(0, 10);
    var onSale = products.filter(function (p) { return !p.discontinued; });
    var latest = null;
    onSale.forEach(function (p) {
      (p.refresh_history || []).forEach(function (d) {
        if (d <= today && d !== p.discontinued_date && (!latest || d > latest.date)) latest = { date: d, name: p.name, slug: p.slug };
      });
    });
    // Must match siteStats() in src/templates.js.
    if (latest) {
      var sameDay = onSale.filter(function (p) { return (p.refresh_history || []).indexOf(latest.date) !== -1; })
        .sort(function (a, b) { return a.name.localeCompare(b.name, 'en', { numeric: true }); });
      if (sameDay.length) latest = { date: latest.date, name: sameDay[0].name, slug: sameDay[0].slug, others: sameDay.slice(1).map(function (p) { return p.name; }) };
    }
    return {
      total: products.length,
      onSale: onSale.length,
      discontinued: products.length - onSale.length,
      latest: latest,
      latestDays: latest ? Math.round((new Date(today) - new Date(latest.date)) / 86400000) : null,
    };
  }
  // Must match siteStatsHtml() / liveBarLatestHtml() in src/templates.js:
  // the live tracker, the last tile in the Featured products row.
  function liveBarLatestHtmlJS(latest, days) {
    var others = latest.others || [];
    var name = escapeHtmlJS(latest.name) + (others.length ? ' <span class="live-bar-more" title="' + escapeHtmlJS('Also: ' + others.join(', ')) + '">+' + others.length + '</span>' : '');
    // One product: its page. Several released together ("+2"): the
    // All products list showing just those (?released=, below).
    var href = others.length && latest.date ? '/products/?released=' + escapeHtmlJS(latest.date) : '/products/' + escapeHtmlJS(latest.slug) + '/';
    var lead = days === 0
      ? '<span class="live-tile-latest-count"><strong>New</strong> today</span> <span class="live-tile-latest-text">from Apple</span>'
      : '<span class="live-tile-latest-count"><strong data-count>' + days + '</strong> ' + (days === 1 ? 'day' : 'days') + '</span> <span class="live-tile-latest-text">since Apple\u2019s last release</span>';
    return '<a class="live-tile-latest" href="' + href + '">' + lead + ' <span class="live-tile-latest-name">' + name + ' <span class="live-tile-go" aria-hidden="true">\u2192</span></span></a>';
  }
  function siteStatsHtmlJS(s) {
    if (!s || !s.total) return '';
    var share = s.onSale ? Math.max(3, Math.round((s.onSale / s.total) * 100)) : 0;
    return '<nav class="live-tile" id="site-stats" aria-label="Apple Sunset at a glance">' +
      '<span class="live-tile-sun" aria-hidden="true"></span>' +
      '<p class="live-tile-head"><span class="site-stats-dot" aria-hidden="true"></span>Live tracker</p>' +
      '<a class="live-tile-total" href="/products/"><strong data-count>' + s.total + '</strong> <span>Apple products tracked</span></a>' +
      '<div class="live-tile-pair">' +
      '<a href="/products/?show=current"><strong data-count>' + s.onSale + '</strong> <span>on sale now</span></a>' +
      '<a href="/discontinued/"><strong data-count>' + s.discontinued + '</strong> <span>discontinued</span></a>' +
      '</div>' +
      '<span class="live-tile-split" aria-hidden="true" style="--on:' + share + '%"></span>' +
      (s.latest ? liveBarLatestHtmlJS(s.latest, s.latestDays) : '') +
      '</nav>';
  }

  // Must stay in step with orderedFeatured() in build.js.
  function orderedFeaturedJS(items, orderIds) {
    var featured = items.filter(function (i) { return i.product.featured; });
    var ordered = [];
    orderIds.forEach(function (id) {
      var hit = featured.filter(function (i) { return String(i.product.id) === String(id); })[0];
      if (hit && ordered.indexOf(hit) === -1) ordered.push(hit);
    });
    var rest = featured.filter(function (i) { return ordered.indexOf(i) === -1; }).sort(function (a, b) { return a.product.name.localeCompare(b.product.name); });
    return ordered.concat(rest).slice(0, 3);
  }

  // Whether two bits of markup show the same thing: the same words and
  // links, ignoring spacing (the built page has line breaks between tags,
  // the live markup doesn't), hidden rotation tiles and a ticking clock.
  function sameContentJS(htmlA, htmlB) {
    function digest(html) {
      var box = document.createElement('div');
      box.innerHTML = html;
      Array.prototype.forEach.call(box.querySelectorAll('[hidden], script, [data-countdown-at], [data-countdown-clock], [data-product-countdown-clock]'), function (el) { el.remove(); });
      var links = Array.prototype.map.call(box.querySelectorAll('a[href], img[src]'), function (el) { return el.getAttribute('href') || el.getAttribute('src'); }).join('|');
      return box.textContent.replace(/\s+/g, '') + '#' + links;
    }
    return digest(htmlA) === digest(htmlB);
  }

  var heroCardsSection = document.getElementById('hero-cards');
  if (heroCardsSection && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    var featuredOrderReq = fetch(window.SUPABASE_URL + '/rest/v1/site_content?select=body&id=eq.featured', {
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
    })
      .then(function (res) { return res.json(); })
      .then(function (rows) {
        var ids = JSON.parse((Array.isArray(rows) && rows[0] && rows[0].body) || '[]');
        return Array.isArray(ids) ? ids.map(String) : [];
      })
      .catch(function () { return []; });
    Promise.all([fetchAllProductsJS(), fetchEventsJS(), featuredOrderReq]).then(function (results) {
      heroData = { products: results[0], events: results[1], featuredOrder: results[2] };
      renderHeroCards();
    }).catch(function () {});

    // An event tile changes with the clock (counting down, live, just
    // announced, then gone), so it is redrawn when its stage ends.
    setInterval(function () {
      var eventBox = document.getElementById('hero-event');
      var tile = eventBox && eventBox.querySelector('[data-event-hero]');
      var until = tile ? Number(tile.getAttribute('data-phase-until')) : 0;
      if (heroData && until && Date.now() >= until) renderHeroCards();
    }, 1000);
  }

  // The advertising banner (FactsKit.bannerHtml): its slides take turns,
  // seven seconds each, waiting while the pointer or the keyboard is on
  // the banner or the tab is in the background. The dots and arrows go
  // straight to a slide, and so does a swipe. For a visitor who prefers
  // less motion it only turns when told to.
  (function promoCarousel() {
    var box = document.querySelector('[data-promo]');
    if (!box) return;
    var slides = Array.prototype.slice.call(box.querySelectorAll('[data-promo-slide]'));
    var dots = Array.prototype.slice.call(box.querySelectorAll('[data-promo-go]'));
    if (slides.length < 2) return;
    var MS = 7000;
    var auto = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var at = 0, timer = null, due = 0, left = MS, hovering = false, focused = false, swipedAt = 0;
    function held() { return hovering || focused || document.hidden; }
    function arm() {
      clearTimeout(timer);
      timer = null;
      if (!auto || held()) return;
      due = Date.now() + left;
      timer = setTimeout(function () { show(at + 1); }, left);
    }
    function settle() {
      if (held()) {
        if (timer) { clearTimeout(timer); timer = null; left = Math.max(800, due - Date.now()); }
        box.setAttribute('data-promo-hold', '');
      } else {
        box.removeAttribute('data-promo-hold');
        if (!timer) arm();
      }
    }
    function mark() {
      slides.forEach(function (s, i) {
        s.classList.toggle('is-active', i === at);
        // A slide out of view is hidden (visibility), so its links can't
        // be tabbed to; aria-hidden says the same to a screen reader.
        if (i === at) s.removeAttribute('aria-hidden');
        else s.setAttribute('aria-hidden', 'true');
      });
      dots.forEach(function (d, i) {
        d.classList.toggle('is-active', i === at);
        if (i === at) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
      });
    }
    function show(i) {
      var next = ((i % slides.length) + slides.length) % slides.length;
      if (next !== at) {
        var old = slides[at];
        old.classList.add('is-out');
        setTimeout(function () { old.classList.remove('is-out'); }, 650);
        slides[next].classList.remove('is-out');
        at = next;
        mark();
      }
      left = MS;
      arm();
    }
    box.style.setProperty('--promo-ms', MS + 'ms');
    if (auto) box.setAttribute('data-promo-run', '');
    mark();
    box.addEventListener('click', function (e) {
      // A swipe that ends on the slide is not a click on its link.
      if (Date.now() - swipedAt < 500 && e.target.closest('[data-promo-slide]')) { e.preventDefault(); return; }
      var go = e.target.closest('[data-promo-go]');
      var step = e.target.closest('[data-promo-step]');
      if (go) show(Number(go.getAttribute('data-promo-go')));
      else if (step) show(at + Number(step.getAttribute('data-promo-step')));
    });
    box.addEventListener('mouseenter', function () { hovering = true; settle(); });
    box.addEventListener('mouseleave', function () { hovering = false; settle(); });
    box.addEventListener('focusin', function () { focused = true; settle(); });
    box.addEventListener('focusout', function () { focused = false; settle(); });
    document.addEventListener('visibilitychange', settle);
    box.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') show(at + 1);
      else if (e.key === 'ArrowLeft') show(at - 1);
    });
    var startX = null, startY = null;
    box.addEventListener('touchstart', function (e) {
      var t = e.touches[0];
      startX = t.clientX; startY = t.clientY;
    }, { passive: true });
    box.addEventListener('touchend', function (e) {
      if (startX === null) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - startX, dy = t.clientY - startY;
      startX = null;
      if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      swipedAt = Date.now();
      show(at + (dx < 0 ? 1 : -1));
    }, { passive: true });
    arm();
  })();

  // The live tracker's figures count up from zero as the tile comes into
  // view. Purely decorative: the real figures are in the HTML already.
  // Skipped when the visitor prefers less motion, and when the tile has
  // been on show for a while (counting then would blank figures that
  // are being read).
  (function countUpLiveTile() {
    var tile = document.getElementById('site-stats');
    if (!tile || !heroCardsSection || !window.IntersectionObserver || !window.requestAnimationFrame) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var first = true;
    var io = new IntersectionObserver(function (entries) {
      var showing = entries.some(function (e) { return e.isIntersecting; });
      var late = first && showing && window.performance && performance.now() > 1800;
      first = false;
      if (!showing) return;
      io.disconnect();
      if (late || !tile.isConnected) return;
      var nums = Array.prototype.filter.call(tile.querySelectorAll('[data-count]'), function (n) { return /^\d+$/.test(n.textContent) && Number(n.textContent) >= 10; });
      if (!nums.length) return;
      var targets = nums.map(function (n) { return Number(n.textContent); });
      heroCardsSection.__built = heroCardsSection.innerHTML;
      var start = null;
      function step(now) {
        if (start === null) start = now;
        var k = Math.min((now - start) / 1300, 1);
        var eased = 1 - Math.pow(1 - k, 3);
        nums.forEach(function (n, i) { n.textContent = String(Math.round(targets[i] * eased)); });
        if (k < 1) window.requestAnimationFrame(step);
        else if (tile.isConnected) heroCardsSection.__built = null;
      }
      nums.forEach(function (n) { n.textContent = '0'; });
      window.requestAnimationFrame(step);
    }, { threshold: 0.3 });
    io.observe(tile);
  })();

  var heroData = null;
  // Whether the built page's own script counted this visit towards the
  // featured products' turns (it does when two or more take turns).
  var featuredTurnCounted = !!heroCardsSection && heroCardsSection.querySelectorAll('[data-featured-turn]').length > 1;
  function renderHeroCards() {
    if (!heroData || !Array.isArray(heroData.products)) return;
    {
      var products = heroData.products;
      var activeEvent = window.FactsKit ? window.FactsKit.pickHeroEvent(heroData.events, Date.now()) : null;
      var featuredOrder = heroData.featuredOrder;
      var active = products.filter(function (p) { return !p.discontinued; });
      var withStatus = active
        .map(function (p) { return { product: p, status: computeStatusJS(p) }; })
        .filter(function (i) { return i.status; });
      if (!withStatus.length && !activeEvent) return;

      // Must match build.js: discontinued products can be featured too.
      // Must match build.js: one still to come counts down on the left
      // instead (a release date from today on).
      var todayIso = new Date().toISOString().slice(0, 10);
      var comingSoon = function (p) { return (p.refresh_history || []).some(function (d) { return d >= todayIso; }); };
      var featuredItems = orderedFeaturedJS(withStatus.concat(products.filter(function (p) { return p.discontinued; })
        .map(function (p) { return { product: p, status: null }; })).filter(function (i) { return !comingSoon(i.product); }), featuredOrder);
      // Must match build.js: an unreleased product stays out of the hero
      // unless it has been deliberately featured.
      var todayStr = new Date().toISOString().slice(0, 10);
      var releasedOnly = withStatus.filter(function (i) {
        var dates = i.product.refresh_history || [];
        return !dates.length || !dates.every(function (d) { return d > todayStr; });
      });
      // Must match build.js (heroItems): an Apple Event and the featured
      // products, three boxes at most; with nothing featured, one random
      // pick (the one the page was built with, while it still qualifies).
      // Must match build.js: the featured products in slot order, topped
      // up to three with the most recent releases (nothing still to come).
      var shownFeatured = featuredItems.slice(0, 3);
      // Must match build.js: FactsKit.pickHeroTiles (the most recently
      // updated, the longest wait, and the day's random pick).
      if (!window.FactsKit || !window.FactsKit.pickHeroTiles) return;
      var tileCurrent = releasedOnly.filter(function (i) { return !comingSoon(i.product); });
      var tileEveryone = tileCurrent.concat(products.filter(function (p) { return p.discontinued; }).map(function (p) { return { product: p, status: null }; }));
      var heroItems = window.FactsKit.pickHeroTiles(tileCurrent, tileEveryone, Date.now(), featuredOrder);

      // Must match eventHeroTileHtml() in src/templates.js. The artwork's
      // colour comes from the built tile when it shows the same event (a
      // newly added one keeps the standard violet until the next build).
      var heroEventSection = document.getElementById('hero-event');
      var builtTile = heroEventSection && heroEventSection.querySelector('[data-event-hero][data-tint]');
      var heroTint = activeEvent && builtTile && builtTile.getAttribute('data-tint-for') === String(activeEvent.id || '') ? builtTile.getAttribute('data-tint') : '';
      var boxes = heroItems.length;
      // Must match homePage(): the event box first, then each featured
      // product; two or more boxes stack (intro-hero-cards--stack).
      var eventHtml = activeEvent
        ? window.FactsKit.eventHeroHtml(activeEvent, {
            artSpace: true,
            href: '/events/' + eventSlugJS(activeEvent) + '/',
            tint: heroTint,
            products: products.map(function (p) { return { name: p.name, slug: p.slug }; }),
          })
        : '';
      // Must match homePage(): the Featured tile holds every marked
      // product, one showing (the page's own script chose it before
      // anything was drawn).
      // Whose turn it is comes from this visit's count, read against the
      // list as it is now: a product marked or unmarked in admin joins or
      // leaves the turns straight away, without waiting for a rebuild.
      var showingEl = heroCardsSection.querySelector('[data-featured-turn]:not([hidden])');
      var showing = showingEl ? showingEl.getAttribute('data-featured-turn') : '';
      var cardsHtml = heroItems.map(function (i) {
        if (!i.turns || i.turns.length < 2) return featuredCardHtmlJS(i.product, i.status, products, i.role);
        var visit = NaN;
        try {
          visit = parseInt(localStorage.getItem('as-featured-turn'), 10);
          // The built page had nothing taking turns, so nothing counted
          // this visit: count it here, once.
          if (!featuredTurnCounted) {
            featuredTurnCounted = true;
            visit = isNaN(visit) ? 0 : visit + 1;
            localStorage.setItem('as-featured-turn', String(visit));
          }
        } catch (e) { /* storage off: stay with the one showing */ }
        var keep = !isNaN(visit) ? i.turns[visit % i.turns.length].product.slug
          : i.turns.some(function (t) { return t.product.slug === showing; }) ? showing : i.product.slug;
        return i.turns.map(function (t) { return featuredCardHtmlJS(t.product, t.status, products, t.role, { hidden: t.product.slug !== keep }); }).join('');
      }).join('');
      // Must match heroFeaturedInnerHtml() in src/templates.js.
      var heroHtml = '<div class="hx-head"><h2 class="hx-title tone-h">Featured <span class="tone-2">products.</span></h2><a class="hx-head-link" href="/products/?sort=days-desc">See all longest waits <span aria-hidden="true">&rarr;</span></a></div>' +
        '<div class="hero-stack-cards">' + cardsHtml + siteStatsHtmlJS(siteStatsJS(products)) + '</div>';
      // The event banner, refreshed on its own.
      if (heroEventSection && !sameContentJS(heroEventSection.innerHTML, eventHtml)) {
        keepPlaceJS(function () { heroEventSection.innerHTML = eventHtml; });
      }
      if (!boxes) return;
      // Usually the live tiles say exactly what the built ones do; then
      // nothing is touched, so nothing on the page can move.
      // (While the live tracker's figures are counting up, what the tiles
      // really say is kept in __built: see countUpLiveTile below.)
      if (sameContentJS(heroCardsSection.__built || heroCardsSection.innerHTML, heroHtml)) return;
      keepPlaceJS(function () {
        heroCardsSection.__built = null;
        heroCardsSection.innerHTML = heroHtml;
        heroCardsSection.setAttribute('data-count', String(boxes));
        // Redrawn tiles stand still: their entrance has played already.
        heroCardsSection.setAttribute('data-redrawn', '');
      });
    }
  }

  // Homepage "Did you know?": the build picked today's fact (see
  // FactsKit.pickDailyFact). This re-renders that same fact, found by its
  // key in the live data, with the same FactsKit.dailyFactBoxHtml, so a
  // wording change shows straight away but the fact itself never
  // changes while someone is reading. The re-render replaces the "Draft
  // a post for X" button, so it is revealed and wired again afterwards.
  var factBoxSection = document.getElementById('fact-box');
  var builtFactEl = factBoxSection && factBoxSection.querySelector('[data-fact-key]');
  // Every fact the homepage can show, loaded once: for the redraw below
  // and for "Show another fact".
  var factPoolLoad = null;
  if (builtFactEl && window.FactsKit && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    var factKeyBuilt = builtFactEl.getAttribute('data-fact-key');
    factPoolLoad = Promise.all([
      fetchAllProductsJS(),
      fetch(window.SUPABASE_URL + '/rest/v1/facts?select=*', {
        headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
      }).then(function (res) { return res.json(); }).catch(function () { return []; }),
    ])
      .then(function (results) {
        var products = results[0];
        var published = Array.isArray(results[1]) ? results[1] : [];
        if (!Array.isArray(products) || !products.length) return [];
        // Must match build.js: the same pool, so the same key finds the same fact.
        return window.FactsKit.dailyFactPool(products, published);
      });
    factPoolLoad
      .then(function (pool) {
        var item = pool.filter(function (f) { return f.key === factKeyBuilt; })[0];
        if (!item) return;
        // Nothing to do when the wording is unchanged: redrawing would
        // only hide and re-show its admin button, moving the page twice.
        var fresh = document.createElement('div');
        fresh.innerHTML = window.FactsKit.dailyFactBoxHtml(item, sanitizeRichTextJS);
        var sameText = function (sel) {
          var a = factBoxSection.querySelector(sel), b = fresh.querySelector(sel);
          return (a ? a.textContent.replace(/\s+/g, ' ').trim() : '') === (b ? b.textContent.replace(/\s+/g, ' ').trim() : '') &&
            (a ? a.innerHTML.replace(/\s+/g, ' ').trim() : '') === (b ? b.innerHTML.replace(/\s+/g, ' ').trim() : '');
        };
        if (sameText('.fact-text') && sameText('.fact-subject')) return;
        keepPlaceJS(function () {
          factBoxSection.innerHTML = fresh.innerHTML;
          if (adminSignedIn === true) revealAdminEditLinks(factBoxSection.querySelectorAll('.admin-edit-link'));
        });
        if (adminSignedIn !== true) revealAdminEditLinks(factBoxSection.querySelectorAll('.admin-edit-link'));
        wireTweetButtons(factBoxSection.querySelectorAll('.tweet-btn'));
      })
      .catch(function () {});
  }

  // "Show another fact": a different fact from the same pool, drawn where
  // the day's fact stands. None is repeated until every one has been
  // seen, and a fact held for a later day stays out. The button keeps
  // its place on the screen (facts differ in length), so it can be
  // pressed again without chasing it. Without the live data the button
  // goes to the Facts page.
  if (factBoxSection) {
    var factsSeen = builtFactEl ? [builtFactEl.getAttribute('data-fact-key')] : [];
    var factSwapBusy = false;
    factBoxSection.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-fact-next]') : null;
      if (!btn) return;
      if (!factPoolLoad) { window.location.href = '/facts/'; return; }
      if (factSwapBusy) return;
      factSwapBusy = true;
      btn.setAttribute('aria-busy', 'true');
      factPoolLoad.then(function (pool) {
        var today = new Date().toISOString().slice(0, 10);
        var showing = factBoxSection.querySelector('[data-fact-key]');
        var showingKey = showing ? showing.getAttribute('data-fact-key') : '';
        var open = pool.filter(function (f) { return !(f.pin && f.pin > today) && f.key !== showingKey; });
        if (!open.length) { window.location.href = '/facts/'; return; }
        var unseen = open.filter(function (f) { return factsSeen.indexOf(f.key) === -1; });
        if (!unseen.length) { factsSeen = [showingKey]; unseen = open; }
        var item = unseen[Math.floor(Math.random() * unseen.length)];
        factsSeen.push(item.key);
        var before = btn.getBoundingClientRect().top;
        var hadFocus = document.activeElement === btn;
        factBoxSection.setAttribute('aria-live', 'polite');
        factBoxSection.innerHTML = window.FactsKit.dailyFactBoxHtml(item, sanitizeRichTextJS, { kicker: 'Another fact' });
        // Restart the entrance (see .fact-box--fresh in styles.css).
        factBoxSection.classList.remove('fact-box--fresh');
        void factBoxSection.offsetWidth;
        factBoxSection.classList.add('fact-box--fresh');
        var next = factBoxSection.querySelector('[data-fact-next]');
        if (next) {
          var moved = next.getBoundingClientRect().top - before;
          if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
          if (hadFocus) { try { next.focus({ preventScroll: true }); } catch (err) { next.focus(); } }
        }
        revealAdminEditLinks(factBoxSection.querySelectorAll('.admin-edit-link'));
        wireTweetButtons(factBoxSection.querySelectorAll('.tweet-btn'));
        factSwapBusy = false;
      }).catch(function () { window.location.href = '/facts/'; });
    });
  }

  var galleryStripSection = document.getElementById('gallery-strip');
  if (galleryStripSection && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    fetch(window.SUPABASE_URL + '/rest/v1/gallery_photos?select=*', {
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
    })
      .then(function (res) { return res.json(); })
      .then(function (photos) {
        if (!Array.isArray(photos) || !photos.length) return;
        // Keep the built random picks when they all still exist, so the
        // strip doesn't reshuffle a moment after the page appears.
        var live = photos.map(function (ph) { return '/gallery/' + galleryPhotoSlugJS(ph) + '/'; });
        var built = Array.prototype.map.call(galleryStripSection.querySelectorAll('a.gallery-strip-item'), function (a) { return a.getAttribute('href'); });
        if (built.length && built.length === Math.min(10, photos.length) && built.every(function (h) { return live.indexOf(h) !== -1; })) return;
        var picks = pickRandomJS(photos, 10);
        keepPlaceJS(function () { galleryStripSection.innerHTML = picks.map(galleryStripItemHtmlJS).join(''); });
      })
      .catch(function () {});
  }

  // --- Live refresh: the categories page. Must stay in step with
  // categoryRowHtml() in src/templates.js.

  function categoryRowHtmlJS(category, products) {
    var today = new Date().toISOString().slice(0, 10);
    var current = products.filter(function (p) { return !p.discontinued; });
    var total = products.length;
    var gone = total - current.length;
    var all = [];
    products.forEach(function (p) { (p.refresh_history || []).forEach(function (d) { if (all.indexOf(d) === -1) all.push(d); }); });
    var past = all.filter(function (d) { return d <= today; }).sort();
    var lastDate = past[past.length - 1] || null;
    var toDays = function (a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); };
    var cad = past.length < 2 ? null : { releases: past.length, avg: Math.round(toDays(past[0], past[past.length - 1]) / (past.length - 1)) };
    var sinceLast = lastDate ? toDays(lastDate, today) : null;
    var isNew = sinceLast != null && sinceLast <= 30;

    var latest = 'No releases recorded yet';
    if (lastDate) {
      var names = products.filter(function (p) { return (p.refresh_history || []).indexOf(lastDate) !== -1; })
        .map(function (p) { return p.name; }).sort(function (a, b) { return a.localeCompare(b); });
      var who = names.length > 2 ? names[0] + ' and ' + (names.length - 1) + ' others' : names.join(' and ');
      var ago = '<span class="crow-nowrap">' + (sinceLast === 0 ? 'today' : sinceLast.toLocaleString('en-GB') + ' ' + (sinceLast === 1 ? 'day' : 'days') + ' ago') + '</span>';
      latest = current.length
        ? 'Latest: <strong>' + escapeHtmlJS(who) + '</strong> &middot; ' + ago
        : 'Last release: <strong>' + escapeHtmlJS(who) + '</strong> &middot; <span class="crow-nowrap">' + formatDateJS(lastDate) + '</span>';
    }
    var count = gone === 0 ? pluralJS(total, 'product', 'products')
      : gone === total ? (total === 1 ? '1 product, discontinued' : total + ' products, all discontinued')
      : pluralJS(total, 'product', 'products') + ' &middot; ' + gone + ' discontinued';

    var monthYear = function (ms) { return new Date(ms).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', timeZone: 'UTC' }); };
    var upcoming = [];
    current.forEach(function (p) { (p.refresh_history || []).forEach(function (d) { if (d > today) upcoming.push(d); }); });
    upcoming = upcoming.sort()[0];
    var next;
    if (!current.length) {
      var year = products.map(function (p) { return p.discontinued_date; }).filter(Boolean).sort().pop();
      var ended = products.some(function (p) { return p.last_in_line; });
      next = year ? { kind: 'gone', value: String(year).slice(0, 4), caption: ended ? 'line ended' : 'line discontinued' } : { kind: 'gone', value: ended ? 'Ended' : 'Discontinued', caption: 'whole line' };
    } else if (upcoming) {
      next = { kind: 'coming', value: formatDateJS(upcoming), caption: 'next release' };
    } else if (!cad) {
      next = past.length === 1 ? { kind: 'early', value: 'Only one release', caption: 'so far' } : { kind: 'early', value: 'Too early', caption: 'to tell' };
    } else {
      var due = new Date(lastDate).getTime() + cad.avg * 86400000;
      var why = 'Based on ' + cad.releases + ' release dates, about every ' + pluralJS(cad.avg, 'day', 'days');
      if (due > new Date(today).getTime()) next = { kind: 'next', value: monthYear(due), caption: 'next expected', why: why };
      else if (sinceLast <= cad.avg * 1.25) next = { kind: 'due', value: 'Due now', caption: 'expected ' + monthYear(due), why: why };
      else next = { kind: 'overdue', value: 'Overdue', caption: 'was expected ' + monthYear(due), why: why };
    }
    var nextAt = next.kind === 'coming' ? new Date(upcoming).getTime()
      : next.kind === 'next' || next.kind === 'due' || next.kind === 'overdue' ? new Date(lastDate).getTime() + cad.avg * 86400000 : '';
    var sortData = 'data-name="' + escapeHtmlJS(category) + '" data-search="' + escapeHtmlJS([category].concat(products.map(function (p) { return p.name; })).join(' ')) +
      '" data-line="' + (current.length ? 'current' : 'gone') + '" data-next="' + nextAt + '" data-latest="' + (lastDate ? new Date(lastDate).getTime() : '') + '" data-count="' + total + '"';
    return '<a class="crow" href="/categories/' + slugifyJS(category) + '/" data-category="' + escapeHtmlJS(category) + '" ' + sortData + '>' +
      '<span class="crow-icon">' + categoryIconJS(category, 28) + '</span>' +
      '<span class="crow-main">' +
        '<span class="crow-name">' + escapeHtmlJS(category) + (isNew ? ' <span class="crow-new">New</span>' : '') + '</span>' +
        '<span class="crow-latest">' + latest + '</span>' +
        '<span class="crow-count">' + count + '</span>' +
      '</span>' +
      '<span class="crow-next crow-next--' + next.kind + '"' + (next.why ? ' title="' + escapeHtmlJS(next.why) + '"' : '') + '>' +
        '<span class="crow-next-value">' + escapeHtmlJS(next.value) + '</span><span class="crow-next-caption">' + escapeHtmlJS(next.caption) + '</span></span>' +
    '</a>';
  }

  var categoryList = document.getElementById('category-list');
  var categorySearch = document.getElementById('category-search');
  var categorySort = document.getElementById('category-sort');

  // Filter and order the panels in place, so it works on the built list
  // and again after the live redraw.
  function applyCategoryControlsJS() {
    if (!categoryList) return;
    var query = categorySearch ? categorySearch.value.trim() : '';
    var mode = categorySort ? categorySort.value : 'name';
    var rows = Array.prototype.slice.call(categoryList.querySelectorAll('.crow'));
    var num = function (el, key) { var v = el.getAttribute('data-' + key); return v === '' || v == null ? null : Number(v); };
    var byName = function (a, b) { return a.getAttribute('data-name').localeCompare(b.getAttribute('data-name')); };
    // Lines that have ended, or have no date to go on, always sit last.
    var emptyLast = function (x, y, cmp) { return x == null && y == null ? 0 : x == null ? 1 : y == null ? -1 : cmp(x, y); };
    rows.sort(function (a, b) {
      var r = 0;
      if (mode === 'next') r = emptyLast(num(a, 'next'), num(b, 'next'), function (x, y) { return x - y; });
      else if (mode === 'latest') r = emptyLast(num(a, 'latest'), num(b, 'latest'), function (x, y) { return y - x; });
      else if (mode === 'wait') {
        var ga = a.getAttribute('data-line') === 'gone', gb = b.getAttribute('data-line') === 'gone';
        r = ga !== gb ? (ga ? 1 : -1) : emptyLast(num(a, 'latest'), num(b, 'latest'), function (x, y) { return x - y; });
      } else if (mode === 'count') r = num(b, 'count') - num(a, 'count');
      return r || byName(a, b);
    });
    var shown = 0;
    rows.forEach(function (row) {
      var hit = !query || matchesSearchJS(row.getAttribute('data-search'), query);
      row.hidden = !hit;
      if (hit) shown++;
      categoryList.appendChild(row);
    });
    var none = document.getElementById('category-no-results');
    if (none) none.hidden = shown > 0;
  }
  if (categorySearch) categorySearch.addEventListener('input', applyCategoryControlsJS);
  if (categorySort) categorySort.addEventListener('change', applyCategoryControlsJS);

  if (categoryList && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    fetchAllProductsJS().then(function (products) {
      if (!Array.isArray(products) || !products.length) return;
      var names = [];
      products.forEach(function (p) { if (names.indexOf(p.category) === -1) names.push(p.category); });
      names.sort(function (a, b) { return String(a).localeCompare(String(b)); });
      categoryList.innerHTML = names.map(function (c) {
        return categoryRowHtmlJS(c, products.filter(function (p) { return p.category === c; }));
      }).join('\n');
      refreshCustomIconsInDomJS();
      applyCategoryControlsJS();
    }).catch(function () {});
  }

  // --- Live refresh: any card grid (/products/, /discontinued/, a
  // category page). The grid's data-mode says which products belong.

  var gridSection = document.getElementById('grid');
  if (gridSection && gridSection.getAttribute('data-mode') !== 'gallery' && gridSection.getAttribute('data-mode') !== 'events' && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    fetchAllProductsJS().then(function (products) {
      var mode = gridSection.getAttribute('data-mode') || 'all';
      var categoryName = gridSection.getAttribute('data-category-name');

      var items = products
        .map(function (p) { return { product: p, status: p.discontinued ? null : computeStatusJS(p) }; });

      if (mode === 'discontinued') {
        items = items.filter(function (i) { return i.product.discontinued; })
          .sort(function (a, b) { return new Date(b.product.discontinued_date || 0) - new Date(a.product.discontinued_date || 0); });
      } else if (mode === 'category') {
        // Must match familyOrder in build.js: what is on sale first
        // (newest launch first), then what has gone, most recently
        // discontinued first, so the dates down the list run in order.
        var stamp = function (d) { var t = d ? new Date(d).getTime() : NaN; return isNaN(t) ? -Infinity : t; };
        items = items.filter(function (i) { return i.product.category === categoryName; })
          .sort(function (a, b) {
            var goneA = a.product.discontinued ? 1 : 0, goneB = b.product.discontinued ? 1 : 0;
            if (goneA !== goneB) return goneA - goneB;
            if (goneA) {
              var endA = stamp(a.product.discontinued_date), endB = stamp(b.product.discontinued_date);
              if (endA !== endB) return endB > endA ? 1 : -1;
            }
            var startA = stamp(launchDateJS(a.product)), startB = stamp(launchDateJS(b.product));
            if (startA !== startB) return startB > startA ? 1 : -1;
            return a.product.name.localeCompare(b.product.name);
          });
      } else {
        // Must match productsPageItems in build.js: coming soon (soonest
        // first), on sale (longest wait first), then discontinued.
        var GROUP_RANK = { coming: 0, current: 1, discontinued: 2 };
        var dueOf = function (p) { return (p.refresh_history || []).slice().sort().pop() || ''; };
        items = items.sort(function (a, b) {
          var ga = productGroupJS(a.product, a.status);
          var gb = productGroupJS(b.product, b.status);
          if (ga !== gb) return GROUP_RANK[ga] - GROUP_RANK[gb];
          var aDisc = ga === 'discontinued';
          if (ga === 'coming') {
            var da = dueOf(a.product), db = dueOf(b.product);
            if (da !== db) return da < db ? -1 : 1;
            return a.product.name.localeCompare(b.product.name);
          }
          if (!aDisc) {
            var daysA = a.status ? a.status.daysSince : -Infinity;
            var daysB = b.status ? b.status.daysSince : -Infinity;
            if (daysA !== daysB) return daysB - daysA;
            return a.product.name.localeCompare(b.product.name);
          }
          var discA = a.product.discontinued_date ? new Date(a.product.discontinued_date).getTime() : 0;
          var discB = b.product.discontinued_date ? new Date(b.product.discontinued_date).getTime() : 0;
          if (discA !== discB) return discB - discA;
          return a.product.name.localeCompare(b.product.name);
        });
      }

      if (mode === 'category') {
        var tbodyEl = gridSection.querySelector('tbody') || gridSection;
        var familyProducts = items.map(function (i) { return i.product; });
        var longestLived = longestLifespanJS(familyProducts);
        var familyCycle = familyAvgCycleJS(familyProducts) || 0;
        tbodyEl.innerHTML = items.map(function (i, idx) { return leagueRowHtmlJS(i.product, i.status, idx + 1, isEndOfLineJS(i.product, familyProducts), longestLived, familyCycle); }).join('');

        var timelineSection = document.getElementById('category-timeline-section');
        if (timelineSection) {
          // Family page: every line together, whatever each product page shows.
          var categoryProducts = items.map(function (i) { return Object.assign({}, i.product, { timeline_name: null }); });
          var seedProduct = categoryProducts[0];
          var points = seedProduct ? categoryTimelinePointsJS(seedProduct, categoryProducts) : [];
          if (points.length) {
            timelineSection.style.display = '';
            timelineSection.innerHTML = '<h2 class="tone-h">' + releaseHistoryHeadingJS(seedProduct.category) + '</h2>' + verticalTimelineHtmlJS(seedProduct, categoryProducts);
          } else {
            timelineSection.style.display = 'none';
            timelineSection.innerHTML = '';
          }
        }
      } else {
        gridSection.innerHTML = items.map(function (i) { return cardHtmlJS(i.product, i.status); }).join('');
      }

      // Rebuild any filter bar whose values come from the data.
      var categoryBar = document.querySelector('.filter-bar[data-filter-key="category"]');
      if (categoryBar) {
        var categories = [];
        items.forEach(function (i) { if (categories.indexOf(i.product.category) === -1) categories.push(i.product.category); });
        categories.sort(function (a, b) { return a.localeCompare(b); });
        // Must match the family row in allProductsPage(): an "All" button,
        // then every family, each marked with its line.
        categoryBar.innerHTML = '<button type="button" class="filter-btn active" data-filter-value="all"><span data-family-all-label>All</span> <span class="filter-btn-count">' + items.length + '</span></button>' +
          categories.map(function (c) {
            var count = items.filter(function (i) { return i.product.category === c; }).length;
            return '<button type="button" class="filter-btn" data-filter-value="' + escapeHtmlJS(c) + '" data-line="' + escapeHtmlJS(productLineJS(c)) + '">' + escapeHtmlJS(c) + ' <span class="filter-btn-count">' + count + '</span></button>';
          }).join('');
      }
      if (lineBar) {
        lineBar.querySelectorAll('.line-chip').forEach(function (chip) {
          var line = chip.getAttribute('data-line');
          var count = line === 'all' ? items.length : items.filter(function (i) { return productLineJS(i.product.category) === line; }).length;
          var countEl = chip.querySelector('.line-chip-count');
          if (countEl) countEl.textContent = String(count);
          chip.hidden = line !== 'all' && !count;
        });
      }
      var decadeBar = document.querySelector('.filter-bar[data-filter-key="decade"]');
      if (decadeBar) {
        var decades = [];
        items.forEach(function (i) {
          if (i.product.discontinued_date) {
            var d = Math.floor(new Date(i.product.discontinued_date).getFullYear() / 10) * 10 + 's';
            if (decades.indexOf(d) === -1) decades.push(d);
          }
        });
        decades.sort();
        decadeBar.innerHTML = '<button class="filter-btn active" data-filter-value="all">All <span class="filter-btn-count">(' + items.length + ')</span></button>' +
          decades.map(function (d) {
            var count = items.filter(function (i) { return i.product.discontinued_date && (Math.floor(new Date(i.product.discontinued_date).getFullYear() / 10) * 10 + 's') === d; }).length;
            return '<button class="filter-btn" data-filter-value="' + d + '">' + d + ' <span class="filter-btn-count">(' + count + ')</span></button>';
          }).join('');
      }
      // Keep any filter the visitor already picked, if it still exists.
      var keptFilters = activeFilters;
      activeFilters = {};
      wireFilterBars();
      Object.keys(keptFilters).forEach(function (key) {
        var value = keptFilters[key];
        var bar = document.querySelector('.filter-bar[data-filter-key="' + key + '"]');
        if (!bar || !value || value === 'all') return;
        var hit = Array.prototype.filter.call(bar.querySelectorAll('.filter-btn'), function (b) { return b.getAttribute('data-filter-value') === value; })[0];
        if (!hit) return;
        activeFilters[key] = value;
        bar.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.toggle('active', b === hit); });
      });
      if (lineBar) { showLine(activeLine); updateStatusBarCounts(); }
      applySort(true);
      applyFilters(true);
    }).catch(function () {});
  }

  // --- Live refresh: the gallery grid, a completely separate data
  // source (gallery_photos, not products).

  function dateToTimestampJS(str) {
    if (!str) return '';
    var ms = new Date(str).getTime();
    return isNaN(ms) ? '' : ms;
  }

  // Must stay in step with cdnImage() / galleryCarouselImgHtml() in src/templates.js.
  // Off while Netlify's Image CDN fails every request; same switch as
  // IMAGE_CDN in src/templates.js.
  var IMAGE_CDN = false;

  function cdnImageJS(url, width) {
    if (!IMAGE_CDN || !/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\//.test(url)) return url;
    return '/.netlify/images?url=' + encodeURIComponent(url) + '&w=' + width + '&q=80';
  }

  // Must stay in step with cdnImgHtml() in src/templates.js: the image at
  // the size shown, from Netlify's CDN, or the original if that fails.
  function cdnImgHtmlJS(url, width, attrs, square) {
    var cdn = cdnImageJS(url, width);
    if (cdn === url) return '<img src="' + escapeHtmlJS(url) + '"' + (attrs || '') + '>';
    var src = square ? cdn + '&h=' + width + '&fit=cover' : cdn;
    return '<img src="' + escapeHtmlJS(src) + '" data-full="' + escapeHtmlJS(url) + '" onerror="this.onerror=null;this.src=this.dataset.full"' + (attrs || '') + '>';
  }
  function iconPixelsJS(size) {
    return size <= 40 ? 120 : 240;
  }

  // A gallery photo's smaller copy (sized/<width>/ beside it in storage).
  // Must stay in step with sizedPhotoUrl() in public/facts-kit.js.
  function sizedPhotoUrlJS(url, width) {
    var m = /^(https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/product-images\/)(?!sized\/)([^?#]+)$/.exec(String(url || ''));
    return m ? m[1] + 'sized/' + width + '/' + m[2] : url;
  }

  // Must stay in step with localPhotoPath() in public/facts-kit.js.
  function localPhotoPathJS(url, width) {
    var m = /^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/product-images\/(?!sized\/)([^?#]+)$/.exec(String(url || ''));
    return m ? '/photos/' + width + '/' + m[1].replace(/\.[a-z0-9]+$/i, '') + '.jpg' : null;
  }

  // Photos the build copied onto this site: the ones the built page shows
  // from /photos/. Read once, before any redraw replaces them. A photo
  // added since the build isn't there yet, so it loads from Supabase.
  var servedPhotosJS = null;
  function photoSrcJS(url, width) {
    if (!servedPhotosJS) {
      servedPhotosJS = {};
      Array.prototype.forEach.call(document.querySelectorAll('img[data-full]'), function (img) {
        if ((img.getAttribute('src') || '').indexOf('/photos/') === 0) servedPhotosJS[img.getAttribute('data-full')] = true;
      });
    }
    return servedPhotosJS[url] ? localPhotoPathJS(url, width) : sizedPhotoUrlJS(url, width);
  }

  // Must stay in step with photoImgHtml() in src/templates.js.
  function photoImgHtmlJS(url, attrs) {
    var small = photoSrcJS(url, 800);
    if (small === url) return '<img src="' + escapeHtmlJS(url) + '"' + (attrs || '') + '>';
    return '<img src="' + escapeHtmlJS(small) + '" data-full="' + escapeHtmlJS(url) + '" onerror="this.onerror=null;this.src=this.dataset.full"' + (attrs || '') + '>';
  }

  // Must stay in step with galleryCarouselImgHtml() in src/templates.js.
  function galleryCarouselImgHtmlJS(url, alt, index) {
    var small = photoSrcJS(url, 800);
    var load = index === 0 ? ' fetchpriority="high"' : ' loading="lazy"';
    if (small === url) return '<img src="' + escapeHtmlJS(url) + '" data-full="' + escapeHtmlJS(url) + '" alt="' + escapeHtmlJS(alt) + '"' + load + ' decoding="async">';
    var medium = photoSrcJS(url, 1600);
    return '<img src="' + escapeHtmlJS(medium) + '" srcset="' + escapeHtmlJS(small) + ' 800w, ' + escapeHtmlJS(medium) + ' 1600w" sizes="(max-width: 700px) 100vw, 640px" data-full="' + escapeHtmlJS(url) + '" alt="' + escapeHtmlJS(alt) + '"' + load + ' decoding="async" onerror="this.onerror=null;this.removeAttribute(\'srcset\');this.src=this.dataset.full">';
  }

  // Must stay in step with tileLoading() in src/templates.js.
  function tileLoadingJS(index, first) {
    if (index === 0 && first) return ' fetchpriority="high"';
    return index < 3 ? '' : ' loading="lazy"';
  }

  // Whole sentences only. Must stay in step with storyPreview() in
  // src/templates.js.
  function storyPreviewJS(story) {
    var max = 160;
    var text = String(story || '').replace(/\s+/g, ' ').trim();
    if (text.length <= max) return text;
    var ends = /[.!?]+["'\u2019\u201d)]*(?= |$)/g;
    var shown = '';
    var start = 0;
    var m;
    while ((m = ends.exec(text))) {
      var end = m.index + m[0].length;
      var lastWord = text.slice(start, m.index).split(' ').pop();
      var atEnd = end >= text.length;
      if (!atEnd && (/^(?:St|Mr|Mrs|Ms|Dr|Jr|Sr|No|vs|approx|Mt|Rd|[A-Z]|[a-z]\.[a-z]|e\.g|i\.e)$/i.test(lastWord) || !/^ ["'\u2018\u201c(]?(?:[A-Z0-9]|i[A-Z])/.test(text.slice(end)))) continue;
      var sentence = text.slice(start, end);
      if (shown && (shown + sentence).length > max) break;
      shown += sentence;
      start = end;
    }
    return shown ? shown.trim() : text;
  }

  // Must stay in step with galleryImageAlt() in src/templates.js.
  function galleryImageAltJS(displayName, photo, index, total) {
    var place = [photo.location, photo.country].filter(Boolean).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ');
    return displayName + (total > 1 ? ' \u2014 photo ' + (index + 1) + ' of ' + total : '') + (place ? ', ' + place : '');
  }

  function galleryPhotoImagesJS(photo) {
    if (photo.image_urls && photo.image_urls.length) return photo.image_urls;
    return photo.image_url ? [photo.image_url] : [];
  }

  function galleryStripItemHtmlJS(photo) {
    var displayName = photo.caption || (photo.tags && photo.tags[0]) || 'Untitled photo';
    var images = galleryPhotoImagesJS(photo);
    // Must stay in step with galleryStripItemHtml() in src/templates.js.
    var media = images.length > 1
      ? '<span class="gallery-strip-mosaic' + (images.length === 2 ? ' gallery-strip-mosaic--two' : '') + '"><span class="gallery-strip-main">' + photoImgHtmlJS(images[0], ' alt="' + escapeHtmlJS(displayName) + '" loading="lazy"') + '</span><span class="gallery-strip-side' + (images.length === 2 ? ' gallery-strip-side--one' : '') + '">' +
        images.slice(1, 3).map(function (u) { return '<span class="gallery-strip-thumb">' + photoImgHtmlJS(u, ' alt="" loading="lazy"') + '</span>'; }).join('') +
        (images.length > 3 ? '<span class="gallery-strip-more">+' + (images.length - 3) + '</span>' : '') + '</span></span>'
      : '<span class="gallery-strip-single">' + (images[0] ? photoImgHtmlJS(images[0], ' alt="' + escapeHtmlJS(displayName) + '" loading="lazy"') : '') + '</span>';
    var tags = (photo.tags || []).slice().sort(function (a, b) { return a.localeCompare(b); }).slice(0, 3).map(function (t) {
      return '<span class="pill pill--tag">' + escapeHtmlJS(t) + '</span>';
    }).join('');
    var count = images.length > 1 ? '<span class="gallery-strip-count">' + images.length + ' photos</span>' : '';
    return '<a class="gallery-strip-item" href="/gallery/' + galleryPhotoSlugJS(photo) + '/">' +
      '<span class="gallery-strip-media">' + media + count + '</span>' +
      '<span class="gallery-strip-caption album-title">' + keepAppleNamesJS(escapeHtmlJS(displayName)) + '</span>' +
      (tags ? '<span class="gallery-strip-pills">' + tags + '</span>' : '') + '</a>';
  }

  function galleryTagLinkJS(value, extraClass) {
    return '<a class="pill' + (extraClass ? ' ' + extraClass : '') + '" href="/gallery/?search=' + encodeURIComponent(value) + '">' + escapeHtmlJS(value) + '</a>';
  }

  function galleryTagsHtmlJS(photo, singleRow) {
    var sortedTags = (photo.tags || []).slice().sort(function (a, b) { return a.localeCompare(b); });
    var placePills = [];
    if (photo.location) placePills.push(galleryTagLinkJS(photo.location, 'pill--location'));
    if (photo.country) placePills.push(galleryTagLinkJS(photo.country, 'pill--location'));
    var placeHtml = placePills.join('');
    var tagPills = sortedTags.map(function (t) { return galleryTagLinkJS(t); }).join('');
    if (singleRow) {
      var all = placeHtml + tagPills;
      return all ? '<div class="gallery-tags"><div class="gallery-tags-row">' + all + '</div></div>' : '';
    }
    var rows = [];
    if (tagPills) rows.push('<div class="gallery-tags-row">' + tagPills + '</div>');
    if (placeHtml) rows.push('<div class="gallery-tags-row">' + placeHtml + '</div>');
    return rows.length ? '<div class="gallery-tags">' + rows.join('') + '</div>' : '';
  }

  function galleryPhotoCardHtmlJS(photo, index) {
    var i = typeof index === 'number' ? index : 99;
    var displayName = photo.caption || (photo.tags && photo.tags[0]) || 'Untitled photo';
    var searchText = [photo.caption, photo.story, photo.location, photo.country].concat(photo.tags || []).filter(Boolean).join(' ').toLowerCase();
    var images = galleryPhotoImagesJS(photo);
    var tagsHtml = galleryTagsHtmlJS(photo);
    var footer = tagsHtml ? '<div class="gallery-card-footer">' + tagsHtml + '</div>' : '';
    // Must stay in step with galleryPhotoCardHtml() in src/templates.js.
    var media = images.length > 1
      ? '<span class="gallery-strip-mosaic' + (images.length === 2 ? ' gallery-strip-mosaic--two' : '') + '">' +
          '<span class="gallery-strip-main">' + photoImgHtmlJS(images[0], ' alt="' + escapeHtmlJS(displayName) + '"' + tileLoadingJS(i, true)) + '</span>' +
          '<span class="gallery-strip-side' + (images.length === 2 ? ' gallery-strip-side--one' : '') + '">' +
            images.slice(1, 3).map(function (u) { return '<span class="gallery-strip-thumb">' + photoImgHtmlJS(u, ' alt=""' + tileLoadingJS(i)) + '</span>'; }).join('') +
            (images.length > 3 ? '<span class="gallery-strip-more">+' + (images.length - 3) + '</span>' : '') +
          '</span></span>' +
          '<span class="gallery-strip-count">' + images.length + ' photos</span>'
      : (images[0] ? photoImgHtmlJS(images[0], ' alt="' + escapeHtmlJS(displayName) + '"' + tileLoadingJS(i, true)) : '');
    return '<article class="card" data-date="' + dateToTimestampJS(photo.date_taken) + '" data-created="' + dateToTimestampJS(photo.created_at) + '" data-search="' + escapeHtmlJS(searchText) + '">' +
      '<a class="card-link" href="/gallery/' + galleryPhotoSlugJS(photo) + '/">' +
        '<div class="card-image">' + media + '</div>' +
        '<p class="card-name album-title">' + keepAppleNamesJS(escapeHtmlJS(displayName)) + '</p>' +
        (photo.date_taken ? '<p class="card-meta">' + formatDateJS(photo.date_taken) + '</p>' : '') +
        (photo.story ? '<p class="card-story">' + escapeHtmlJS(storyPreviewJS(photo.story)) + '</p>' : '') +
      '</a>' +
      footer +
    '</article>';
  }

  // Must match eventArchiveCardHtml() in templates.js.
  // tints: { event page address: '#rrggbb' }, read from the built tiles.
  function eventArchiveCardHtmlJS(event, productByName, tints) {
    var dateText = [formatDateJS(event.event_date), event.event_time].filter(Boolean).join(' \u00b7 ');
    var products = (event.announced_products || []).map(function (p) { return typeof p === 'string' ? { name: p, featured: false } : p; });
    var featured = products.filter(function (p) { return p.featured; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var rest = products.filter(function (p) { return !p.featured; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var shown = featured.concat(rest).slice(0, 10).sort(function (a, b) { return a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }); });
    var remaining = products.length - shown.length;
    var tags = shown.map(function (p) {
      var match = productByName[p.name.toLowerCase()];
      return match
        ? '<a class="pill pill--link" href="/products/' + match.slug + '/">' + escapeHtmlJS(p.name) + '</a>'
        : '<span class="pill">' + escapeHtmlJS(p.name) + '</span>';
    }).join('') + (remaining > 0 ? '<span class="pill pill--muted">+' + remaining + ' more</span>' : '');
    // Must match eventArchiveCardHtml() in src/templates.js.
    var inner = '<div class="event-card-head"><p class="card-name event-card-title">' + keepAppleNamesJS(escapeHtmlJS(event.heading)) + '</p>' +
      (dateText ? '<p class="card-meta event-card-date">' + escapeHtmlJS(dateText) + '</p>' : '') + '</div>' +
      '<div class="card-image">' + (event.image_url ? cdnImgHtmlJS(event.image_url, 800, ' alt="" loading="lazy"') : '') + '</div>';
    var searchText = [event.heading, dateText].concat(products.map(function (p) { return p.name; })).filter(Boolean).join(' ');
    var href = '/events/' + eventSlugJS(event) + '/';
    var tint = tints && /^#[0-9a-f]{6}$/i.test(tints[href] || '') ? tints[href] : '';
    // Still to come: a clock at the foot of the tile (facts-kit.js).
    var clock = window.FactsKit && window.FactsKit.eventCardCountdownHtml ? window.FactsKit.eventCardCountdownHtml(event, href) : '';
    return '<article class="card card--event-archive' + (tint ? ' card--tinted" style="--tint: ' + tint : '') + '" data-search="' + escapeHtmlJS(searchText.toLowerCase()) + '"><a class="card-link" href="' + href + '">' + inner + '</a>' + (tags ? '<div class="gallery-tags"><div class="gallery-tags-row">' + tags + '</div></div>' : '') + clock + '</article>';
  }

  if (gridSection && gridSection.getAttribute('data-mode') === 'events' && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    Promise.all([
      fetch(window.SUPABASE_URL + '/rest/v1/apple_events?select=*&order=event_date.desc', {
        headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
      }).then(function (res) { return res.json(); }),
      fetchAllProductsJS().catch(function () { return []; }),
    ])
      .then(function (results) {
        var events = results[0];
        if (!Array.isArray(events)) return;
        // Announced products we track link straight to their pages.
        var productByName = {};
        (Array.isArray(results[1]) ? results[1] : []).forEach(function (p) { if (p && p.name && p.slug) productByName[p.name.toLowerCase()] = p; });
        // Each tile's colour comes from its artwork, worked out by the
        // build: carried over from the built tiles (a new event, not yet
        // built, keeps the standard violet).
        var tints = {};
        Array.prototype.forEach.call(gridSection.querySelectorAll('article.card--tinted'), function (card) {
          var link = card.querySelector('a.card-link');
          if (link) tints[link.getAttribute('href')] = card.style.getPropertyValue('--tint').trim();
        });
        gridSection.innerHTML = events.map(function (event) { return eventArchiveCardHtmlJS(event, productByName, tints); }).join('');
        var noEvents = document.getElementById('no-events');
        if (noEvents) noEvents.style.display = events.length ? 'none' : '';
      })
      .catch(function () {});
  }

  // Facts page: every fact published to the homepage, newest first, from
  // the same code the build uses (facts-kit.js).
  var factsListSection = document.getElementById('facts-list');
  var factsSearch = document.getElementById('facts-search');

  // One search for every month: hides facts that don't match, then any
  // month, year or "More facts" left empty.
  function applyFactsSearchJS() {
    if (!factsListSection) return;
    var query = factsSearch ? factsSearch.value.trim() : '';
    // The Facts page keeps months before the latest two out of sight
    // until someone searches, so a search still finds any fact.
    factsListSection.classList.toggle('is-searching', !!query);
    var shown = 0;
    factsListSection.querySelectorAll('.fact-card').forEach(function (cardEl) {
      var hit = !query || matchesSearchJS(cardEl.getAttribute('data-search') || cardEl.textContent, query);
      cardEl.hidden = !hit;
      if (hit) shown++;
    });
    factsListSection.querySelectorAll('.facts-month').forEach(function (group) {
      group.hidden = !group.querySelector('.fact-card:not([hidden])');
    });
    factsListSection.querySelectorAll('.facts-year').forEach(function (group) {
      group.hidden = !group.querySelector('.facts-month:not([hidden])');
    });
    var none = document.getElementById('facts-no-results');
    if (none) none.hidden = !query || shown > 0;
  }
  if (factsSearch) factsSearch.addEventListener('input', applyFactsSearchJS);
  if (factsListSection && window.FactsKit && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    Promise.all([
      fetch(window.SUPABASE_URL + '/rest/v1/facts?select=*&order=created_at.desc', {
        headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
      }).then(function (res) { return res.json(); }),
      fetchAllProductsJS().catch(function () { return []; }),
    ])
      .then(function (results) {
        var facts = results[0];
        if (!Array.isArray(facts)) return;
        // Must match factsPage(): the same pool, dated from the build's
        // diary of homepage facts, with today's first.
        var history = [];
        try { history = JSON.parse(factsListSection.getAttribute('data-history') || '[]'); } catch (err) { history = []; }
        // The Facts page: the latest months (data-recent-months); a month's
        // own page: that month (data-only-month). Must match src/templates.js.
        var html = window.FactsKit.factsPageHtml(facts, Array.isArray(results[1]) ? results[1] : [], {
          todayKey: factsListSection.getAttribute('data-today-key') || '',
          history: history,
          recentMonths: Number(factsListSection.getAttribute('data-recent-months')) || 0,
          onlyMonth: factsListSection.getAttribute('data-only-month') || '',
        });
        factsListSection.innerHTML = html;
        var noFacts = document.getElementById('no-facts');
        if (noFacts) noFacts.style.display = html ? 'none' : '';
        applyFactsSearchJS();
      })
      .catch(function () {});
  }

  if (gridSection && gridSection.getAttribute('data-mode') === 'gallery' && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    fetch(window.SUPABASE_URL + '/rest/v1/gallery_photos?select=*&order=created_at.desc', {
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
    })
      .then(function (res) { return res.json(); })
      .then(function (photos) {
        if (!Array.isArray(photos)) return;
        var fresh = photos.map(galleryPhotoCardHtmlJS).join('');
        // Unchanged since the page was built: leave it, so photos already
        // loading or loaded aren't thrown away and fetched again.
        if (sameCardsJS(gridSection, fresh)) return;
        gridSection.innerHTML = fresh;
        applySort(true);
        applyFilters(true);
      })
      .catch(function () {});
  }

  // Whether the cards in html say and show the same as those on the page,
  // whatever order they're in now (spacing between tags ignored, as the
  // build and this file lay out the same markup slightly differently).
  function sameCardsJS(container, html) {
    var temp = document.createElement('div');
    temp.innerHTML = html;
    function sigs(root) {
      return Array.prototype.map.call(root.querySelectorAll('article.card'), function (card) {
        var link = card.querySelector('a');
        return [link ? link.getAttribute('href') : '', card.getAttribute('data-date'), card.getAttribute('data-created'), card.getAttribute('data-search'),
          card.textContent.replace(/\s+/g, '')].concat(Array.prototype.map.call(card.querySelectorAll('img'), function (img) {
          // data-full: the photo itself, whichever copy ended up showing.
          return img.getAttribute('data-full') || img.getAttribute('src');
        })).join('|');
      }).sort();
    }
    var a = sigs(container);
    var b = sigs(temp);
    return a.length === b.length && a.every(function (x, n) { return x === b[n]; });
  }

  // --- Live refresh: a single gallery photo page, matched by its URL id.

  var galleryPhotoPageEl = document.querySelector('.gallery-photo-page');
  if (galleryPhotoPageEl && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    var galleryPathParts = window.location.pathname.split('/').filter(Boolean);
    var idFromUrl = galleryPathParts[galleryPathParts.length - 1];
    fetch(window.SUPABASE_URL + '/rest/v1/gallery_photos?select=*&order=created_at.desc', {
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
    })
      .then(function (res) { return res.json(); })
      .then(function (photos) {
        if (!Array.isArray(photos)) return;
        var index = photos.findIndex(function (p) { return galleryPhotoSlugJS(p) === idFromUrl; });
        if (index === -1) index = photos.findIndex(function (p) { return p.id === idFromUrl; });
        var photo = photos[index];
        if (!photo) return;
        var prevPhoto = index > 0 ? photos[index - 1] : null;
        var nextPhoto = index < photos.length - 1 ? photos[index + 1] : null;
        var displayName = photo.caption || (photo.tags && photo.tags[0]) || 'Untitled photo';
        var images = galleryPhotoImagesJS(photo);
        // Keep the carousel (and the photo being viewed) when the photos
        // haven't changed; otherwise rebuild it with the same markup the
        // build writes (galleryCarouselImgHtml in src/templates.js).
        var oldImages = galleryPhotoPageEl.querySelector('.gallery-photo-images');
        var oldFulls = oldImages ? Array.prototype.map.call(oldImages.querySelectorAll('img'), function (img) { return img.getAttribute('data-full') || img.getAttribute('src'); }) : [];
        var sameImages = oldImages && oldFulls.join('\n') === images.join('\n');
        var keptIndex = window.GalleryViewer ? window.GalleryViewer.currentIndex(galleryPhotoPageEl) : 0;
        var imagesHtml = images.map(function (url, i) { return galleryCarouselImgHtmlJS(url, galleryImageAltJS(displayName, photo, i, images.length), i); }).join('');
        var mailtoHref = 'mailto:infoswiper@yahoo.com?subject=' + encodeURIComponent('Can I use this photo? \u2014 ' + displayName) + '&body=' + encodeURIComponent('Hi, I\'d like to ask about using this photo:\n' + window.location.href);
        galleryPhotoPageEl.innerHTML =
          '<div class="gallery-photo-header">' +
            '<div class="page-header-row">' +
              '<h1 class="tone-plain tone-caps">' + keepAppleNamesJS(escapeHtmlJS(displayName)) + '</h1>' +
              '<a class="admin-edit-link" data-admin-href="/admin/?editPhoto=' + photo.id + '" data-admin-label="Edit" style="display:none;"></a>' +
            '</div>' +
            (photo.date_taken ? '<p class="gallery-photo-date">' + formatDateJS(photo.date_taken) + '</p>' : '') +
            (photo.story ? '<p class="gallery-photo-story">' + escapeHtmlJS(photo.story) + '</p>' : '') +
            galleryTagsHtmlJS(photo, true) +
          '</div>' +
          '<div class="gallery-photo-images"></div>' +
          '<div class="gallery-photo-copyright">' +
            '<p>These photos are my own property. <a href="/photo-licence/">Photo licence</a></p>' +
            '<a class="intro-cta" href="' + mailtoHref + '">Request to use photo</a>' +
          '</div>' +
          '<div class="gallery-photo-nav">' +
            (prevPhoto ? '<a href="/gallery/' + galleryPhotoSlugJS(prevPhoto) + '/" class="gallery-nav-link">&larr; Previous</a>' : '<span></span>') +
            '<a href="/gallery/" class="gallery-nav-link">Full Gallery</a>' +
            (nextPhoto ? '<a href="/gallery/' + galleryPhotoSlugJS(nextPhoto) + '/" class="gallery-nav-link">Next &rarr;</a>' : '<span></span>') +
          '</div>';
        var imagesSlot = galleryPhotoPageEl.querySelector('.gallery-photo-images');
        if (sameImages) {
          imagesSlot.replaceWith(oldImages);
        } else {
          imagesSlot.innerHTML = imagesHtml;
          if (window.GalleryViewer) {
            window.GalleryViewer.init(galleryPhotoPageEl);
            window.GalleryViewer.goTo(galleryPhotoPageEl, Math.min(keptIndex, images.length - 1));
          }
        }
        document.title = 'Apple Sunset Gallery: ' + displayName;
        revealAdminEditLinks(galleryPhotoPageEl.querySelectorAll('.admin-edit-link'));
      })
      .catch(function () {});
  }

  // --- Live refresh: a single product page, matched by its URL slug.
  // Fetches everything so "Replaced by" can link to the successor.

  var productPageEl = document.querySelector('.product-page');
  if (productPageEl && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    var pathParts = window.location.pathname.split('/').filter(Boolean);
    var slugFromUrl = pathParts[pathParts.length - 1];
    Promise.all([
      fetchAllProductsJS(),
      fetch(window.SUPABASE_URL + '/rest/v1/gallery_photos?select=*', {
        headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
      }).then(function (res) { return res.json(); }).catch(function () { return []; }),
    ])
      .then(function (results) {
        var products = results[0];
        var galleryPhotos = Array.isArray(results[1]) ? results[1] : [];
        var bySlug = {};
        products.forEach(function (p) { bySlug[p.slug] = p; });
        var product = bySlug[slugFromUrl];
        if (!product) return;
        var status = product.discontinued ? null : computeStatusJS(product);
        var builtPromo = productPageEl.querySelector('[data-product-promo]');
        productPageEl.innerHTML = productBodyHtmlJS(product, status, bySlug, galleryPhotos);
        var promoBox = productPageEl.querySelector('[data-product-promo]');
        // Kept only while the product is on sale: one discontinued since
        // the page was built loses its banner here, ahead of the rebuild.
        if (builtPromo && promoBox && !product.discontinued) promoBox.parentNode.replaceChild(builtPromo, promoBox);
        wireWaitButtons(productPageEl.querySelectorAll('.wait-btn'));
        alignKeyFacts();
        revealAdminEditLinks(productPageEl.querySelectorAll('.admin-edit-link'));
        // The re-render replaces the button, so its click handler must be
        // attached again or it shows but does nothing.
        wireTweetButtons(productPageEl.querySelectorAll('.tweet-btn'));
        // Must match the title productPage() builds: search engines run
        // this script too, so a different title here would replace it.
        var titleDays = status ? badgeDaysInfoJS(product, status) : null;
        if (lastProductSeoJS) document.title = lastProductSeoJS.title;
        else document.title = product.discontinued
          ? 'Apple Sunset: ' + product.name + ' \u2013 discontinued' + (product.discontinued_date ? ' ' + formatDateJS(product.discontinued_date) : '')
          : status && status.daysSince < 0
          ? 'Apple Sunset: ' + product.name + ' \u2013 coming ' + formatDateJS((product.refresh_history || []).slice().sort().pop())
          : status
          ? 'Apple Sunset: ' + product.name + ' \u2013 ' + pluralJS(titleDays ? titleDays.days : status.daysSince, 'day', 'days') + ' since the last update'
          : 'Apple Sunset: ' + product.name;
      })
      .catch(function () {});
  }

  // --- About page: fetch the latest content on load.

  var aboutSection = document.querySelector('.about-page');
  if (aboutSection && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
    fetch(window.SUPABASE_URL + '/rest/v1/site_content?id=eq.about&select=*', {
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + window.SUPABASE_ANON_KEY },
    })
      .then(function (res) { return res.json(); })
      .then(function (rows) {
        var data = rows && rows[0];
        if (!data) return;
        var heading = aboutSection.querySelector('h1');
        if (heading && data.heading) heading.innerHTML = twoToneJS(escapeHtmlJS(data.heading));
        var bodyEl = aboutSection.querySelector('.about-body');
        if (bodyEl && data.body) {
          bodyEl.innerHTML = '';
          data.body.split('\n\n').filter(Boolean).forEach(function (para) {
            var p = document.createElement('p');
            p.textContent = para;
            bodyEl.appendChild(p);
          });
        }
        if (data.image_url) {
          var imageWrap = aboutSection.querySelector('.about-image');
          if (imageWrap) {
            var img = imageWrap.querySelector('img');
            if (img) img.src = data.image_url;
          } else {
            imageWrap = document.createElement('div');
            imageWrap.className = 'about-image';
            var newImg = document.createElement('img');
            newImg.src = data.image_url;
            newImg.alt = '';
            imageWrap.appendChild(newImg);
            aboutSection.insertBefore(imageWrap, bodyEl);
          }
        }
      })
      .catch(function () {});
  }

  // --- Two small enhancements, both skipped when they can't help ---

  // Start fetching a product page as soon as the pointer lands on its
  // link, so the click feels instant. Each URL is only ever queued once,
  // and it is skipped on slow or metered connections.
  (function prefetchOnHover() {
    var conn = navigator.connection;
    if (conn && (conn.saveData || /2g/.test(conn.effectiveType || ''))) return;
    var done = {};
    document.addEventListener('pointerover', function (e) {
      var link = e.target.closest && e.target.closest('a[href^="/products/"], a[href^="/categories/"]');
      if (!link || done[link.href] || link.origin !== window.location.origin) return;
      done[link.href] = true;
      var hint = document.createElement('link');
      hint.rel = 'prefetch';
      hint.href = link.href;
      document.head.appendChild(hint);
    }, { passive: true });
  })();

  // Count the headline number up on arrival. Purely decorative: the real
  // number is already in the HTML, so it is correct before this runs and
  // if this never runs at all.
  (function countUpHeroNumber() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var el = document.querySelector('.days-hero-number');
    if (!el) return;
    var target = parseInt(el.textContent.replace(/[^0-9]/g, ''), 10);
    if (!target || target < 10) return;
    var duration = 650;
    var start = null;
    function step(now) {
      if (start === null) start = now;
      var progress = Math.min((now - start) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(target * eased));
      if (progress < 1) window.requestAnimationFrame(step);
      else el.textContent = String(target);
    }
    window.requestAnimationFrame(step);
  })();


  // The menu button on narrow screens. The nav works without this: the
  // markup is a plain list of links, and the button is only shown by
  // CSS on small viewports.
  (function navToggle() {
    var btn = document.getElementById('nav-toggle');
    var nav = document.getElementById('site-nav');
    if (!btn || !nav) return;
    btn.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      // One thing open at a time: the menu takes over from the search.
      var search = document.querySelector('.site-search.is-open');
      var searchBtn = document.getElementById('search-toggle');
      if (open && search) {
        search.classList.remove('is-open');
        if (searchBtn) searchBtn.setAttribute('aria-expanded', 'false');
      }
    });
    // Tapping a link closes it, and so does Escape.
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) {
        nav.classList.remove('is-open');
        btn.setAttribute('aria-expanded', 'false');
      }
    });
    // So does a tap anywhere else on the page, as with the search.
    document.addEventListener('click', function (e) {
      if (!nav.classList.contains('is-open')) return;
      if (nav.contains(e.target) || btn.contains(e.target)) return;
      nav.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) {
        nav.classList.remove('is-open');
        btn.setAttribute('aria-expanded', 'false');
        btn.focus();
      }
    });
  })();


  // Countdown clock. The server already rendered the number of days, so
  // this only upgrades it to days, hours and minutes and keeps it ticking.

  // Works out the exact moment to count down to. An event's time is typed
  // as free text such as "10am PT", so read the hour and time zone from it
  // and convert to a real instant; every visitor then sees the countdown
  // in their own local time. Products, and anything without a readable
  // time, land at 8am local, when stores open on a launch day.
  var ZONES = {
    PT: 'America/Los_Angeles', PST: 'America/Los_Angeles', PDT: 'America/Los_Angeles',
    MT: 'America/Denver', MST: 'America/Denver', MDT: 'America/Denver',
    CT: 'America/Chicago', CST: 'America/Chicago', CDT: 'America/Chicago',
    ET: 'America/New_York', EST: 'America/New_York', EDT: 'America/New_York',
    UK: 'Europe/London', BST: 'Europe/London', GMT: 'UTC', UTC: 'UTC',
    CET: 'Europe/Paris', CEST: 'Europe/Paris'
  };
  function zoneOffsetMs(zone, utcMs) {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(new Date(utcMs));
    var v = {};
    parts.forEach(function (p) { v[p.type] = p.value; });
    var asUtc = Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour % 24, +v.minute, +v.second);
    return asUtc - utcMs;
  }
  // Must match timeWithUk() in src/templates.js: a time set in another
  // zone gets the UK time after it, "9am ET (2pm UK)"; a GMT one becomes
  // "8am UK". Escaped.
  function timeWithUkJS(dateStr, timeText) {
    var safe = escapeHtmlJS(timeText || '');
    var z = /([A-Za-z]{2,4})\s*$/.exec(String(timeText || ''));
    var zone = z ? z[1].toUpperCase() : '';
    var ukZone = zone === 'GMT' || zone === 'BST' || zone === 'UTC';
    if (!timeText || !ZONES || !ZONES[zone] || zone === 'UK' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return safe;
    var ms = countdownTarget(dateStr, timeText);
    if (isNaN(ms)) return safe;
    try {
      var parts = {};
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' })
        .formatToParts(new Date(ms)).forEach(function (p) { parts[p.type] = p.value; });
      var h = +parts.hour % 24, min = +parts.minute;
      var clock = (h % 12 || 12) + (min ? ':' + String(min).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm');
      var sameDay = parts.year + '-' + parts.month + '-' + parts.day === dateStr;
      var uk = clock + (sameDay ? '' : ' ' + parts.weekday) + ' UK';
      // A GMT (or UTC, BST) time reads as UK time, "8am UK".
      return ukZone ? escapeHtmlJS(uk) : safe + ' (' + uk + ')';
    } catch (e) { return safe; }
  }

  function countdownTarget(dateStr, timeText) {
    if (!dateStr) return NaN;
    var bits = dateStr.split('-').map(Number);
    var m = timeText && String(timeText).replace(/\./g, '').match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*([A-Za-z]{2,4})?/i);
    if (m) {
      var hour = +m[1], min = +(m[2] || 0), ampm = (m[3] || '').toLowerCase();
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      var zone = m[4] ? ZONES[m[4].toUpperCase()] : null;
      if (hour <= 23 && min <= 59) {
        if (!zone) return new Date(bits[0], bits[1] - 1, bits[2], hour, min).getTime();
        try {
          var guess = Date.UTC(bits[0], bits[1] - 1, bits[2], hour, min);
          var first = guess - zoneOffsetMs(zone, guess);
          // Re-check once in case the date sits on a clock change.
          return guess - zoneOffsetMs(zone, first);
        } catch (e) { /* unknown zone: fall through */ }
      }
    }
    return new Date(bits[0], bits[1] - 1, bits[2], 8, 0).getTime();
  }

  // Carries the page details across from a "Something not right" link.
  (function contactPrefill() {
    var form = document.querySelector('.contact-form');
    if (!form) return;
    var params = new URLSearchParams(window.location.search);
    var topic = params.get('topic');
    var page = params.get('page');
    var url = params.get('url');
    var topicEl = document.getElementById('contact-topic');
    if (topic && topicEl) {
      Array.prototype.forEach.call(topicEl.options, function (o) {
        if (o.value.toLowerCase() === topic.toLowerCase()) topicEl.value = o.value;
      });
    }
    if (page) {
      var wrap = document.getElementById('contact-about-page');
      var nameEl = document.getElementById('contact-page');
      var urlEl = document.getElementById('contact-page-url');
      if (wrap && nameEl) {
        wrap.hidden = false;
        nameEl.value = page;
        if (urlEl) urlEl.value = url ? window.location.origin + url : '';
      }
      // Put the cursor in the message box without letting the browser
      // scroll down to it, so the page still opens at the top.
      var msg = document.getElementById('contact-message');
      if (msg) {
        try { msg.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
        window.scrollTo(0, 0);
      }
    }
  })();

  (function countdown() {
    function unit(value, label, isSeconds) {
      return '<span class="countdown-unit' + (isSeconds ? ' countdown-unit--secs' : '') + '">' +
        '<span class="countdown-value">' + value + '</span> ' +
        '<span class="countdown-unit-label">' + label + '</span></span>';
    }
    function render(el) {
      var clock = el.querySelector('[data-countdown-clock]');
      if (!clock) return;
      var target = countdownTarget(el.getAttribute('data-countdown'), el.getAttribute('data-countdown-time'));
      if (!target || isNaN(target)) return;
      var left = target - Date.now();
      if (left <= 0) {
        // Its moment has come: the tile becomes "Out today" (or "Live
        // now", "Results are out"), set once, not every tick.
        if (!el.classList.contains('countdown--done')) {
          el.classList.add('countdown--done');
          var kicker = el.querySelector('.countdown-label');
          if (kicker && el.getAttribute('data-done-kicker')) {
            kicker.textContent = el.getAttribute('data-done-kicker');
            kicker.classList.remove('countdown-label--date');
          }
          var dateEl = el.querySelector('.countdown-date');
          if (dateEl && el.getAttribute('data-done-date')) dateEl.textContent = el.getAttribute('data-done-date');
          // A tile that isn't a link itself gets a badge that is one
          // (doneBadgeHtml() in src/templates.js).
          var doneText = escapeHtmlJS(el.getAttribute('data-done-text') || 'Today');
          var doneHref = el.tagName !== 'A' && el.getAttribute('data-done-href');
          clock.innerHTML = doneHref
            ? '<a class="countdown-done-badge countdown-done-badge--link" href="' + escapeHtmlJS(doneHref) + '">' + doneText + '<span class="countdown-done-go" aria-hidden="true">\u2192</span></a>'
            : '<span class="countdown-done-badge">' + doneText + '</span>';
        }
        return;
      }
      var secs = Math.floor(left / 1000);
      var days = Math.floor(secs / 86400);
      var hours = Math.floor((secs % 86400) / 3600);
      var mins = Math.floor((secs % 3600) / 60);
      clock.innerHTML = unit(days, days === 1 ? 'day' : 'days') +
        unit(hours, 'hours') + unit(mins, 'mins') + unit(secs % 60, 'secs', true);
    }
    // A clock given its exact moment (the hero's Apple Event, from
    // FactsKit.eventStartMs): the same four units, stopping at zero, where
    // the event tile takes over and shows the event as live.
    function renderAt(el) {
      var raw = Number(el.getAttribute('data-countdown-at')) - Date.now();
      if (isNaN(raw)) return;
      // On an event's page, the countdown goes once the event starts.
      var box = raw <= 0 && el.closest ? el.closest('[data-countdown-box]') : null;
      if (box) { box.hidden = true; return; }
      var left = Math.max(0, raw);
      var secs = Math.floor(left / 1000);
      var days = Math.floor(secs / 86400);
      el.innerHTML = unit(days, days === 1 ? 'day' : 'days') + unit(Math.floor((secs % 86400) / 3600), 'hours') +
        unit(Math.floor((secs % 3600) / 60), 'mins') + unit(secs % 60, 'secs', true);
    }
    function tickAll() {
      keepPlaceJS(function () {
        var els = document.querySelectorAll('[data-countdown]');
        for (var i = 0; i < els.length; i++) render(els[i]);
        var at = document.querySelectorAll('[data-countdown-at]');
        for (var j = 0; j < at.length; j++) renderAt(at[j]);
      });
    }
    tickAll();
    setInterval(tickAll, 1000);
  })();

  // "in 24 days" lines (the homepage's next earnings): counted afresh in
  // the browser, so they're right whenever the page was built.
  (function daysUntil() {
    function update() {
      if (!window.FactsKit || !window.FactsKit.daysUntilText) return;
      var els = document.querySelectorAll('[data-days-until]');
      for (var i = 0; i < els.length; i++) {
        var text = window.FactsKit.daysUntilText(els[i].getAttribute('data-days-until'));
        if (text && els[i].textContent !== text) els[i].textContent = text;
      }
    }
    update();
    setInterval(update, 60000);
  })();

  // Live countdown on a featured product that has not been released yet.
  // Re-scanned after any client-side re-render, and ticks every second.
  // The homepage hero on laptops: the next earnings sits at the foot of
  // the words column, which can be left with room to spare beside a tall
  // countdown. When there's room, it grows into it and shows its own clock
  // and details (styles.css, .is-roomy); tried each time the layout
  // settles, and kept only if the hero's row doesn't grow taller for it.
  (function fitHeroEarnings() {
    var tile = document.querySelector('.intro-hero-words > .earnings-next--words.earnings-next--clock') ||
      document.querySelector('.intro-hero-text--calm > .earnings-next--clock');
    var row = tile && tile.closest ? (tile.closest('.intro-hero-layout') || tile.closest('.intro-hero')) : null;
    if (!tile || !row) return;
    var isWords = !!tile.closest('.intro-hero-words');
    // The tall tile's title, date and times grow to fill the room above its
    // clock (--earn-fit in styles.css), as big as fits: never taller than
    // the row, never wider than the tile, with a clear gap above the clock.
    function grow() {
      var head = tile.querySelector('.earnings-next-head');
      var clock = tile.querySelector('.earnings-next-clock');
      var title = tile.querySelector('.earnings-next-title');
      var when = tile.querySelector('.earnings-next-when');
      if (!head || !clock || clock.hidden || !title || !clock.offsetHeight) return;
      var base = row.offsetHeight;
      var fits = function (scale) {
        tile.style.setProperty('--earn-fit', String(scale));
        if (row.offsetHeight > base + 1) return false;
        if (title.scrollWidth > title.clientWidth + 1) return false;
        if (when && when.scrollWidth > when.clientWidth + 1) return false;
        return clock.getBoundingClientRect().top - head.getBoundingClientRect().bottom >= 24;
      };
      var lo = 1, hi = 2.4;
      if (!fits(lo)) { tile.style.removeProperty('--earn-fit'); return; }
      for (var i = 0; i < 8; i++) {
        var mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid; else hi = mid;
      }
      tile.style.setProperty('--earn-fit', lo.toFixed(3));
    }
    function fit() {
      tile.style.removeProperty('--earn-fit');
      if (isWords) {
        tile.classList.remove('is-roomy');
        if (!tile.offsetParent || window.innerWidth < 901) return;
        var before = row.offsetHeight;
        tile.classList.add('is-roomy');
        if (row.offsetHeight > before + 1) { tile.classList.remove('is-roomy'); return; }
      } else if (!tile.offsetParent || window.innerWidth < 701) {
        return;
      }
      grow();
    }
    fit();
    var timer = null;
    window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(fit, 150); });
    window.addEventListener('load', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    // Opening or closing "+2 more coming" changes the countdown's height.
    document.addEventListener('toggle', fit, true);
  })();

  // The big hero tile beside a taller countdown fills its height instead
  // of stretching or leaving gaps, however long the countdown gets:
  //  - an Apple Event: the artwork stops at a square (styles.css), the
  //    title and clock grow (--event-fit, --event-clock), and any room
  //    still spare is shared out under the artwork (--event-extra);
  //  - a featured product: its name and big number grow (--feature-fit).
  // Never making the hero taller or anything wider than its tile. Re-fitted
  // on resize, font load, "+ more" and when the live refresh redraws it.
  (function fitHeroTiles() {
    var cards = document.getElementById('hero-cards');
    var row = cards && cards.closest ? cards.closest('.intro-hero-layout') : null;
    if (!cards || !row) return;
    var tile = null;

    // The room above the button (its margin-top: auto takes what's spare).
    function spare() {
      var cta = tile.querySelector('.event-hero-cta');
      var prev = cta && cta.previousElementSibling;
      if (!cta || !prev) return 0;
      return cta.getBoundingClientRect().top - prev.getBoundingClientRect().bottom - 12;
    }
    // Every clock number inside its box.
    function clockFits() {
      var units = tile.querySelectorAll('.event-hero-countdown .countdown-unit');
      for (var i = 0; i < units.length; i++) {
        var v = units[i].querySelector('.countdown-value');
        if (v && v.getBoundingClientRect().width > units[i].clientWidth - 8) return false;
      }
      return true;
    }
    function fitEvent() {
      ['--event-fit', '--event-clock', '--event-extra'].forEach(function (v) { tile.style.removeProperty(v); });
      if (!tile.offsetParent || window.innerWidth < 701) return;
      var base = row.offsetHeight;
      var title = tile.querySelector('.event-hero-title');
      // How far the clock can grow before a number outgrows its box.
      var clockMax = 1;
      if (tile.querySelector('.event-hero-countdown')) {
        var lo = 1, hi = 1.8;
        for (var i = 0; i < 7; i++) {
          var mid = (lo + hi) / 2;
          tile.style.setProperty('--event-clock', String(mid));
          if (clockFits()) lo = mid; else hi = mid;
        }
        clockMax = lo;
        tile.style.removeProperty('--event-clock');
      }
      var ok = function (scale) {
        tile.style.setProperty('--event-fit', String(scale));
        tile.style.setProperty('--event-clock', String(Math.min(scale, clockMax)));
        if (row.offsetHeight > base + 1) return false;
        if (title && title.scrollWidth > title.clientWidth + 1) return false;
        return spare() >= 2;
      };
      if (ok(1.05)) {
        var a = 1.05, z = 1.8;
        for (var j = 0; j < 8; j++) {
          var m = (a + z) / 2;
          if (ok(m)) a = m; else z = m;
        }
        ok(a);
      } else {
        tile.style.removeProperty('--event-fit');
        tile.style.removeProperty('--event-clock');
      }
      // Whatever room is still spare is shared out between the parts under
      // the artwork (the label stays with it), not left as one gap above
      // the button. The button's own auto margin takes one share.
      var spaced = tile.querySelectorAll(':scope > .event-hero-art + .event-hero-head, :scope > .event-hero-head ~ :not(.event-hero-cta)').length;
      var left = spare();
      if (left > 4) tile.style.setProperty('--event-extra', (left / (spaced + 1)).toFixed(1) + 'px');
    }
    function fitFeatured(card) {
      card.style.removeProperty('--feature-fit');
      var link = card.querySelector('.card-link');
      if (!link || !card.offsetParent || window.innerWidth < 701) return;
      var base = row.offsetHeight;
      // The room the tile's auto margins are taking up.
      var spare = function () {
        return Array.prototype.reduce.call(link.children, function (sum, el) { return sum + (parseFloat(getComputedStyle(el).marginTop) || 0); }, 0);
      };
      var wide = function () {
        return Array.prototype.some.call(link.children, function (el) { return el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().width > link.clientWidth + 1; });
      };
      // A compact tile in a stack grows less, and needs less room spare.
      var stacked = cards.classList.contains('intro-hero-cards--stack');
      var ok = function (scale) {
        card.style.setProperty('--feature-fit', String(scale));
        return row.offsetHeight <= base + 1 && !wide() && spare() >= (stacked ? 12 : 48);
      };
      if (!ok(1.05)) { card.style.removeProperty('--feature-fit'); return; }
      var a = 1.05, z = stacked ? 1.35 : 1.9;
      for (var j = 0; j < 8; j++) {
        var m = (a + z) / 2;
        if (ok(m)) a = m; else z = m;
      }
      card.style.setProperty('--feature-fit', a.toFixed(3));
    }
    function fit() {
      tile = cards.querySelector('.event-hero');
      if (tile) fitEvent();
      Array.prototype.forEach.call(cards.querySelectorAll('.card--featured'), fitFeatured);
    }
    // After the earnings tile has settled (it never changes the row height).
    setTimeout(fit, 0);
    var timer = null;
    var later = function () { clearTimeout(timer); timer = setTimeout(fit, 160); };
    window.addEventListener('resize', later);
    window.addEventListener('load', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    document.addEventListener('toggle', function () { setTimeout(fit, 0); }, true);
    if (window.MutationObserver) new MutationObserver(later).observe(cards, { childList: true });
  })();

  (function productCountdown() {
    function unit(value, label, extraClass) {
      return '<span class="countdown-unit' + (extraClass ? ' ' + extraClass : '') + '"><span class="countdown-value">' + value +
        '</span> <span class="countdown-unit-label">' + label + '</span></span>';
    }
    function render(el) {
      var clock = el.querySelector('[data-product-countdown-clock]');
      if (!clock) return;
      var dateStr = el.getAttribute('data-product-countdown');
      if (!dateStr) return;
      // To the product's release time when it has one ("9am ET", set in
      // the admin); otherwise 8am local time, which is when Apple stores
      // typically open on a launch day.
      var timeText = el.getAttribute('data-product-countdown-time');
      var target = timeText ? countdownTarget(dateStr, timeText) : new Date(dateStr + 'T08:00:00').getTime();
      var left = target - Date.now();
      if (isNaN(target)) return;
      if (left <= 0) {
        clock.innerHTML = '<span class="countdown-unit countdown-unit--wide"><span class="countdown-value">Out now</span></span>';
        return;
      }
      var secs = Math.floor(left / 1000);
      var days = Math.floor(secs / 86400);
      var hours = Math.floor((secs % 86400) / 3600);
      var mins = Math.floor((secs % 3600) / 60);
      clock.innerHTML = unit(days, days === 1 ? 'day' : 'days') +
        unit(hours, hours === 1 ? 'hour' : 'hours') + unit(mins, 'mins') + unit(secs % 60, 'secs', 'countdown-unit--secs');
    }
    function tickAll() {
      var els = document.querySelectorAll('[data-product-countdown]');
      for (var i = 0; i < els.length; i++) render(els[i]);
    }
    tickAll();
    setInterval(tickAll, 1000);
  })();

  // Coming soon page: sort. Soonest first is the page as built, a panel
  // per launch day with its one clock; Latest first turns the days round.
  // A\u2013Z and By family lay every product out as a tile of its own
  // (each with its date), with no clocks. The choice stays in the address
  // (?sort=late), so Back from a product returns to it.
  (function comingSort() {
    var controls = document.querySelector('[data-coming-controls]');
    var days = document.querySelector('[data-coming-days]');
    var flat = document.querySelector('[data-coming-flat]');
    if (!controls || !days || !flat) return;
    var title = document.querySelector('.coming-flat-title');
    var sections = Array.prototype.slice.call(days.querySelectorAll('[data-coming-day]'));
    var tiles = Array.prototype.slice.call(flat.querySelectorAll('.coming-tile'));
    var SORT_NAMES = { soon: 'soonest first', late: 'latest first', az: 'A\u2013Z', family: 'by family' };
    var byOrder = function (a, b) { return +a.getAttribute('data-order') - +b.getAttribute('data-order'); };
    var SORTS = {
      soon: byOrder,
      late: function (a, b) { return byOrder(b, a); },
      az: function (a, b) { return a.getAttribute('data-name').localeCompare(b.getAttribute('data-name')) || byOrder(a, b); },
      family: function (a, b) { return a.getAttribute('data-family').localeCompare(b.getAttribute('data-family')) || byOrder(a, b); }
    };
    var params = new URLSearchParams(location.search);
    var state = { sort: SORTS[params.get('sort')] ? params.get('sort') : 'soon' };

    function apply(remember) {
      var byDay = state.sort === 'soon' || state.sort === 'late';
      days.hidden = !byDay;
      flat.hidden = byDay;
      if (title) {
        title.hidden = byDay;
        title.textContent = 'Everything coming soon, ' + SORT_NAMES[state.sort];
      }
      if (byDay) sections.slice().sort(SORTS[state.sort]).forEach(function (el) { days.appendChild(el); });
      else tiles.slice().sort(SORTS[state.sort]).forEach(function (el) { flat.appendChild(el); });
      controls.querySelectorAll('[data-coming-sort]').forEach(function (b) {
        var on = b.getAttribute('data-coming-sort') === state.sort;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (remember && window.history && history.replaceState) {
        var q = new URLSearchParams(location.search);
        if (state.sort === 'soon') q.delete('sort'); else q.set('sort', state.sort);
        // An old link's ?family= (from the pills this page used to have).
        q.delete('family');
        var qs = q.toString();
        history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
      }
    }

    controls.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-coming-sort]');
      if (!btn) return;
      state.sort = btn.getAttribute('data-coming-sort');
      apply(true);
    });
    if (state.sort !== 'soon') apply(false);
  })();

})();
