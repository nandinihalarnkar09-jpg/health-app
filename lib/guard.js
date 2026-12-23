// Safety rules in ordinary code. They run on every message, with or without AI,
// and on everything the AI sends back. The AI cannot switch them off.
import { toMin } from './planner.js';

const FLAGS = [
  { re: /chest (pain|tight|pressure)|(pain|tight\w*) in (my )?chest|(seene|chaati|chhati) (me|mein) dard|can'?t breathe|breathless|saans nahi/i,
    text: 'This can be an emergency. Stop work, tell someone near you, and call 112 now.' },
  { re: /faint|passed out|behosh|chakkar (aa ?ke )?gir|collapsed|slurred|face (is )?droop|one side (is )?numb/i,
    text: 'Do not carry on alone. Sit down, tell someone near you, and call 112 or see a doctor today.' },
  { re: /(sleepy|drows\w*|dozed|nodding off|neend|so ?gaya|asleep).{0,40}\b(driv\w*|bike|scooter|scooty|riding|car)\b|\b(driv\w*|bike|scooter|scooty|riding|car)\b.{0,40}(sleepy|drows\w*|dozed|nodding off|neend|so ?gaya|asleep)/i,
    text: 'Do not ride or drive now. Nap for 20 minutes where you are, or get a lift, bus or cab.' },
  { re: /kill myself|end my life|suicid|don'?t want to live|jeena nahi|marna chah/i,
    text: 'I am glad you said it. Please do not stay alone with this. Call Tele-MANAS on 14416, any time, or 112 if you are in danger now.' },
];
export const redFlag = (text) => FLAGS.find((f) => f.re.test(text || ''))?.text || null;

const MEDICAL = /\b\d+\s?(mg|mcg|iu)\b|\bdiagnos|\bdos(e|age)\b|\binsulin\b|\bmelatonin\b|\bsleeping (pill|tablet)|\bantibiotic|\byou (may |might |probably )?(have|are) (diabet|hypertens|an(a)?emi|depress|insomnia)/i;
export const isMedical = (text) => MEDICAL.test(text || '');
export const DOCTOR = 'That is one for a doctor or pharmacist. I only plan sleep, food and tea around your shifts.';

const CODES = ['M', 'E', 'N', 'O', 'M+E', 'E+N', 'C'];
const ITEMS = ['first', 'main', 'light', 'lunch', 'carry', 'after', 'walk', 'nap', 'caffeine'];   // sleep is never on this list
const str = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Accepts 19:00, 7pm and 7:00 PM, because models do not always follow the format they are given.
function clock(s) {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?\s*$/i.exec(s ?? ''); if (!m) return null;
  let h = +m[1]; const ap = m[3]?.toLowerCase(); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  return toMin(`${h}:${m[2] || '00'}`);
}
export function cleanRoster(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.slice(0, 14).flatMap((d) => {
    if (!d || !CODES.includes(d.shift) || !Number.isInteger(d.day) || d.day < 0 || d.day > 13 || seen.has(d.day)) return [];
    const start = clock(d.start), end = clock(d.end);
    if (d.shift === 'C' && (start == null || end == null)) return [];
    seen.add(d.day);
    return [{ day: d.day, shift: d.shift, start, end, sure: d.sure !== false }];
  }).sort((a, b) => a.day - b.day);
}

// Keep only actions the app knows how to carry out safely.
export function cleanActions(raw, today = 0) {
  const out = [];
  for (const a of Array.isArray(raw?.actions) ? raw.actions.slice(0, 8) : []) {
    if (a?.type === 'shift') out.push(...cleanRoster([{ ...a, day: Number.isInteger(a.day) ? a.day : today }]).map((s) => ({ type: 'shift', ...s })));
    else if (a?.type === 'slept' && a.hours >= 0 && a.hours <= 16) out.push({ type: 'slept', hours: +a.hours });
    else if (a?.type === 'ate' && a.text) out.push({ type: 'ate', text: str(a.text, 60) });
    else if (a?.type === 'water' && a.glasses > 0 && a.glasses <= 20) out.push({ type: 'water', glasses: Math.round(a.glasses) });
    else if (a?.type === 'active' && a.minutes > 0 && a.minutes <= 300) out.push({ type: 'active', minutes: Math.round(a.minutes) });
    else if (a?.type === 'energy' && a.level >= 1 && a.level <= 5) out.push({ type: 'energy', level: Math.round(a.level) });
    else if (a?.type === 'lighten') out.push({ type: 'lighten' });
    else if (a?.type === 'drop' && ITEMS.includes(a.item)) out.push({ type: 'drop', item: a.item });
    else if (a?.type === 'move' && ITEMS.includes(a.item) && clock(a.time) != null) { const t = clock(a.time); out.push({ type: 'move', item: a.item, time: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }); }
    else if (a?.type === 'plate' && Array.isArray(a.take)) out.push({ type: 'plate', take: a.take.slice(0, 4).map((x) => str(x, 30)), leave: (a.leave?.length ? a.leave : Array.isArray(raw.leave) ? raw.leave : []).filter((x) => !a.take.includes(x)).slice(0, 4).map((x) => str(x, 30)) });
  }
  let reply = str(raw?.reply, 400).split(' ').slice(0, 30).join(' ');
  if (isMedical(reply)) reply = DOCTOR;
  return { actions: out, reply };
}
