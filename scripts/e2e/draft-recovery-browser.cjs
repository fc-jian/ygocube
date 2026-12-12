// Use only with an isolated local API. Creates one synthetic eight-player tournament.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const { setTimeout: sleep } = require('node:timers/promises');
const base = new URL(process.argv[2] || 'http://127.0.0.1:3330');
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname));
const secret = process.env.CUBE_QA_SUPER_TOKEN, cardPool = process.env.CUBE_QA_POOL;
assert.ok(secret && cardPool, 'Set CUBE_QA_SUPER_TOKEN and CUBE_QA_POOL for the isolated test instance');
const admin = { 'X-Admin-Token': secret };

async function request(path, headers, body, rejectDuplicate = false) {
  const response = await fetch(base.origin + '/api' + path, {
    method: body ? 'POST' : 'GET', body: JSON.stringify(body), redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...headers }, signal: AbortSignal.timeout(8000),
  });
  const result = await response.json();
  if (rejectDuplicate) {
    assert.ok(!response.ok && ['NOT_YOUR_TURN', 'CARD_NOT_AVAILABLE'].includes(result.code));
  } else {
    assert.ok(response.ok, path + ' HTTP ' + response.status + ' ' + (result.code || ''));
  }
  return result;
}

async function observe(path, headers, signal) {
  const res = await fetch(base.origin + '/api' + path + '/stream', { headers, signal, redirect: 'error' });
  assert.match(res.headers.get('content-type') || '', /^text\/event-stream/);
  const events = [];
  let pending = '';
  const finished = (async () => {
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      const packets = (pending + chunk).split(/\r?\n\r?\n/);
      pending = packets.pop();
      for (const packet of packets) {
        const event = /^event: (.+)$/m.exec(packet)?.[1];
        if (event) events.push({ event, data: JSON.parse(/^data: (.+)$/m.exec(packet)[1]) });
      }
    }
  })().catch(error => { if (!signal.aborted) throw error; });
  return { events, finished };
}

async function run() {
  const { tid } = await request('/tournaments', { 'X-Create-Token': secret }, {
    name: '八人断线恢复测试', cardPool, maxPlayers: 8, packSize: 4, packCount: 8, extraRatioPercent: 0,
    pickSeconds: 60, reserveSeconds: 60, mainMin: 1, reseatEachRound: false,
  });
  const path = '/t/' + tid, seats = [];
  for (let i = 0; i < 8; i++) {
    const pid = 'seat' + i;
    const { token } = await request(path + '/join', {}, { player_id: pid });
    seats.push({ 'X-Tournament-Id': String(tid), 'X-Player-Id': pid, 'X-Token': token });
  }
  const cancel = new AbortController();
  const streams = [];
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  const read = headers => request(path + '/state', headers);
  const pick = pack => ({ card_code: pack.cards[0], pack_index: pack.index, cards_left: pack.cardsLeft });
  const watchdog = setTimeout(() => cancel.abort(), 45000);
  try {
    for (const seat of seats.slice(0, 2)) streams.push(await observe(path, seat, cancel.signal));
    await request('/admin' + path + '/start_draft', admin, {});
    for (const seat of seats) await request(path + '/player/draft-confirm', seat, {});
    const first = await Promise.all(seats.map(read));
    assert.equal(new Set(first.flatMap(s => s.pack.cards)).size, 32);
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.addInitScript(([id, token]) => localStorage.setItem('yc_token_' + id + '_seat0', token), [tid, seats[0]['X-Token']]);
    let reads = 0;
    page.on('request', r => { if (r.url().endsWith(path + '/state')) reads++; });
    await page.goto(base.origin + path + '/draft/seat0', { waitUntil: 'domcontentloaded' });
    await page.getByText(/轮到你选牌.*剩余 4 张/).waitFor();
    await page.context().setOffline(true);
    await page.getByText(/网络已断开/).waitFor();
    await Promise.all(seats.map((seat, i) => request(path + '/pick', seat, pick(first[i].pack))));
    await request(path + '/pick', seats[0], pick(first[0].pack), true);
    const current = await read(seats[0]);
    assert.deepEqual(current.pickedCards, [first[0].pack.cards[0]]);
    assert.notEqual(current.pack.index, first[0].pack.index);
    const names = await request(path + '/cards?codes=' + current.pack.cards.join(','), seats[0]);
    assert.equal(names.length, 3);
    const before = reads, start = Date.now();
    await page.context().setOffline(false);
    await page.getByText(/轮到你选牌.*剩余 3 张/).waitFor();
    for (const card of names) await page.locator('aside').getByRole('button', { name: card.name, exact: true }).first().waitFor();
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 5000);
    console.log('PASS real reconnect ' + elapsed + ' ms, state reads ' + (reads - before) + ', duplicate rejected');
    await request('/admin' + path + '/pause', admin, {});
    await page.getByText(/已暂停/).first().waitFor();
    await request('/admin' + path + '/resume', admin, {});
    await page.getByText(/已暂停/).first().waitFor({ state: 'hidden' });
    await page.close();
    for (let turn = 0; turn < 3; turn++) {
      const hands = await Promise.all(seats.map(read));
      await Promise.all(seats.map((seat, i) => request(path + '/pick', seat, pick(hands[i].pack))));
    }
    const done = await Promise.all(seats.map(read));
    assert.ok(done.every(s => s.status === 'deckbuilding' && s.pickedCards.length === 4));
    assert.equal(new Set(done.flatMap(s => s.pickedCards)).size, 32);
    for (const { events } of streams) {
      for (let i = 0; i < 100 && events.filter(e => e.event === 'pick').length < 32; i++) await sleep(20);
      const picks = events.filter(e => e.event === 'pick');
      assert.equal(picks.length, 32);
      for (const { data } of picks) {
        assert.deepEqual(Object.keys(data).sort(), ['auto', 'playerId', 'queues']);
        assert.ok(Object.values(data.queues).every(Number.isInteger));
      }
      assert.doesNotMatch(JSON.stringify(events), /"(?:cards?|code|deck|main|extra|side|roomName|room|token|order|extraCard)"\s*:/i);
    }
    console.log('PASS 32 private picks, two clean streams and matching deckbuilding states');
  } finally {
    clearTimeout(watchdog);
    cancel.abort();
    await browser.close();
    await Promise.all(streams.map(stream => stream.finished));
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
