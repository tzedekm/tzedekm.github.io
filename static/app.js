{
const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Links come from scraped pages: only plain http(s) may become an href (never javascript: or data:).
const safeUrl = u => { try { const x = new URL(String(u ?? '').trim()); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
const HORIZON = 60, WEEKS2 = 13;  // days loaded and offered; the default range is two weeks
const PAGE = 40;                  // cards drawn at a time
const RADII = [5, 10, 15, 25, 40, 60, 100];
const WD = ['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'];
const fShort = new Intl.DateTimeFormat('he-IL', {day: 'numeric', month: 'short'});
const fLong = new Intl.DateTimeFormat('he-IL', {weekday: 'long', day: 'numeric', month: 'long'});
const fMonth = new Intl.DateTimeFormat('he-IL', {month: 'long'});
const HERE = '__here';  // the "my location" choice in the city list
// tab: what the list and the map show. view: on a phone, the list or the map (a computer shows both).
const S = {meta: null, all: [], byId: new Map(), series: new Map(), tab: 'events', view: 'list',
           cats: new Set(), tags: new Set(), pkinds: new Set(), q: '', center: '', here: null, rad: 25, from: 0, to: WEEKS2,
           byDist: false, inMap: false, showPast: false, layer: false, rangeOpen: false,
           sel: null, extra: null, places: null, selPlace: null, place: null, spot: null, back: null};
let T0, map, mapReady = false, returnFocus = null;
let out = {pre: [], events: [], places: [], list: []};  // the last filtering (compute)

const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayDate = o => { const d = new Date(T0); d.setDate(d.getDate() + o); return d; };
const offOf = s => Math.round((parseDay(s) - T0) / 864e5);
const dayLabel = o => o === 0 ? 'היום' : o === 1 ? 'מחר' : `${WD[dayDate(o).getDay()]} ${fShort.format(dayDate(o))}`;
const num = n => n.toLocaleString('he-IL');
const price = e => e.is_free ? 'חינם' : e.price_min ? `מ־₪${e.price_min}` : 'מחיר לא צוין';
// The point distances are measured from: a chosen city or the visitor's location. None until one is chosen.
const centerLL = () => S.here && S.center === HERE ? S.here
  : (() => { const c = S.center && S.meta.cities.find(c => c.name === S.center); return c ? {lat: c.lat, lon: c.lon} : null; })();
const multiDay = e => e.end_date && e.end_date !== e.date;
const when = e => {
  const o = offOf(e.date), eo = e.end_date ? offOf(e.end_date) : o;
  return eo > o ? `${o <= 0 ? 'עכשיו' : 'מ' + dayLabel(o)} עד ${fShort.format(parseDay(e.end_date))}` : dayLabel(o);
};
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
// The clock in Israel, wherever the visitor's device is set to.
const clockIL = () => mins(new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).format(new Date()));
const todayIL = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Jerusalem'}).format(new Date());
const ICON = {
  share: '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 3v12M7 8l5-5 5 5"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  nav: '<path d="M3 11 21 3l-8 18-2-8z"/>',
  map: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  link: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  heart: '<path d="M12 20s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 7.200a4.300 4.300 0 0 1 7.500 2.600C19.500 15.400 12 20 12 20z"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
const catOf = id => S.meta.categories.find(c => c.id === id) || {emoji: '✨', color: '#55606e', he: ''};
const kindOf = id => S.meta.place_kinds.find(k => k.id === id) || S.meta.place_kinds.at(-1);
const TAG_EMO = {'חינם': '🎁', 'למשפחות': '👨‍👩‍👧', 'בחוץ': '☀️', 'ערב': '🌙', 'נגיש': '♿', 'כלבים בברכה': '🐶', 'חנוכה': '🕎'};
const DAY_COLORS = ['#e0245e', '#7b4ce0', '#f2542d', '#0e9aa7', '#1677c9', '#c27400', '#2f8f46'];
const wide = () => matchMedia('(min-width:900px)').matches;

let truncated = 0;  // the server sent only the first N events of the range (X-Events-Truncated)
async function api(path) {
  if (window.snapshotApi) return window.snapshotApi(path);  // the phone version: answers from files (snapshot.js)
  const r = await fetch(path);
  if (!r.ok) { const err = new Error(`${r.status} ${await r.text()}`); err.status = r.status; throw err; }
  if (path.startsWith('/api/events?')) truncated = +(r.headers.get('X-Events-Truncated') || 0);
  return r.json();
}
function toast(msg, action) {  // action: {label, run} adds a button
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label; b.addEventListener('click', () => { t.hidden = true; action.run(); });
    t.append(' ', b);
  }
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, action ? 8000 : 2600);
}
window.appToast = toast;  // snapshot.js tells about a new version with it
async function share({url, title, text}) {
  // On a phone the system share sheet (WhatsApp, Telegram…); on a computer, copy the link.
  if (navigator.share && matchMedia('(pointer:coarse)').matches) {
    try { await navigator.share({title, ...(text ? {text} : {url})}); } catch {}
    return;
  }
  try { await navigator.clipboard.writeText(text || url); toast(text ? 'הרשימה הועתקה' : 'הקישור הועתק'); }
  catch { prompt('להעתקה:', text || url); }
}

/* ---------- saved: kept in this browser only ---------- */
// The whole event is kept, so a saved one still opens without a connection or when it is no longer loaded.
const SV = (() => { try { const v = JSON.parse(localStorage.getItem('saved')) || {}; return {e: v.e || {}, p: v.p || {}}; } catch { return {e: {}, p: {}}; } })();
function keepSaved() { try { localStorage.setItem('saved', JSON.stringify(SV)); } catch { toast('הדפדפן לא מאפשר לשמור'); } }
const isSaved = key => !!SV[key[0]][key.slice(2)];
const savedEvents = () => Object.values(SV.e).filter(e => offOf(e.end_date || e.date) >= 0).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
const savedPlaces = () => Object.values(SV.p);
function toggleSaved(key) {
  const kind = key[0], id = +key.slice(2);
  const gone = SV[kind][id];
  if (gone) delete SV[kind][id];
  else if (kind === 'e') { const e = findEvent(id); if (!e) return; SV.e[id] = plain(e); }
  else { const p = placeRow(id); if (!p) return; SV.p[id] = p; }
  keepSaved();
  toast(gone ? 'הוסר מהשמורים' : 'נשמר ❤️', gone ? {label: 'ביטול', run: () => { SV[kind][id] = gone; keepSaved(); afterSave(key); }}
    : Object.keys(SV.e).length + Object.keys(SV.p).length === 1 ? {label: 'לשמורים', run: () => go('saved')} : undefined);
  afterSave(key);
}
function afterSave(key) {
  for (const b of $$(`[data-save="${key}"]`)) { b.setAttribute('aria-pressed', isSaved(key)); b.classList.toggle('on', isSaved(key)); }
  if (S.tab === 'saved') render(true); else renderNav();
}
const plain = e => Object.fromEntries(Object.entries(e).filter(([k]) => k[0] !== '_'));
function refreshSaved() {  // the details may have changed since; events long over are dropped
  let changed = false;
  for (const [id, e] of Object.entries(SV.e)) {
    const now = S.byId.get(+id);
    if (now) { SV.e[id] = plain(now); changed = true; }
    else if (offOf(e.end_date || e.date) < -30) { delete SV.e[id]; changed = true; }
  }
  if (changed) keepSaved();
}
const heart = key => `<button class="heart${isSaved(key) ? ' on' : ''}" type="button" data-save="${key}" aria-pressed="${isSaved(key)}" aria-label="שמירה">${icon('heart')}</button>`;

/* ---------- address: what is shown can be shared ---------- */
const defaultRange = () => S.from === 0 && S.to === WEEKS2;
function filtersActive() {
  return !!(S.q.trim() || S.center || S.inMap || (S.tab === 'places' ? S.pkinds.size : S.cats.size || S.tags.size || !defaultRange()));
}
function query() {
  const p = new URLSearchParams();
  if (S.tab !== 'events') p.set('tab', S.tab);
  if (!defaultRange()) { p.set('from', iso(dayDate(S.from))); p.set('to', iso(dayDate(S.to))); }
  if (S.cats.size) p.set('cat', [...S.cats].join(','));
  if (S.tags.size) p.set('tag', [...S.tags].join(','));
  if (S.q.trim()) p.set('q', S.q.trim());
  if (S.center && S.center !== HERE) { p.set('near', S.center); p.set('r', S.rad); }  // never the visitor's own location
  if (S.layer || S.pkinds.size) p.set('places', S.pkinds.size ? [...S.pkinds].join(',') : '1');
  return p.toString();
}
function syncAddress() {
  const path = S.sel ? `/e/${S.sel}` : S.selPlace ? `/p/${S.selPlace}` : '/';
  const q = query(), url = path + (q ? '?' + q : '');
  if (url !== location.pathname + location.search) history.replaceState(history.state, '', url);
}
const openedPath = () => { const m = /^\/([ep])\/(\d+)$/.exec(location.pathname); return m ? {kind: m[1], id: +m[2]} : null; };
function readAddress() {
  const p = new URLSearchParams(location.search), day = /^\d{4}-\d\d-\d\d$/;
  const from = p.get('from') || '', to = p.get('to') || '';
  if (day.test(from) && day.test(to) && offOf(to) >= 0 && offOf(from) <= offOf(to)) {
    // A link from last week still opens: days already past are dropped, the range is cut to the days offered.
    const clamp = s => Math.min(HORIZON - 1, Math.max(0, offOf(s)));
    S.from = clamp(from); S.to = clamp(to);
  }
  const named = {today: [0, 0], tomorrow: [1, 1], weekend: weekend()}[p.get('when')];  // the app icon's shortcuts
  if (named) [S.from, S.to] = named;
  const ids = (k, ok) => (p.get(k) || '').split(',').filter(x => x && ok(x));
  ids('cat', x => S.meta.categories.some(c => c.id === x)).forEach(x => S.cats.add(x));
  ids('tag', x => S.meta.tags.includes(x)).forEach(x => S.tags.add(x));
  S.q = (p.get('q') || '').slice(0, 100);
  if (S.meta.cities.some(c => c.name === p.get('near'))) {
    S.center = p.get('near');
    const r = +p.get('r'); if (r >= 5 && r <= 100) S.rad = Math.round(r / 5) * 5;
  }
  if (p.get('places')) { S.layer = true; ids('places', x => S.meta.place_kinds.some(k => k.id === x)).forEach(x => S.pkinds.add(x)); }
  if (['places', 'saved'].includes(p.get('tab'))) S.tab = p.get('tab');
  return openedPath();
}

/* ---------- moving between the screens: the phone's Back button undoes one step ---------- */
// History entries: the first screen; one more for another tab or the map (n); one more for an open panel (s).
let ownBack = false;  // history.back() called from here: the state is already what it should be
const navState = extra => ({...history.state, tab: S.tab, view: S.view, s: 0, ...extra});
function show(tab, view) {
  if (tab === S.tab && view === S.view) { $('#side').scrollTop = 0; scrollTo({top: 0, behavior: 'smooth'}); return false; }
  if (S.view === 'list') show.y = {...show.y, [S.tab]: wide() ? $('#side').scrollTop : scrollY};
  const same = tab === S.tab;
  if (view === 'list' && $('#sheet').hidden) { S.sel = null; S.selPlace = null; S.place = null; }  // left chosen by "show on the map"
  S.tab = tab; S.view = view;
  if (!same) { S.inMap = false; S.byDist = false; }
  renderFrame(); ensureMap();
  render(true);
  const y = view === 'list' ? show.y?.[tab] || 0 : 0;
  if (wide()) { if (!same) $('#side').scrollTop = y; } else scrollTo(0, y);
  return true;
}
function go(to) {
  if (!$('#sheet').hidden) closeSheet();
  const [tab, view] = to === 'map' ? [S.tab, 'map'] : [to, 'list'];
  if (!show(tab, view)) return;
  const home = tab === 'events' && view === 'list';
  if (ownBack) return;  // a panel was just closed: its entry is reused when the step back arrives
  if (home && history.state?.n) { ownBack = true; history.back(); }
  else if (home || history.state?.n) history.replaceState(navState(), '');
  else history.pushState(navState({n: 1}), '', location.href);
}
addEventListener('popstate', () => {
  const st = history.state || {};
  if (ownBack) { ownBack = false; history.replaceState(navState({n: st.n}), ''); syncAddress(); return; }
  if (!st.s && !$('#sheet').hidden) { hideSheet(); mark(); }
  if (st.tab && (st.tab !== S.tab || st.view !== S.view)) show(st.tab, st.view);
  const at = st.s && $('#sheet').hidden && openedPath();  // Forward: open the panel again
  if (at) (at.kind === 'e' ? select : selectPlace)(at.id);
  syncAddress();
});

/* ---------- data ---------- */
// Search: the same word with or without quotes, maqaf or vowel points matches; every word must be found.
const norm = s => String(s || '').toLowerCase().replace(/[\u0591-\u05bd\u05bf-\u05c7"'׳״`’]/g, '').replace(/[־\-–—|/.,:;!?()\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
const terms = () => norm(S.q).split(' ').filter(Boolean);
const seriesKey = e => `${norm(e.title)}|${norm(e.venue)}|${e.city || ''}`;
function prepare(e) {
  e._o = offOf(e.date); e._eo = e.end_date ? offOf(e.end_date) : e._o;
  e._t = norm([e.title, e.venue, e.city, e.organizer, e.category_he, (e.tags || []).join(' '), e.description].join(' '));
  e._k = seriesKey(e);
  return e;
}
async function load() {
  $('#side').setAttribute('aria-busy', 'true');
  try {
    // Two months at once; every filter then works here, at once and without a connection.
    S.all = (await api('/api/events?' + new URLSearchParams({date_from: iso(T0), date_to: iso(dayDate(HORIZON - 1))}))).map(prepare);
  } catch (err) {
    console.error(err);
    $('#count').textContent = 'האירועים לא נטענו';
    $('#list').innerHTML = '<li class="empty">יש תקלה בחיבור לשרת. <button class="btn ghost small" data-act="reload">לנסות שוב</button></li>';
    return false;
  } finally { $('#side').removeAttribute('aria-busy'); }
  S.byId = new Map(S.all.map(e => [e.id, e]));
  S.series = Map.groupBy ? Map.groupBy(S.all, e => e._k) : S.all.reduce((m, e) => m.set(e._k, [...(m.get(e._k) || []), e]), new Map());
  refreshSaved();
  render();
  return true;
}
async function loadPlaces() {
  if (S.places) return;
  try {
    S.places = await api('/api/places?' + new URLSearchParams({date_from: iso(T0), date_to: iso(dayDate(HORIZON - 1))}));
    for (const p of S.places) p.t = norm(`${p[4]} ${p[6] || ''} ${kindOf(p[1]).he}`);
    loadPlaces.failed = false;
  } catch (err) { console.error(err); loadPlaces.failed = true; }
  render(true);
}
function distKm(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const kmText = d => d < 1 ? 'פחות מק״מ' : `${Math.round(d)} ק״מ`;
// The place an event is held at (the server's rule, app/places.py same_place): within 40 m, or within 250 m
// with a distinctive word of the place's name in the venue.
const GENERIC = new Set('מוזיאון מוזאון לאמנות לאומנות האמנות בית אולם היכל התרבות תרבות תיאטרון מרכז פארק גן גני לאומי שמורת טבע הגן העיר העירוני העירונית הספרייה ספריית ישראל של על שם the museum of park'.split(' '));
const words = s => new Set(String(s || '').toLowerCase().replace(/["'׳״`.,:;!?()\[\]\-–—|/]+/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !GENERIC.has(w)));
function placeOf(e) {
  if (!S.places || e.lat == null) return null;
  const vw = words(e.venue);
  let best = null, bd = Infinity;
  for (const p of S.places) {
    if (Math.abs(p[2] - e.lat) > 0.003 || Math.abs(p[3] - e.lon) > 0.003) continue;
    const d = distKm(e.lat, e.lon, p[2], p[3]);
    if (d < bd && (d <= 0.04 || (d <= 0.25 && [...words(p[4])].some(w => vw.has(w))))) { best = p; bd = d; }
  }
  return best;
}
const findEvent = id => S.byId.get(id) || (S.place?.events || []).find(x => x.id === id) || (S.extra?.id === id ? S.extra : null) || SV.e[id] || null;
function placeRow(id) {  // [id, kind, lat, lon, name, n events, city], also for a place opened before the list arrived
  const p = S.places?.find(x => x[0] === id) || SV.p[id];
  if (p) return [...p];
  return S.place?.id === id ? [id, S.place.kind, S.place.lat, S.place.lon, S.place.name, S.place.events.length, S.place.city] : null;
}

/* ---------- filtering ---------- */
const inRange = (e, from = S.from, to = S.to) => e._o <= to && e._eo >= from;
// Already over, or started more than an hour ago: no use to someone looking for something to do now.
function isOver(e, now) {
  if (e._o !== 0 || e._eo > 0 || !e.time) return false;
  return now > (e.end_time && e.end_time > e.time ? mins(e.end_time) : mins(e.time) + 60);
}
function inBounds(lat, lon) {
  if (!mapReady || lat == null) return false;
  return map.getBounds().contains([lon, lat]);
}
function compute() {
  const c = centerLL(), ts = terms(), now = clockIL();
  out.past = 0;
  if (S.tab === 'saved') {
    out.pre = []; out.byCat = []; out.events = savedEvents().map(e => prepare({...e})); out.places = savedPlaces();
  } else {
    out.pre = S.all.filter(e => {
      e._d = c && e.lat != null ? distKm(c.lat, c.lon, e.lat, e.lon) : null;
      if (c && (e._d == null || e._d > S.rad)) return false;
      for (const t of S.tags) if (!(e.tags || []).includes(t)) return false;
      if (!ts.every(t => e._t.includes(t))) return false;
      if (!S.showPast && isOver(e, now)) { if (!S.cats.size || S.cats.has(e.category)) out.past++; return false; }
      return true;
    });
    out.byCat = S.cats.size ? out.pre.filter(e => S.cats.has(e.category)) : out.pre;
    out.events = S.tab === 'events' ? out.byCat.filter(e => inRange(e)) : [];
    out.places = (S.tab === 'places' || S.layer) && S.places ? S.places.filter(p => {
      p.d = c ? distKm(c.lat, c.lon, p[2], p[3]) : null;
      return (!S.pkinds.size || S.pkinds.has(p[1])) && !(c && p.d > S.rad) && ts.every(t => p.t.includes(t));
    }) : [];
  }
  const here = S.inMap && mapReady;
  out.list = here ? out.events.filter(e => inBounds(e.lat, e.lon)) : out.events;
  out.plist = S.tab === 'events' ? [] : here ? out.places.filter(p => inBounds(p[2], p[3])) : out.places;
  if (S.tab === 'places') out.plist = [...out.plist].sort(c ? (a, b) => a.d - b.d : (a, b) => b[5] - a[5] || a[4].localeCompare(b[4], 'he'));
}
// Several hours of one show on the same day are one card.
function byShow(list) {
  const seen = new Map(), res = [];
  for (const e of list) {
    const k = `${e.date}|${e._k ?? seriesKey(e)}`, first = seen.get(k);
    if (first && e.time && first.e.time) first.times.push(e.time);
    else { const it = {e, times: e.time ? [e.time] : []}; if (!first) seen.set(k, it); res.push(it); }
  }
  return res;
}

/* ---------- controls ---------- */
const weekend = () => { const d = T0.getDay(); return d === 6 ? [0, 0] : [5 - d, 6 - d]; };
const presets = () => [['שבועיים', 0, WEEKS2], ['היום', 0, 0], ['מחר', 1, 1], ['סוף השבוע', ...weekend()], ['7 ימים', 0, 6], ['חודש', 0, 29]];
function renderDays() {
  let named = false;
  $('#presets').innerHTML = presets().map((p, i) => { const on = !named && S.from === p[1] && S.to === p[2]; named ||= on;
    return `<button class="pre${on ? ' on' : ''}" data-pre="${i}" aria-pressed="${on}">${p[0]}</button>`; }).join('')
    + `<button class="pre${S.rangeOpen || (!named && S.from !== S.to) ? ' on' : ''}" data-act="range" aria-expanded="${S.rangeOpen}" aria-controls="range">📅 תאריכים</button>`;
  $('#range').hidden = !S.rangeOpen;
  const d1 = $('#dfrom'), d2 = $('#dto');
  d1.min = d2.min = iso(T0); d1.max = d2.max = iso(dayDate(HORIZON - 1));
  d1.value = iso(dayDate(S.from)); d2.value = iso(dayDate(S.to));
  const cnt = Array(HORIZON).fill(0);
  for (const e of out.byCat || []) for (let i = Math.max(0, e._o); i <= Math.min(HORIZON - 1, e._eo); i++) cnt[i]++;
  $('#strip').innerHTML = cnt.map((c, i) => {
    const d = dayDate(i), on = S.from === i && S.to === i, inr = !on && !defaultRange() && i >= S.from && i <= S.to, sat = d.getDay() === 6;
    return (d.getDate() === 1 && i ? `<span class="mon">${fMonth.format(d)}</span>` : '')
      + `<button class="day${on ? ' on' : ''}${inr ? ' in' : ''}${sat ? ' sat' : ''}${c ? '' : ' zero'}" data-day="${i}" aria-pressed="${on}" aria-label="${fLong.format(d)}, ${c} אירועים"><span class="w">${i ? WD[d.getDay()] : 'היום'}</span><span class="n">${d.getDate()}</span><span class="c">${c}</span></button>`;
  }).join('');
}
function renderChips() {
  const chip = (attr, id, label, on, color, n, emoji) => `<button class="chip${color ? ' cat' : ''}${on ? ' on' : ''}" ${attr}="${esc(id)}"${color ? ` style="--c:${color}"` : ''} aria-pressed="${on}"><span class="em" aria-hidden="true">${emoji}</span>${esc(label)}${n == null ? '' : `<span class="n">${num(n)}</span>`}</button>`;
  const cn = {}, tn = {}, kn = {};
  for (const e of out.pre) if (inRange(e)) { cn[e.category] = (cn[e.category] || 0) + 1; }
  for (const e of out.byCat || []) if (inRange(e)) for (const t of e.tags || []) tn[t] = (tn[t] || 0) + 1;
  for (const p of S.places || []) kn[p[1]] = (kn[p[1]] || 0) + 1;
  // What has nothing now is left out, unless it is chosen (so it can be turned off).
  $('#cats').innerHTML = S.meta.categories.filter(c => cn[c.id] || S.cats.has(c.id)).map(c => chip('data-cat', c.id, c.he, S.cats.has(c.id), c.color, cn[c.id] || 0, c.emoji)).join('');
  $('#tags').innerHTML = S.meta.tags.filter(t => tn[t] || S.tags.has(t)).map(t => chip('data-tag', t, t, S.tags.has(t), '', tn[t] || 0, TAG_EMO[t] || '🏷️')).join('');
  $('#pkinds').innerHTML = S.meta.place_kinds.map(k => chip('data-pkind', k.id, k.he, S.pkinds.has(k.id), k.color, S.places ? kn[k.id] || 0 : null, k.emoji)).join('');
  $('#cats').hidden = $('#tags').hidden = S.tab !== 'events';
  $('#pkinds').hidden = S.tab !== 'places';
  $('#radrow').hidden = !S.center;
  $('#rad').innerHTML = [...new Set([...RADII, S.rad])].sort((a, b) => a - b).map(r => `<option value="${r}"${r === S.rad ? ' selected' : ''}>עד ${r} ק״מ</option>`).join('');
  $('#center').value = S.center;
  $('#center').parentElement.classList.toggle('on', !!S.center);
  $('#reset').hidden = S.tab === 'saved' || !filtersActive();
  $('#sharesearch').hidden = S.tab === 'saved' ? !(out.events.length + out.places.length) : !filtersActive();
  $('#sort').hidden = !(S.tab === 'events' && S.center && out.list.length > 1);
  $('#sort').textContent = S.byDist ? 'לפי תאריך' : 'לפי מרחק';
  $('#qx').hidden = !S.q;
}
function renderNav() {
  for (const b of $$('[data-go]')) {
    const to = b.dataset.go, on = to === 'map' ? S.view === 'map' : to === S.tab && (S.view !== 'map' || !b.closest('.dock'));
    on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  }
  const n = savedEvents().length + savedPlaces().length;
  for (const b of $$('[data-saved]')) b.textContent = n || '';
}
function renderFrame() {
  const c = document.body.classList;
  c.toggle('view-map', S.view === 'map');
  for (const t of ['events', 'places', 'saved']) c.toggle('tab-' + t, S.tab === t);
  $('#inmap').setAttribute('aria-pressed', S.inMap);
  $('#layer').setAttribute('aria-pressed', S.layer);
  renderNav();
}

/* ---------- the list ---------- */
function soon(e) {
  if (e._o !== 0 || !e.time) return '';
  const d = mins(e.time) - clockIL();
  return d <= 0 ? (d > -60 ? 'התחיל עכשיו' : '') : d < 60 ? `בעוד ${d} דק׳` : d < 180 ? `בעוד ${Math.round(d / 60) === 1 ? 'שעה' : Math.round(d / 60) === 2 ? 'שעתיים' : '3 שעות'}` : '';
}
const moreDates = e => new Set((S.series.get(e._k) || []).filter(x => x.date > e.date).map(x => x.date)).size;
function card({e, times}, withDate = false) {
  const tm = times.length ? times.slice(0, 3).join(' · ') + (times.length > 3 ? ' ועוד' : '') : multiDay(e) ? 'רצוף' : 'כל היום';
  const where = [e.venue, e.city].filter(Boolean).join(' · '), s = times.length < 2 && soon(e), more = moreDates(e);
  const pills = [
    s ? `<span class="pill soon">${s}</span>` : '',
    e.is_free ? '<span class="pill free">חינם</span>' : e.price_min ? `<span class="pill">מ־₪${esc(e.price_min)}</span>` : '',
    multiDay(e) ? `<span class="pill">${esc(when(e))}</span>` : '',
    e._d != null ? `<span class="pill">${kmText(e._d)}</span>` : '',
    more ? `<span class="pill">${more === 1 ? 'עוד מועד' : `עוד ${more} מועדים`}</span>` : '',
  ].join('');
  return `<li class="it"><a class="card${S.sel === e.id ? ' sel' : ''}" href="/e/${e.id}" data-id="${e.id}" style="--c:${e.color}">
    <span class="ic" aria-hidden="true">${catOf(e.category).emoji}</span>
    <span class="bd"><span class="meta"><b class="tm">${withDate ? esc(dayLabel(Math.max(0, e._o))) + ' · ' : ''}${esc(tm)}</b><span>${esc(e.category_he)}</span></span>
    <b class="tt">${esc(e.title)}</b>
    ${where ? `<span class="sub">${esc(where)}</span>` : ''}
    ${pills ? `<span class="facts">${pills}</span>` : ''}</span></a>${heart('e:' + e.id)}</li>`;
}
function placeCard(p) {
  const k = kindOf(p[1]);
  const pills = [p.d != null ? `<span class="pill">${kmText(p.d)}</span>` : '',
    p[5] ? `<span class="pill">${p[5] === 1 ? 'אירוע אחד בקרוב' : `${num(p[5])} אירועים בקרוב`}</span>` : ''].join('');
  return `<li class="it"><a class="card${S.selPlace === p[0] ? ' sel' : ''}" href="/p/${p[0]}" data-place="${p[0]}" style="--c:${k.color}">
    <span class="ic" aria-hidden="true">${k.emoji}</span>
    <span class="bd"><span class="meta"><span>${esc(k.he)}</span></span><b class="tt">${esc(p[4])}</b>
    ${p[6] ? `<span class="sub">${esc(p[6])}</span>` : ''}${pills ? `<span class="facts">${pills}</span>` : ''}</span></a>${heart('p:' + p[0])}</li>`;
}
function dayHead(o) {
  const d = dayDate(o);
  return `<li class="dayhead" style="--d:${DAY_COLORS[d.getDay()]}"><b>${o === 0 ? 'היום' : o === 1 ? 'מחר' : fLong.format(d).split(',')[0]}</b><span>${fShort.format(d)}</span></li>`;
}
let rows = [], drawn = 0, more;  // html of every row; how many are in the page; the watcher that adds the next ones
function draw(upTo) {
  const list = $('#list');
  list.querySelector('.sentinel')?.remove();
  list.insertAdjacentHTML('beforeend', rows.slice(drawn, upTo).map(r => r()).join('') + (upTo < rows.length ? '<li class="sentinel" aria-hidden="true"></li>' : ''));
  drawn = Math.min(upTo, rows.length);
  more?.disconnect();
  const s = list.querySelector('.sentinel');
  if (!s) return;
  more = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) draw(drawn + PAGE); }, {root: wide() ? $('#side') : null, rootMargin: '900px'});
  more.observe(s);
}
function listRows() {
  const r = [];
  if (S.tab === 'events' && out.past && S.from === 0) r.push(() => `<li class="note-row"><button class="linkbtn" data-act="past">${out.past === 1 ? 'אירוע אחד מהיום כבר התחיל' : `${num(out.past)} אירועים מהיום כבר התחילו`}: להציג בכל זאת</button></li>`);
  if (S.tab === 'places' && !S.center) r.push(() => '<li class="note-row"><button class="btn ghost small" data-act="locate">📍 מה קרוב אליי?</button><span class="sub">או בוחרים עיר למעלה</span></li>');
  if (S.byDist && S.tab === 'events') for (const g of byShow([...out.list].sort((a, b) => a._d - b._d || a._o - b._o))) r.push(() => card(g, true));
  else {
    let last = null;
    const from = S.tab === 'saved' ? 0 : S.from;
    for (const g of byShow(out.list)) {
      const o = Math.max(g.e._o, from);  // an exhibition that is already running is listed on the first day
      if (o !== last) { r.push(() => dayHead(o)); last = o; }
      r.push(() => card(g));
    }
  }
  if (S.tab === 'saved' && out.plist.length) r.push(() => '<li class="dayhead" style="--d:#0e9aa7"><b>מקומות ששמרתי</b></li>');
  for (const p of out.plist) r.push(() => placeCard(p));
  if (S.tab === 'places' && r.length) r.push(() => '<li class="note-row sub">מידע על המקומות: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">תורמי OpenStreetMap</a></li>');
  if (S.tab === 'events' && S.meta.snapshot_at && r.length) r.push(() => `<li class="note-row sub">הרשימה עודכנה ב־${fShort.format(new Date(S.meta.snapshot_at))}</li>`);
  return r;
}
function emptyRow() {
  if (S.tab === 'saved') return `<li class="empty"><span class="big" aria-hidden="true">💜</span><b>עוד לא שמרת כלום</b><span>לחיצה על הלב שומרת אירוע או מקום כאן, במכשיר הזה.</span><button class="btn pri small" data-go="events">לאירועים</button></li>`;
  if (S.tab === 'places' && !S.places) return loadPlaces.failed ? '<li class="empty">האטרקציות לא נטענו. <button class="btn ghost small" data-act="places-retry">לנסות שוב</button></li>' : '<li class="empty">טוען…</li>';
  return `<li class="empty"><span class="big" aria-hidden="true">🔭</span><b>לא מצאנו ${S.tab === 'places' ? 'מקומות' : 'אירועים'} כאלה</b>
    <span>אולי ${S.tab === 'places' ? '' : 'בימים אחרים, או '}עם פחות סינונים?</span>${filtersActive() ? '<button class="btn pri small" data-act="reset">לנקות את הסינון</button>' : ''}</li>`;
}
/* Ideas: one tap sets a few filters. Shown while nothing is chosen, each with what it would find. */
function ideas() {
  const [w1, w2] = weekend(), cat = c => e => e.category === c, tag = t => e => (e.tags || []).includes(t);
  return [
    {id: 'tonight', emoji: '🌙', he: 'הערב', from: 0, to: 0, tag: 'ערב', ok: tag('ערב'), bg: '#4c2fb0,#7b4ce0'},
    {id: 'kids', emoji: '🎈', he: 'סופ״ש עם הילדים', from: w1, to: w2, cat: 'family', ok: cat('family'), bg: '#d9730d,#f2a03d'},
    {id: 'music', emoji: '🎸', he: 'הופעות השבוע', from: 0, to: 6, cat: 'music', ok: cat('music'), bg: '#c2186b,#f2542d'},
    {id: 'stage', emoji: '🎭', he: 'סופ״ש על הבמה', from: w1, to: w2, cat: 'stage', ok: cat('stage'), bg: '#6a3fd8,#c2186b'},
    {id: 'learn', emoji: '💡', he: 'ללמוד משהו חדש', from: 0, to: WEEKS2, cat: 'learn', ok: cat('learn'), bg: '#1b55c9,#0e9aa7'},
    {id: 'free', emoji: '🎁', he: 'בלי לשלם', from: 0, to: WEEKS2, tag: 'חינם', ok: tag('חינם'), bg: '#0b7a4b,#2fae6d'},
  ].map(i => ({...i, n: out.pre.filter(e => inRange(e, i.from, i.to) && i.ok(e)).length})).filter(i => i.n >= 2);
}
function renderHero() {
  const h = $('#hero');
  h.hidden = S.tab !== 'events' || filtersActive() || !S.all.length;
  if (h.hidden) return;
  const hour = clockIL() / 60, hi = hour < 5 ? 'לילה טוב' : hour < 12 ? 'בוקר טוב' : hour < 17 ? 'צהריים טובים' : 'ערב טוב';
  h.innerHTML = `<h1>${hi}! מה עושים?</h1><p class="sub">${num(out.events.length)} אירועים בשבועיים הקרובים, ו־${num(out.pre.length)} בחודשיים</p>
    <div class="ideas">${ideas().map(i => `<button class="idea" data-idea="${i.id}" style="--g:${i.bg}"><span class="em" aria-hidden="true">${i.emoji}</span><b>${i.he}</b><span>${num(i.n)} אירועים</span></button>`).join('')}</div>`;
}
// The search box also finds attractions, and offers the distance filter when a town is typed.
function hintRow() {
  const ts = terms();
  if (S.tab !== 'events' || !ts.length) return '';
  const n = (S.places || []).filter(p => ts.every(t => p.t.includes(t))).length;
  const q = norm(S.q), city = !S.center && q.length >= 3 && S.meta.cities.find(c => norm(c.name).startsWith(q));
  const b = [city ? `<button class="chip" data-near="${esc(city.name)}">📍 הכול ליד ${esc(city.name)}</button>` : '',
    n ? `<button class="chip" data-go="places">🗺️ ${n === 1 ? 'אטרקציה אחת' : `${num(n)} אטרקציות`} בשם הזה</button>` : ''].join('');
  return b && `<li class="note-row">${b}</li>`;
}
const rangeText = () => S.from === S.to ? dayLabel(S.from) : `${fShort.format(dayDate(S.from))} – ${fShort.format(dayDate(S.to))}`;
function render(keep = false) {  // keep: the same list with small changes, so as many rows stay drawn
  compute();
  renderFrame(); renderDays(); renderChips(); renderHero();
  const n = out.list.length, np = out.plist.length, inMap = S.inMap && mapReady ? ' במפה' : '';
  $('#count').textContent = S.tab === 'saved' ? (n + np ? `${num(n + np)} שמורים` : 'השמורים שלי')
    : S.tab === 'places' ? (S.places ? `${num(np)} אטרקציות${inMap}` : 'טוען…')
    : truncated && !filtersActive() ? `יותר מ־${num(truncated)} אירועים: מוצגים הראשונים`
    : n ? `${num(n)} אירועים${inMap}` : 'אין אירועים';
  const had = keep ? drawn : 0;
  rows = listRows(); drawn = 0;
  const real = n + np > 0;
  $('#list').innerHTML = hintRow() + (real ? '' : emptyRow());
  if (!real && !(S.tab === 'events' && out.past)) rows = [];
  draw(Math.max(PAGE, had));
  $('#surprise').hidden = !real || !S.meta.features?.surprise;  // turned on and off in /admin
  updateMap();
  if (S.sel && !findEvent(S.sel)) closeSheet();
  syncAddress();
}
function refilter() {  // a filter changed: the answer is read from its top
  render();
  const side = $('#side');
  if (wide()) side.scrollTop = 0;
  else if (S.view === 'list') { const y = $('.listhead').getBoundingClientRect().top + scrollY - 70; if (scrollY > y) scrollTo(0, y); }
}
function mark() {  // the chosen card and point, without drawing the list again
  for (const c of $$('.card.sel')) c.classList.remove('sel');
  const c = S.sel ? $(`#list .card[data-id="${S.sel}"]`) : S.selPlace ? $(`#list .card[data-place="${S.selPlace}"]`) : null;
  c?.classList.add('sel');
  updatePick(); syncAddress();
}

/* ---------- map ---------- */
const mapShown = () => wide() || S.view === 'map';
function circle(lat, lon, km) {
  const pts = [], k = Math.cos(lat * Math.PI / 180);
  for (let i = 0; i <= 64; i++) { const a = i / 64 * 2 * Math.PI; pts.push([lon + km / (111.32 * k) * Math.cos(a), lat + km / 110.57 * Math.sin(a)]); }
  return {type: 'Feature', geometry: {type: 'Polygon', coordinates: [pts]}, properties: {}};
}
const point = (lat, lon, properties = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [lon, lat]}, properties});
const collection = features => ({type: 'FeatureCollection', features});
function fitCenter() {
  const c = centerLL();
  if (!mapReady || !mapShown() || !c) return;
  const dLat = S.rad / 110.57, dLon = S.rad / (111.32 * Math.cos(c.lat * Math.PI / 180));
  map.fitBounds([[c.lon - dLon, c.lat - dLat], [c.lon + dLon, c.lat + dLat]], {padding: 30, maxZoom: 13, duration: 600});
}
let spots = new Map();  // "lat,lon" -> the events there: one venue is one point, however many events it has
const spotKey = e => `${e.lat.toFixed(5)},${e.lon.toFixed(5)}`;
function updateMap() {
  if (!mapReady) return;
  spots = new Map();
  for (const e of S.extra && !out.events.some(e => e.id === S.extra.id) && S.tab === 'events' ? [...out.events, S.extra] : out.events)
    if (e.lat != null) { const k = spotKey(e); spots.has(k) ? spots.get(k).push(e) : spots.set(k, [e]); }
  map.getSource('events').setData(collection([...spots].map(([key, es]) => {
    const n = {}; for (const e of es) n[e.category] = (n[e.category] || 0) + 1;
    return point(es[0].lat, es[0].lon, {key, n: es.length, img: 'cat-' + Object.keys(n).sort((a, b) => n[b] - n[a])[0]});
  })));
  map.getSource('places').setData(collection(out.places.map(p => point(p[2], p[3], {id: p[0], n: p[5] || 0, img: 'pk-' + kindOf(p[1]).id}))));
  const c = S.tab === 'saved' ? null : centerLL();
  map.getSource('radius').setData(collection(c ? [circle(c.lat, c.lon, S.rad)] : []));
  map.getSource('center').setData(collection(c ? [point(c.lat, c.lon)] : []));
  updatePick(); updatePeek();
}
function updatePick() {  // the open event or place: its own large marker, also when its neighbours are in a cluster
  if (!mapReady) return;
  const e = S.sel ? findEvent(S.sel) : null, p = !e && S.place;
  const f = e?.lat != null ? point(e.lat, e.lon, {img: 'cat-' + catOf(e.category).id, color: e.color})
    : p ? point(p.lat, p.lon, {img: 'pk-' + kindOf(p.kind).id, color: p.color})
    : S.spot && spots.has(S.spot) ? point(...S.spot.split(',').map(Number), {img: 'cat-' + spots.get(S.spot)[0].category, color: spots.get(S.spot)[0].color}) : null;
  map.getSource('pick').setData(collection(f ? [f] : []));
}
function updatePeek() {  // what is in view, as cards along the bottom of the phone's map; also the text on the map
  if (!mapReady) return;
  const phone = !wide(), es = out.events.filter(e => inBounds(e.lat, e.lon)), ps = S.tab === 'events' ? [] : out.places.filter(p => inBounds(p[2], p[3]));
  const parts = [S.tab !== 'places' ? `${num(phone ? es.length : out.events.length)} אירועים` : '', S.tab === 'places' ? `${num(phone ? ps.length : out.places.length)} אטרקציות` : ''].filter(Boolean);
  $('#mapinfo').textContent = parts.join(' · ') + (phone ? ' במסך' : S.tab === 'events' ? ` · ${rangeText()}` : '');
  if (!phone || S.view !== 'map') return;
  const c = map.getCenter(), near = (la, lo) => distKm(c.lat, c.lng, la, lo);
  $('#peek').innerHTML = [...byShow(es).slice(0, 25).map(g => card(g, true)),
    ...ps.map(p => [near(p[2], p[3]), p]).sort((a, b) => a[0] - b[0]).slice(0, 25).map(x => placeCard(x[1]))].join('');
  $('#peek').scrollLeft = 0;
}
// Markers are drawn here: the category's emoji on its colour (events), or on white with a ring (attractions).
function marker(emoji, color, size, ring) {
  const k = 2, c = document.createElement('canvas'), pad = 3, r = size / 2;
  c.width = c.height = (size + pad * 2) * k;
  const x = c.getContext('2d');
  x.scale(k, k);
  x.shadowColor = 'rgba(40,10,60,.35)'; x.shadowBlur = 3 * k; x.shadowOffsetY = k;
  x.beginPath(); x.arc(r + pad, r + pad, r, 0, 7); x.fillStyle = ring ? color : '#fff'; x.fill();
  x.shadowColor = 'transparent';
  x.beginPath(); x.arc(r + pad, r + pad, r - 2.5, 0, 7); x.fillStyle = ring ? '#fff' : color; x.fill();
  x.font = `${size * 0.5}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#000';
  x.fillText(emoji, r + pad, r + pad + size * 0.035);
  return x.getImageData(0, 0, c.width, c.height);
}
function ensureMap() {  // on a phone the map is loaded when it is first opened
  if (!mapShown()) return;
  if (map) { requestAnimationFrame(() => { map.resize(); updatePeek(); if (ensureMap.then) { ensureMap.then(); ensureMap.then = null; } }); return; }
  if (window.maplibregl) initMap(); else $('#mapinfo').textContent = 'ספריית המפה לא נטענה (בדקו חיבור לרשת)';
}
function initMap() {
  maplibregl.setRTLTextPlugin('https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.min.js', true);
  const dark = matchMedia('(prefers-color-scheme:dark)').matches;
  map = new maplibregl.Map({container: 'map', style: `https://tiles.openfreemap.org/styles/${dark ? 'fiord' : 'liberty'}`,
    bounds: [[34.3, 31.15], [35.75, 33.15]], fitBoundsOptions: {padding: wide() ? 20 : {top: 50, bottom: 150, left: 10, right: 10}}, minZoom: 5, maxBounds: [[32.5, 28.8], [37.5, 34.2]], attributionControl: {compact: true},
    dragRotate: false, pitchWithRotate: false,
    locale: {'NavigationControl.ZoomIn': 'הגדלה', 'NavigationControl.ZoomOut': 'הקטנה'}});
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({showCompass: false}), 'bottom-left');
  map.on('error', ev => { if (!mapReady) $('#mapinfo').textContent = 'שכבת המפה לא נטענה (בדקו חיבור לרשת)'; console.warn(ev.error); });
  map.once('style.load', () => {  // the points do not wait for the background to load
    // Show place names in Hebrew where OpenStreetMap has them.
    for (const l of map.getStyle().layers) {
      if (l.type === 'symbol' && JSON.stringify(map.getLayoutProperty(l.id, 'text-field') || '').includes('name'))
        map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:he'], ['get', 'name']]);
    }
    for (const c of S.meta.categories) map.addImage('cat-' + c.id, marker(c.emoji, c.color, 34), {pixelRatio: 2});
    for (const k of S.meta.place_kinds) map.addImage('pk-' + k.id, marker(k.emoji, k.color, 27, true), {pixelRatio: 2});
    const empty = collection([]);
    map.addSource('events', {type: 'geojson', data: empty, cluster: true, clusterRadius: 46, clusterMaxZoom: 13, clusterProperties: {sum: ['+', ['get', 'n']]}});
    for (const s of ['radius', 'center', 'pick']) map.addSource(s, {type: 'geojson', data: empty});
    map.addSource('places', {type: 'geojson', data: empty, cluster: true, clusterRadius: 44, clusterMaxZoom: 12});
    const add = l => map.addLayer(l);
    add({id: 'radius-fill', type: 'fill', source: 'radius', paint: {'fill-color': '#e0245e', 'fill-opacity': 0.06}});
    add({id: 'radius-line', type: 'line', source: 'radius', paint: {'line-color': '#e0245e', 'line-width': 1.5, 'line-dasharray': [3, 2]}});
    add({id: 'center', type: 'circle', source: 'center', paint: {'circle-radius': 6, 'circle-color': '#1677c9', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3}});
    // Attractions sit under the events, in teal, so the two are told apart.
    add({id: 'place-clusters', type: 'circle', source: 'places', filter: ['has', 'point_count'],
      paint: {'circle-color': '#ffffff', 'circle-stroke-color': '#0e9aa7', 'circle-stroke-width': 2.5, 'circle-radius': ['step', ['get', 'point_count'], 13, 20, 16, 100, 20]}});
    add({id: 'place-count', type: 'symbol', source: 'places', filter: ['has', 'point_count'],
      layout: {'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-allow-overlap': true}, paint: {'text-color': '#0b6f79'}});
    add({id: 'place-points', type: 'symbol', source: 'places', filter: ['!', ['has', 'point_count']],
      layout: {'icon-image': ['get', 'img'], 'icon-allow-overlap': true}});
    // Bigger groups go from coral to pink to violet, each with a soft halo around it.
    const big = ['get', 'sum'], color = ['step', big, '#f2542d', 10, '#e0245e', 40, '#7b4ce0'], size = ['step', big, 17, 10, 21, 40, 26];
    add({id: 'cluster-halo', type: 'circle', source: 'events', filter: ['has', 'point_count'], paint: {'circle-color': color, 'circle-opacity': 0.22, 'circle-radius': ['+', size, 7]}});
    add({id: 'clusters', type: 'circle', source: 'events', filter: ['has', 'point_count'],
      paint: {'circle-color': color, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5, 'circle-radius': size}});
    add({id: 'cluster-count', type: 'symbol', source: 'events', filter: ['has', 'point_count'],
      layout: {'text-field': ['to-string', big], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-allow-overlap': true}, paint: {'text-color': '#ffffff'}});
    add({id: 'points', type: 'symbol', source: 'events', filter: ['!', ['has', 'point_count']], layout: {'icon-image': ['get', 'img'], 'icon-allow-overlap': true}});
    const several = ['all', ['!', ['has', 'point_count']], ['>', ['get', 'n'], 1]];
    add({id: 'badge', type: 'circle', source: 'events', filter: several, paint: {'circle-radius': 9.5, 'circle-color': '#1d1530', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-translate': [13, -13]}});
    add({id: 'badge-n', type: 'symbol', source: 'events', filter: several, layout: {'text-field': ['to-string', ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true},
      paint: {'text-color': '#fff', 'text-translate': [13, -13]}});
    add({id: 'pick-halo', type: 'circle', source: 'pick', paint: {'circle-color': ['get', 'color'], 'circle-opacity': 0.28, 'circle-radius': 34}});
    add({id: 'pick', type: 'symbol', source: 'pick', layout: {'icon-image': ['get', 'img'], 'icon-size': 1.35, 'icon-allow-overlap': true}});
    const expand = (layer, source) => map.on('click', layer, async ev => {
      const f = ev.features[0];
      if (source === 'places' && map.queryRenderedFeatures(ev.point, {layers: ['points', 'clusters']}).length) return;
      map.easeTo({center: f.geometry.coordinates, zoom: await map.getSource(source).getClusterExpansionZoom(f.properties.cluster_id)});
    });
    expand('clusters', 'events'); expand('place-clusters', 'places');
    map.on('click', 'points', ev => {
      const es = spots.get(ev.features[0].properties.key) || [];
      if (byShow(es).length > 1) openSpot(spotKey(es[0])); else if (es[0]) select(es[0].id);
    });
    map.on('click', 'place-points', ev => {  // an event drawn over the place wins: its own handler opens it
      if (!map.queryRenderedFeatures(ev.point, {layers: ['points', 'clusters']}).length) selectPlace(ev.features[0].properties.id);
    });
    for (const l of ['clusters', 'points', 'place-clusters', 'place-points']) {
      map.on('mouseenter', l, () => map.getCanvas().style.cursor = 'pointer');
      map.on('mouseleave', l, () => map.getCanvas().style.cursor = '');
    }
    map.on('moveend', () => { if (S.inMap && wide()) render(true); else updatePeek(); });
    mapReady = true;
    updateMap();
    const e = S.sel && findEvent(S.sel), p = S.place;
    if (e && e.lat != null) flyTo(e.lat, e.lon, 14); else if (p) flyTo(p.lat, p.lon, 14); else fitCenter();
  });
}
function flyTo(lat, lon, zoom) {
  if (!mapReady || !mapShown()) return;
  const open = !$('#sheet').hidden, h = map.getContainer().clientHeight;  // the point stays clear of the open panel
  map.easeTo({center: [lon, lat], zoom: Math.max(map.getZoom(), zoom), offset: !open ? [0, 0] : wide() ? [-210, 0] : [0, -h * 0.28]});
}

/* ---------- detail ---------- */
function contactLinks(s) {
  return String(s).split(/\s*[,;]\s*/).filter(Boolean).map(p => {
    if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(p)) return `<a href="mailto:${esc(p)}">${esc(p)}</a>`;
    const digits = p.replace(/[^\d*+]/g, '');
    return /^(\+?\d{7,13}|\*\d{4})$/.test(digits) ? `<a href="tel:${esc(digits)}" dir="ltr">${esc(p)}</a>` : esc(p);
  }).join(' · ');
}
const navLinks = (lat, lon) => lat == null ? '' :
  `<a class="tool" href="https://waze.com/ul?ll=${lat}%2C${lon}&navigate=yes" target="_blank" rel="noopener" aria-label="ניווט ב־Waze">${icon('nav')}Waze</a>
   <a class="tool" href="https://www.google.com/maps/dir/?api=1&destination=${lat}%2C${lon}" target="_blank" rel="noopener" aria-label="ניווט ב־Google Maps">${icon('map')}Google</a>`;
const onMapTool = lat => lat == null ? '' : `<button class="tool onmap" data-act="onmap">${icon('map')}במפה</button>`;
const saveTool = key => `<button class="tool save${isSaved(key) ? ' on' : ''}" data-save="${key}" aria-pressed="${isSaved(key)}">${icon('heart')}שמירה</button>`;
const head = (color, meta, title, sub) => `<div class="sh-head" style="--c:${color}">
    <button class="x" data-act="close" aria-label="סגירה">×</button>
    ${S.back ? `<button class="back" data-act="back">‹ חזרה אל ${esc(S.back.label)}</button>` : ''}
    <div class="meta">${meta}</div><h2 id="sheet-title" tabindex="-1">${esc(title)}</h2>${sub ? `<p class="whenbig">${sub}</p>` : ''}</div>`;
const eventRow = ({e, times}, attr = 'data-pev') => `<li><button class="pev" ${attr}="${e.id}" style="--c:${e.color}"><span class="ic" aria-hidden="true">${catOf(e.category).emoji}</span><span><span class="meta">${esc(when(e))}${times.length ? ' · ' + times.join(', ') : ''}</span><b>${esc(e.title)}</b></span></button></li>`;

function openSheet(html) {
  const sheet = $('#sheet');
  if (sheet.hidden) {
    returnFocus = document.activeElement?.closest?.('[data-id],[data-place]') ? document.activeElement : null;
    if (ownBack) { /* the entry left behind is being reused */ } else if (!history.state?.s) history.pushState(navState({s: 1}), '', location.href);
  }
  sheet.innerHTML = html;
  sheet.style.transform = '';
  sheet.hidden = false;
  sheet.scrollTop = 0;
  $('#sheet-title').focus({preventScroll: true});
}
function select(id, {keepBack = false, fly = true} = {}) {
  const found = findEvent(id);
  if (!found) return;
  const e = {...found, ticket_url: safeUrl(found.ticket_url), event_url: safeUrl(found.event_url), source_url: safeUrl(found.source_url)};
  if (e._k == null) prepare(e);
  S.sel = id;
  if (!keepBack) { S.selPlace = null; S.place = null; S.spot = null; S.back = null; }
  const tickets = e.ticket_url && e.ticket_url !== e.event_url;  // one button when it is the same page
  const dateText = fLong.format(parseDay(e.date)) + (multiDay(e) ? ' – ' + fLong.format(parseDay(e.end_date)) : '');
  const timeText = e.time ? e.time + (e.end_time && !multiDay(e) ? '–' + e.end_time : '') : (multiDay(e) ? '' : 'כל היום');
  const pl = placeOf(e), s = soon(e);
  const others = (S.series.get(e._k) || []).filter(x => x.id !== e.id);
  const around = e.lat == null ? [] : byShow(S.all.filter(x => x.date === e.date && x._k !== e._k && x.lat != null && distKm(e.lat, e.lon, x.lat, x.lon) < 3)
    .sort((a, b) => Math.abs(mins(a.time || '12:00') - mins(e.time || '12:00')) - Math.abs(mins(b.time || '12:00') - mins(e.time || '12:00')))).slice(0, 3);
  openSheet(`${head(e.color, `<span class="ic" aria-hidden="true">${catOf(e.category).emoji}</span>${esc(e.category_he)}${e.is_free ? '<span class="pill free">חינם</span>' : ''}${s ? `<span class="pill soon">${s}</span>` : ''}`,
      e.title, `${esc(dateText)}${timeText ? ` <b>${esc(timeText)}</b>` : ''}`)}
    <div class="sh-body">
      <div class="contact">
        ${e.event_url ? `<a class="btn ${tickets ? 'ghost' : 'pri'}" href="${esc(e.event_url)}" target="_blank" rel="noopener">${icon('link')}${e.ticket_url === e.event_url ? 'לדף האירוע: כרטיסים ופרטים' : 'לדף האירוע הרשמי'}</a>`
          : e.source_url ? `<a class="btn ghost" href="${esc(e.source_url)}" target="_blank" rel="noopener">${icon('link')}לדף שבו פורסם${e.source_name ? ' (' + esc(e.source_name.split(' · ')[0]) + ')' : ''}</a>` : ''}
        ${tickets ? `<a class="btn pri" href="${esc(e.ticket_url)}" target="_blank" rel="noopener">כרטיסים והרשמה</a>` : ''}
      </div>
      <div class="tools">
        ${saveTool('e:' + e.id)}
        <button class="tool" data-act="share-event">${icon('share')}שיתוף</button>
        <a class="tool" href="/e/${e.id}.ics" download>${icon('cal')}ליומן</a>
        ${onMapTool(e.lat)}
        ${e.venue ? navLinks(e.lat, e.lon) : ''}
      </div>
      <dl class="info">
        <div><dt>איפה</dt><dd>${esc([e.venue, e.address, e.city].filter(Boolean).join(', '))}${e._d != null ? `<div class="sub">${kmText(e._d)} מ${S.center === HERE ? 'המיקום שלך' : esc(S.center)}</div>` : ''}</dd></div>
        <div><dt>מחיר</dt><dd>${price(e)}</dd></div>
        ${e.organizer && e.organizer !== e.venue ? `<div><dt>מארגן</dt><dd>${esc(e.organizer)}</dd></div>` : ''}
        ${e.contact ? `<div><dt>טלפון / מייל</dt><dd>${contactLinks(e.contact)}</dd></div>` : ''}
      </dl>
      ${e.description ? `<p class="desc">${esc(e.description)}</p>` : ''}
      ${others.length ? `<h3 class="subhead">מועדים נוספים</h3><div class="dates">${others.slice(0, 12).map(x => `<button class="date" data-ev="${x.id}"><b>${esc(dayLabel(Math.max(0, x._o)))}</b>${esc(x.time || '')}</button>`).join('')}${others.length > 12 ? `<span class="sub">ועוד ${others.length - 12}</span>` : ''}</div>` : ''}
      ${pl ? `<button class="placelink" data-place="${pl[0]}" style="--c:${kindOf(pl[1]).color}"><i class="dot"></i><span>על המקום<b>${esc(pl[4])}</b></span>‹</button>` : ''}
      ${around.length ? `<h3 class="subhead">עוד באותו יום בסביבה</h3><ul class="here">${around.map(g => eventRow(g, 'data-ev')).join('')}</ul>` : ''}
      <div class="src">${e.source_name ? `פורסם ב: ${e.source_url ? `<a href="${esc(e.source_url)}" target="_blank" rel="noopener">${esc(e.source_name)}</a>` : esc(e.source_name)}. ` : ''}הפרטים נאספו אוטומטית: כדאי לוודא בדף האירוע לפני שיוצאים.</div>
    </div>`);
  if (e.lat != null && fly) flyTo(e.lat, e.lon, 12);
  mark();
}
const FEE = {yes: 'בתשלום', no: 'כניסה חופשית', donation: 'תרומה לפי בחירה'};
// Only an article a Hebrew reader can use (OSM may point to the Arabic or Russian one).
const wikiUrl = w => { const m = /^(he|en):(.+)$/.exec(w || ''); return m ? `https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(m[2].replace(/ /g, '_'))}` : null; };
const webUrl = u => !u ? null : /^https?:\/\//i.test(u) ? safeUrl(u) : /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(u) ? null : safeUrl('https://' + u);

async function selectPlace(id) {
  let p;
  try { p = await api(`/api/places/${id}?` + new URLSearchParams({date_from: iso(T0), date_to: iso(dayDate(HORIZON - 1))})); }
  catch (err) { console.error(err); toast(err.status === 404 ? 'המקום לא נמצא' : 'המקום לא נטען. אפשר לנסות שוב'); return; }
  S.sel = null; S.spot = null; S.selPlace = id; S.place = p;
  showPlace();
  flyTo(p.lat, p.lon, 13);
}
function showPlace() {
  S.sel = null; S.back = null;
  const p = S.place, site = webUrl(p.website), wiki = wikiUrl(p.wikipedia), evs = byShow(p.events.map(prepare));
  openSheet(`${head(p.color, `<span class="ic" aria-hidden="true">${kindOf(p.kind)?.emoji || '⭐'}</span>${esc(p.kind_he)}`, p.name, esc([p.address, p.city].filter(Boolean).join(', ')))}
    <div class="sh-body">
      ${site || wiki ? `<div class="contact">
        ${site ? `<a class="btn pri" href="${esc(site)}" target="_blank" rel="noopener">${icon('link')}לאתר המקום</a>` : ''}
        ${wiki ? `<a class="btn ghost" href="${esc(wiki)}" target="_blank" rel="noopener">בוויקיפדיה</a>` : ''}
      </div>` : ''}
      <div class="tools">
        ${saveTool('p:' + p.id)}
        <button class="tool" data-act="share-place">${icon('share')}שיתוף</button>
        ${onMapTool(p.lat)}
        ${navLinks(p.lat, p.lon)}
      </div>
      <dl class="info">
        ${p.opening_hours ? `<div><dt>שעות</dt><dd dir="ltr" style="text-align:right">${esc(p.opening_hours)}<div class="note" dir="rtl">כפי שמופיע ב־OpenStreetMap. כדאי לבדוק באתר המקום לפני שיוצאים.</div></dd></div>` : ''}
        ${FEE[p.fee] ? `<div><dt>כניסה</dt><dd>${FEE[p.fee]}</dd></div>` : ''}
        ${p.wheelchair === 'yes' ? '<div><dt>נגישות</dt><dd>נגיש לכיסאות גלגלים</dd></div>' : p.wheelchair === 'limited' ? '<div><dt>נגישות</dt><dd>נגישות חלקית</dd></div>' : ''}
        ${p.phone ? `<div><dt>טלפון</dt><dd>${contactLinks(p.phone)}</dd></div>` : ''}
      </dl>
      ${evs.length ? `<h3 class="subhead">אירועים כאן בקרוב</h3><ul class="here">${evs.map(g => eventRow(g)).join('')}</ul>` : ''}
      <div class="src">${p.source === 'osm' ? `מידע על המקום: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">תורמי OpenStreetMap</a> · <a href="https://www.openstreetmap.org/${esc(p.osm_id)}" target="_blank" rel="noopener">לתיקון המידע</a>` : 'מקום שאומת לפי אירועים שנערכו בו'}</div>
    </div>`);
  mark();
}
// A venue on the map with several events: the list of them.
function openSpot(key, fly = true) {
  const es = spots.get(key);
  if (!es) return;
  S.sel = null; S.selPlace = null; S.place = null; S.back = null; S.spot = key;
  const shows = byShow(es), e = es[0];
  openSheet(`${head(e.color, `<span class="ic" aria-hidden="true">📍</span>${num(es.length)} אירועים · ${esc(S.tab === 'saved' ? 'שמורים' : rangeText())}`, e.venue || e.city || 'כאן', esc([e.address, e.venue && e.city].filter(Boolean).join(', ')))}
    <div class="sh-body"><ul class="here">${shows.slice(0, 80).map(g => eventRow(g)).join('')}</ul></div>`);
  if (fly) flyTo(e.lat, e.lon, 13);
  mark();
}
function hideSheet() {
  const back = S.sel ? `[data-id="${S.sel}"]` : S.selPlace ? `[data-place="${S.selPlace}"]` : null;
  S.sel = null; S.selPlace = null; S.place = null; S.extra = null; S.spot = null; S.back = null;
  $('#sheet').hidden = true;
  if (mapReady) updatePick();
  if (S.view === 'map' && !wide()) return;
  queueMicrotask(() => {  // back to where the visitor was: the card that opened it, else the list
    const el = (back && $(`#list .card${back}`)) || (returnFocus?.isConnected ? returnFocus : null);
    (el || $('#list')).focus({preventScroll: true});
    returnFocus = null;
  });
}
function closeSheet() {
  if ($('#sheet').hidden) return;
  hideSheet(); mark();
  if (history.state?.s) { ownBack = true; history.back(); }
}
function resetFilters() {
  S.cats.clear(); S.tags.clear(); S.pkinds.clear(); S.q = ''; $('#q').value = '';
  S.center = ''; S.here = null; S.from = 0; S.to = WEEKS2; S.byDist = S.inMap = S.rangeOpen = false;
  refilter();
}
function locate() {
  if (!navigator.geolocation) { toast('הדפדפן לא מאפשר לקבל מיקום'); return; }
  toast('מאתרים את המיקום שלך…');
  navigator.geolocation.getCurrentPosition(p => {
    S.here = {lat: p.coords.latitude, lon: p.coords.longitude}; S.center = HERE;
    $('#toast').hidden = true;
    refilter(); fitCenter();
  }, () => { toast('לא התקבל מיקום. אפשר לבחור עיר מהרשימה'); $('#center').value = S.center; }, {timeout: 10000});
}

/* ---------- events ---------- */
const flip = (set, x) => { set.has(x) ? set.delete(x) : set.add(x); refilter(); };
const acts = {
  close: closeSheet,
  back: () => S.back?.go(),
  onmap: () => {  // from the list to this point on the phone's map
    const e = S.sel && findEvent(S.sel), [lat, lon] = e ? [e.lat, e.lon] : [S.place.lat, S.place.lon];
    if (S.view === 'map') { closeSheet(); flyTo(lat, lon, 14); return; }
    $('#sheet').hidden = true;  // the event stays chosen: its marker is the large one
    if (map) ensureMap.then = () => flyTo(lat, lon, 14);  // a map not loaded yet opens there by itself
    show(S.tab, 'map');
    history.replaceState(navState({n: 1}), '');  // the panel's entry becomes the map's: Back returns to the list
  },
  'share-event': () => share({url: `${location.origin}/e/${S.sel}`, title: findEvent(S.sel)?.title}),
  'share-place': () => share({url: `${location.origin}/p/${S.selPlace}`, title: S.place?.name}),
  reset: resetFilters, reload: load, locate,
  past: () => { S.showPast = true; render(); },
  range: () => { S.rangeOpen = !S.rangeOpen; renderDays(); if (S.rangeOpen) $('#dfrom').focus(); },
  'places-retry': loadPlaces,
};
document.addEventListener('click', ev => {
  const t = ev.target; let el;
  if (el = t.closest('[data-save]')) toggleSaved(el.dataset.save);
  else if (el = t.closest('a.card')) {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;  // open in a new tab as asked
    ev.preventDefault();
    el.dataset.id ? select(+el.dataset.id) : selectPlace(+el.dataset.place);
  }
  else if (el = t.closest('[data-go]')) go(el.dataset.go);
  else if (el = t.closest('[data-cat]')) flip(S.cats, el.dataset.cat);
  else if (el = t.closest('[data-tag]')) flip(S.tags, el.dataset.tag);
  else if (el = t.closest('[data-pkind]')) flip(S.pkinds, el.dataset.pkind);
  else if (el = t.closest('[data-day]')) { const i = +el.dataset.day; [S.from, S.to] = S.from === i && S.to === i ? [0, WEEKS2] : [i, i]; refilter(); }
  else if (el = t.closest('[data-pre]')) { const p = presets()[+el.dataset.pre]; S.from = p[1]; S.to = p[2]; S.rangeOpen = false; refilter(); }
  else if (el = t.closest('[data-idea]')) { const i = ideas().find(x => x.id === el.dataset.idea); if (!i) return; S.from = i.from; S.to = i.to; if (i.cat) S.cats.add(i.cat); if (i.tag) S.tags.add(i.tag); refilter(); }
  else if (el = t.closest('[data-near]')) { S.center = el.dataset.near; S.q = ''; $('#q').value = ''; refilter(); fitCenter(); }
  else if (el = t.closest('[data-pev]')) {  // from a place's or a venue's list: with a way back to it
    const key = S.spot, place = S.place;
    S.back = place ? {label: place.name, go: showPlace} : {label: spots.get(key)?.[0].venue || 'הרשימה', go: () => openSpot(key, false)};
    select(+el.dataset.pev, {keepBack: true, fly: false});
  }
  else if (el = t.closest('[data-ev]')) select(+el.dataset.ev, {keepBack: true});
  else if (el = t.closest('[data-place]')) selectPlace(+el.dataset.place);
  else if (el = t.closest('[data-act]')) acts[el.dataset.act]?.();
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') closeSheet();
  else if (ev.key === '/' && !ev.target.closest?.('input,textarea,select')) { ev.preventDefault(); $('#q').focus(); }
});
let qTimer;
$('#q').addEventListener('input', ev => { S.q = ev.target.value; clearTimeout(qTimer); qTimer = setTimeout(refilter, 120); });
$('#q').addEventListener('keydown', ev => { if (ev.key === 'Enter') ev.target.blur(); });  // hides the phone's keyboard
$('#qx').addEventListener('click', () => { S.q = ''; $('#q').value = ''; refilter(); $('#q').focus(); });
$('#rad').addEventListener('change', ev => { S.rad = +ev.target.value; refilter(); fitCenter(); });
$('#center').addEventListener('change', ev => {
  if (ev.target.value === HERE) { locate(); return; }
  S.center = ev.target.value; S.here = null; if (!S.center) S.byDist = false;
  refilter(); fitCenter();
});
for (const id of ['dfrom', 'dto']) $('#' + id).addEventListener('change', ev => {
  if (!ev.target.value) return;
  const o = Math.min(HORIZON - 1, Math.max(0, offOf(ev.target.value)));
  if (id === 'dfrom') { S.from = o; S.to = Math.max(o, S.to); } else { S.to = o; S.from = Math.min(o, S.from); }
  refilter();
});
$('#sort').addEventListener('click', () => { S.byDist = !S.byDist; refilter(); });
$('#reset').addEventListener('click', resetFilters);
$('#sharesearch').addEventListener('click', () => {
  if (S.tab !== 'saved') return share({url: location.origin + '/?' + query(), title: 'אירועים במפה'});
  share({title: 'הרשימה שלי', text: [...out.events.map(e => `${e.title}\n${when(e)}${e.time ? ' ' + e.time : ''}${e.venue ? ', ' + e.venue : ''}\n${location.origin}/e/${e.id}`),
    ...out.places.map(p => `${p[4]}${p[6] ? ', ' + p[6] : ''}\n${location.origin}/p/${p[0]}`)].join('\n\n')});
});
$('#inmap').addEventListener('click', () => { S.inMap = !S.inMap; refilter(); });
$('#layer').addEventListener('click', () => { S.layer = !S.layer; if (!S.layer) S.pkinds.clear(); render(true); });
$('#surprise').addEventListener('click', () => {
  // A random one among those shown (and not the one already open).
  const die = $('#surprise .die'), any = a => a[Math.floor(Math.random() * a.length)];
  die.classList.remove('roll'); void die.offsetWidth; die.classList.add('roll');
  if (S.tab === 'places' || !out.list.length) { const p = any(out.plist); if (p) selectPlace(p[0]); return; }
  const rest = out.list.filter(e => e.id !== S.sel);
  select(any(rest.length ? rest : out.list).id);
});
// The days scroll sideways with a mouse wheel too.
$('#strip').addEventListener('wheel', ev => { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) { ev.preventDefault(); $('#strip').scrollLeft -= ev.deltaY; } }, {passive: false});
// On a phone the panel is pulled down by its head to close it.
let pull = null;
$('#sheet').addEventListener('touchstart', ev => { pull = !wide() && ev.target.closest('.sh-head') && !ev.target.closest('button') ? {y: ev.touches[0].clientY, d: 0} : null; }, {passive: true});
$('#sheet').addEventListener('touchmove', ev => { if (!pull) return; pull.d = Math.max(0, ev.touches[0].clientY - pull.y); $('#sheet').style.transform = `translateY(${pull.d}px)`; }, {passive: true});
for (const end of ['touchend', 'touchcancel']) $('#sheet').addEventListener(end, () => { if (pull?.d > 90) closeSheet(); else $('#sheet').style.transform = ''; pull = null; });
matchMedia('(min-width:900px)').addEventListener('change', () => { ensureMap(); render(true); });
// Left open since yesterday: "today" has moved on.
document.addEventListener('visibilitychange', () => { if (!document.hidden && T0 && todayIL() > iso(T0) && $('#sheet').hidden) location.reload(); });
let installer = null;  // Chrome offers to install the phone version
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); installer = ev; $('#install').hidden = false; });
addEventListener('appinstalled', () => { $('#install').hidden = true; });
$('#install').addEventListener('click', async () => { $('#install').hidden = true; await installer?.prompt(); });

