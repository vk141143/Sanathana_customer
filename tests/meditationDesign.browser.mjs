import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const harness = `import React from 'react';import{createRoot}from'react-dom/client';import{MeditationView}from'/src/components/MeditationView.tsx';import'/src/index.css';createRoot(document.getElementById('root')).render(<MeditationView/>);`;
const server = await createServer({server:{host:'127.0.0.1',port:5188,hmr:false},logLevel:'error',plugins:[{name:'meditation-preview',enforce:'pre',resolveId(id){if(id==='/__meditation.jsx')return id},load(id){if(id==='/__meditation.jsx')return harness},configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url!='/__meditation')return next();res.setHeader('Content-Type','text/html');void s.transformIndexHtml(req.url,'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/__meditation.jsx"></script>').then(html=>res.end(html));})}}]});
await mkdir('artifacts/meditation',{recursive:true});
await server.listen();
const browser = await chromium.launch();
try {
 for (const width of [360,375,390,412]) {
  const page = await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
  const requests=[];page.on('response',r=>{if(r.url().includes('/rest/v1/meditation_'))requests.push({table:new URL(r.url()).pathname.split('/').at(-1),status:r.status()})});
  await page.goto('http://127.0.0.1:5188/__meditation',{waitUntil:'networkidle',timeout:120000});
  await page.locator('.meditation-category-card').first().waitFor({timeout:60000});
  await page.screenshot({path:`artifacts/meditation/home-${width}.png`,fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole('button',{name:'View All'}).click();
  await page.locator('.meditation-library-card').first().waitFor({timeout:60000});
  await page.screenshot({path:`artifacts/meditation/library-${width}.png`,fullPage:true});
  const albums=page.locator('.meditation-library-card');
  console.log(JSON.stringify({width,requests,albums:await albums.count()}));
  if(await albums.count()) {
   await albums.first().click();await page.waitForTimeout(2000);
   const tracks=page.locator('.meditation-library-card');
   if(await tracks.count()) {
    await page.screenshot({path:`artifacts/meditation/tracks-${width}.png`,fullPage:true});
    await tracks.first().click();
    await page.screenshot({path:`artifacts/meditation/player-${width}.png`,fullPage:true});
    await page.getByRole('button',{name:'Start meditation',exact:true}).click();await page.waitForTimeout(2200);
    const playback=await page.locator('audio').first().evaluate(a=>({paused:a.paused,time:a.currentTime,ready:a.readyState,error:a.error?.code}));
    console.log(JSON.stringify({width,playback}));assert.equal(playback.paused,false);assert.ok(playback.time > 0);
    await page.getByRole('button',{name:'Pause meditation',exact:true}).click();
    const seek=page.getByRole('slider',{name:'Meditation playback progress'});await seek.fill('2');
    await page.getByRole('button',{name:'Script',exact:true}).click();
    await page.getByRole('button',{name:'Increase text size'}).click();
    await page.screenshot({path:`artifacts/meditation/script-${width}.png`,fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.getByRole('button',{name:'Go back',exact:true}).click();await page.locator('.meditation-session').waitFor();
   }
  }
  await page.close();
 }
} finally {await browser.close();server.httpServer?.closeAllConnections();await server.close();}
