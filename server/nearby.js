// Places of a kind near a phone ("flower shop", "pharmacy", "Starbucks"): what a rule on a kind of
// place waits for. An iPhone asks Apple's map itself; an Android phone asks Beetle, which asks
// OpenStreetMap's Overpass (BEETLE_PLACES_URL; BEETLE_PLACES=off turns it off). Only a spot on the
// map goes out, rounded to about 100 m, and what is looked for: never whose phone it is.
//
// A rule says what it waits for in words (`what`), and may name the map's own tags for it
// (`tags`: ["shop=florist"]), which a silicon usually knows. Without them the words are matched to
// the common kinds below, and to places' names.
import { config } from './config.js';
import { api, bad } from './util.js';

const TAG = /^[a-z][a-z0-9_:]{0,29}=[a-z0-9][a-z0-9_;:-]{0,39}$/;

// What people call places, and what the map calls them.
const KINDS = [
  [/florist|flower/, ['shop=florist']],
  [/pharmac|chemist|drug ?store|medical (store|shop)|medicine/, ['amenity=pharmacy', 'shop=chemist']],
  [/supermarket|grocer|kirana|provision/, ['shop=supermarket', 'shop=convenience', 'shop=greengrocer', 'shop=grocery']],
  [/convenience|corner (shop|store)/, ['shop=convenience']],
  [/\batm\b|cash ?(machine|point)/, ['amenity=atm']],
  [/\bbank\b/, ['amenity=bank']],
  [/coffee|caf[eé]/, ['amenity=cafe']],
  [/restaurant|diner|place to eat/, ['amenity=restaurant']],
  [/fast ?food|takeaway|take-?out/, ['amenity=fast_food']],
  [/baker/, ['shop=bakery']],
  [/petrol|gas station|fuel|filling station/, ['amenity=fuel']],
  [/charging|ev charger/, ['amenity=charging_station']],
  [/hospital/, ['amenity=hospital']],
  [/clinic|doctor/, ['amenity=clinic', 'amenity=doctors']],
  [/dentist/, ['amenity=dentist']],
  [/\bvet\b|veterinar/, ['amenity=veterinary']],
  [/\bgym\b|fitness/, ['leisure=fitness_centre']],
  [/\bpark\b|garden/, ['leisure=park']],
  [/book ?(shop|store)|bookshop/, ['shop=books']],
  [/hardware|diy/, ['shop=hardware', 'shop=doityourself']],
  [/laundr|dry ?clean/, ['shop=laundry', 'shop=dry_cleaning']],
  [/post office/, ['amenity=post_office']],
  [/salon|barber|hairdress|haircut/, ['shop=hairdresser']],
  [/stationer/, ['shop=stationery']],
  [/electronics/, ['shop=electronics']],
  [/mobile|phone (shop|store)/, ['shop=mobile_phone']],
  [/\bpet\b/, ['shop=pet']],
  [/liquor|wine|alcohol|off-?licen[cs]e/, ['shop=alcohol', 'shop=wine']],
  [/butcher|meat/, ['shop=butcher']],
  [/fruit|vegetable|greengrocer/, ['shop=greengrocer']],
  [/sweet|mithai|confection|candy|chocolate/, ['shop=confectionery', 'shop=chocolate']],
  [/ice ?cream/, ['amenity=ice_cream']],
  [/\bmall\b|shopping cent/, ['shop=mall']],
  [/optician|eyewear|glasses/, ['shop=optician']],
  [/car ?wash/, ['amenity=car_wash']],
  [/parking/, ['amenity=parking']],
  [/bus (stop|station)/, ['highway=bus_stop', 'amenity=bus_station']],
  [/metro|subway|train station|railway station/, ['railway=station', 'station=subway']],
  [/toilet|restroom|washroom/, ['amenity=toilets']],
  [/temple|church|mosque|gurdwara|synagogue|place of worship/, ['amenity=place_of_worship']],
  [/\bbar\b|\bpub\b/, ['amenity=bar', 'amenity=pub']],
  [/hotel/, ['tourism=hotel']],
  [/tailor/, ['shop=tailor']],
  [/gift/, ['shop=gift']],
  [/toy/, ['shop=toys']],
  [/cloth|apparel|fashion/, ['shop=clothes']],
  [/shoe/, ['shop=shoes']],
  [/jewel/, ['shop=jewelry']],
  [/library/, ['amenity=library']],
  [/\briver\b/, ['waterway=river', 'water=river']],
  [/\b(stream|creek|brook)\b/, ['waterway=stream']],
  [/\bcanal\b/, ['waterway=canal']],
  [/\b(lake|pond|reservoir|waterfront)\b|^water$/, ['natural=water']],
  [/\bbeach\b/, ['natural=beach']],
  [/\b(sea|ocean|coast|shore)\b/, ['natural=coastline']],
  [/\b(forest|woods)\b/, ['natural=wood', 'landuse=forest']],
  [/play ?ground/, ['leisure=playground']],
  [/school/, ['amenity=school']],
];

