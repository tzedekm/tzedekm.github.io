{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Links come from scraped pages: only plain http(s) may become an href (never javascript: or data:).
const safeUrl = u => { try { const x = new URL(String(u ?? '').trim()); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
const NDAYS = 14, WD = ['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'];
const fShort = new Intl.DateTimeFormat('he-IL', {day: 'numeric', month: 'short'});
const fLong = new Intl.DateTimeFormat('he-IL', {weekday: 'long', day: 'numeric', month: 'long'});
const HERE = '__here';  // the "my location" choice in the city list
const S = {meta: null, events: [], cats: new Set(), tags: new Set(), q: '', center: '', here: null,
           rad: 25, from: 0, to: NDAYS - 1, sel: null, extra: null,
           placesOn: false, places: null, pkinds: new Set(), selPlace: null, place: null};
let T0, map, mapReady = false, returnFocus = null;

const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayDate = o => { const d = new Date(T0); d.setDate(d.getDate() + o); return d; };
const offOf = s => Math.round((parseDay(s) - T0) / 864e5);
const dayLabel = o => o === 0 ? 'היום' : o === 1 ? 'מחר' : `${WD[dayDate(o).getDay()]} ${fShort.format(dayDate(o))}`;
const price = e => e.is_free ? 'חינם' : e.price_min ? `מ־₪${e.price_min}` : 'מחיר לא צוין';
// The point distances are measured from: a chosen city or the visitor's location. None until one is chosen.
const centerLL = () => S.here && S.center === HERE ? S.here
  : (() => { const c = S.center && S.meta.cities.find(c => c.name === S.center); return c ? {lat: c.lat, lon: c.lon} : null; })();
const multiDay = e => e.end_date && e.end_date !== e.date;
const when = e => {
  const o = offOf(e.date), eo = e.end_date ? offOf(e.end_date) : o;
  return eo > o ? `${o <= 0 ? 'עכשיו' : 'מ' + dayLabel(o)} עד ${fShort.format(parseDay(e.end_date))}` : dayLabel(o);
};
const ICON = {
  share: '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 3v12M7 8l5-5 5 5"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  nav: '<path d="M3 11 21 3l-8 18-2-8z"/>',
  map: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  link: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
const catOf = id => S.meta.categories.find(c => c.id === id) || {emoji: '✨', color: '#55606e', he: ''};
const TAG_EMO = {'חינם': '🎁', 'למשפחות': '👨‍👩‍👧', 'בחוץ': '☀️', 'ערב': '🌙', 'נגיש': '♿', 'כלבים בברכה': '🐶', 'חנוכה': '🕎'};
const DAY_COLORS = ['#e0245e', '#7b4ce0', '#f2542d', '#0e9aa7', '#1677c9', '#c27400', '#2f8f46'];

let truncated = 0;  // the server sent only the first N events of the range (X-Events-Truncated)
async function api(path) {
  if (window.snapshotApi) return window.snapshotApi(path);  // the phone version: answers from files (snapshot.js)
  const r = await fetch(path);
  if (!r.ok) { const err = new Error(`${r.status} ${await r.text()}`); err.status = r.status; throw err; }
  if (path.startsWith('/api/events?')) truncated = +(r.headers.get('X-Events-Truncated') || 0);
  return r.json();
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 2600);
}
async function share(url, title) {
  // On a phone the system share sheet (WhatsApp, Telegram…); on a computer, copy the link.
  if (navigator.share && matchMedia('(pointer:coarse)').matches) {
    try { await navigator.share({title, url}); } catch {}
    return;
  }
  try { await navigator.clipboard.writeText(url); toast('הקישור הועתק'); }
  catch { prompt('הקישור:', url); }
}

/* ---------- address: what is shown can be shared ---------- */
function filtersActive() {
  return S.cats.size || S.tags.size || S.q.trim() || S.center || S.from !== 0 || S.to !== NDAYS - 1 || S.pkinds.size;
}
function query() {
  const p = new URLSearchParams();
  if (S.from !== 0 || S.to !== NDAYS - 1) { p.set('from', iso(dayDate(S.from))); p.set('to', iso(dayDate(S.to))); }
  if (S.cats.size) p.set('cat', [...S.cats].join(','));
  if (S.tags.size) p.set('tag', [...S.tags].join(','));
  if (S.q.trim()) p.set('q', S.q.trim());
  if (S.center && S.center !== HERE) { p.set('near', S.center); p.set('r', S.rad); }  // never the visitor's own location
  if (S.placesOn) p.set('places', S.pkinds.size ? [...S.pkinds].join(',') : '1');
  return p.toString();
}
function syncAddress() {
  const path = S.sel ? `/e/${S.sel}` : S.selPlace ? `/p/${S.selPlace}` : '/';
  const q = query(), url = path + (q ? '?' + q : '');
  if (url !== location.pathname + location.search) history.replaceState(history.state, '', url);  // keeps the map mode entry
}
function readAddress() {
  const p = new URLSearchParams(location.search), day = /^\d{4}-\d\d-\d\d$/;
  const from = p.get('from') || '', to = p.get('to') || '';
  if (day.test(from) && day.test(to) && offOf(to) >= 0 && offOf(from) <= offOf(to)) {
    // A link from last week still opens: days already past are dropped, the range is cut to the two weeks shown.
    const clamp = s => Math.min(NDAYS - 1, Math.max(0, offOf(s)));
    S.from = clamp(from); S.to = clamp(to);
  }
  const ids = (k, ok) => (p.get(k) || '').split(',').filter(x => x && ok(x));
  ids('cat', x => S.meta.categories.some(c => c.id === x)).forEach(x => S.cats.add(x));
  ids('tag', x => S.meta.tags.includes(x)).forEach(x => S.tags.add(x));
  S.q = (p.get('q') || '').slice(0, 100);
  if (S.meta.cities.some(c => c.name === p.get('near'))) {
    S.center = p.get('near');
    const r = +p.get('r'); if (r >= 5 && r <= 100) S.rad = Math.round(r / 5) * 5;
  }
  if (p.get('places')) { S.placesOn = true; ids('places', x => S.meta.place_kinds.some(k => k.id === x)).forEach(x => S.pkinds.add(x)); }
  const m = /^\/([ep])\/(\d+)$/.exec(location.pathname);
  return m ? {kind: m[1], id: +m[2]} : null;
}

/* ---------- data ---------- */
let loadSeq = 0;
async function load() {
  const p = new URLSearchParams({date_from: iso(T0), date_to: iso(dayDate(NDAYS - 1))});
  if (S.cats.size) p.set('cats', [...S.cats].join(','));
  if (S.tags.size) p.set('tags', [...S.tags].join(','));
  if (S.q.trim()) p.set('q', S.q.trim());
  const c = centerLL();
  if (c) { p.set('lat', c.lat); p.set('lon', c.lon); p.set('radius_km', S.rad); }
  const seq = ++loadSeq;
  $('.side').setAttribute('aria-busy', 'true');
  try {
    const ev = await api('/api/events?' + p);
    if (seq !== loadSeq) return;
    S.events = ev;
  } catch (err) {
    if (seq !== loadSeq) return;
    console.error(err);
    $('#count').textContent = 'האירועים לא נטענו';
    $('#list').innerHTML = `<li class="empty">יש תקלה בחיבור לשרת. <button class="btn ghost small" data-act="reload">לנסות שוב</button></li>`;
    return;
  } finally { if (seq === loadSeq) $('.side').removeAttribute('aria-busy'); }
  render();
}
async function loadPlaces() {
  if (S.places) return;
  try {
    S.places = await api('/api/places?' + new URLSearchParams({date_from: iso(T0), date_to: iso(dayDate(NDAYS - 1))}));
  } catch (err) { $('#pinfo').innerHTML = 'האטרקציות לא נטענו. <button class="linkbtn" data-act="places-retry">לנסות שוב</button>'; console.error(err); return; }
  render();
}
const kindOf = id => S.meta.place_kinds.find(k => k.id === id) || S.meta.place_kinds.at(-1);
// Places shown: the chosen kinds, within the distance, matching the search box. [id, kind, lat, lon, name, n events]
function visiblePlaces() {
  if (!S.placesOn || !S.places) return [];
  const c = centerLL(), q = S.q.trim();
  return S.places.filter(p => (!S.pkinds.size || S.pkinds.has(p[1])) && (!q || p[4].includes(q))
    && !(c && distKm(c.lat, c.lon, p[2], p[3]) > S.rad));
}
function distKm(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
// The place an event is held at (the server's rule, app/places.py same_place): within 40 m, or within 250 m
// with a distinctive word of the place's name in the venue. Only when the layer is on.
const GENERIC = new Set('מוזיאון מוזאון לאמנות לאומנות האמנות בית אולם היכל התרבות תרבות תיאטרון מרכז פארק גן גני לאומי שמורת טבע הגן העיר העירוני העירונית הספרייה ספריית ישראל של על שם the museum of park'.split(' '));
const words = s => new Set(String(s || '').toLowerCase().replace(/["'׳״`.,:;!?()\[\]\-–—|/]+/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !GENERIC.has(w)));
function placeOf(e) {
  if (!S.placesOn || !S.places || e.lat == null) return null;
  const vw = words(e.venue);
  let best = null, bd = Infinity;
  for (const p of S.places) {
    if (Math.abs(p[2] - e.lat) > 0.003 || Math.abs(p[3] - e.lon) > 0.003) continue;
    const d = distKm(e.lat, e.lon, p[2], p[3]);
    if (d < bd && (d <= 0.04 || (d <= 0.25 && [...words(p[4])].some(w => vw.has(w))))) { best = p; bd = d; }
  }
  return best;
}
const inRange = e => { const o = offOf(e.date), eo = e.end_date ? offOf(e.end_date) : o; return o <= S.to && eo >= S.from; };
const visible = () => S.events.filter(inRange);
const findEvent = id => S.events.find(x => x.id === id) || (S.place?.events || []).find(x => x.id === id) || (S.extra?.id === id ? S.extra : null);

/* ---------- controls ---------- */
const fri = () => (5 - T0.getDay() + 7) % 7;
const presets = () => [['הכל', 0, NDAYS - 1], ['היום', 0, 0], ['מחר', 1, 1], ['סוף השבוע', fri(), Math.min(NDAYS - 1, fri() + 1)], ['7 ימים', 0, 6]];
function renderDays() {
  $('#presets').innerHTML = presets().map((p, i) => { const on = S.from === p[1] && S.to === p[2];
    return `<button class="pre${on ? ' on' : ''}" data-pre="${i}" aria-pressed="${on}">${p[0]}</button>`; }).join('');
  const cnt = Array(NDAYS).fill(0);
  for (const e of S.events) { const o = offOf(e.date), eo = e.end_date ? offOf(e.end_date) : o; for (let i = Math.max(0, o); i <= Math.min(NDAYS - 1, eo); i++) cnt[i]++; }
  const all = S.from === 0 && S.to === NDAYS - 1;
  $('#strip').innerHTML = cnt.map((c, i) => {
    const d = dayDate(i), on = S.from === i && S.to === i, inr = !on && !all && i >= S.from && i <= S.to, sat = d.getDay() === 6;
    return `<button class="day${on ? ' on' : ''}${inr ? ' in' : ''}${sat ? ' sat' : ''}${c ? '' : ' zero'}" data-day="${i}" aria-pressed="${on}" aria-label="${fLong.format(d)}, ${c} אירועים"><span class="w">${i ? WD[d.getDay()] : 'היום'}</span><span class="n">${d.getDate()}</span><span class="c">${c}</span></button>`;
  }).join('');
}
function renderChips() {
  const chip = (attr, id, label, on, color, cls = '', emoji = '') => `<button class="chip${cls}${on ? ' on' : ''}" ${attr}="${esc(id)}"${color ? ` style="--c:${color}"` : ''} aria-pressed="${on}">${emoji ? `<span class="em" aria-hidden="true">${emoji}</span>` : color ? '<i></i>' : ''}${esc(label)}</button>`;
  $('#cats').innerHTML = S.meta.categories.map(c => chip('data-cat', c.id, c.he, S.cats.has(c.id), c.color, ' cat', c.emoji)).join('');
  $('#tags').innerHTML = S.meta.tags.map(t => chip('data-tag', t, t, S.tags.has(t), '', '', TAG_EMO[t] || '')).join('');
  $('#morecount').textContent = S.tags.size || '';
  $('#radrow').hidden = !S.center;
  $('#rad').value = S.rad;
  $('#radv').textContent = `${S.rad} ק״מ`;
  $('#pkinds').hidden = $('#pinfo').hidden = !S.placesOn;
  $('#pkinds').innerHTML = S.meta.place_kinds.map(k => chip('data-pkind', k.id, k.he, S.pkinds.has(k.id), k.color, ' pk cat', k.emoji)).join('');
  $('#reset').hidden = !filtersActive();
  $('#sharesearch').hidden = !filtersActive();
}
function card(e) {
  const c = centerLL(), tm = e.time || (multiDay(e) ? 'רצוף' : 'כל היום');
  const where = [e.venue, e.city].filter(Boolean).join(' · ');
  const pills = [
    e.is_free ? '<span class="pill free">חינם</span>' : e.price_min ? `<span class="pill">מ־₪${esc(e.price_min)}</span>` : '',
    multiDay(e) ? `<span class="pill">${esc(when(e))}</span>` : '',
    c && e.distance_km != null ? `<span class="pill">${e.distance_km < 1 ? 'פחות מק״מ' : Math.round(e.distance_km) + ' ק״מ'}</span>` : '',
  ].join('');
  return `<li><a class="card${S.sel === e.id ? ' sel' : ''}" href="/e/${e.id}" data-id="${e.id}" style="--c:${e.color}">
    <span class="ic" aria-hidden="true">${catOf(e.category).emoji}</span>
    <span class="bd"><span class="meta"><b class="tm">${esc(tm)}</b><span>${esc(e.category_he)}</span></span>
    <b class="tt">${esc(e.title)}</b>
    ${where ? `<span class="sub">${esc(where)}</span>` : ''}
    ${pills ? `<span class="facts">${pills}</span>` : ''}</span></a></li>`;
}
function dayHead(o) {
  const d = dayDate(o);
  return `<li class="dayhead" style="--d:${DAY_COLORS[d.getDay()]}"><b>${o === 0 ? 'היום' : o === 1 ? 'מחר' : fLong.format(d).split(',')[0]}</b><span>${fShort.format(d)}</span></li>`;
}
function render() {
  renderDays(); renderChips();
  const v = visible();
  $('#count').textContent = truncated
    ? `יותר מ־${truncated.toLocaleString('he-IL')} אירועים: מוצגים הראשונים. כדאי לסנן לפי סוג, מקום או מילה`
    : v.length ? `${v.length.toLocaleString('he-IL')} אירועים` : 'אין אירועים';
  let html = '', last = null;
  for (const e of v) {
    const o = Math.max(offOf(e.date), S.from);  // an exhibition that is already running is listed on the first day
    if (o !== last) { html += dayHead(o); last = o; }
    html += card(e);
  }
  $('#list').innerHTML = html || `<li class="empty"><span class="big" aria-hidden="true">🔭</span><b>לא מצאנו אירועים כאלה</b>
    <span>אולי בימים אחרים, או עם פחות סינונים?</span>${filtersActive() ? '<button class="btn pri small" data-act="reset">לנקות את הסינון</button>' : ''}</li>`;
  $('#surprise').hidden = !v.length;
  if (!render.told && !filtersActive() && S.events.length) {  // the first full load: how much there is to find
    render.told = true;
    $('#tagline').innerHTML = `מה עושים היום? <span>${S.events.length.toLocaleString('he-IL')} אירועים בשבועיים הקרובים, בכל הארץ</span>`;
  }
  const range = S.from === S.to ? dayLabel(S.from) : `${fShort.format(dayDate(S.from))} – ${fShort.format(dayDate(S.to))}`;
  const vp = visiblePlaces();
  $('#mapinfo').textContent = `${v.length.toLocaleString('he-IL')} אירועים · ${range}` + (S.placesOn ? ` · ${vp.length.toLocaleString('he-IL')} מקומות` : '');
  if (S.placesOn && !$('#pinfo').querySelector('[data-act=places-retry]'))
    $('#pinfo').innerHTML = S.places ? `${vp.length.toLocaleString('he-IL')} מקומות במפה. מידע: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">תורמי OpenStreetMap</a>` : 'טוען…';
  updateMap(v, vp);
  if (S.sel && !findEvent(S.sel)) closeSheet();
  syncAddress();
}

/* ---------- map ---------- */
function circle(lat, lon, km) {
  const pts = [], k = Math.cos(lat * Math.PI / 180);
  for (let i = 0; i <= 64; i++) { const a = i / 64 * 2 * Math.PI; pts.push([lon + km / (111.32 * k) * Math.cos(a), lat + km / 110.57 * Math.sin(a)]); }
  return {type: 'Feature', geometry: {type: 'Polygon', coordinates: [pts]}, properties: {}};
}
const wide = () => matchMedia('(min-width:900px)').matches;
const sidePad = () => wide() ? {right: 440, left: 40, top: 60, bottom: 40} : {top: 40, bottom: 40, left: 20, right: 20};
function fitCenter() {
  const c = centerLL();
  if (!mapReady || !c) return;
  const dLat = S.rad / 110.57, dLon = S.rad / (111.32 * Math.cos(c.lat * Math.PI / 180));
  map.fitBounds([[c.lon - dLon, c.lat - dLat], [c.lon + dLon, c.lat + dLat]], {padding: sidePad(), maxZoom: 13, duration: 600});
}
function updateMap(v, vp = visiblePlaces()) {
  if (!mapReady) return;
  map.getSource('places').setData({type: 'FeatureCollection', features: vp.map(p => ({
    type: 'Feature', geometry: {type: 'Point', coordinates: [p[3], p[2]]}, properties: {id: p[0], color: kindOf(p[1]).color, n: p[5]}}))});
  map.setFilter('place-selected', ['==', ['get', 'id'], S.selPlace ?? -1]);
  const shown = S.extra && !v.some(e => e.id === S.extra.id) ? [...v, S.extra] : v;  // an event opened from a link
  map.getSource('events').setData({type: 'FeatureCollection', features: shown.filter(e => e.lat != null).map(e => ({
    type: 'Feature', geometry: {type: 'Point', coordinates: [e.lon, e.lat]}, properties: {id: e.id, color: e.color, title: e.title}}))});
  const c = centerLL();
  map.getSource('radius').setData({type: 'FeatureCollection', features: c ? [circle(c.lat, c.lon, S.rad)] : []});
  map.getSource('center').setData({type: 'FeatureCollection', features: c ? [{type: 'Feature', geometry: {type: 'Point', coordinates: [c.lon, c.lat]}, properties: {}}] : []});
  map.setFilter('selected', ['==', ['get', 'id'], S.sel ?? -1]);
}
function initMap() {
  maplibregl.setRTLTextPlugin('https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.min.js', true);
  map = new maplibregl.Map({container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
    center: [35.0, 31.45], zoom: 6.4, minZoom: 5, maxBounds: [[32.5, 28.8], [37.5, 34.2]], attributionControl: {compact: true},
    // On a phone the page scrolls with one finger; the map moves with two (no getting stuck inside the map),
    // or with one in the full-screen map mode (setMapMode).
    cooperativeGestures: !wide() && !document.body.classList.contains('mapmode'),
    locale: {'CooperativeGesturesHandler.MobileHelpText': 'להזזת המפה: שתי אצבעות, או "מפה במסך מלא"',
             'CooperativeGesturesHandler.WindowsHelpText': 'כדי להגדיל את המפה, החזיקו Ctrl וגללו',
             'CooperativeGesturesHandler.MacHelpText': 'כדי להגדיל את המפה, החזיקו ⌘ וגללו',
             'NavigationControl.ZoomIn': 'הגדלה', 'NavigationControl.ZoomOut': 'הקטנה'}});
  map.addControl(new maplibregl.NavigationControl({showCompass: false}), 'bottom-left');
  map.on('error', ev => { if (!mapReady) $('#mapinfo').textContent = 'שכבת המפה לא נטענה (בדקו חיבור לרשת)'; console.warn(ev.error); });
  map.on('load', () => {
    // Show place names in Hebrew where OpenStreetMap has them.
    for (const l of map.getStyle().layers) {
      if (l.type === 'symbol' && map.getLayoutProperty(l.id, 'text-field') && !l.id.includes('shield'))
        map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:he'], ['get', 'name']]);
    }
    const empty = {type: 'FeatureCollection', features: []};
    map.addSource('events', {type: 'geojson', data: empty, cluster: true, clusterRadius: 38, clusterMaxZoom: 13});
    map.addSource('radius', {type: 'geojson', data: empty});
    map.addSource('center', {type: 'geojson', data: empty});
    map.addLayer({id: 'radius-fill', type: 'fill', source: 'radius', paint: {'fill-color': '#e0245e', 'fill-opacity': 0.06}});
    map.addLayer({id: 'radius-line', type: 'line', source: 'radius', paint: {'line-color': '#e0245e', 'line-width': 1.5, 'line-dasharray': [3, 2]}});
    map.addLayer({id: 'center', type: 'circle', source: 'center', paint: {'circle-radius': 6, 'circle-color': '#1677c9', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3}});
    // Places sit under the events: hollow rings, so an event dot at the same spot stays visible on top.
    map.addSource('places', {type: 'geojson', data: empty, cluster: true, clusterRadius: 30, clusterMaxZoom: 11});
    map.addLayer({id: 'place-clusters', type: 'circle', source: 'places', filter: ['has', 'point_count'],
      paint: {'circle-color': '#eef1f3', 'circle-stroke-color': '#7a8590', 'circle-stroke-width': 1.5,
              'circle-radius': ['step', ['get', 'point_count'], 11, 20, 14, 100, 17]}});
    map.addLayer({id: 'place-count', type: 'symbol', source: 'places', filter: ['has', 'point_count'],
      layout: {'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 12}, paint: {'text-color': '#4a545e'}});
    map.addLayer({id: 'place-points', type: 'circle', source: 'places', filter: ['!', ['has', 'point_count']],
      // With events, the ring is wider than an event dot, so it shows (and can be clicked) around one at the same spot.
      paint: {'circle-color': '#ffffff', 'circle-radius': ['case', ['>', ['get', 'n'], 0], 10, 5.5],
              'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['case', ['>', ['get', 'n'], 0], 4, 3]}});
    map.addLayer({id: 'place-selected', type: 'circle', source: 'places', filter: ['==', ['get', 'id'], -1],
      paint: {'circle-color': ['get', 'color'], 'circle-radius': 10, 'circle-stroke-color': '#14181c', 'circle-stroke-width': 3}});
    map.on('click', 'place-clusters', async ev => {
      const f = ev.features[0];
      const zoom = await map.getSource('places').getClusterExpansionZoom(f.properties.cluster_id);
      map.easeTo({center: f.geometry.coordinates, zoom});
    });
    map.on('click', 'place-points', ev => {
      // An event dot drawn over the place wins: its own handler opens it.
      if (map.queryRenderedFeatures(ev.point, {layers: ['points', 'clusters']}).length) return;
      selectPlace(ev.features[0].properties.id);
    });
    // Bigger groups go from coral to pink to violet, each with a soft halo around it.
    const clusterColor = ['step', ['get', 'point_count'], '#f2542d', 10, '#e0245e', 40, '#7b4ce0'];
    const clusterSize = ['step', ['get', 'point_count'], 15, 10, 19, 40, 24];
    map.addLayer({id: 'cluster-halo', type: 'circle', source: 'events', filter: ['has', 'point_count'],
      paint: {'circle-color': clusterColor, 'circle-opacity': 0.22, 'circle-radius': ['+', clusterSize, 7]}});
    map.addLayer({id: 'clusters', type: 'circle', source: 'events', filter: ['has', 'point_count'],
      paint: {'circle-color': clusterColor, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5, 'circle-radius': clusterSize}});
    map.addLayer({id: 'cluster-count', type: 'symbol', source: 'events', filter: ['has', 'point_count'],
      layout: {'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 14}, paint: {'text-color': '#ffffff'}});
    map.addLayer({id: 'points', type: 'circle', source: 'events', filter: ['!', ['has', 'point_count']],
      paint: {'circle-color': ['get', 'color'], 'circle-radius': 8.5, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5}});
    map.addLayer({id: 'selected', type: 'circle', source: 'events', filter: ['==', ['get', 'id'], -1],
      paint: {'circle-color': ['get', 'color'], 'circle-radius': 13, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 4}});
    map.on('click', 'clusters', async ev => {
      const f = ev.features[0];
      const zoom = await map.getSource('events').getClusterExpansionZoom(f.properties.cluster_id);
      map.easeTo({center: f.geometry.coordinates, zoom});
    });
    map.on('click', 'points', ev => select(ev.features[0].properties.id));
    for (const l of ['clusters', 'points', 'place-clusters', 'place-points']) {
      map.on('mouseenter', l, () => map.getCanvas().style.cursor = 'pointer');
      map.on('mouseleave', l, () => map.getCanvas().style.cursor = '');
    }
    mapReady = true;
    updateMap(visible());
    const e = S.sel && findEvent(S.sel), p = S.place;
    if (e && e.lat != null) flyTo(e.lon, e.lat, 13); else if (p) flyTo(p.lon, p.lat, 13); else fitCenter();
  });
}
// The phone's full-screen map: the map covers the page and moves with one finger. It is a history entry, so the
// phone's Back button returns to the list.
function setMapMode(on, fromHistory = false) {
  if (document.body.classList.contains('mapmode') === on) return;
  document.body.classList.toggle('mapmode', on);
  const b = $('#mapfull');
  b.setAttribute('aria-pressed', on);
  b.querySelector('span').textContent = on ? 'חזרה לרשימה' : 'מפה במסך מלא';
  if (map) {
    if (on || wide()) map.cooperativeGestures.disable(); else map.cooperativeGestures.enable();
    requestAnimationFrame(() => map.resize());
  }
  if (on && !fromHistory) history.pushState({mapmode: 1}, '', location.href);
  else if (!on && !fromHistory && history.state?.mapmode) history.back();
}
addEventListener('popstate', () => setMapMode(false, true));
$('#mapfull').addEventListener('click', () => setMapMode(!document.body.classList.contains('mapmode')));

function flyTo(lon, lat, zoom) {
  if (!mapReady) return;
  map.easeTo({center: [lon, lat], zoom: Math.max(map.getZoom(), zoom),
              padding: wide() ? {right: 440} : {bottom: map.getContainer().clientHeight * 0.4}});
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
   <a class="tool" href="https://www.google.com/maps/dir/?api=1&destination=${lat}%2C${lon}" target="_blank" rel="noopener" aria-label="ניווט ב־Google Maps">${icon('map')}Google Maps</a>`;

function openSheet(html) {
  const sheet = $('#sheet'), wasOpen = !sheet.hidden;
  if (!wasOpen) returnFocus = document.activeElement?.closest?.('[data-id],[data-place]') ? document.activeElement : null;
  sheet.innerHTML = html;
  sheet.hidden = false;
  sheet.scrollTop = 0;
  $('#sheet-title').focus({preventScroll: true});
}
function select(id, fromPlace = false) {
  const found = findEvent(id);
  if (!found) return;
  const e = {...found, ticket_url: safeUrl(found.ticket_url), event_url: safeUrl(found.event_url), source_url: safeUrl(found.source_url)};
  S.sel = id;
  if (!fromPlace) { S.selPlace = null; S.place = null; }
  const tickets = e.ticket_url && e.ticket_url !== e.event_url;  // one button when it is the same page
  const dateText = fLong.format(parseDay(e.date)) + (multiDay(e) ? ' – ' + fLong.format(parseDay(e.end_date)) : '');
  const timeText = e.time ? e.time + (e.end_time && !multiDay(e) ? '–' + e.end_time : '') : (multiDay(e) ? '' : 'כל היום');
  const c = centerLL(), pl = placeOf(e);
  openSheet(`<div class="sh-head" style="--c:${e.color}">
      <button class="x" data-act="close" aria-label="סגירה">×</button>
      ${fromPlace && S.place ? `<button class="back" data-act="back">‹ חזרה אל ${esc(S.place.name)}</button>` : ''}
      <div class="meta"><span class="ic" aria-hidden="true">${catOf(e.category).emoji}</span>${esc(e.category_he)}${e.is_free ? '<span class="pill free">חינם</span>' : ''}</div>
      <h2 id="sheet-title" tabindex="-1">${esc(e.title)}</h2>
      <p class="whenbig">${esc(dateText)}${timeText ? ` <b>${esc(timeText)}</b>` : ''}</p>
    </div>
    <div class="sh-body">
      <div class="contact">
        ${e.event_url ? `<a class="btn ${tickets ? 'ghost' : 'pri'}" href="${esc(e.event_url)}" target="_blank" rel="noopener">${icon('link')}${e.ticket_url === e.event_url ? 'לדף האירוע: כרטיסים ופרטים' : 'לדף האירוע הרשמי'}</a>`
          : e.source_url ? `<a class="btn ghost" href="${esc(e.source_url)}" target="_blank" rel="noopener">${icon('link')}לדף שבו פורסם${e.source_name ? ' (' + esc(e.source_name.split(' · ')[0]) + ')' : ''}</a>` : ''}
        ${tickets ? `<a class="btn pri" href="${esc(e.ticket_url)}" target="_blank" rel="noopener">כרטיסים והרשמה</a>` : ''}
      </div>
      <div class="tools">
        <button class="tool" data-act="share-event">${icon('share')}שיתוף</button>
        <a class="tool" href="/e/${e.id}.ics" download>${icon('cal')}הוספה ליומן</a>
        ${e.venue ? navLinks(e.lat, e.lon) : ''}
      </div>
      <dl class="info">
        <div><dt>איפה</dt><dd>${esc([e.venue, e.address, e.city].filter(Boolean).join(', '))}${c && e.distance_km != null ? `<div class="sub">${Math.round(e.distance_km)} ק״מ מ${S.center === HERE ? 'המיקום שלך' : esc(S.center)}</div>` : ''}</dd></div>
        <div><dt>מחיר</dt><dd>${price(e)}</dd></div>
        ${e.organizer ? `<div><dt>מארגן</dt><dd>${esc(e.organizer)}</dd></div>` : ''}
        ${e.contact ? `<div><dt>טלפון / מייל</dt><dd>${contactLinks(e.contact)}</dd></div>` : ''}
      </dl>
      ${pl ? `<button class="placelink" data-place="${pl[0]}" style="--c:${kindOf(pl[1]).color}"><i class="dot"></i><span>על המקום<b>${esc(pl[4])}</b></span>‹</button>` : ''}
      ${e.description ? `<p class="desc">${esc(e.description)}</p>` : ''}
      ${(e.tags || []).length ? `<div class="chips">${e.tags.map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="src">${e.source_name ? `פורסם ב: ${e.source_url ? `<a href="${esc(e.source_url)}" target="_blank" rel="noopener">${esc(e.source_name)}</a>` : esc(e.source_name)} · ` : ''}ביטחון חילוץ ${Math.round((e.confidence ?? 1) * 100)}%</div>
    </div>`);
  if (e.lat != null) flyTo(e.lon, e.lat, 11);
  render();
}
const FEE = {yes: 'בתשלום', no: 'כניסה חופשית', donation: 'תרומה לפי בחירה'};
// Only an article a Hebrew reader can use (OSM may point to the Arabic or Russian one).
const wikiUrl = w => { const m = /^(he|en):(.+)$/.exec(w || ''); return m ? `https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(m[2].replace(/ /g, '_'))}` : null; };
const webUrl = u => !u ? null : /^https?:\/\//i.test(u) ? safeUrl(u) : /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(u) ? null : safeUrl('https://' + u);

async function selectPlace(id) {
  let p;
  try { p = await api(`/api/places/${id}?` + new URLSearchParams({date_from: iso(T0), date_to: iso(dayDate(NDAYS - 1))})); }
  catch (err) { console.error(err); toast(err.status === 404 ? 'המקום לא נמצא' : 'המקום לא נטען. אפשר לנסות שוב'); return; }
  S.sel = null; S.selPlace = id; S.place = p;
  showPlace();
  flyTo(p.lon, p.lat, 12);
  render();
}
function showPlace() {
  const p = S.place, site = webUrl(p.website), wiki = wikiUrl(p.wikipedia);
  const evs = p.events.map(e => `<li><button class="pev" data-pev="${e.id}" style="--c:${e.color}"><span class="ic" aria-hidden="true">${catOf(e.category).emoji}</span><span><span class="meta">${esc(e.category_he)} · ${when(e)}${e.time ? ', ' + e.time : ''}</span><b>${esc(e.title)}</b></span></button></li>`).join('');
  openSheet(`<div class="sh-head" style="--c:${p.color}">
      <button class="x" data-act="close" aria-label="סגירה">×</button>
      <div class="meta"><span class="ic" aria-hidden="true">${kindOf(p.kind)?.emoji || '⭐'}</span>${esc(p.kind_he)}</div>
      <h2 id="sheet-title" tabindex="-1">${esc(p.name)}</h2>
      ${p.address || p.city ? `<p class="whenbig">${esc([p.address, p.city].filter(Boolean).join(', '))}</p>` : ''}
    </div>
    <div class="sh-body">
      ${site || wiki ? `<div class="contact">
        ${site ? `<a class="btn pri" href="${esc(site)}" target="_blank" rel="noopener">${icon('link')}לאתר המקום</a>` : ''}
        ${wiki ? `<a class="btn ghost" href="${esc(wiki)}" target="_blank" rel="noopener">בוויקיפדיה</a>` : ''}
      </div>` : ''}
      <div class="tools">
        <button class="tool" data-act="share-place">${icon('share')}שיתוף</button>
        ${navLinks(p.lat, p.lon)}
      </div>
      <dl class="info">
        ${p.opening_hours ? `<div><dt>שעות</dt><dd dir="ltr" style="text-align:right">${esc(p.opening_hours)}<div class="note" dir="rtl">כפי שמופיע ב־OpenStreetMap. כדאי לבדוק באתר המקום לפני שיוצאים.</div></dd></div>` : ''}
        ${FEE[p.fee] ? `<div><dt>כניסה</dt><dd>${FEE[p.fee]}</dd></div>` : ''}
        ${p.wheelchair === 'yes' ? '<div><dt>נגישות</dt><dd>נגיש לכיסאות גלגלים</dd></div>' : p.wheelchair === 'limited' ? '<div><dt>נגישות</dt><dd>נגישות חלקית</dd></div>' : ''}
        ${p.phone ? `<div><dt>טלפון</dt><dd>${contactLinks(p.phone)}</dd></div>` : ''}
      </dl>
      <h3 class="subhead">${p.events.length ? 'אירועים כאן בשבועיים הקרובים' : 'אין כאן אירועים בשבועיים הקרובים'}</h3>
      ${evs ? `<ul class="here">${evs}</ul>` : ''}
      <div class="src">${p.source === 'osm' ? `מידע על המקום: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">תורמי OpenStreetMap</a> · <a href="https://www.openstreetmap.org/${esc(p.osm_id)}" target="_blank" rel="noopener">לתיקון המידע</a>` : 'מקום שאומת לפי אירועים שנערכו בו'}</div>
    </div>`);
}
function closeSheet() {
  const back = S.sel ?? S.selPlace;
  S.sel = null; S.selPlace = null; S.place = null; S.extra = null;
  const sheet = $('#sheet'), wasOpen = !sheet.hidden;
  sheet.hidden = true;
  if (mapReady) { map.setFilter('selected', ['==', ['get', 'id'], -1]); map.setFilter('place-selected', ['==', ['get', 'id'], -1]); }
  if (wasOpen && document.body.classList.contains('mapmode')) $('#mapfull').focus({preventScroll: true});  // stay on the map
  else if (wasOpen) {  // back to where the visitor was: the card that opened it (redrawn since), else the list
    queueMicrotask(() => {
      const el = (back != null && document.querySelector(`.card[data-id="${back}"]`)) || (returnFocus?.isConnected ? returnFocus : null);
      (el || $('#list')).focus({preventScroll: !el});
      returnFocus = null;
    });
  }
}
function resetFilters() {
  S.cats.clear(); S.tags.clear(); S.pkinds.clear(); S.q = ''; $('#q').value = '';
  S.center = ''; S.here = null; $('#center').value = ''; S.from = 0; S.to = NDAYS - 1;
  load();
}

/* ---------- events ---------- */
let qTimer;
document.addEventListener('click', ev => {
  const t = ev.target; let el;
  if (el = t.closest('a.card[data-id]')) {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;  // open in a new tab as asked
    ev.preventDefault(); select(+el.dataset.id);
  }
  else if (el = t.closest('[data-cat]')) { const c = el.dataset.cat; S.cats.has(c) ? S.cats.delete(c) : S.cats.add(c); load(); }
  else if (el = t.closest('[data-tag]')) { const c = el.dataset.tag; S.tags.has(c) ? S.tags.delete(c) : S.tags.add(c); load(); }
  else if (el = t.closest('[data-day]')) { const i = +el.dataset.day; [S.from, S.to] = S.from === i && S.to === i ? [0, NDAYS - 1] : [i, i]; render(); }
  else if (el = t.closest('[data-pre]')) { const p = presets()[+el.dataset.pre]; S.from = p[1]; S.to = p[2]; render(); }
  else if (el = t.closest('[data-pkind]')) { const k = el.dataset.pkind; S.pkinds.has(k) ? S.pkinds.delete(k) : S.pkinds.add(k); render(); }
  else if (el = t.closest('[data-pev]')) select(+el.dataset.pev, true);
  else if (el = t.closest('[data-place]')) selectPlace(+el.dataset.place);
  else if (t.closest('[data-act=back]') && S.place) { S.sel = null; showPlace(); render(); }
  else if (t.closest('[data-act=close]')) { closeSheet(); render(); }
  else if (t.closest('[data-act=share-event]')) { const e = findEvent(S.sel); share(`${location.origin}/e/${S.sel}`, e?.title); }
  else if (t.closest('[data-act=share-place]')) share(`${location.origin}/p/${S.selPlace}`, S.place?.name);
  else if (t.closest('[data-act=reset]')) resetFilters();
  else if (t.closest('[data-act=reload]')) load();
  else if (t.closest('[data-act=places-retry]')) { $('#pinfo').textContent = 'טוען…'; loadPlaces(); }
});
$('#placesOn').addEventListener('change', ev => {
  S.placesOn = ev.target.checked;
  if (!S.placesOn) { S.pkinds.clear(); if (S.selPlace) closeSheet(); }
  render();
  if (S.placesOn) loadPlaces();
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('#sheet').hidden) { closeSheet(); render(); } });
$('#q').addEventListener('input', ev => { S.q = ev.target.value; clearTimeout(qTimer); qTimer = setTimeout(load, 250); });
$('#rad').addEventListener('input', ev => { S.rad = +ev.target.value; renderChips(); clearTimeout(qTimer); qTimer = setTimeout(() => { load(); fitCenter(); }, 200); });
$('#center').addEventListener('change', ev => {
  S.center = ev.target.value;
  if (S.center !== HERE) S.here = null;
  load(); fitCenter();
});
$('#locate').addEventListener('click', () => {
  if (!navigator.geolocation) { toast('הדפדפן לא מאפשר לקבל מיקום'); return; }
  toast('מאתרים את המיקום שלך…');
  navigator.geolocation.getCurrentPosition(p => {
    S.here = {lat: p.coords.latitude, lon: p.coords.longitude}; S.center = HERE;
    if (!$('#center').querySelector(`option[value="${HERE}"]`)) $('#center').insertAdjacentHTML('beforeend', `<option value="${HERE}">המיקום שלי</option>`);
    $('#center').value = HERE; $('#toast').hidden = true;
    load(); fitCenter();
  }, () => toast('לא התקבלה הרשאת מיקום. אפשר לבחור עיר מהרשימה'), {timeout: 10000});
});
$('#reset').addEventListener('click', resetFilters);
$('#sharesearch').addEventListener('click', () => share(location.origin + '/?' + query(), 'אירועים במפה'));
$('#surprise').addEventListener('click', () => {
  // A random event among those shown, preferably one on the map (and not the one already open).
  const v = visible(), onMap = v.filter(e => e.lat != null && e.id !== S.sel), pool = onMap.length ? onMap : v;
  if (!pool.length) return;
  const die = $('#surprise .die');
  die.classList.remove('roll'); void die.offsetWidth; die.classList.add('roll');
  select(pool[Math.floor(Math.random() * pool.length)].id);
});

(async () => {
  try {
    S.meta = await api('/api/meta');
  } catch (err) {
    console.error(err);
    $('#count').textContent = 'האתר לא נטען';
    $('#list').innerHTML = '<li class="empty">אין חיבור לשרת כרגע. <button class="btn ghost small">לטעון מחדש</button></li>';
    $('#list').querySelector('button').addEventListener('click', () => location.reload());
    $('#mapinfo').textContent = '';
    return;
  }
  T0 = parseDay(S.meta.today);
  const opened = readAddress();
  $('#center').innerHTML = '<option value="">בכל הארץ</option>' + S.meta.cities.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
  $('#center').value = S.center;
  $('#q').value = S.q;
  $('#placesOn').checked = S.placesOn;
  if (S.tags.size) $('#more').open = true;
  if (window.maplibregl) initMap(); else $('#mapinfo').textContent = 'ספריית המפה לא נטענה (בדקו חיבור לרשת)';
  if (S.placesOn || opened?.kind === 'p') { S.placesOn = true; $('#placesOn').checked = true; loadPlaces(); }
  if (opened?.kind === 'e') {
    try { S.extra = await api(`/api/events/${opened.id}`); S.sel = opened.id; }
    catch (err) { toast(err.status === 404 ? 'האירוע לא נמצא, או שכבר הוסר מהמפה' : 'האירוע לא נטען'); }
  }
  await load();
  if (opened?.kind === 'e' && S.extra) select(opened.id);
  else if (opened?.kind === 'p') selectPlace(opened.id);
})();
}
