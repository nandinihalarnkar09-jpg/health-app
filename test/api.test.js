// Checks the server function against a stand-in for Gemini. It does not test the quality of the real AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/ai.js';

const call = async (body, method = 'POST', ip = Math.random().toString()) => {
  const out = {}; const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  await handler({ method, headers: { 'x-forwarded-for': ip }, body }, res); return out;
};
const reply = (o) => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });

test('no key: says AI is not set up', async () => { delete process.env.GEMINI_API_KEY; assert.equal((await call({ job: 'message', text: 'hi' })).code, 503); });
test('rejects unknown jobs, long text and bad images', async () => {
  process.env.GEMINI_API_KEY = 'test-only';
  for (const b of [{ job: 'constructor', text: 'x' }, { job: 'write my essay', text: 'x' }, { job: 'message', text: 'x'.repeat(2001) }, { job: 'message', text: '', image: 'http://x' }]) assert.equal((await call(b)).code, 400);
});
test('falls back to the second model when the first is busy', async () => {
  const urls = []; globalThis.fetch = async (u) => { urls.push(u); return urls.length === 1 ? { ok: false, status: 503 } : reply({ actions: [], reply: 'ok' }); };
  const r = await call({ job: 'message', text: 'hi' });
  assert.equal(r.code, 200); assert.equal(urls.length, 2); assert.ok(!urls.join().includes('test-only'), 'key must not be in the URL');
});
test('limits one visitor to 15 calls a minute', async () => {
  globalThis.fetch = async () => reply({ actions: [], reply: 'ok' }); let last;
  for (let i = 0; i < 16; i++) last = await call({ job: 'message', text: 'hi' }, 'POST', 'same');
  assert.equal(last.code, 429);
});