export const enabled = () => config.placesUrls.length > 0;

// The map's tags a rule names, checked: ["shop=florist", "amenity=pharmacy"].
export function tagsOf(v) {
  if (v === undefined || v === null || v === '') return [];
  const list = (Array.isArray(v) ? v : String(v).split(/[\s,]+/)).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  if (list.length > 6) throw bad('A rule names six map tags at most.');
  const wrong = list.find((t) => !TAG.test(t));
  if (wrong) throw bad(`“${wrong}” is not a map tag.`, 'OpenStreetMap’s, as key=value: shop=florist, amenity=pharmacy, leisure=park.');
  return [...new Set(list)];
}

// "Next to a river": what has to be beside the place, and how near to it, in metres.
export function besideOf(v) {
  const w = typeof v === 'string' ? { what: v } : v && typeof v === 'object' ? v : {};
  const what = typeof w.what === 'string' ? w.what.trim().slice(0, 60) : '';
  if (!what) throw bad('Beside what? A kind of place in a few words.', 'Like "beside": { "what": "river", "within": 100 }.');
  const within = w.within === undefined || w.within === null || w.within === '' ? 100 : Number(w.within);
  if (!(within >= 10 && within <= 1000)) throw bad('Beside is from 10 to 1000 metres.');
  const tags = tagsOf(w.tags);
  return { what, within: Math.round(within), ...(tags.length ? { tags } : {}) };
}

