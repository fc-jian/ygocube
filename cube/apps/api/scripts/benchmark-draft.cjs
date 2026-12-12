// Run after building the API. This process owns a fresh, synthetic database.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
require('reflect-metadata');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ygocube-bench-'));
const originalRandom = Math.random;
const repetitions = 3, rounds = 4, packSize = 3;
const measure = (log, fn) => {
  const start = performance.now();
  const result = fn();
  log.push(performance.now() - start);
  return result;
};
function p95(log) {
  log.sort((a, b) => a - b);
  return +log[Math.ceil(log.length * 0.95) - 1].toFixed(3);
}

function run() {
  const { config } = require('../dist/config');
  assert.equal(config.server.dbPath, path.join(dir, 'bench.sqlite'));
  assert.equal(config.server.cardsCdb, path.join(dir, 'synthetic.cdb'));
  const { CardsService } = require('../dist/cards/cards.service');
  const { PoolsService } = require('../dist/pools/pools.service');
  const { DraftService } = require('../dist/draft/draft.service');
  const { TournamentsService } = require('../dist/tournaments/tournaments.service');
  const { MatchesService } = require('../dist/matches/matches.service');
  const { loadState, dropState } = require('../dist/events/events.service');
  const cards = new CardsService();
  const pools = new PoolsService(cards);
  const tournaments = new TournamentsService(pools);
  const codes = cards.poolCodes();
  assert.equal(codes.length, 500);
  pools.create('benchmark', codes);

  function sample(n, stats) {
    let seed = 421;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const { tid } = tournaments.create({
      name: 'Synthetic', cardPool: 'benchmark', maxPlayers: n, packSize, packCount: n * rounds,
      mainMin: 1, pickSeconds: 60, reserveSeconds: 400, reseatEachRound: false,
    }, 'benchmark');
    const draft = new DraftService(cards, tournaments, pools, new MatchesService({}));
    const seats = Array.from({ length: n }, (_, i) => 'seat' + i);
    const sequence = [];
    try {
      for (const pid of seats) tournaments.join(tid, pid, pid);
      draft.startDraft(tid, 'benchmark');
      for (let pass = 0; pass < rounds * packSize; pass++) {
        for (const pid of seats) {
          const { pack } = measure(stats.read, () => tournaments.stateForPlayer(tid, pid));
          assert.ok(pack?.isMyTurn);
          const code = pack.cards[0];
          measure(stats.pick, () => draft.pick(tid, pid, code, undefined, undefined, {
            index: pack.index, cardsLeft: pack.cardsLeft,
          }));
          sequence.push(code);
          stats.heap = Math.max(stats.heap, process.memoryUsage().heapUsed);
        }
        // A cold read uses SQLite snapshots and the remaining event log.
        const before = loadState(tid);
        dropState(tid);
        const restored = measure(stats.replay, () => loadState(tid));
        for (const key of ['status', 'picks', 'packQueues', 'pickReserves', 'pickDeadlines', 'decks']) {
          assert.deepEqual(JSON.parse(JSON.stringify(restored[key])), JSON.parse(JSON.stringify(before[key])));
        }
      }
      assert.equal(loadState(tid).status, 'deckbuilding');
      assert.equal(loadState(tid).picks.length, n * rounds * packSize);
      assert.equal(new Set(sequence).size, sequence.length);
      return sequence;
    } finally {
      draft.onModuleDestroy();
      dropState(tid);
      Math.random = originalRandom;
    }
  }

  const results = [];
  const makeStats = () => ({ read: [], pick: [], replay: [], heap: 0 });
  sample(4, makeStats()); // Warm up the common path.
  for (const players of [4, 8, 16, 32]) {
    const stats = makeStats();
    let first;
    for (let i = 0; i < repetitions; i++) {
      global.gc?.();
      const sequence = sample(players, stats);
      if (first) assert.deepEqual(sequence, first);
      first = sequence;
    }
    results.push({
      players, picks: stats.pick.length, reads: stats.read.length, replays: stats.replay.length,
      pickP95Ms: p95(stats.pick), readP95Ms: p95(stats.read), replayP95Ms: p95(stats.replay),
      peakHeapMiB: +(stats.heap / 1048576).toFixed(1),
    });
  }
  console.log(JSON.stringify({ node: process.version, platform: process.platform, repetitions, rounds, packSize, results }, null, 2));
}

try {
  process.env.CONFIG_FILE = path.join(dir, 'config.yaml');
  fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({
    server: { db_path: 'bench.sqlite', cards_cdb: 'synthetic.cdb', card_names_json: 'empty.json', allow_insecure_defaults: true },
  }));
  try {
    run();
  } finally {
    require('../dist/db').closeDb();
  }
} finally {
  for (const file of ['config.yaml', 'bench.sqlite', 'bench.sqlite-wal', 'bench.sqlite-shm', 'bench.sqlite-journal']) {
    const target = path.join(dir, file);
    if (fs.existsSync(target)) fs.unlinkSync(target);
  }
  fs.rmdirSync(dir);
}
