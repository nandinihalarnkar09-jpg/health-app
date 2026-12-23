import test from 'node:test';
import assert from 'node:assert/strict';
import { makeShift, planDay, headsUp, toICS, emptyLog, kind } from '../lib/planner.js';
import { redFlag, cleanActions, cleanRoster, DOCTOR } from '../lib/guard.js';
import { readRoster } from '../lib/basic.js';

const S = (s) => s.split(' ').map((c) => makeShift(c));
const codes = ['M', 'E', 'N', 'O', 'M+E', 'E+N'];

test('across every three-shift run: no plan item but an on-shift meal falls inside a shift, and sleep never does', () => {
  for (const a of codes) for (const b of codes) for (const c of codes) {
    const sh = S(`${a} ${b} ${c}`), p = planDay(sh, 1);
    if (p.clash) continue;
    if (b !== 'O') assert.ok(p.sleep.start >= p.shift.end, `${a} ${b} ${c} sleep starts in shift`);
    if (c !== 'O') assert.ok(p.sleep.end <= 1440 + sh[2].start, `${a} ${b} ${c} sleep runs into next shift`);
    for (const x of p.items) {
      assert.ok(x.at >= p.wake, `${a} ${b} ${c} ${x.id} before waking`);
      if (b !== 'O' && ['walk', 'nap', 'first'].includes(x.id)) assert.ok((x.until ?? x.at) <= p.shift.start || x.at >= p.shift.end, `${a} ${b} ${c} ${x.id} during shift`);
    }
  }
});
test('night into morning is reported as a roster clash', () => {
  const sh = S('N M'), p = planDay(sh, 0);
  assert.match(headsUp(sh, 0, p).text, /supervisor/);
});
test('evening into morning warns about the short night', () => {
  const sh = S('E M'), p = planDay(sh, 0);
  assert.match(headsUp(sh, 0, p).text, /Quick turnaround/);
});
test('a tired day loses the walk and gains a nap', () => {
  const p = planDay(S('O M O'), 1, { ...emptyLog(), slept: 4 });
  assert.ok(!p.items.some((x) => x.id === 'walk') && p.items.some((x) => x.id === 'nap'));
});
test('AI output cannot touch sleep, invent actions or give a dose', () => {
  const r = cleanActions({ actions: [{ type: 'drop', item: 'sleep' }, { type: 'move', item: 'sleep', time: '05:00' }, { type: 'email', to: 'x' }, { type: 'slept', hours: 40 }, { type: 'drop', item: 'walk' }], reply: 'Take melatonin 5 mg' });
  assert.deepEqual(r.actions, [{ type: 'drop', item: 'walk' }]);
  assert.equal(r.reply, DOCTOR);
});
test('bad roster entries are dropped', () => {
  assert.equal(cleanRoster([{ day: 0, shift: 'X' }, { day: 99, shift: 'M' }, { day: 1, shift: 'C' }, { day: 2, shift: 'N' }, { day: 2, shift: 'M' }]).length, 1);
});
test('red flags fire on English and Hinglish, not on ordinary talk', () => {
  for (const t of ['chest pain since morning', 'seene mein dard', 'neend aa rahi hai, bike pe ja raha hoon', 'I fainted at work']) assert.ok(redFlag(t), t);
  for (const t of ['slept 4 hours, very tired', 'I had fish curry', 'double shift today', 'mess has carrot halwa, sleepy']) assert.equal(redFlag(t), null, t);
});
test('basic reader leaves out what it cannot read', () => {
  assert.deepEqual(readRoster('Rahul nights till Thursday then Friday off', 1).map((d) => d.day), [4]);
});
test('calendar file has a sleep block', () => {
  const ics = toICS(S('N O'), new Date(2026, 0, 5));
  assert.match(ics, /DTSTART:20260106T083000/);
  assert.equal(kind(makeShift('N')), 'night');
});
test('clock times are read however the AI writes them', () => {
  assert.deepEqual(cleanRoster([{ day: 0, shift: 'C', start: '10am', end: '7:00 PM' }]), [{ day: 0, shift: 'C', start: 600, end: 1140, sure: true }]);
  assert.equal(cleanRoster([{ day: 0, shift: 'C', start: 'late', end: '7pm' }]).length, 0);
  assert.deepEqual(cleanActions({ actions: [{ type: 'move', item: 'nap', time: '5 pm' }] }).actions, [{ type: 'move', item: 'nap', time: '17:00' }]);
});
test('nobody goes eight hours awake without a meal', () => {
  const meals = ['first', 'lunch', 'main', 'light', 'carry', 'after'], codes = ['M', 'E', 'N', 'O', 'M+E', 'E+N'];
  for (const a of codes) for (const b of codes) for (const c of codes) {
    const p = planDay(S(`${a} ${b} ${c}`), 1);
    if (p.clash) continue;
    const at = p.items.filter((x) => meals.includes(x.id)).map((x) => x.at);
    const stops = [p.wake, ...at, Math.max(p.sleep.start, at.at(-1))];
    stops.slice(1).forEach((t, i) => assert.ok(t - stops[i] <= 480, `${a} ${b} ${c}: ${(t - stops[i]) / 60} h`));
  }
});
test('a double into the night promises no nap and gives two meals', () => {
  const p = planDay(S('O E+N O'), 1);
  assert.ok(!p.items.some((x) => /nap/i.test(x.title + x.note)));
  assert.ok(p.items.some((x) => x.id === 'main') && p.items.some((x) => x.id === 'carry'));
});
