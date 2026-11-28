const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    const baseCode = 68468459, ruleCode = 73819701;
    const picks = [baseCode, ruleCode, 3];
    let maxCopies = 1;
    let deck={main:[baseCode],extra:[],side:[ruleCode,3],lockedAt:null};
    let hold=false, held, release;
    const state=()=>({status:'deckbuilding',players:[{playerId:'P1'}],config:{mainMin:0,mainMax:60,extraMax:15,sideMax:15,maxCopies},pickedCards:picks,deck:structuredClone(deck)});
    await page.route('**/api/**',async route=>{
      const url=route.request().url();
      if(url.endsWith('/stream')) return route.fulfill({status:503,body:''});
      if(url.includes('/pics/')) return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="70" height="100"><rect width="70" height="100" fill="blue"/></svg>'});
      if(url.includes('/cards?'))return route.fulfill({json:picks.map(code=>({
        code, name:'Card'+code, type:code===3?65:1, desc:'Test',
        ...(code === ruleCode && { alias: baseCode, aliasKind: 'rule' }),
        deckCopyKeys: { artwork: code, rulesName: code === ruleCode ? baseCode : code },
      }))});
      if(url.endsWith('/state')) {
        const json=state();
        if(hold){hold=false;held=true;await new Promise(r=>release=r);}
        return route.fulfill({json});
      }
      if(url.endsWith('/deck/move')) {
        const {card_code,from,to,index}=route.request().postDataJSON();
        if(from!=='pool')deck[from].splice(deck[from].indexOf(card_code),1);
        if(to!=='pool')deck[to].splice(index??deck[to].length,0,card_code);
        return route.fulfill({json:{ok:true}});
      }
      return route.fulfill({json:{authRequired:false,players:[{playerId:'P1'}]}});
    });
    await page.goto((process.argv[2]||'http://127.0.0.1:3330')+'/t/1/deck/P1');
    const card=(zone,code)=>page.locator(`[data-flip-id="${zone}:${code}:0"]`);
    await card('side',ruleCode).getByRole('button').click();
    await page.getByRole('button',{name:'移出构筑',exact:true}).click();
    await card('pool',ruleCode).waitFor();
    await page.reload();
    await card('pool',ruleCode).waitFor();
    await card('main',baseCode).waitFor();
    await card('side',3).getByRole('button').click();
    await page.getByRole('button',{name:'移动到额外卡组',exact:true}).click();
    await card('extra',3).waitFor();
    hold=true;
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    for(let tries=0;!held && tries<500;tries++)await new Promise(r=>setTimeout(r,10));
    assert(held,'background refresh should be pending');
    await card('main',baseCode).locator('img').dragTo(page.locator('section').filter({has:page.getByText('副卡组',{exact:true})}));
    await card('side',baseCode).waitFor();
    release();
    await page.waitForTimeout(300);
    assert.equal(await card('main',baseCode).count(),0,'late stale response must not undo the move');
    await card('side',baseCode).locator('img').dragTo(page.locator('aside'));
    await card('pool',baseCode).waitFor();
    await card('pool',ruleCode).waitFor();
    await card('pool',baseCode).locator('img').dragTo(page.locator('section').filter({has:page.getByText('主卡组',{exact:true})}));
    await card('main',baseCode).waitFor();
    await card('pool',ruleCode).getByRole('button').click();
    await page.getByRole('button',{name:'移回主卡组',exact:true}).click();
    await card('main',ruleCode).waitFor();
    assert.deepEqual(deck.main, [baseCode, ruleCode]);
    const section=page.locator('section').filter({has:page.getByText('主卡组',{exact:true})});
    await section.dispatchEvent('dragover',{clientX:0,clientY:0});
    await page.evaluate(()=>window.dispatchEvent(new Event('dragend')));
    assert.equal(await section.locator('span.absolute.bg-gold').count(),0);
    await card('main',baseCode).getByRole('button').click();
    await page.getByRole('dialog').waitFor();
    // Both exact codes can fill the last rules-name slot, in either pick order.
    maxCopies = 3;
    await page.reload();
    await card('pool',baseCode).waitFor();
    await card('pool',ruleCode).waitFor();
    await page.getByText('未使用卡池（4）', { exact: true }).waitFor();
    await card('pool',ruleCode).getByRole('button').click();
    await page.getByRole('button',{name:'移回主卡组',exact:true}).click();
    await page.locator('[data-flip-id="main:' + ruleCode + ':1"]').waitFor();
    await card('pool',baseCode).waitFor({ state: 'detached' });
    await card('pool',ruleCode).waitFor({ state: 'detached' });
    assert.deepEqual(errors,[]);
    console.log('PASS: exact-code removal, reload and re-add, independent choices for the last rules-name slot, drag ordering and stale refresh');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
