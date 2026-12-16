import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_PLATFORMS, buildCustomPlatform, healthOf, normalizeUrl, promoteToOfficial, tierLabel, monogram } from '../src/platforms.ts';

test('launch set is Direct Freight + Trulos as Tier 3 launcher + Tier 2 inbox', () => {
  assert.deepEqual(OFFICIAL_PLATFORMS.map((p) => p.id), ['direct-freight', 'trulos']);
  for (const p of OFFICIAL_PLATFORMS) {
    assert.deepEqual(p.tiers.sort(), [2, 3]);
    assert.equal(p.logo, null, 'neutral text tile until logo permission is on file');
    for (const l of p.launchers) assert.match(l.url, /^https:\/\//);
  }
  const trulos = OFFICIAL_PLATFORMS[1].launchers.map((l) => l.label);
  assert.deepEqual(trulos, ['Trulos Load Board', 'Trulos Dispatch', 'Truck Parking Map']);
  assert.equal(OFFICIAL_PLATFORMS[1].launchers[1].url, 'https://dispatch.trulos.com/');
});

test('no platform record has a password or credential field', () => {
  const keys = JSON.stringify(OFFICIAL_PLATFORMS).toLowerCase();
  assert.doesNotMatch(keys, /password|secret|credential|cookie/);
});

test('normalizeUrl accepts plain domains and rejects unsafe input', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl('http://loads.example.com/x#frag'), 'https://loads.example.com/x');
  for (const bad of ['', 'javascript:alert(1)', 'data:text/html,hi', 'localhost', '127.0.0.1', 'https://user:pw@example.com', 'notadomain', 'ftp://example.com'])
    assert.equal(normalizeUrl(bad), null, bad);
});

test('Add Any Platform builds a launcher + inbox tile and blocks duplicates', () => {
  const r = buildCustomPlatform('  My <b>Board</b> ', 'myboard.com', OFFICIAL_PLATFORMS);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.platform.name, 'My bBoard/b');
  assert.deepEqual(r.platform.tiers, [3, 2]);
  assert.equal(r.platform.favicon, 'https://myboard.com/favicon.ico');
  assert.equal(r.platform.official, false);
  const dup = buildCustomPlatform('DF again', 'directfreight.com', OFFICIAL_PLATFORMS);
  assert.equal(dup.ok, false);
  assert.equal(buildCustomPlatform('x', 'a.com', []).ok, false);
  assert.equal(buildCustomPlatform('Good name', 'bad', []).ok, false);
});

test('admin promotion makes an official tile', () => {
  const r = buildCustomPlatform('Lane Board', 'laneboard.com', []);
  assert.ok(r.ok);
  if (r.ok) {
    const p = promoteToOfficial(r.platform);
    assert.equal(p.official, true);
    assert.equal(p.id, 'lane-board');
  }
});

test('health dots and labels', () => {
  assert.equal(healthOf('not_set'), 'grey');
  assert.equal(healthOf('forwarding'), 'amber');
  assert.equal(healthOf('receiving'), 'green');
  assert.equal(tierLabel([3, 2]), 'Inbox sync');
  assert.equal(tierLabel([1, 2, 3]), 'Full sync');
  assert.equal(tierLabel([3]), 'Launcher');
  assert.equal(monogram('Direct Freight'), 'DF');
  assert.equal(monogram('Trulos'), 'TR');
});
