import { DEFAULT_HOURS, NAMES, makeShift, planDay, headsUp, toICS, emptyLog, kind, fmt, toMin, hrs } from './lib/planner.js';
import { redFlag, cleanRoster, cleanActions, isMedical, DOCTOR } from './lib/guard.js';
import { readRoster, readMessage, foodTag } from './lib/basic.js';

const KEY = 'ulta-din-1', DAY = 1440, view = document.getElementById('view');
const COLOUR = { early: ['var(--sun)', 'var(--ink)'], late: ['var(--sea)', 'var(--ink)'], night: ['var(--night)', '#fff'], off: ['transparent', 'var(--ink)'] };
const LABEL = { first: 'breakfast', main: 'main meal', light: 'light meal', lunch: 'lunch', carry: 'second meal', after: 'small breakfast', walk: 'walk', nap: 'nap', caffeine: 'last tea' };

let state = { start: null, shifts: [], logs: {}, hours: DEFAULT_HOURS, name: '', food: 'any', contact: { name: '', phone: '' }, history: [], sample: false };
try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* private window: carry on without saving */ }
for (const l of Object.values(state.logs)) l.ate = (l.ate || []).map((f) => (typeof f === 'string' ? { text: f, at: '', tag: foodTag(f) } : f));   // older saves
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* same */ } };
let page = 'today', shown = null, last = null, draft = null, aiState = 'unknown';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const midnight = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = (i) => { const d = new Date(`${state.start}T00:00`); d.setDate(d.getDate() + i); return d; };
const dayName = (d, f = 'long') => d.toLocaleDateString('en-IN', { weekday: f });
const daysSinceStart = () => Math.round((midnight() - midnight(`${state.start}T00:00`)) / 86400000);
const nowMin = () => { const n = new Date(); return daysSinceStart() * DAY + n.getHours() * 60 + n.getMinutes(); };
const logOf = (i) => ({ ...emptyLog(), ...(state.logs[i] || {}) });
const plan = (i) => planDay(state.shifts, i, logOf(i));

// At 2 am on a night shift, "today" is still the day the shift began.
function activeDay() {
  const now = nowMin();
  for (let i = state.shifts.length - 1; i >= 0; i--) if (now >= i * DAY + plan(i).wake) return now < i * DAY + plan(i).sleep.end ? i : Math.min(i + 1, state.shifts.length - 1);
  return 0;
}
const expired = () => !state.shifts.length || nowMin() >= (state.shifts.length - 1) * DAY + plan(state.shifts.length - 1).sleep.end;

