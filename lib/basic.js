// Basic mode: a small rule-based reader used when the AI is not available.
// It handles tidy messages. Messy ones are the AI's job.
import { isMedical, DOCTOR } from './guard.js';

const DAYS = [['sun', 'ravi', 'itwar'], ['mon', 'som'], ['tue', 'mangal'], ['wed', 'budh'], ['thu', 'guru'], ['fri', 'shukr'], ['sat', 'shani']];
const DAY_RE = '(sun|ravi|itwar|mon|som|tue|mangal|wed|budh|thu|guru|fri|shukr|sat|shani)[a-z]*';
const dayOf = (w) => DAYS.findIndex((d) => d.some((p) => w.startsWith(p)));

function shiftWord(t) {
  if (/^\s*o\s*$/.test(t) || /\b(off|chh?utti|w\/?o|leave|holiday)\b/.test(t)) return 'O';
  const m = /\b(m|gen|morning|mrng|subah|day)\b/.test(t), e = /\b(e|a|evening|eve|afternoon|shaam|sham)\b/.test(t), n = /\b(n|night|raat|nite)\b/.test(t);
  if ((m && e) || (/\bdouble\b/.test(t) && m)) return 'M+E';
  if (e && n) return 'E+N';
  return m ? 'M' : e ? 'E' : n ? 'N' : null;
}
const clock = (h, m, ap) => { h = +h; if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; return h < 24 ? `${String(h).padStart(2, '0')}:${m || '00'}` : null; };
function hours(t) {
  const m = /(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*(?:-|to|se)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/.exec(t);
  if (!m) return null;
  const start = clock(m[1], m[2], m[3]), end = clock(m[4], m[5], m[6]);
  return start && end && (m[3] || m[6] || +m[1] > 12 || +m[4] > 12) ? { start, end } : null;
}

export function readRoster(text, weekday) {
  const t = text.toLowerCase().replace(/[–—]/g, '-');
  const re = new RegExp(`\\b${DAY_RE}`, 'g');
  const hits = [...t.matchAll(re)];
  const out = [];
  if (hits.length) {
    let pending = [];
    hits.forEach((h, i) => {
      const end = h.index + h[0].length, stop = hits[i + 1]?.index ?? t.length, gap = t.slice(end, stop), d = dayOf(h[1]);
      pending.push(d);
      if (/^\s*(-|to|se)\s*$/.test(gap)) { pending.push('to'); return; }
      const h2 = hours(gap), s = h2 ? 'C' : shiftWord(gap);
      if (!s) { if (!/^[\s,&+/]*(and|aur)?[\s,&+/]*$/.test(gap)) pending = []; return; }   // "sat sun off" keeps both; any other words between means we did not understand
      const days = [];
      for (let j = 0; j < pending.length; j++) {
        if (pending[j] === 'to') { let x = pending[j - 1]; while (x !== pending[j + 1]) { x = (x + 1) % 7; days.push(x); } j++; } else days.push(pending[j]);
      }
      for (const x of days) { const day = (x - weekday + 7) % 7; if (!out.some((o) => o.day === day)) out.push({ day, shift: s, ...h2 }); }
      pending = [];
    });
  } else {
    const toks = t.split(/[\s,/|]+/).map((w) => shiftWord(w)).filter(Boolean);
    toks.slice(0, 14).forEach((s, i) => out.push({ day: i, shift: s }));
  }
  return out.sort((a, b) => a.day - b.day);
}

const GOOD = /\b(dal|daal|egg|eggs|anda|fish|chicken|curd|dahi|salad|bhaji|sabzi|sabji|vegetable|fruit|banana|rice|roti|chapati|chapatti|idli|poha|sprouts|usal|paneer|soup)\b/;
export const foodTag = (t) => { const x = t.toLowerCase(), g = GOOD.test(x), h = HEAVY.test(x); return g && h ? 'mixed' : h ? 'heavy' : g ? 'steady' : ''; };
const HEAVY = /\b(puri|poori|samosa|vada|pakoda|bhajiya|fries|gulab jamun|jalebi|cake|cold ?drink|coke|chips|maggi|biryani|sweet|halwa)\b/;

export function readMessage(text, shift) {
  const t = text.toLowerCase(), actions = [];
  if (isMedical(t)) return { actions, reply: DOCTOR };
  if (/canteen|menu|mess (has|me)|buffet/.test(t)) {
    const foods = t.replace(/.*?(canteen|menu|mess|buffet)( (has|me|mein|is|today|aaj|hai))*:?/, '').split(/,|\band\b|\baur\b|\+/).map((s) => s.trim()).filter(Boolean);
    const take = foods.filter((f) => GOOD.test(f) && !HEAVY.test(f)), leave = foods.filter((f) => HEAVY.test(f));
    if (take.length) return { actions: [{ type: 'plate', take, leave }], reply: 'Fill up on these first.' };
  }
  const h = /(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours|ghante|ghanta)\b/.exec(t);
  if (h && /sle(pt|ep)|so[ya]|neend|sone/.test(t)) actions.push({ type: 'slept', hours: +h[1] });
  const w = /(\d+)\s*(?:glass(?:es)?|gilas)/.exec(t) || (/\b(?:a|one|ek) glass\b/.test(t) ? [0, 1] : null);
  if (w && /water|pani|paani|glass/.test(t)) actions.push({ type: 'water', glasses: +w[1] });
  const a = /(\d+)\s*(?:min(?:ute)?s?|mins)\b/.exec(t);
  if (a && /walk|yoga|cycl|gym|exercise|chala|chali|run|jog/.test(t)) actions.push({ type: 'active', minutes: +a[1] });
  if (/double/.test(t)) actions.push({ type: 'shift', shift: /night|raat/.test(t) || shift === 'N' ? 'E+N' : 'M+E' });
  if (/\b(ate|had|khaya|kha liya)\b/.test(t)) {
    const f = /\bate\s+(.+?)(?:,|\.| and (?:slept|walk)|$)/.exec(t) || /(?:had)\s+(.+?)(?:,|\.| and (?:slept|walk)|$)/.exec(t) || /(?:^|,|\.)\s*(.+?)\s+(?:khaya|kha liya)/.exec(t);
    if (f && !/^\d*\s*(glass|gilas)/.test(f[1])) actions.push({ type: 'ate', text: f[1] });
  }
  if (/\b(tired|exhausted|thak|thaka|thaki|no energy|dead)\b/.test(t)) actions.push({ type: 'lighten' });
  if (/\b(skip|no time|can'?t|nahi)\b.*\bwalk\b|\bwalk\b.*\b(skip|nahi|no time)\b/.test(t)) actions.push({ type: 'drop', item: 'walk' });
  return { actions, reply: actions.length ? 'Done. I have changed the plan below.' : 'I could not read that in basic mode. Try one thing at a time, like "slept 4 hours" or "double shift today".' };
}
