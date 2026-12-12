import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { draftRequirements } from '@ygocube/shared';
import ts from 'typescript';

function load(name) {
  const source = fs.readFileSync(new URL('../lib/' + name + '.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS } });
  const exports = {};
  new Function('exports', 'require', compiled.outputText)(exports, createRequire(import.meta.url));
  return exports;
}

const { tournamentPath } = load('tournamentEntry');
const { packPreview } = load('packPreview');
const origin = 'https://cube.example';

test('tournament invitations always resolve to a local numeric registration path without credentials', () => {
  for (const invitation of ['42', ' #42 ', '00042', '/t/42/', origin + '/t/42?ref=fixture#section']) {
    assert.equal(tournamentPath(invitation, origin), '/t/42');
  }
  for (const invalid of ['', '0', '-1', '1.2', '1e2', '9007199254740993', '/t/42/draft/guest',
    '/t/%32', '/admin', 'javascript:alert(1)', '//other.example/t/42', 'https://cube.example.other/t/42',
    'https://guest@cube.example/t/42', 'https://cube.example:4000/t/42', 'http://cube.example/t/42']) {
    assert.equal(tournamentPath(invalid, origin), null, invalid);
  }
});

test('pack defaults target four rounds and shrink to fit the pool', () => {
  const normal = packPreview(540, 4, 24, undefined, true);
  assert.equal(normal.count, 16);
  assert.equal(normal.rounds, 4);
  assert.equal(normal.used, 384);
  assert.equal(normal.discarded, 156);
  assert.equal(normal.low, 96);
  const cleared = packPreview(540, 4, 24, '', true);
  assert.equal(cleared.count, '');
  assert.equal(cleared.packs, normal.packs);
  assert.equal(cleared.used, normal.used);
  assert.equal(cleared.effectiveCount, normal.count);
  const smaller = packPreview(350, 4, 24, '', true);
  assert.equal(smaller.count, '');
  assert.equal(smaller.packs, 12);
  assert.equal(smaller.rounds, 3);
  assert.equal(smaller.high, 72);
});

test('pack preview respects explicit uneven packs, partial packs and rounding at capacity', () => {
  assert.equal(packPreview(500, 4, 24, 13, true).invalid, true);
  const capped = packPreview(330, 4, 24, 16, true);
  assert.equal(capped.packs, 12);
  assert.equal(capped.discarded, 42);
  assert.equal(capped.uneven, false);
  const partial = packPreview(329, 4, 24, 16, false);
  assert.equal(partial.packs, 14);
  assert.equal(partial.used, 329);
  assert.equal(partial.uneven, true);
  assert.deepEqual([partial.low, partial.high], [82, 83]);
  const short = packPreview(40, 4, 24, undefined, true);
  assert.equal(short.uneven, true);
  assert.equal(short.count, '');
  assert.equal(short.invalid, false);
  assert.equal(packPreview(40, 4, 24, 1, true).invalid, true);
  assert.equal(packPreview(540, NaN, 24, undefined, true), null);
  assert.equal(packPreview(540, 4, 0, undefined, true), null);
});

test('requirements round each pack independently and include every physical copy', () => {
  const pool = { main: 5, extra: 2, unavailable: 0 };
  const rules = { players: 2, packSize: 3, packCount: 4, evenPackCount: false };
  const mixed = draftRequirements(pool, { ...rules, extraRatioPercent: 50 });
  assert.deepEqual([mixed.requiredExtra, mixed.requiredMain, mixed.missingExtra], [5, 2, 3]);
  assert.equal(draftRequirements(pool, { ...rules, extraRatioPercent: 0 }).missingMain, 2);
  assert.equal(draftRequirements(pool, { ...rules, extraRatioPercent: 100 }).missingExtra, 5);
  assert.equal(draftRequirements(pool, rules).ready, true);
  assert.equal(draftRequirements({ ...pool, unavailable: 1 }, rules).ready, false);
  const edison = { ...rules, draftFormat: 'edison_e3' };
  const many = { main: 360, extra: 74, unavailable: 0 };
  assert.equal(draftRequirements(many, { ...edison, players: 5 }).missingExtra, 1);
  const six = draftRequirements(many, { ...edison, players: 6 });
  assert.deepEqual([six.requiredMain, six.requiredExtra, six.ready], [360, 72, true]);
});

const { openingHand } = load('openingHand');

test('opening hand probabilities are exact without replacement and sum to one', () => {
  const result = openingHand(40, 3, 5, 1);
  assert.ok(Math.abs(result.probability - (1 - 435897 / 658008)) < 1e-12);
  assert.equal(result.expected, 0.375);
  assert.ok(openingHand(40, 3, 6, 1).probability > result.probability);
  assert.ok(Math.abs(openingHand(4, 2, 2, 2).probability - 1 / 6) < 1e-12);
  for (const [deck, targets, draw] of [[40, 3, 5], [1000, 500, 500], [60, 20, 60], [1, 0, 1], [5, 5, 3]]) {
    const { distribution } = openingHand(deck, targets, draw, 1);
    assert.ok(Math.abs(distribution.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  }
});

test('opening hand supports impossible and guaranteed outcomes and rejects invalid counts', () => {
  assert.equal(openingHand(40, 0, 5, 1).probability, 0);
  assert.equal(openingHand(40, 1, 5, 2).probability, 0);
  assert.equal(openingHand(40, 39, 5, 4).probability, 1);
  for (const args of [[0, 0, 1, 1], [10, 11, 5, 1], [2, 1, 3, 1], [1001, 1, 1, 1], [3, -1, 1, 1],
    [40, 3.1, 5, 1], [40, 3, 5, 6], [40, 3, 0, 0], [40, 3, NaN, 1]]) {
    assert.equal(openingHand(...args), null);
  }
});