// ---------- AI, with basic mode as the fallback ----------
async function askAI(job, text, image, context) {
  const r = await fetch('api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job, text, image, context }), signal: AbortSignal.timeout(28000) });
  if (!r.ok) throw new Error(r.status);
  const out = await r.json();
  aiState = 'on';
  return out;
}
const offline = () => { aiState = 'off'; showMode(); };
function showMode() { document.getElementById('mode').textContent = aiState === 'off' ? 'AI is not reachable now, so simple built-in rules are reading your messages.' : ''; }

async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

// ---------- roster ----------
function rosterPage() {
  const first = !state.shifts.length;
  view.innerHTML = `
    ${first ? `<div><h1>You work odd hours. Your health plan should fit them.</h1>
    <p class="lede">Ulta Din plans sleep and food around your roster, and keeps track of water, rest and energy. Start by pasting your shifts, the way they reached you.</p></div>` : `<div><h1>${state.name ? esc(state.name) : 'About you'}</h1><p class="lede">All of this is optional and stays on this device.</p></div>
    <section class="form"><label for="mname">Your name</label><input type="text" id="mname" autocomplete="off" value="${esc(state.name)}">
      <label for="mfood">What you eat</label><select id="mfood">${[['any', 'Everything'], ['egg', 'Vegetarian and eggs'], ['veg', 'Vegetarian']].map(([v, t]) => `<option value="${v}" ${state.food === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <label for="cname">Someone to call if you need help</label><input type="text" id="cname" placeholder="Name" autocomplete="off" value="${esc(state.contact.name)}"><input type="tel" id="cphone" aria-label="Their phone number" placeholder="Phone number" autocomplete="off" value="${esc(state.contact.phone)}"></section>
    <h2>New roster</h2>`}
    <form class="ask" id="rform">
      <label for="rtext">This week's shifts</label>
      <textarea id="rtext" placeholder="Mon-Wed N, Thu off, Fri M, Sat Sun E">${esc(draft?.text || '')}</textarea>
      ${first ? `<label for="rname">Your name, as written on the roster (optional)</label>
      <input type="text" id="rname" value="${esc(state.name)}" autocomplete="off">` : ''}
      <div class="row"><button class="btn">Read roster</button>${micButton('rtext')}${photoButton('Photo of roster')}
      <button type="button" class="btn plain" id="nights">I always work nights</button>
      ${first ? '' : '<button type="button" class="btn plain" id="again">Same shifts as last time</button>'}
      <button type="button" class="btn plain" id="sample">Try with sample data</button></div>
      <div id="out"></div>
    </form>
    <details><summary>My usual shift times</summary><fieldset><legend class="sr">Shift times</legend>
    ${['M', 'E', 'N'].map((c) => `<div><span>${NAMES[c]}</span><input type="time" aria-label="${NAMES[c]} starts" data-h="${c}.start" value="${fmt(state.hours[c].start)}"><span>to</span><input type="time" aria-label="${NAMES[c]} ends" data-h="${c}.end" value="${fmt(state.hours[c].end)}"></div>`).join('')}</fieldset></details>
    ${first ? '' : '<div><button class="btn plain" id="wipe">Delete everything on this device</button></div>'}`;
  const read = async (text, image) => {
    draft = { text }; state.name = (document.getElementById('rname') || document.getElementById('mname')).value.trim().slice(0, 40); busy('Reading');
    const today = midnight();
    let days = [], question = '', by = 'AI';
    try { const r = await askAI('roster', text, image, { today: dayName(today), name: state.name }); days = cleanRoster(r.days); question = r.question; } catch {
      offline(); by = 'basic'; if (!image) days = cleanRoster(readRoster(text, today.getDay()));
    }
    showMode();
    if (!days.length) return say(esc(question || (image && by === 'basic' ? 'Photos need the AI, which is not reachable now. Type the shifts instead, like: Mon-Wed N, Thu off.' : 'I could not find any shifts in that. Try: Mon-Wed N, Thu off, Fri M.')));
    checkRoster(days, by);
  };
  document.getElementById('rform').onsubmit = (e) => { e.preventDefault(); const t = document.getElementById('rtext').value.trim(); if (t) read(t); else say('Paste or type your shifts first.'); };
  // Both shortcuts still go through the check screen, so days off can be corrected.
  const nextSeven = (pick) => Array.from({ length: 7 }, (_, day) => { const d = midnight(); d.setDate(d.getDate() + day); return { day, sure: true, ...pick(d.getDay()) }; });
  document.getElementById('nights').onclick = () => checkRoster(nextSeven((wd) => ({ shift: wd === 0 || wd === 6 ? 'O' : 'N' })), 'basic');
  const again = document.getElementById('again');
  if (again) again.onclick = () => { const by = {}; state.shifts.forEach((s, i) => { by[dateOf(i).getDay()] = s; });
    checkRoster(nextSeven((wd) => { const s = by[wd]; return s ? { shift: s.code, start: s.start, end: s.end } : { shift: 'O', sure: false }; }), 'basic'); };
  document.getElementById('sample').onclick = () => { if (first || confirm('Replace what is here with made-up sample data?')) loadSample(); };
  const keep = (id, fn) => { const x = document.getElementById(id); if (x) x.onchange = () => { fn(x.value.trim()); save(); announce('Saved'); }; };
  keep('mname', (v) => { state.name = v.slice(0, 40); }); keep('mfood', (v) => { state.food = v; });
  keep('cname', (v) => { state.contact.name = v.slice(0, 40); }); keep('cphone', (v) => { state.contact.phone = v.replace(/[^+\d]/g, '').slice(0, 15); });
  wirePhoto((img) => read(document.getElementById('rtext').value.trim(), img)); wireMic();
  view.querySelectorAll('[data-h]').forEach((x) => { x.onchange = () => {
    const [c, f] = x.dataset.h.split('.'), v = toMin(x.value); if (v == null) return;
    const h = { ...state.hours[c], end: state.hours[c].end % DAY, [f]: v }; if (h.end <= h.start) h.end += DAY;
    state.hours = { ...state.hours, [c]: h }; state.shifts = state.shifts.map((s) => (['O', 'C'].includes(s.code) ? s : makeShift(s.code, state.hours))); save();
  }; });
  const w = document.getElementById('wipe');
  if (w) w.onclick = () => { if (confirm('Delete your roster and everything you told Ulta Din?')) { localStorage.removeItem(KEY); location.reload(); } };
}

// A new roster must not wipe the health record: past days move to history, today's notes stay.
function archive(today) {
  const kept = {}, now = iso(today);
  if (state.sample) { state.history = []; return kept; }
  state.shifts.forEach((s, i) => {
    const date = iso(dateOf(i)), l = state.logs[i]; if (!l) return;
    if (date === now) kept[0] = { ...l, dropped: [], moved: {} };
    else if (date < now) state.history = [...state.history.filter((h) => h.date !== date), { date, kind: kind(s), slept: l.slept, water: l.water || 0, active: l.active || 0, energy: l.energy, meals: l.ate.length }];
  });
  state.history = state.history.slice(-60);
  return kept;
}
function loadSample() {
  const d = midnight(); d.setDate(d.getDate() - 5);
  const f = (text, at) => ({ text, at, tag: foodTag(text) }), L = (slept, water, active, energy, ...ate) => ({ ...emptyLog(), slept, water, active, energy, ate });
  Object.assign(state, { start: iso(d), history: [], sample: true, name: 'Akshay', shifts: ['M', 'M', 'N', 'N', 'O', 'E', 'E', 'M', 'N', 'O'].map((c) => makeShift(c, state.hours)), logs: {
    0: L(7, 7, 20, 4, f('poha', '06:20'), f('dal rice, bhaji', '12:10'), f('chapati, egg curry', '19:40')), 1: L(7.5, 8, 15, 4, f('idli', '06:15'), f('fish curry rice', '12:05'), f('soup, poi', '19:30')),
    2: L(8, 6, 0, 3, f('omelette', '09:20'), f('rice, dal', '21:00'), f('samosa', '02:40')), 3: L(5, 4, 0, 2, f('chapati bhaji', '16:30'), f('chips, cold drink', '03:10')),
    4: L(4.5, 5, 0, 2, f('fish curry rice', '14:00'), f('dal, roti', '20:00')), 5: L(8, 3, 0, 3, f('poi bhaji', '09:15')) } });
  last = null; draft = null; save(); go('today');
}

// Nothing is planned until the person has looked at what was read.
function checkRoster(days, by) {
  view.querySelectorAll('form .btn').forEach((b) => { b.disabled = false; });
  const today = midnight(), n = Math.max(7, days.at(-1).day + 1);
  const rows = Array.from({ length: n }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() + i); return { d, got: days.find((x) => x.day === i) }; });
  const gaps = rows.filter((r) => !r.got || !r.got.sure).length;
  document.getElementById('out').innerHTML = `<div class="check"><h2>Is this right?</h2><p>${gaps ? `${gaps} ${gaps === 1 ? 'day needs' : 'days need'} a look. I left them marked rather than guess.` : 'Change anything I misread.'}</p>
    ${rows.map((r, i) => `<div class="${!r.got || !r.got.sure ? 'unsure' : ''}"><label for="s${i}">${dayName(r.d, 'short')} ${r.d.getDate()}</label>
      <select id="s${i}">${r.got ? '' : '<option value="">Not read, choose</option>'}${Object.entries(NAMES).map(([c, t]) => `<option value="${c}" ${r.got?.shift === c ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <span class="times" ${r.got?.shift === 'C' ? '' : 'hidden'}><input type="time" id="a${i}" aria-label="Starts" value="${fmt(r.got?.start ?? 600)}"> to <input type="time" id="b${i}" aria-label="Ends" value="${fmt(r.got?.end ?? 1140)}"></span></div>`).join('')}
    <div class="row"><button type="button" class="btn" id="ok">Plan my week</button></div><p id="err" role="alert"></p></div>`;
  const $ = (id) => document.getElementById(id);
  rows.forEach((_, i) => { $(`s${i}`).onchange = (e) => { e.target.closest('div').querySelector('.times').hidden = e.target.value !== 'C'; }; });
  $('ok').onclick = () => {
    const codes = rows.map((_, i) => $(`s${i}`).value);
    if (codes.includes('')) { $('err').textContent = 'Choose a shift for the days marked in yellow first.'; $(`s${codes.indexOf('')}`).focus(); return; }
    const kept = archive(today); state.start = iso(today); state.logs = kept; state.sample = false; last = null; draft = null;
    state.shifts = codes.map((c, i) => makeShift(c, state.hours, toMin($(`a${i}`).value), toMin($(`b${i}`).value)));
    save(); go('today');
  };
  $('out').scrollIntoView({ block: 'start' });
  announce(by === 'AI' ? 'Roster read' : 'Roster read in basic mode');
}

// ---------- today ----------
const SKY = [[0, '#37437f'], [300, '#37437f'], [390, '#ffc533'], [720, '#a9dcf0'], [1020, '#a9dcf0'], [1110, '#f3a64c'], [1200, '#37437f'], [1440, '#37437f']];
function sky(m) {
  m = ((m % DAY) + DAY) % DAY; const j = SKY.findIndex(([t]) => t > m), [a, x] = SKY[j - 1], [b, y] = SKY[j], f = (m - a) / (b - a);
  const h = (s, k) => parseInt(s.slice(k, k + 2), 16);
  return `rgb(${[1, 3, 5].map((k) => Math.round(h(x, k) + (h(y, k) - h(x, k)) * f))})`;
}
const shiftTitle = (s) => (s.code === 'O' ? 'Day off' : s.code === 'C' ? `Shift, ${fmt(s.start)} to ${fmt(s.end)}` : `${s.code.length > 1 ? 'Double' : NAMES[s.code]} shift, ${fmt(s.start)} to ${fmt(s.end)}`);

function todayPage() {
  if (expired()) return rosterPage();
  const active = activeDay(), i = shown ?? active, p = plan(i), h = headsUp(state.shifts, i, p), now = nowMin() - i * DAY, log = logOf(i);
  const list = [...p.items]; if (p.shift.code !== 'O') list.push({ id: 'shift', at: p.shift.start, title: 'At work', note: `Until ${fmt(p.shift.end)}`, until: p.shift.end });
  list.sort((a, b) => a.at - b.at);
  const nextIdx = i === active ? list.findIndex((x) => x.at >= now) : -1, [c, on] = COLOUR[p.kind];
  view.innerHTML = `
    <div><h1>${shiftTitle(p.shift)}</h1><p class="lede">${state.name && i === active ? `Hello ${esc(state.name)}. ` : ''}${dayName(dateOf(i))} ${dateOf(i).getDate()} ${dateOf(i).toLocaleDateString('en-IN', { month: 'long' })}${i === active ? '' : '. <button class="btn plain" id="back">Back to today</button>'}</p></div>
    ${h ? `<p class="note ${h.tone}">${esc(h.text)}</p>` : ''}
    ${i <= active ? tapsHTML(log) : ''}
    <form class="ask" id="mform">
      <label for="msg">What changed${i === active ? '' : ' on this day'}?</label>
      <textarea id="msg" placeholder="Double shift ho gaya, slept only 4 hours"></textarea>
      <div class="row"><button class="btn">Update my plan</button>${micButton('msg')}${photoButton('Photo of canteen food')}</div>
      <div id="out" role="status">${last && last.day === i ? replyHTML(last) : ''}</div>
    </form>
    <ol class="day">${list.map((x, j) => `<li class="${x.id === 'shift' ? 'shift' : ''} ${j === nextIdx ? 'next' : ''} ${i <= active && (x.until ?? x.at) < now && j !== nextIdx ? 'past' : ''}" style="--c:${c};--on:${on}">
      <time>${fmt(x.at)}</time><i style="--sky:linear-gradient(${sky(x.at)},${sky(list[j + 1]?.at ?? x.until ?? x.at + 60)})"></i><div><b>${esc(x.title)}</b><span>${esc(x.note)}${x.until && x.id === 'nap' ? ` Up by ${fmt(x.until)}.` : ''}</span></div></li>`).join('')}</ol>
    ${state.sample ? '<p class="lede">This is made-up sample data. Read your own roster under Me to replace it.</p>' : ''}`;
  document.getElementById('mform').onsubmit = (e) => { e.preventDefault(); const t = document.getElementById('msg').value.trim(); if (t) tell(i, t); };
  wirePhoto((img) => tell(i, document.getElementById('msg').value.trim(), img)); wireMic(); wireTaps(i); wireReply();
  const b = document.getElementById('back'); if (b) b.onclick = () => { shown = null; render(); };
}
function wireReply() {
  const u = document.getElementById('undo'); if (u) u.onclick = () => { state.shifts = last.before.shifts; state.logs = last.before.logs; last = null; save(); render(); announce('Undone'); };
  const d = document.getElementById('dismiss'); if (d) d.onclick = () => { last = null; render(); };
}

// ---------- quick taps ----------
const FEEL = ['Drained', 'Low', 'Okay', 'Good', 'Great'];
const GUIDE = { slept: 7, water: 8, active: 20 };
function tapsHTML(l) {
  const bar = (v, max) => `<div class="meter"><i style="width:${Math.min(100, (v / max) * 100)}%"></i></div>`;
  return `<section><h2>How today is going</h2><div class="taps">
    <div class="tap"><span>Water</span><b>${l.water} <small>of about ${GUIDE.water} glasses</small></b>${bar(l.water, GUIDE.water)}<div class="step"><button id="w0" aria-label="One glass less" data-tap="water,-1">−</button><button id="w1" aria-label="One glass more" data-tap="water,1">+ glass</button></div></div>
    <div class="tap"><span>Slept</span><b>${l.slept ?? '–'} <small>${l.slept == null ? 'not told yet' : `of about ${GUIDE.slept} h`}</small></b>${bar(l.slept || 0, GUIDE.slept)}<div class="step"><button id="s0" aria-label="Half an hour less sleep" data-tap="slept,-0.5">−</button><button id="s1" aria-label="Half an hour more sleep" data-tap="slept,0.5">+</button></div></div>
    <div class="tap"><span>Moved</span><b>${l.active} <small>of about ${GUIDE.active} min</small></b>${bar(l.active, GUIDE.active)}<div class="step"><button id="m0" aria-label="Five minutes less" data-tap="active,-5">−</button><button id="m1" aria-label="Five minutes more" data-tap="active,5">+ 5</button></div></div>
    <div class="tap"><span>Eaten</span><b>${l.ate.length} <small>${l.ate.length === 1 ? 'time' : 'times'}</small></b><span>${esc(l.ate.at(-1)?.text || 'Nothing noted yet')}</span><div class="step"><button id="f1" data-food>Add food</button></div></div>
    <div class="tap wide"><span id="feel">Energy right now</span><div class="faces" role="group" aria-labelledby="feel">${FEEL.map((t, j) => `<button id="e${j}" data-energy="${j + 1}" aria-pressed="${l.energy === j + 1}">${t}</button>`).join('')}</div></div>
  </div></section>`;
}
function change(i, fn) { const l = structuredClone(logOf(i)); fn(l); state.logs = { ...state.logs, [i]: l }; last = null; save(); render(); }
function wireTaps(i) {
  view.querySelectorAll('[data-tap]').forEach((b) => { b.onclick = () => { const [k, d] = b.dataset.tap.split(','), top = { water: 20, slept: 16, active: 300 }[k];
    change(i, (l) => { l[k] = k === 'slept' && l.slept == null ? GUIDE.slept : Math.max(0, Math.min(top, l[k] + +d)); }); }; });
  view.querySelectorAll('[data-energy]').forEach((b) => { b.onclick = () => change(i, (l) => { const v = +b.dataset.energy; l.energy = l.energy === v ? null : v; }); });
  const f = view.querySelector('[data-food]'); if (f) f.onclick = () => go('food', true);
}

// ---------- food ----------
const TAG = { steady: 'Good for steady energy', heavy: 'Heavy or sugary, may leave you sleepy', mixed: 'A mix of steady and heavy' };
const QUICK = { any: ['Poi and bhaji', 'Fish curry rice', 'Dal rice', 'Egg', 'Fruit', 'Samosa'], egg: ['Poi and bhaji', 'Dal rice', 'Egg', 'Curd rice', 'Fruit', 'Samosa'], veg: ['Poi and bhaji', 'Dal rice', 'Paneer roti', 'Curd rice', 'Fruit', 'Samosa'] };
const clockNow = () => fmt(new Date().getHours() * 60 + new Date().getMinutes());
function foodPage() {
  if (expired()) return rosterPage();
  const active = activeDay(), i = Math.min(shown ?? active, active), l = logOf(i), p = plan(i), now = nowMin() - i * DAY, next = p.items.find((x) => ['first', 'main', 'light', 'lunch', 'carry', 'after'].includes(x.id) && x.at >= now);
  view.innerHTML = `<div><h1>Food</h1><p class="lede">${i === active && next ? `Next: ${esc(next.title.toLowerCase())} at ${fmt(next.at)}. ${esc(next.note)}` : `${dayName(dateOf(i))} ${dateOf(i).getDate()}`}</p></div>
    <form class="ask" id="mform"><label for="msg">What did you eat, or what is in the canteen?</label>
      <textarea id="msg" placeholder="Ate dal rice and bhaji. Or: canteen has puri, dal, rice, egg"></textarea>
      <div class="row"><button class="btn">Add</button>${micButton('msg')}${photoButton('Photo of food')}</div><div id="out" role="status">${last && last.day === i ? replyHTML(last) : ''}</div></form>
    <section><h2>Quick add</h2><div class="chips" style="margin-top:.6rem">${QUICK[state.food].map((t, j) => `<button id="q${j}" data-quick="${t}">${t}</button>`).join('')}</div></section>
    <section><h2>${i === active ? 'Eaten today' : 'Eaten that day'}</h2>${l.ate.length ? `<ul class="foods">${l.ate.map((f, j) => `<li><time>${esc(f.at)}</time><div><b>${esc(f.text)}</b><span>${TAG[f.tag] || ''}</span></div><button data-rm="${j}" aria-label="Remove ${esc(f.text)}">Remove</button></li>`).join('')}</ul>` : '<p class="lede">Nothing yet. Add your first meal above.</p>'}</section>
    <p class="lede">There are no calories here on purpose. The labels are a rough guide from the name of the dish.</p>`;
  const add = (t) => change(i, (x) => x.ate.push({ text: t, at: clockNow(), tag: foodTag(t) }));
  document.getElementById('mform').onsubmit = (e) => { e.preventDefault(); const t = document.getElementById('msg').value.trim(); if (!t) return;
    tell(i, /\b(ate|had|khaya|kha liya|canteen|menu|mess|buffet|drank|glass|pain|dose|slept)\b|\?/i.test(t) || redFlag(t) || isMedical(t) ? t : `ate ${t}`); };
  view.querySelectorAll('[data-quick]').forEach((b) => { b.onclick = () => { add(b.dataset.quick); announce(`${b.dataset.quick} added`); }; });
  view.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => change(i, (x) => x.ate.splice(+b.dataset.rm, 1)); });
  wirePhoto((img) => tell(i, document.getElementById('msg').value.trim(), img)); wireMic(); wireReply();
}

// ---------- health ----------
const KIND = { early: 'morning', late: 'evening', night: 'night', off: 'off' }, SHORT = { early: 'Morn', late: 'Eve', night: 'Night', off: 'Off' };
function lastSeven() {
  const by = Object.fromEntries(state.history.map((h) => [h.date, h]));
  const active = activeDay();
  state.shifts.forEach((s, i) => { if (i <= active) { const l = logOf(i); by[iso(dateOf(i))] = { date: iso(dateOf(i)), kind: kind(s), slept: l.slept, water: l.water, active: l.active, energy: l.energy, meals: l.ate.length }; } });
  const end = dateOf(active);
  return Array.from({ length: 7 }, (_, j) => { const d = new Date(end); d.setDate(d.getDate() - 6 + j); return { d, ...(by[iso(d)] || { slept: null, water: null, active: null, energy: null, meals: null }) }; });
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), one = (x) => String(Math.round(x * 10) / 10);
function findings(w) {
  const out = [], sl = w.filter((x) => x.slept != null), en = w.filter((x) => x.energy != null);
  if (sl.length >= 2) { const m = mean(sl.map((x) => x.slept)), low = sl.filter((x) => x.slept < 6).length; out.push(`You slept ${one(m)} h on average${low ? `, with ${low} ${low === 1 ? 'day' : 'days'} under 6 h` : ''}.`); }
  const a = en.filter((x) => x.slept != null && x.slept < 6), b = en.filter((x) => x.slept != null && x.slept >= 6);
  if (a.length && b.length && a.length + b.length >= 4) { const x = mean(a.map((q) => q.energy)), y = mean(b.map((q) => q.energy)); if (y - x >= 0.5) out.push(`Energy was ${one(x)} of 5 after short sleep and ${one(y)} after 6 h or more.`); }
  const wa = w.slice(0, 6).filter((x) => x.water != null), nights = wa.filter((x) => x.kind === 'night'), rest = wa.filter((x) => x.kind && x.kind !== 'night');
  if (nights.length && rest.length >= 2) { const x = mean(nights.map((q) => q.water)), y = mean(rest.map((q) => q.water)); if (y - x >= 1) out.push(`You drank less on night shifts: ${one(x)} glasses against ${one(y)}. Fill a bottle before you start.`); }
  if (sl.filter((x) => x.slept < 6).length >= 3) out.push('Three or more short sleeps in a week is a lot. If you still feel exhausted after rest days, talk to a doctor.');
  return out;
}
function healthPage() {
  if (!state.shifts.length) return rosterPage();
  const w = lastSeven(), says = findings(w);
  const plot = (k, title, unit, max) => { const top = Math.max(max, ...w.map((x) => x[k] || 0));
    return `<figure class="plot"><figcaption>${title}<span>${unit}</span></figcaption><div class="cols" aria-hidden="true">${w.map((x) => `<div title="${dayName(x.d)}: ${x[k] ?? 'nothing noted'}">${x[k] == null ? '–' : x[k]}${x[k] == null ? '' : `<i style="height:${(x[k] / top) * 80}%"></i>`}</div>`).join('')}</div>
      <div class="days" aria-hidden="true">${w.map((x) => `<span><b>${dayName(x.d, 'short').slice(0, 2)}</b>${x.kind ? SHORT[x.kind] : ''}</span>`).join('')}</div></figure>`; };
  view.innerHTML = `<div><h1>Your health this week</h1><p class="lede">Under each day is the shift you worked, so you can see what your roster does to you.</p></div>
    <section><h2>What the week shows</h2>${says.length ? `<ul class="says">${says.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="lede">Note your sleep and energy for a few days and patterns will appear here.</p>'}</section>
    <div class="plots">${plot('slept', 'Sleep', 'Hours before each day', 8)}${plot('energy', 'Energy', '1 is drained, 5 is great', 5)}${plot('water', 'Water', 'Glasses', 8)}${plot('active', 'Movement', 'Minutes', 20)}</div>
    <details><summary>Show as a table</summary><div class="scroll"><table><thead><tr><th>Day</th><th>Shift</th><th>Sleep</th><th>Energy</th><th>Water</th><th>Moved</th><th>Meals</th></tr></thead><tbody>${w.map((x) => `<tr><td>${dayName(x.d, 'short')} ${x.d.getDate()}</td><td>${x.kind ? KIND[x.kind] : '–'}</td><td>${x.slept ?? '–'}</td><td>${x.energy ?? '–'}</td><td>${x.water ?? '–'}</td><td>${x.active ?? '–'}</td><td>${x.meals ?? '–'}</td></tr>`).join('')}</tbody></table></div></details>
    <section class="ask"><h2>Weekly summary</h2><p>A short text you can keep, show a doctor, or send to someone. Nothing is sent until you choose where.</p><div class="row"><button class="btn" id="share">Share summary</button><button class="btn plain" id="copy">Copy</button></div><p id="shared" role="status"></p></section>`;
  const text = [`Ulta Din, week to ${w[6].d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}${state.name ? ` (${state.name})` : ''}`, ...w.filter((x) => x.kind).map((x) => `${dayName(x.d, 'short')} ${KIND[x.kind]}: sleep ${x.slept ?? '-'} h, energy ${x.energy ?? '-'}/5, water ${x.water ?? '-'}, moved ${x.active ?? '-'} min`), ...says, 'Self-reported. Not medical advice.'].join('\n');
  const tellUser = (t) => { document.getElementById('shared').textContent = t; };
  const copy = async () => { try { await navigator.clipboard.writeText(text); tellUser('Copied. Paste it anywhere.'); } catch { tellUser(text); } };
  document.getElementById('copy').onclick = copy;
  document.getElementById('share').onclick = async () => { if (!navigator.share) return copy(); try { await navigator.share({ text }); } catch (e) { if (e.name !== 'AbortError') copy(); } };
}

function replyHTML(r) {
  if (r.flag) return `<div class="red"><h2>${esc(r.flag)}</h2><div class="row"><a href="tel:112">Call 112</a><button type="button" id="dismiss">I am safe, close this</button></div></div>`;
  const plate = r.plate ? `Take: ${r.plate.take.join(', ')}.${r.plate.leave.length ? ` Leave: ${r.plate.leave.join(', ')}.` : ''}` : '';
  return `<div class="reply">${esc([r.reply, plate].filter(Boolean).join('\n'))}${r.done.length ? `<small>${esc(r.done.join(' '))}</small>` : ''}${r.changed ? '<button type="button" class="btn plain" id="undo">Undo</button>' : ''}</div>`;
}

async function tell(i, text, image) {
  const flag = redFlag(text);
  if (flag) { last = { day: i, flag }; render(); announce(flag); return; }     // code decides this, and it never waits for the AI
  if (isMedical(text)) { last = { day: i, reply: DOCTOR, done: [] }; render(); return; }
  busy('Updating');
  const p = plan(i), s = p.shift, nx = state.shifts[i + 1];
  let r;
  try {
    r = cleanActions(await askAI('message', text, image, {
      page, name: state.name, eats: { any: 'everything', egg: 'vegetarian plus eggs', veg: 'vegetarian' }[state.food], today: dayName(dateOf(i)), now: fmt(new Date().getHours() * 60 + new Date().getMinutes()), shift: shiftTitle(s), tomorrow: nx ? shiftTitle(nx) : 'not known',
      plan: p.items.map((x) => `${x.id} ${fmt(x.at)} ${x.title}`), usualHours: Object.fromEntries(['M', 'E', 'N'].map((c) => [c, `${fmt(state.hours[c].start)}-${fmt(state.hours[c].end)}`])),
    }));
  } catch {
    offline();
    r = image ? { actions: [], reply: 'Photos need the AI, which is not reachable now. Type what is on offer, like: canteen has dal, rice, puri, egg.' } : cleanActions(readMessage(text, s.code));
  }
  showMode();
  last = { day: i, ...apply(i, r) }; save(); render(); announce(last.reply);
}

// Carry out the approved actions, and say in plain words what was done.
function apply(i, { actions, reply }) {
  const before = structuredClone({ shifts: state.shifts, logs: state.logs }), log = { ...emptyLog(), ...structuredClone(state.logs[i] || {}) }, done = [];
  let plate = null, changed = false, refused = false;
  for (const a of actions) {
    if (a.type === 'plate') { const no = { veg: /fish|chicken|mutton|prawn|meat|\begg|anda|omelette/i, egg: /fish|chicken|mutton|prawn|meat/i }[state.food]; plate = { ...a, take: a.take.filter((x) => !no?.test(x)) }; if (!plate.take.length) { plate = null; refused = true; done.push('Nothing on that list suits what you eat.'); } continue; }
    if (a.type === 'shift') {
      const j = i + a.day; if (j >= state.shifts.length) { done.push('That day is not on your roster yet.'); refused = true; continue; }
      state.shifts = state.shifts.with(j, makeShift(a.shift, state.hours, a.start, a.end));
      done.push(`${dayName(dateOf(j))} is now: ${shiftTitle(state.shifts[j]).toLowerCase()}.`);
    } else if (a.type === 'slept') { log.slept = a.hours; done.push(`Noted ${hrs(a.hours * 60)} of sleep.`); }
    else if (a.type === 'ate') { log.ate.push({ text: a.text, at: clockNow(), tag: foodTag(a.text) }); done.push('Food noted.'); }
    else if (a.type === 'water') { log.water = Math.min(20, log.water + a.glasses); done.push(`Water: ${log.water} glasses today.`); }
    else if (a.type === 'active') { log.active = Math.min(300, log.active + a.minutes); done.push(`Moved: ${log.active} minutes today.`); }
    else if (a.type === 'energy') { log.energy = a.level; done.push(`Energy: ${FEEL[a.level - 1].toLowerCase()}.`); }
    else if (a.type === 'lighten') { log.light = true; done.push('Plan cut to the essentials.'); }
    else {
      const it = planDay(state.shifts, i, log).items.find((x) => x.id === a.item);
      if (!it) { refused = true; done.push(`There is no ${LABEL[a.item]} in this plan, so nothing to change there.`); continue; }
      if (a.type === 'drop') { log.dropped.push(a.item); done.push(`Dropped the ${LABEL[a.item]}.`); } else {
        const q = planDay(state.shifts, i, log); let t = toMin(a.time); if (t < q.wake) t += DAY;
        const end = t + (it.until ? it.until - it.at : 0), sh = q.shift;
        const bad = end > q.sleep.start || (sh.code !== 'O' && ['walk', 'nap'].includes(a.item) && t < sh.end && end > sh.start) || (a.item === 'caffeine' && t > q.sleep.start - 360);
        if (bad) { refused = true; done.push(`I did not move the ${LABEL[a.item]} to ${a.time}, because it would cut into sleep or your shift.`); continue; }
        log.moved[a.item] = t; done.push(`Moved the ${LABEL[a.item]} to ${a.time}.`);
      }
    }
    changed = true;
  }
  state.logs = { ...state.logs, [i]: log };
  return { reply: refused ? '' : reply, done, plate, changed, before };   // never let a "done" stand when part of it was not
}

// ---------- week ----------
function weekPage() {
  if (!state.shifts.length) return rosterPage();
  const from = 0, span = 2160, pct = (m) => `${Math.max(0, Math.min(100, ((m - from) / span) * 100))}%`;   // 00:00 to 12:00 next day
  const block = (a, b, bg, col, t) => `<u style="left:${pct(a)};width:calc(${pct(b)} - ${pct(a)});background:${bg};color:${col}">${t}</u>`;
  const active = activeDay(), today = nowMin() - active * DAY;
  view.innerHTML = `<div><h1>Your week</h1><p class="lede">Each row runs from midnight to noon the next day, so a night shift and the sleep after it stay together. Tap a day to open it.</p></div>
    <div class="chart"><div class="hours" aria-hidden="true"><span></span><span><small>00</small><small>06</small><small>12</small><small>18</small><small>00</small><small>06</small><small>12</small></span></div>
    ${state.shifts.map((s, i) => { const p = plan(i), [c, on] = COLOUR[p.kind];
      return `<button data-day="${i}" aria-label="${dayName(dateOf(i))}: ${shiftTitle(s)}. Sleep ${fmt(p.sleep.start)} to ${fmt(p.sleep.end)}"><b>${dayName(dateOf(i), 'short')} ${dateOf(i).getDate()}</b><span class="bar">
        ${block(p.sleep.start, p.sleep.end, 'var(--sleep)', 'var(--ink)', hrs(Math.max(0, p.sleep.end - p.sleep.start)))}${s.code === 'O' ? '' : block(s.start, s.end, c, on, s.code === 'C' ? 'Shift' : NAMES[s.code].split(' ')[0])}${i === active ? `<em style="left:${pct(today)}"></em>` : ''}</span></button>`; }).join('')}</div>
    <p class="key"><span><i style="background:var(--sun)"></i>Morning</span><span><i style="background:var(--sea)"></i>Evening</span><span><i style="background:var(--night)"></i>Night</span><span><i style="background:var(--sleep)"></i>Sleep</span></p>
    <div class="ask"><h2>Get nudged at the right moment</h2><p>Add the week to your phone's calendar. It will remind you about the main meal, the last tea, naps and bedtime, even with Ulta Din closed.</p>
    <div class="row"><button class="btn" id="ics">Add to calendar</button></div></div>`;
  view.querySelectorAll('[data-day]').forEach((b) => { b.onclick = () => { shown = +b.dataset.day; go('today', true); }; });
  document.getElementById('ics').onclick = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toICS(state.shifts, `${state.start}T00:00`, state.logs)], { type: 'text/calendar' }));
    a.download = 'ulta-din-week.ics'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); announce('Calendar file downloaded. Open it to add the week.');
  };
}

// ---------- small shared pieces ----------
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
const micButton = (id) => (Speech ? `<button type="button" class="btn plain" data-mic="${id}">Speak</button>` : '');
const photoButton = (t) => `<button type="button" class="btn plain" data-photo>${t}</button><input type="file" accept="image/*" hidden aria-label="${t}">`;
function wireMic() {
  view.querySelectorAll('[data-mic]').forEach((b) => { b.onclick = () => {
    const r = new Speech(); r.lang = 'en-IN'; b.textContent = 'Listening'; const box = document.getElementById(b.dataset.mic);
    r.onresult = (e) => { box.value = `${box.value} ${e.results[0][0].transcript}`.trim(); }; r.onerror = () => say('I could not hear that. Type it instead.'); r.onend = () => { b.textContent = 'Speak'; }; r.start();
  }; });
}
function wirePhoto(fn) {
  const b = view.querySelector('[data-photo]'), f = b.nextElementSibling; b.onclick = () => f.click();
  f.onchange = async () => { if (!f.files[0]) return; try { await fn(await shrink(f.files[0])); } catch { say('That photo could not be opened. Try another one.'); } };
}
const busy = (t) => { view.querySelectorAll('form .btn').forEach((b) => { b.disabled = true; }); document.getElementById('out').innerHTML = `<p class="reply">${t}…</p>`; };
const say = (html) => { view.querySelectorAll('form .btn').forEach((b) => { b.disabled = false; }); document.getElementById('out').innerHTML = `<p class="reply">${html}</p>`; };
const announce = (t) => { document.getElementById('live').textContent = t; };
function render() {
  const focus = document.activeElement?.id, typed = document.getElementById('msg')?.value, was = render.page;
  const none = expired(); document.getElementById('nav').hidden = !state.shifts.length;
  const at = none && ['today', 'food'].includes(page) ? 'roster' : page;
  document.querySelectorAll('[data-go]').forEach((b) => (b.dataset.go === at ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  ({ today: todayPage, food: foodPage, health: healthPage, week: weekPage, roster: rosterPage })[page](); showMode();
  const box = document.getElementById('msg'); if (box && typed && was === page && !last) box.value = typed;
  if (focus && was === page) document.getElementById(focus)?.focus({ preventScroll: true });
  render.page = page;
}
function go(p, keep) { page = p; if (!keep) shown = null; render(); scrollTo(0, 0); view.focus({ preventScroll: true }); }
document.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && page !== 'roster' && !document.getElementById('msg')?.value) render(); });
document.getElementById('help').onclick = () => {
  const d = document.getElementById('sos'), c = state.contact;
  d.innerHTML = `<h2 id="sosh">Who do you need?</h2><div class="stack"><a href="tel:112">Call 112, emergency</a>${c.phone ? `<a class="alt" href="tel:${esc(c.phone)}">Call ${esc(c.name || c.phone)}</a>` : ''}<a class="alt" href="tel:14416">Call Tele-MANAS 14416, someone to talk to</a>${c.phone ? '' : '<p>You can add your own contact under Me.</p>'}<button class="btn plain" id="sosx">Close</button></div>`;
  d.showModal(); document.getElementById('sosx').onclick = () => d.close();
};
render();