// What to ask the map for: the tags named, else the kinds its words match; and the words as a name.
export function wanted(when) {
  const words = String(when.what || '').toLowerCase().trim();
  const tags = when.tags?.length ? when.tags : [...new Set(KINDS.filter(([re]) => re.test(words)).flatMap(([, t]) => t))];
  // Names are matched only where no kind fits, or the words look like a name of their own ("Starbucks").
  const name = !tags.length || !when.tags?.length ? words.replace(/[^\p{L}\p{N} '&-]/gu, '').replace(/\b(shop|store|near|a|an|the|any)\b/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return { tags, name: name.length >= 3 ? name : '' };
}

const quote = (s) => s.replace(/[\\"]/g, '\\$&');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Everything that matches, within reach of the spot: the map's own words for it.
function parts(when, lat, lng, radius) {
  const { tags, name } = wanted(when);
  const around = `(around:${Math.round(radius)},${lat.toFixed(3)},${lng.toFixed(3)})`;
  const list = tags.map((t) => { const [k, v] = t.split('='); return `nwr${around}["${quote(k)}"="${quote(v)}"];`; });
  if (name) list.push(`nwr${around}["name"~"${quote(escapeRe(name))}",i];`);
  return list.join('');
}
export function queryFor(when, lat, lng, radius) {
  const main = parts(when, lat, lng, radius);
  if (!main) return null;
  if (!when.beside) return `[out:json][timeout:12];(${main});out center tags 80;`;
  // A river is a line, not a spot: the map itself measures from each place to all of it.
  const by = wanted(when.beside);
  const beside = parts(by.tags.length ? { what: '', tags: by.tags } : when.beside, lat, lng, radius + when.beside.within);
  if (!beside) return null;
  return `[out:json][timeout:12];(${beside})->.b;(${main})->.a;nwr.a(around.b:${when.beside.within});out center tags 80;`;
}

const metres = (a, b, c, d) => {
  const rad = Math.PI / 180;
  const x = (d - b) * rad * Math.cos(((a + c) / 2) * rad);
  const y = (c - a) * rad;
  return Math.sqrt(x * x + y * y) * 6371000;
};

const cache = new Map();                   // what was asked -> { at, list }
const KEEP = 6 * 3600000;

// The places that match, nearest first: [{ name, lat, lng, meters }]. Throws when the map can't be asked.
// The public maps are often busy: each is asked in turn, the one that last answered first. A busy one
// says no at once, or nothing at all, and often has room a moment later: all are asked again, twice at
// most, while there is time. An answer takes about a second, so a silent one is not waited for long at first.
// When none answers they are left alone for ten minutes (the search below is asked meanwhile).
const BUSY = new Set([0, 502, 503, 504]);
let good = 0;
let restUntil = 0;
async function ask(q) {
  const urls = config.placesUrls;
  let said = 'nothing';
  if (Date.now() < restUntil) throw new Error('the map was busy a moment ago');
  const until = Date.now() + 20000;
  for (let round = 0, busy = true; busy && round < 3; round += 1) {
    if (round) await new Promise((done) => { setTimeout(done, round * 1500); });
    busy = false;
    for (let i = 0; i < urls.length && until - Date.now() > 1000; i += 1) {
      const at = (good + i) % urls.length;
      const r = await api(urls[at], { method: 'POST', form: { data: q }, timeout: Math.min(round ? 8000 : 4000, until - Date.now()), headers: { 'User-Agent': 'Beetle (a Silicon Interface)' } });
      if (r.ok && Array.isArray(r.data?.elements)) { good = at; return r; }
      busy ||= BUSY.has(r.status);
      said = r.status || said;
    }
  }
  if (config.placesSearchUrl) restUntil = Date.now() + 600000;
  throw new Error(`the map answered ${said}`);
}

// The same asked of OpenStreetMap's place search, when no map answers: one search a tag (by its
// word: "florist") and one for a name, in a box around the spot, a second apart as its rules ask.
// Answers in the maps' own shape.
let searchedAt = 0;
async function search(when, lat, lng, radius) {
  const { tags, name } = wanted(when);
  const dLat = radius / 111320;
  const dLng = radius / (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  const box = [lng - dLng, lat + dLat, lng + dLng, lat - dLat].map((n) => n.toFixed(3)).join(',');
  const asks = [...tags.slice(0, 3).map((t) => ({ q: t.split('=')[1].replace(/_/g, ' '), tag: t })), ...(name ? [{ q: name, tag: '' }] : [])].slice(0, 3);
  const elements = [];
  let answered = false;
  let said = 'nothing';
  for (const a of asks) {
    const wait = searchedAt + 1100 - Date.now();
    if (wait > 0) await new Promise((done) => { setTimeout(done, wait); });
    searchedAt = Date.now();
    const r = await api(`${config.placesSearchUrl}?${new URLSearchParams({ q: a.q, format: 'jsonv2', limit: '40', bounded: '1', viewbox: box })}`, { timeout: 15000, headers: { 'User-Agent': 'Beetle (a Silicon Interface)' } });
    if (!r.ok || !Array.isArray(r.data)) { said = r.status || said; continue; }
    answered = true;
    for (const x of r.data) {
      if (a.tag && `${x.category}=${x.type}` !== a.tag) continue;       // a street called Florist Road is no florist
      elements.push({ lat: x.lat, lon: x.lon, tags: { name: x.name || '' } });
    }
  }
  if (!answered) throw new Error(`the map answered ${said}`);
  return { data: { elements } };
}

export async function find(when, lat, lng, radius = 2000) {
  if (!enabled()) return [];
  const q = queryFor(when, lat, lng, radius);
  if (!q) return [];
  const hit = cache.get(q);
  let list = hit && Date.now() - hit.at < KEEP ? hit.list : null;
  if (!list) {
    let r;
    try { r = await ask(q); } catch (e) {
      // The place search knows spots, not where a river runs: that waits until a map answers.
      if (!config.placesSearchUrl || when.beside) throw e;
      r = await search(when, lat, lng, radius);
    }
    const seen = new Set();
    list = [];
    for (const e of r.data.elements) {
      const la = Number(e.lat ?? e.center?.lat);
      const lo = Number(e.lon ?? e.center?.lon);
      if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
      const name = String(e.tags?.name || e.tags?.brand || e.tags?.operator || '').trim().slice(0, 80) || String(when.what || 'A place').slice(0, 80);
      const key = `${name}|${la.toFixed(4)}|${lo.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ name, lat: Math.round(la * 1e6) / 1e6, lng: Math.round(lo * 1e6) / 1e6 });
    }
    cache.set(q, { at: Date.now(), list });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
  }
  return list.map((p) => ({ ...p, meters: Math.round(metres(lat, lng, p.lat, p.lng)) })).sort((a, b) => a.meters - b.meters);
}
