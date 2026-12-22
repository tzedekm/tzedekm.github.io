// The phone version (python -m agent snapshot): no server, only files. This answers the map page's API calls
// from the snapshot in /data/, with the same filters the server applies (app/main.py, db.search_events), and
// installs the service worker that keeps the app and the last data for use without a connection.
{
const json = async url => {
  const r = await fetch(url, {cache: 'no-cache'});
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${url}`), {status: r.status});
  return r.json();
};
const once = {};
const get = url => (once[url] ??= json(url).catch(err => { delete once[url]; throw err; }));
const notFound = () => Object.assign(new Error('404'), {status: 404});

// Today in Israel, by the phone's clock (the snapshot may be a few days old).
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Jerusalem'}).format(new Date());
const overlaps = (e, from, to) => e.date <= to && (e.end_date || e.date) >= from;
function distKm(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
function windowOf(p) {
  const from = p.get('date_from') || today();
  return [from, p.get('date_to') || from];
}

async function events(p) {
  const [from, to] = windowOf(p), all = await get('/data/events.json');
  const cats = (p.get('cats') || '').split(',').filter(Boolean), tags = (p.get('tags') || '').split(',').filter(Boolean);
  const q = (p.get('q') || '').trim().toLowerCase();
  const lat = parseFloat(p.get('lat')), lon = parseFloat(p.get('lon')), r = parseFloat(p.get('radius_km'));
  const near = Number.isFinite(lat) && Number.isFinite(lon);
  const out = [];
  for (const e of all) {
    if (!overlaps(e, from, to) || (cats.length && !cats.includes(e.category))) continue;
    if (tags.some(t => !(e.tags || []).includes(t))) continue;
    if (q && ![e.title, e.description, e.venue, e.city].some(s => (s || '').toLowerCase().includes(q))) continue;
    const d = near && e.lat != null ? distKm(lat, lon, e.lat, e.lon) : null;
    if (near && r > 0 && (d == null || d > r)) continue;
    out.push({...e, distance_km: d});
  }
  return out;
}

// places.json: [id, kind, lat, lon, name, [ids of the events held there], city]; details in data/places/<id % 20>.json.
async function placesList(p) {
  const [from, to] = windowOf(p), [items, all] = await Promise.all([get('/data/places.json'), get('/data/events.json')]);
  const byId = new Map(all.map(e => [e.id, e]));
  return items.map(([id, kind, lat, lon, name, evs, city]) =>
    [id, kind, lat, lon, name, evs.filter(i => byId.has(i) && overlaps(byId.get(i), from, to)).length, city]);
}
async function place(id, p) {
  const [from, to] = windowOf(p);
  const [chunk, items, all] = await Promise.all([get(`/data/places/${id % 20}.json`), get('/data/places.json'), get('/data/events.json')]);
  const d = chunk[id], it = items.find(x => x[0] === id);
  if (!d || !it) throw notFound();
  const byId = new Map(all.map(e => [e.id, e]));
  return {...d, events: it[5].map(i => byId.get(i)).filter(e => e && overlaps(e, from, to)).slice(0, 20)};
}

window.snapshotApi = async path => {
  const u = new URL(path, location.origin), p = u.searchParams;
  let m;
  if (u.pathname === '/api/meta') return {...await get('/data/meta.json'), today: today()};
  if (u.pathname === '/api/events') return events(p);
  if ((m = /^\/api\/events\/(\d+)$/.exec(u.pathname))) {
    const e = (await get('/data/events.json')).find(x => x.id === +m[1]);
    if (!e) throw notFound();
    return e;
  }
  if (u.pathname === '/api/places') return placesList(p);
  if ((m = /^\/api\/places\/(\d+)$/.exec(u.pathname))) return place(+m[1], p);
  throw notFound();
};

// Calendar files: the service worker answers /e/<id>.ics from data/ics.json. Until it controls the page (the first
// visit), the link is answered here, from the same file.
document.addEventListener('click', async ev => {
  const a = ev.target.closest('a[href$=".ics"]'), m = a && /^\/e\/(\d+)\.ics$/.exec(a.getAttribute('href'));
  if (!m || navigator.serviceWorker?.controller) return;
  ev.preventDefault();
  try {
    const body = (await get('/data/ics.json'))[m[1]];
    if (!body) return;
    const url = URL.createObjectURL(new Blob([body], {type: 'text/calendar'}));
    Object.assign(document.createElement('a'), {href: url, download: `event-${m[1]}.ics`}).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (err) { console.warn('calendar', err); }
});

if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker, hadOne = !!sw.controller;
  let reg;
  addEventListener('load', () => sw.register('/sw.js').then(r => { reg = r; }).catch(err => console.warn('service worker', err)));
  // An app left open for days: look for a new version when it is shown again, and offer it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reg?.update().catch(() => {}); });
  if (hadOne) sw.addEventListener('controllerchange', () => window.appToast?.('האירועים התעדכנו', {label: 'רענון', run: () => location.reload()}));
}
}
