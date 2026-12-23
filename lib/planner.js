// Turns a list of shifts into a day plan. Pure functions, no AI, no DOM.
// All times are minutes from 00:00 of the day in question; values over 1440 fall on the next day.

export const DEFAULT_HOURS = {
  M: { start: 420, end: 930 },    // 07:00-15:30
  E: { start: 900, end: 1410 },   // 15:00-23:30
  N: { start: 1380, end: 1890 },  // 23:00-07:30
};
export const NAMES = { M: 'Morning', E: 'Evening', N: 'Night', O: 'Off', 'M+E': 'Double (morning and evening)', 'E+N': 'Double (evening and night)', C: 'Other hours' };
const DAY = 1440;

export function makeShift(code, hours = DEFAULT_HOURS, start, end) {
  if (code === 'O') return { code };
  if (code === 'M+E') return { code, start: hours.M.start, end: hours.E.end };
  if (code === 'E+N') return { code, start: hours.E.start, end: hours.N.end };
  if (code === 'C') return { code, start, end: end <= start ? end + DAY : end };
  return { code, ...hours[code] };
}

export const fmt = (m) => {
  const t = ((Math.round(m) % DAY) + DAY) % DAY;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
export const toMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
export const hrs = (m) => { const h = Math.floor(m / 60), r = Math.round(m % 60); return r ? `${h} h ${r} min` : `${h} h`; };

export function kind(s) {
  if (!s || s.code === 'O') return 'off';
  if (s.start >= 1200 || s.end > DAY + 180) return 'night';
  return s.start < 600 ? 'early' : 'late';
}

// When the person should wake on day `cur`, given the shift before it.
function wakeTime(prev, cur) {
  const k = kind(cur);
  if (kind(prev) === 'night') {
    const bed = prev.end - DAY + 60;
    const want = bed + (k === 'off' ? 270 : 420);       // short sleep before a day off, so that night comes easily
    return k === 'off' ? want : Math.min(want, cur.start - 75);
  }
  if (k === 'early') return cur.start - 75;
  if (k === 'late') return Math.min(510, cur.start - 75);
  return k === 'night' ? 510 : 480;
}

function sleepAfter(cur, next) {
  const end = DAY + wakeTime(cur, next);
  if (kind(cur) === 'night') return { start: cur.end + 60, end };
  let start = DAY - 60;
  if (kind(next) === 'early') start = Math.min(start, end - 450);
  if (kind(next) === 'night') start = DAY + 30;         // drift later the night before a night shift
  if (cur.code !== 'O') start = Math.max(start, cur.end + 60);
  return { start, end };
}

const OFF = { code: 'O' };

// Changes that a person's message made to a day.
export const emptyLog = () => ({ ate: [], slept: null, water: 0, active: 0, energy: null, light: false, dropped: [], moved: {} });

export function planDay(shifts, i, log = emptyLog()) {
  const prev = shifts[i - 1] || OFF, cur = shifts[i] || OFF, next = shifts[i + 1] || OFF;
  const k = kind(cur), wake = wakeTime(prev, cur), sleep = sleepAfter(cur, next);
  const before = i > 0 ? sleepAfter(prev, cur) : null;
  const clash = cur.code !== 'O' && next.code !== 'O' && DAY + next.start < cur.end;
  const long = cur.code !== 'O' && cur.end - cur.start > 600;
  const lastSleep = log.slept != null ? log.slept * 60 : before ? before.end - before.start : 450;
  const tired = log.light || lastSleep < 330 || (log.energy != null && log.energy <= 2);
  const items = [];
  const add = (id, at, title, note, extra = {}) => items.push({ id, at, title, note, ...extra });

  add('wake', wake, 'Wake up', k === 'night' && wake < 720 && cur.start >= 1200 ? 'Normal morning. You will nap later.' : 'Get some daylight and a glass of water.');
  if (k === 'early') {
    add('first', cur.start - 45, 'Breakfast', 'Small is fine: egg, poha, or fruit and curd.');
    add('main', cur.start + 300, 'Main meal, on your break', 'Dal or egg or fish, a vegetable, then rice or roti.');
    if (long) add('carry', cur.start + 600, 'Second meal, on your break', 'Eat this before you are starving. Canteen dal-rice beats the snack counter.');
    if (!long) add('walk', cur.end + 45, 'Walk 15 minutes', 'Daylight helps after an early start.');
    if (!long) add('light', Math.min(Math.max(cur.end + 210, 1170), sleep.start - 120), 'Light dinner', 'Finish about two hours before bed.');
  } else if (k === 'late') {
    add('first', wake + 45, 'Breakfast', 'Something with protein, so that lunch is not a rescue.');
    add('walk', wake + 120, 'Walk 15 minutes', 'Do it now. After the shift it will not happen.');
    add('main', Math.max(cur.start - 90, wake + 60), 'Main meal, before the shift', 'Make this the big one of the day.');
    add('light', cur.start + 240, 'Light meal, on your break', 'Dal, egg or curd-rice. Skip the fried counter.');
    if (long) add('carry', cur.end - 180, 'Small bite if hungry', 'Fruit, nuts or curd.');
  } else if (k === 'night') {
    const first = wake < 720;
    add('first', wake + 45, first ? 'Breakfast' : 'First meal', first ? 'As on any morning.' : 'Your day starts now, so this is breakfast.');
    if (first && cur.start >= 1200) add('lunch', 795, 'Lunch', 'Normal lunch, not a heavy one.');
    if (first && cur.start >= 1200) add('nap', 1020, 'Nap 90 minutes', 'First night shift: a nap now makes 4 am easier.', { until: 1110 });
    add('main', Math.max(cur.start >= 1200 ? cur.start - 120 : cur.start - 90, wake + 30), 'Main meal, before the shift', cur.start >= 1200 ? 'Eat properly now, so that you need little after midnight.' : 'A long one ahead. Make this a proper plate.');
    if (cur.start < 1200) add('carry', Math.max(cur.start + 330, 1200), 'Dinner, on your break', 'Your second proper meal. Eat it before midnight.');
    add('light', Math.max(cur.start + 210, 1590), 'Small bite only if hungry', 'Your stomach is off duty at this hour. Fruit, curd, egg or nuts.');
    add('after', cur.end + 25, 'Small breakfast', 'Enough that hunger will not wake you.');
  } else {
    const lateStart = wake > 660;
    add('first', wake + 45, lateStart ? 'First meal' : 'Breakfast', 'No rush today.');
    if (!lateStart) add('main', 810, 'Main meal', 'Home food if you can get it.');
    add('walk', 1050, 'Walk 20 minutes', 'Evening light helps your body clock settle.');
    add('light', Math.min(1200, sleep.start - 150), 'Dinner', kind(next) === 'early' ? 'Early dinner: early start tomorrow.' : 'Easy evening.');
  }
  if (tired && k !== 'night') {
    if (k === 'early' && !long) add('nap', cur.end + 60, 'Nap 30 minutes', 'You are short of sleep. Set an alarm.', { until: cur.end + 90 });
    if (k === 'late' && cur.start - 150 > wake + 120) add('nap', cur.start - 150, 'Nap 30 minutes', 'You are short of sleep. Set an alarm.', { until: cur.start - 120 });
    if (k === 'off') add('nap', 870, 'Nap 30 minutes', 'Keep it short so that you still sleep tonight.', { until: 900 });
  }
  add('caffeine', sleep.start - 360, 'Last tea or coffee', `Caffeine now still leaves six hours before bed at ${fmt(sleep.start)}.`);
  add('sleep', sleep.start, 'Sleep', `${hrs(Math.max(0, sleep.end - sleep.start))}, until ${fmt(sleep.end)}.` + (k === 'night' ? ' Dark room, phone on silent.' : ''), { until: sleep.end });

  let out = items.filter((x) => x.at >= wake && !(x.id === 'first' && cur.code !== 'O' && x.at > cur.start - 60 && k !== 'early'));
  if (tired) out = out.filter((x) => x.id !== 'walk');
  out = out.filter((x) => !log.dropped.includes(x.id));
  out = out.map((x) => (log.moved[x.id] == null ? x : { ...x, at: log.moved[x.id], until: x.until && x.until + log.moved[x.id] - x.at, moved: true }));
  out.sort((a, b) => a.at - b.at);
  return { shift: cur, kind: k, items: out, sleep, wake, tired, long, clash, lastSleep };
}

// Things worth saying before the person asks.
export function headsUp(shifts, i, plan) {
  const next = shifts[i + 1], prev = shifts[i - 1];
  const sleepMin = plan.sleep.end - plan.sleep.start;
  if (plan.clash) return { tone: 'warn', text: `This shift ends at ${fmt(plan.shift.end)}, after your next one has started at ${fmt(next.start)}. Ask your supervisor to check the roster.` };
  if (sleepMin < 360 && next && next.code !== 'O') return { tone: 'warn', text: `Quick turnaround: ${hrs(sleepMin)} of sleep at most before the next shift. Go straight to bed after work, and ask if someone can swap.` };
  if (plan.long && plan.shift.start < 1200) return { tone: 'warn', text: `Long shift${plan.tired ? ' on little sleep' : ''}. Two proper meals, then straight to bed. If you feel sleepy afterwards, do not ride home: get a lift.` };
  if (plan.tired) return { tone: 'soft', text: 'You are running low, so the plan is shorter: eat, rest, sleep. The walk can wait.' };
  if (plan.kind === 'night' && kind(prev) !== 'night') return { tone: 'soft', text: 'First night shift of the run. The nap this evening matters more than anything else today.' };
  if (kind(next) === 'night' && plan.kind !== 'night') return { tone: 'soft', text: 'Nights start tomorrow. Stay up a little later tonight and sleep in.' };
  if (kind(prev) === 'night' && plan.kind === 'off') return { tone: 'soft', text: 'Coming off nights. Short sleep this morning, then a normal bedtime.' };
  return null;
}

// The calendar file is how the app reaches the person at the right moment without an install.
export function toICS(shifts, startDate, logs = {}) {
  const stamp = (m) => {
    const d = new Date(startDate); d.setHours(0, 0, 0, 0); d.setMinutes(m);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
  };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ulta Din//EN'];
  const now = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  shifts.forEach((_, i) => {
    for (const x of planDay(shifts, i, logs[i]).items) {
      if (!['main', 'nap', 'caffeine', 'sleep'].includes(x.id)) continue;   // four nudges a day at most
      const at = i * DAY + x.at;
      lines.push('BEGIN:VEVENT', `UID:${stamp(at)}-${x.id}@ulta-din`, `DTSTAMP:${now}`, `DTSTART:${stamp(at)}`,
        `DTEND:${stamp(x.until ? i * DAY + x.until : at + 15)}`, `SUMMARY:${x.title.replace(/,/g, '\\,')}`,
        `DESCRIPTION:${x.note.replace(/,/g, '\\,')}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Ulta Din', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
    }
  });
  return [...lines, 'END:VCALENDAR'].join('\r\n');
}
