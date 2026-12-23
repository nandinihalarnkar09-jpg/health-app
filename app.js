import { DEFAULT_HOURS, NAMES, makeShift, planDay, headsUp, toICS, emptyLog, fmt, toMin, hrs } from './lib/planner.js';
import { redFlag, cleanRoster, cleanActions, isMedical, DOCTOR } from './lib/guard.js';
import { readRoster, readMessage } from './lib/basic.js';

const KEY = 'ulta-din-1', DAY = 1440, view = document.getElementById('view');
const COLOUR = { early: ['var(--sun)', 'var(--ink)'], late: ['var(--sea)', 'var(--ink)'], night: ['var(--night)', '#fff'], off: ['transparent', 'var(--ink)'] };
const LABEL = { first: 'breakfast', main: 'main meal', light: 'light meal', lunch: 'lunch', carry: 'second meal', after: 'small breakfast', walk: 'walk', nap: 'nap', caffeine: 'last tea' };

let state = { start: null, shifts: [], logs: {}, hours: DEFAULT_HOURS, name: '' };
try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* private window: carry on without saving */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* same */ } };
let page = 'today', shown = null, last = null, draft = null, aiState = 'unknown';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const midnight = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = (i) => { const d = new Date(`${state.start}T00:00`); d.setDate(d.getDate() + i); return d; };
const dayName = (d, f = 'long') => d.toLocaleDateString('en-IN', { weekday: f });
const daysSinceStart = () => Math.round((midnight() - midnight(`${state.start}T00:00`)) / 86400000);
const nowMin = () => { const n = new Date(); return daysSinceStart() * DAY + n.getHours() * 60 + n.getMinutes(); };
const plan = (i) => planDay(state.shifts, i, state.logs[i]);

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
    <div><h1>${first ? 'Your shifts keep changing. Your plan should too.' : 'Change the roster'}</h1>
    <p class="lede">Paste the roster the way it reached you. Ulta Din fits sleep, meals and tea around it.</p></div>
    <form class="ask" id="rform">
      <label for="rtext">This week's shifts</label>
      <textarea id="rtext" placeholder="Mon-Wed N, Thu off, Fri M, Sat Sun E">${esc(draft?.text || '')}</textarea>
      <label for="rname">Your name on the roster, if you are sending a photo of the sheet</label>
      <input type="text" id="rname" value="${esc(state.name)}" autocomplete="off">
      <div class="row"><button class="btn">Read roster</button>${micButton('rtext')}${photoButton('Photo of roster')}
      <button type="button" class="btn plain" id="sample">Use a sample roster</button></div>
      <div id="out"></div>
    </form>
    <details><summary>My hotel's shift times</summary><fieldset><legend class="sr">Shift times</legend>
    ${['M', 'E', 'N'].map((c) => `<div><span>${NAMES[c]}</span><input type="time" aria-label="${NAMES[c]} starts" data-h="${c}.start" value="${fmt(state.hours[c].start)}"><span>to</span><input type="time" aria-label="${NAMES[c]} ends" data-h="${c}.end" value="${fmt(state.hours[c].end)}"></div>`).join('')}</fieldset></details>
    ${first ? '' : '<div><button class="btn plain" id="wipe">Delete everything on this device</button></div>'}`;
  const read = async (text, image) => {
    draft = { text }; state.name = document.getElementById('rname').value.trim(); busy('Reading');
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
  document.getElementById('sample').onclick = () => {
    const codes = ['E', 'M', 'N', 'N', 'off', 'E', 'E'], d = midnight();
    const t = codes.map((c, i) => { const x = new Date(d); x.setDate(x.getDate() + i); return `${dayName(x, 'short')} ${c}`; }).join(', ');
    document.getElementById('rtext').value = t; read(t);
  };
  wirePhoto((img) => read(document.getElementById('rtext').value.trim(), img)); wireMic();
  view.querySelectorAll('[data-h]').forEach((x) => { x.onchange = () => {
    const [c, f] = x.dataset.h.split('.'), v = toMin(x.value); if (v == null) return;
    const h = { ...state.hours[c], end: state.hours[c].end % DAY, [f]: v }; if (h.end <= h.start) h.end += DAY;
    state.hours = { ...state.hours, [c]: h }; state.shifts = state.shifts.map((s) => (['O', 'C'].includes(s.code) ? s : makeShift(s.code, state.hours))); save();
  }; });
  const w = document.getElementById('wipe');
  if (w) w.onclick = () => { if (confirm('Delete your roster and everything you told Ulta Din?')) { localStorage.removeItem(KEY); location.reload(); } };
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
    state.start = iso(today); state.logs = {}; last = null; draft = null;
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
  const active = activeDay(), i = shown ?? active, p = plan(i), h = headsUp(state.shifts, i, p), now = nowMin() - i * DAY, log = state.logs[i];
  const list = [...p.items]; if (p.shift.code !== 'O') list.push({ id: 'shift', at: p.shift.start, title: 'At work', note: `Until ${fmt(p.shift.end)}`, until: p.shift.end });
  list.sort((a, b) => a.at - b.at);
  const nextIdx = i === active ? list.findIndex((x) => x.at >= now) : -1, [c, on] = COLOUR[p.kind];
  view.innerHTML = `
    <div><h1>${shiftTitle(p.shift)}</h1><p class="lede">${dayName(dateOf(i))} ${dateOf(i).getDate()} ${dateOf(i).toLocaleDateString('en-IN', { month: 'long' })}${i === active ? '' : '. <button class="btn plain" id="back">Back to today</button>'}</p></div>
    ${h ? `<p class="note ${h.tone}">${esc(h.text)}</p>` : ''}
    <form class="ask" id="mform">
      <label for="msg">What changed${i === active ? '' : ' on this day'}?</label>
      <textarea id="msg" placeholder="Double shift ho gaya, slept only 4 hours"></textarea>
      <div class="row"><button class="btn">Update my plan</button>${micButton('msg')}${photoButton('Photo of canteen food')}</div>
      <div id="out" role="status">${last && last.day === i ? replyHTML(last) : ''}</div>
    </form>
    <ol class="day">${list.map((x, j) => `<li class="${x.id === 'shift' ? 'shift' : ''} ${j === nextIdx ? 'next' : ''} ${i <= active && (x.until ?? x.at) < now && j !== nextIdx ? 'past' : ''}" style="--c:${c};--on:${on}">
      <time>${fmt(x.at)}</time><i style="--sky:linear-gradient(${sky(x.at)},${sky(list[j + 1]?.at ?? x.until ?? x.at + 60)})"></i><div><b>${esc(x.title)}</b><span>${esc(x.note)}${x.until && x.id === 'nap' ? ` Up by ${fmt(x.until)}.` : ''}</span></div></li>`).join('')}</ol>
    ${log?.ate.length ? `<p class="lede">You told me you ate: ${esc(log.ate.join('; '))}.</p>` : ''}`;
  document.getElementById('mform').onsubmit = (e) => { e.preventDefault(); const t = document.getElementById('msg').value.trim(); if (t) tell(i, t); };
  wirePhoto((img) => tell(i, document.getElementById('msg').value.trim(), img)); wireMic();
  const b = document.getElementById('back'); if (b) b.onclick = () => { shown = null; render(); };
  const u = document.getElementById('undo'); if (u) u.onclick = () => { state.shifts = last.before.shifts; state.logs = last.before.logs; last = null; save(); render(); announce('Undone'); };
  const d = document.getElementById('dismiss'); if (d) d.onclick = () => { last = null; render(); };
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
      today: dayName(dateOf(i)), now: fmt(new Date().getHours() * 60 + new Date().getMinutes()), shift: shiftTitle(s), tomorrow: nx ? shiftTitle(nx) : 'not known',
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
    if (a.type === 'plate') { plate = a; continue; }
    if (a.type === 'shift') {
      const j = i + a.day; if (j >= state.shifts.length) { done.push('That day is not on your roster yet.'); refused = true; continue; }
      state.shifts = state.shifts.with(j, makeShift(a.shift, state.hours, a.start, a.end));
      done.push(`${dayName(dateOf(j))} is now: ${shiftTitle(state.shifts[j]).toLowerCase()}.`);
    } else if (a.type === 'slept') { log.slept = a.hours; done.push(`Noted ${hrs(a.hours * 60)} of sleep.`); }
    else if (a.type === 'ate') { log.ate.push(a.text); done.push('Food noted.'); }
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
  const none = expired(); document.getElementById('nav').hidden = !state.shifts.length;
  const at = none && page === 'today' ? 'roster' : page;
  document.querySelectorAll('[data-go]').forEach((b) => (b.dataset.go === at ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  ({ today: todayPage, week: weekPage, roster: rosterPage })[page](); showMode();
}
function go(p, keep) { page = p; if (!keep) shown = null; render(); scrollTo(0, 0); view.focus({ preventScroll: true }); }
document.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && page !== 'roster' && !document.getElementById('msg')?.value) render(); });
render();
