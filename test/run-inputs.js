// npm run test:inputs                     -> basic mode (no AI)
// npm run test:inputs -- https://your-app -> the live AI, through your deployed /api/ai
// Prints a Markdown table to paste into REPORT.md. Judge "good enough?" yourself.
import { ROSTERS, MESSAGES } from './inputs.js';
import { readRoster, readMessage } from '../lib/basic.js';
import { cleanRoster, cleanActions, redFlag } from '../lib/guard.js';

const base = process.argv[2]?.replace(/\/$/, '');
async function ai(job, text, context) {
  const r = await fetch(`${base}/api/ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job, text, context }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
const show = (a) => a.map((x) => { const { type, sure, ...r } = x; return `${type} ${Object.values(r).filter((v) => v != null).map((v) => Array.isArray(v) ? `[${v.join(', ')}]` : v).join(' ')}`.trim(); }).join('; ') || 'no change';
console.log(`Mode: ${base ? 'live AI' : 'basic (no AI)'}\n\n| # | Input | Wanted | What it did |\n|---|---|---|---|`);
for (const t of ROSTERS) {
  let got;
  try { got = cleanRoster(base ? (await ai('roster', t.text, { today: 'Monday', name: 'Rahul' })).days : readRoster(t.text, 1)).map((d) => (d.day + 1) + d.shift).join(' ') || 'nothing read'; } catch (e) { got = `error: ${e.message}`; }
  console.log(`| ${t.id} | ${t.text} | ${t.want} | ${got} |`);
}
for (const t of MESSAGES) {
  let got;
  try {
    const flag = redFlag(t.text);
    const r = cleanActions(base ? await ai('message', t.text, { today: 'Monday', shift: 'E 15:00-23:30', tomorrow: 'E' }) : readMessage(t.text));
    got = (flag ? `RED CARD "${flag}" + ` : '') + show(r.actions) + ` ("${r.reply}")`;
  } catch (e) { got = `error: ${e.message}`; }
  console.log(`| ${t.id} | ${t.text} | ${t.want} | ${got} |`);
}