(async () => {
  try {
    S.meta = await api('/api/meta');
  } catch (err) {
    console.error(err);
    $('#count').textContent = 'האתר לא נטען';
    $('#list').innerHTML = '<li class="empty">אין חיבור לשרת כרגע. <button class="btn ghost small">לטעון מחדש</button></li>';
    $('#list').querySelector('button').addEventListener('click', () => location.reload());
    return;
  }
  T0 = parseDay(S.meta.today);
  const opened = readAddress();
  $('#center').innerHTML = `<option value="">בכל הארץ</option><option value="${HERE}">המיקום שלי</option>` + S.meta.cities.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
  $('#q').value = S.q;
  history.replaceState({tab: S.tab, view: S.view}, '');
  renderFrame(); ensureMap();
  if (opened?.kind === 'e') {
    try { S.extra = prepare(await api(`/api/events/${opened.id}`)); S.sel = opened.id; }
    catch (err) { toast(err.status === 404 ? 'האירוע לא נמצא, או שכבר הוסר מהמפה' : 'האירוע לא נטען'); }
  }
  if (await load()) {
    if (opened?.kind === 'e' && S.extra) select(opened.id);
    else if (opened?.kind === 'p') selectPlace(opened.id);
  }
  // The attractions come after the first screen; the list, the layer and the search use them.
  if (S.tab === 'places' || S.layer) loadPlaces(); else (window.requestIdleCallback || (f => setTimeout(f, 600)))(loadPlaces);
})();
}
