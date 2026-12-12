const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 try{
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.addInitScript(() => {
    if (location.pathname !== '/') return;
    new PerformanceObserver(list => {
     for (const entry of list.getEntries()) window.lastPaint = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
   });
   for(const route of ['/','/tools','/tools/small-world','/tools/opening-hand','/create-tournament','/games/guess','/games/dg','/admin','/duel','/duel/decks']){
    await page.goto((process.argv[2]||'http://127.0.0.1:3132')+route);
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN');
    const style=await page.evaluate(()=>{
     const element=document.createElement('div');element.className='grid p-4 gap-4 bg-felt';document.body.append(element);
     const computed=getComputedStyle(element);const result={display:computed.display,padding:parseFloat(computed.padding),gap:parseFloat(computed.gap),color:computed.backgroundColor,rem:parseFloat(getComputedStyle(document.documentElement).fontSize)};
     element.remove();return result;
    });
    assert.equal(style.display,'grid',route+' utility display missing');assert.equal(style.padding,style.rem);assert.equal(style.gap,style.rem);assert.equal(style.color,'rgb(17, 41, 66)');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),route+' horizontal overflow');
    if (route === '/') {
     await page.waitForFunction(() => window.lastPaint > 0 &&
      performance.getEntriesByType('resource').filter(e => e.name.endsWith('.webp')).length >= 2);
     const metrics = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const images = performance.getEntriesByType('resource').filter(e => e.name.endsWith('.webp'));
      return { count: images.length, bytes: images.reduce((n,e) => n + e.encodedBodySize, 0), lcp: Math.round(window.lastPaint) };
     });
     assert.equal(metrics.count, 2);
     assert.ok(metrics.bytes > 0 && metrics.bytes <= 600 * 1024, 'homepage WebP budget exceeded or unavailable');
     console.log('Home ' + width + ' WebP ' + metrics.bytes + ' bytes, local LCP ' + metrics.lcp + ' ms');
    }
    if(route==='/' || route==='/duel/decks')await page.screenshot({path:require('node:path').join(require('node:os').tmpdir(), `layout-${route==='/'?'cube':'decks'}-${width}.png`),fullPage:true});
    console.log('PASS computed layout '+route+' '+width);
   }
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
