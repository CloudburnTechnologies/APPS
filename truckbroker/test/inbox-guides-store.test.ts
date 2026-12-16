import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inboxAddress, isValidToken, newInboxToken } from '../src/inbox.ts';
import { guideFor } from '../src/guides.ts';
import { OFFICIAL_PLATFORMS } from '../src/platforms.ts';
import { emptyState, linkFor, loadState, nextRetryDelayMs, saveState, setLink, type KV } from '../src/store.ts';

test('inbox tokens are random, readable and validated', () => {
  const a = newInboxToken();
  const b = newInboxToken();
  assert.ok(isValidToken(a) && isValidToken(b));
  assert.notEqual(a, b);
  assert.match(inboxAddress(a), /^[a-z2-9]{12}@inbox\.truckbroker\.io$/);
  assert.throws(() => inboxAddress('../../etc'));
  assert.equal(isValidToken('l0ol0ol0ol0o'), false);
});

test('each guide has 3-5 steps, says logins are separate, and shows the inbox address', () => {
  const addr = inboxAddress(newInboxToken());
  for (const p of OFFICIAL_PLATFORMS) {
    const g = guideFor(p, addr);
    assert.ok(g.steps.length >= 3 && g.steps.length <= 5);
    assert.match(g.steps[0].body, /separate/);
    assert.equal(g.steps.find((s) => s.copy)?.copy, addr);
    assert.ok(g.gmailFilter.some((s) => s.includes('confirmation code')), 'includes Gmail forwarding verification');
    assert.deepEqual(g.troubleshooting.map((t) => t.problem), ['No loads arriving', 'Wrong sender', 'Forwarding not verified', 'Reconnect']);
    assert.ok(g.steps.some((s) => !s.verified), 'platform-specific steps stay marked unverified until tested');
  }
});

test('state round-trips and survives corrupt storage', () => {
  const mem = new Map<string, string>();
  const kv: KV = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
  let s = setLink(emptyState(), 'trulos', { status: 'forwarding' });
  saveState(kv, 'u1', s);
  s = loadState(kv, 'u1');
  assert.equal(linkFor(s, 'trulos').status, 'forwarding');
  assert.equal(linkFor(s, 'direct-freight').status, 'not_set');
  mem.set('tb:state:u2', '{not json');
  assert.deepEqual(loadState(kv, 'u2'), emptyState());
});

test('GHL retry backoff grows and caps at an hour', () => {
  assert.equal(nextRetryDelayMs(0), 30_000);
  assert.equal(nextRetryDelayMs(1), 120_000);
  assert.equal(nextRetryDelayMs(10), 3_600_000);
});
