/* Stop photos: a photo of the exact place a sight or meal stop names, or none.
   Used by trip.html (window.TripvaStopPhotos) and tested in Node (module.exports).

   Photo rule (Alex, 7 Dec 2026): a photo that names a place must be that
   exact place; no photo is better than a wrong photo. Unsplash/Pexels first
   hits were the wrong place in 12 of 15 tests, so stops use Wikimedia Commons
   (Google Places later) and every candidate must pass three checks:
     1. the stop names a real venue (not "Unagi restaurant" or "Breakfast at Hotel");
     2. every distinctive word of that venue is in the file title;
     3. a file that carries coordinates was taken near the day's city. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TripvaStopPhotos = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_KM = 150; // day trips (Tokyo -> Kawaguchiko is ~100 km); still rejects other regions
  const MIN_WIDTH = 640;
  const THUMB = 960;
  const PHOTO_TYPES = { activity: 1, meal: 1, food: 1, photospot: 1 };

  const BAD_FILE = /(\bRP-[FP]-|\bSFA\d|(?:\b|\d)bw\b|\bb&w\b|\bobjectnr\b|\.svg|\.png|\.gif|\.tiff?|\.pdf|\.webm|\.ogv|map|flag|logo|locator|location|emblem|seal|coat.of.arms|diagram|chart|icon|plan\b|floor|menu|receipt|ticket|sign\b|signboard|poster|stamp|seal|banner|screenshot|drawing|engraving|painting|woodblock|ukiyo|postcard|ca\.\s?1[0-9]{3}|\b1[0-8][0-9]{2}\b)/i;
  // Commons categories that mark a picture OF something else (Renoir's "Le Moulin de la
  // Galette" painting matched the Montmartre windmill by title alone, 11 Dec 2026).
  const BAD_CATEGORY = /(\bartworks?\b|PD-Art|archiv|black and white|stereo ?(cards?|graphs?|views?)|historical (images|photographs)|Collections of the|street art|graffiti|murals?\b|\bsigns\b|\bpaintings?\b|\bdrawings?\b|engravings?|lithograph|woodcut|ukiyo-?e|\bprints? (of|by|in)\b|illustrations?|postcards?|portraits?|\bmaps? of\b|coats? of arms|logos?\b|sculptures? by|museum collection|photographs by .* \(1[0-8]\d\d)/i;
  // A file whose title adds one of these, when the venue does not, shows something else.
  const CONFLICT = ['station', 'stadium', 'airport', 'hotel', 'university', 'school', 'hospital', 'bus', 'train', 'map', 'portrait', 'emperor', 'statue', 'grave', 'tomb', 'interior', 'toilet', 'parking', 'construction', 'demolition', 'fire', 'flood', 'protest', 'exhibition', 'concert', 'match',
    // eval 11 Dec: bank branch, Seibu train, a railway level crossing, a street named after the place
    'bank', 'branch', 'line', 'series', 'railway', 'platform', 'players', 'volleyball', 'football', 'tournament', 'championship', 'marathon', 'race',
    'artist', 'performer', 'busker', 'hof', 'straat', 'gracht', 'plein', 'rue', 'calle', 'strasse'];
  // Words that describe a kind of place, not which one.
  const TYPE_WORDS = new Set(('temple shrine jinja jingu taisha ji dera museum musee museo gallery park garden gardens national palace castle tower bridge church cathedral basilica chapel mosque square plaza street road avenue lane alley market markets hall house center centre building monument memorial lake river beach bay island mount mt mountain hill falls waterfall viewpoint view observatory deck station district quarter town village area zoo aquarium theatre theater opera library fort fortress gate port harbour harbor pier canal ring promenade walk trail ropeway cable car tea ceremony experience tour cafe caffe coffee bar pub restaurant bistro brasserie trattoria izakaya diner bakery space shop store mall center flagship crossing').split(' '));
  // Generic eat/drink/stay words: a venue that is only these (plus area or food words) names no single place.
  const VENUE_KIND = new Set(('restaurant restaurants bistro bistros cafe cafes caffe coffee bar bars pub pubs izakaya izakayas diner eatery eateries bakery bakeries brasserie trattoria tavern taverna stall stalls stand canteen foodcourt court dining lounge hotel hostel resort ryokan accommodation airbnb apartment hall spa').split(' '));
  const FOOD_WORDS = new Set(('breakfast brunch lunch dinner supper snack snacks drinks drink cocktail cocktails coffee tea dessert desserts local traditional authentic casual fine group team family farewell welcome light quick optional final first last street food foods seafood sushi ramen udon soba unagi eel tempura tonkatsu yakitori yakiniku kaiseki okonomiyaki takoyaki gyoza noodle noodles curry tapas paella pintxos pizza pasta gelato wine beer sake vegan vegetarian halal bbq grill steak burger burgers dim sum dumpling dumplings pho noodle hawker thai indian french italian japanese spanish chinese korean mexican vietnamese canal side canalside rooftop lakeside beachside riverside seaside nearby near or and karaoke nightlife shopping area district style').split(' '));
  const STOP = new Set(('a an the of de del della di du des la le les el los las and or in at on to near by with for from y e et und & visit explore exploring discover stroll walk tour trip morning afternoon evening night sunset sunrise dawn day free time independent exploration experience optional quick').split(' '));
  const LOGISTICS = /\b(shinkansen|station|airport|terminal|bus stop|check.?in|check.?out|luggage|lounge|hotel|hostel|resort|ryokan|airbnb|apartment|accommodation|transfer|depart|arrival|arrive)\b/i;

  // Lower-case, strip accents, macrons and punctuation; "Sensō-ji" -> "senso ji".
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const words = s => fold(s).split(' ').filter(Boolean);
  const compact = s => fold(s).replace(/ /g, '');

  function haversineKm(a, b) {
    const R = 6371, r = d => d * Math.PI / 180;
    const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // "Lunch at Café Mollien" -> "Café Mollien"; "Visit Toki no Kane" -> "Toki no Kane";
  // "Senso-ji Temple & Nakamise Street Shopping" -> "Senso-ji Temple".
  function titleVenue(title) {
    let t = String(title || '').replace(/^[^\w]*photospot:\s*/i, '');
    t = t.replace(/^(?:(?:optional|final|team|group|morning|afternoon|evening|late|early|quick)\s+)*(?:breakfast|brunch|lunch|dinner|supper|snack|drinks?|coffee|tea|visit|explore|exploring|discover|stroll|walk|tour of|tour|see|enjoy)\b\s*(?:at|in|to|:|-|–|—)?\s*/i, '');
    t = t.split(/\s+(?:&|and|\/|\+|-|–|—)\s+|[:(,]/)[0];
    t = t.replace(/(?:\s+(?:visit|experience|exploration|tour|walk|stroll|trip|at dawn|at night|at sunset|viewing))+\s*$/i, '');
    return t.trim();
  }

  // The place a stop names, or null when it names no single place.
  // Prefers the mapQuery's first segment ("Sushi Saito, Tsukiji, Tokyo, Japan").
  function venueOf(tl) {
    if (!tl || !PHOTO_TYPES[tl.type]) return null;
    const mq = String(tl.mapQuery || '').split(',')[0].trim();
    const title = String(tl.title || '');
    if (/\b(hotel breakfast|breakfast at (the )?hotel|at (the )?hotel|in-room|room service|airport)\b/i.test(title)) return null;
    for (const raw of [mq, titleVenue(title)]) {
      const name = String(raw || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
      if (!name) continue;
      if (LOGISTICS.test(name)) return null; // a station or hotel is not the stop's sight
      if (isGeneric(name)) { if (raw === mq) return null; continue; }
      return name;
    }
    return null;
  }

  // "Unagi restaurant", "Montmartre bistros", "Shinjuku Dining Area", "Local bistro" -> generic.
  // "Izakaya Tsuruhashi", "Café Mollien", "Samutr Bar" -> a named venue.
  function isGeneric(name) {
    const w = words(name);
    if (!w.length) return true;
    const hasKind = w.some(x => VENUE_KIND.has(x));
    if (/\b(area|district|restaurants|bistros|cafes|bars|eateries|stalls|nearby|or|local|various|any)\b/.test(fold(name)) && hasKind) return true;
    if (/\b(dining area|shopping district|nightlife district|restaurants|area)\b/.test(fold(name))) return true;
    const rest = w.filter(x => !VENUE_KIND.has(x) && !FOOD_WORDS.has(x) && !STOP.has(x));
    if (hasKind && !rest.length) return true;
    return distinctive(name).length === 0;
  }

  // Words that say WHICH place: not type words, stop words or food words.
  function distinctive(name) {
    return words(name).filter(x => x.length > 1 && !TYPE_WORDS.has(x) && !STOP.has(x) && !FOOD_WORDS.has(x) && !VENUE_KIND.has(x));
  }

  // Query: the venue plus the city, unless the venue already names it.
  function searchUrl(venue, city, opts) {
    if (city && fold(venue).includes(fold(city))) city = '';
    const o = Object.assign({ limit: 8 }, opts);
    const q = [venue, city].filter(Boolean).join(' ');
    const p = new URLSearchParams({
      action: 'query', format: 'json', origin: '*', generator: 'search', gsrnamespace: '6',
      gsrsearch: q, gsrlimit: String(o.limit), prop: 'imageinfo|coordinates',
      iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(THUMB), iiextmetadatafilter: 'Artist|LicenseShortName|Categories',
    });
    return 'https://commons.wikimedia.org/w/api.php?' + p.toString();
  }

  // Does the file title name this venue? Every distinctive word must appear,
  // compared accent/hyphen-insensitive ("Senso-ji" == "Sensōji" == "Senso ji").
  // When the only distinctive word is the city ("Amsterdam Canal Ring"), every
  // word of the venue must appear, or any Amsterdam photo would pass.
  function needWords(venue, city) {
    const cw = new Set(words(city));
    const need = distinctive(venue).filter(w => !cw.has(w));
    if (need.length) return need;
    return words(venue).filter(w => w.length > 1 && !STOP.has(w));
  }
  function titleMatches(fileTitle, venue, city) {
    const t = fold(String(fileTitle || '').replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, ''));
    const tc = t.replace(/ /g, '');
    const tw = new Set(t.split(' '));
    const need = needWords(venue, city);
    if (!need.length) return false;
    // "Ashley Frazier at Karon Viewpoint" is a photo of a person: a leading
    // capitalised name that is not part of the venue, then "at"/"in".
    const pm = /^(?:File:)?([A-Z][a-z]+) ([A-Z][a-z]+) (?:at|in) /.exec(String(fileTitle || ''));
    if (pm && !words(venue).includes(fold(pm[1])) && !words(venue).includes(fold(pm[2]))) return false;
    // "Shinjuku from Tokyo City View @ Roppongi Hills" is a photo OF Shinjuku:
    // the venue must be named before any "from"/"@" in the title.
    const raw = String(fileTitle || '').replace(/^File:/i, '');
    const cut = raw.search(/\b(from|seen from|view from|viewed from)\b| @ /i);
    const head = cut > 0 ? fold(raw.slice(0, cut)) : t, hc = head.replace(/ /g, '');
    if (!need.some(w => hc.includes(w))) return false;
    // A name that is mostly the city ("Tokyo Tower") must appear as one phrase.
    const cw = new Set(words(city));
    const vn = words(venue).filter(w => !STOP.has(w));
    if (vn.length <= 2 && distinctive(venue).every(w => cw.has(w))) {
      const phrase = vn.join('');
      if (!t.split(' ').filter(w => !STOP.has(w)).join('').includes(phrase)) return false;
    }
    for (const w of need) {
      if (w.length <= 3 ? !tw.has(w) : !tc.includes(w)) return false;
    }
    // Hyphenated names ("Senso-ji") must also hold together.
    const vc = compact(venue.split(/\s+/).filter(x => /-/.test(x)).join(' '));
    if (vc && !tc.includes(vc)) return false;
    const vw = new Set(words(venue));
    // "New York Bar" must be a bar, not "Buffalo, New York".
    for (const k of vw) if (VENUE_KIND.has(k) && !tw.has(k) && !(k === 'cafe' && tw.has('caffe'))) return false;
    for (const c of CONFLICT) if (tw.has(c) && !vw.has(c)) return false;
    return true;
  }

  function stripTags(s) { return String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); }

  // Pick the best file from a Commons generator=search response, or null.
  // center: {lat,lng} of the day's city (from plan.mapStops), optional.
  function pickFromResponse(json, venue, center, city) {
    const pages = Object.values((json && json.query && json.query.pages) || {})
      .sort((a, b) => (a.index || 0) - (b.index || 0));
    for (const p of pages) {
      const title = String(p.title || '');
      if (BAD_FILE.test(title)) continue;
      const ii = (p.imageinfo || [])[0];
      if (!ii || !/^image\/jpe?g$/i.test(ii.mime || '')) continue;
      if ((ii.width || 0) < MIN_WIDTH || (ii.height || 0) < 360) continue;
      if (!titleMatches(title, venue, city)) continue;
      const co = (p.coordinates || [])[0];
      if (co && center && typeof center.lat === 'number' && haversineKm(center, { lat: co.lat, lng: co.lon }) > MAX_KM) continue;
      const meta = ii.extmetadata || {};
      if (BAD_CATEGORY.test(String(meta.Categories && meta.Categories.value || ''))) continue;
      return {
        url: ii.thumburl || ii.url,
        file: title.replace(/^File:/, ''),
        page: ii.descriptionurl || ('https://commons.wikimedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_'))),
        artist: stripTags(meta.Artist && meta.Artist.value).slice(0, 60),
        license: stripTags(meta.LicenseShortName && meta.LicenseShortName.value),
      };
    }
    return null;
  }

  function cacheKey(venue, city) { return 'tvsp1|' + compact(venue) + '|' + compact(city); }

  return { MAX_KM, MIN_WIDTH, PHOTO_TYPES, fold, titleVenue, venueOf, isGeneric, distinctive, needWords, searchUrl, titleMatches, pickFromResponse, cacheKey, haversineKm };
});
