import assert from 'node:assert/strict';
import { createServer } from 'vite';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const harness=`import React from 'react';import{createRoot}from'react-dom/client';import{SplashModal}from'/src/components/SplashModal.tsx';import'/src/index.css';createRoot(document.getElementById('root')).render(<React.StrictMode><SplashModal onEnter={mode=>window.entered=mode}/></React.StrictMode>);`;
const server=await createServer({server:{host:'127.0.0.1',port:5186,hmr:false},logLevel:'error',plugins:[{name:'splash-fixture',resolveId(id){if(id==='/__splash.jsx')return id},load(id){if(id==='/__splash.jsx')return harness},configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url!='/__splash')return next();res.setHeader('Content-Type','text/html');void s.transformIndexHtml(req.url,'<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><div id="root"></div><script type="module" src="/__splash.jsx"></script>').then(html=>res.end(html));})}}]});
await server.listen();
const browser=await chromium.launch({channel:'msedge'});
try {
 for(const [width,height] of [[320,568],[390,844],[430,932],[844,390]]) {
  const page=await browser.newPage({viewport:{width,height}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   window.framesSeen=[];window.samples=[];
   const sample=()=>{const root=document.querySelector('.harived-splash');if(root?.dataset.stage==='playing'){
    const frame=Number(root.dataset.frame);
    if(frame && !window.framesSeen.includes(frame))window.framesSeen.push(frame);
    window.samples.push({t:Number(root.dataset.elapsed),frame,h:Number(root.querySelector('[data-letter="0"]').style.opacity)});
   }requestAnimationFrame(sample)};requestAnimationFrame(sample);
  });
  await page.goto('http://127.0.0.1:5186/__splash',{waitUntil:'domcontentloaded',timeout:120000});
  await page.waitForFunction(()=>['playing','complete'].includes(document.querySelector('.harived-splash')?.dataset.stage),{},{timeout:70000});
  assert.equal(await page.getByRole('status').count(),0,await page.locator('.splash-error').allTextContents());
  if(width===390){await page.waitForFunction(()=>Number(document.querySelector('.harived-splash')?.dataset.elapsed)>2500);await page.screenshot({path:'task-splash-bloom.png'});}
  await page.waitForFunction(()=>document.querySelector('.harived-splash')?.dataset.stage==='complete',{},{timeout:12000});
  const result=await page.evaluate(()=>({frames:window.framesSeen,samples:window.samples,elapsed:document.querySelector('.harived-splash').dataset.elapsed,text:document.querySelector('h1').textContent,logo:getComputedStyle(document.querySelector('.splash-static')).opacity,gif:document.querySelector('.splash-bloom').getAttribute('src'),buttons:getComputedStyle(document.querySelector('.splash-actions')).opacity}));
  assert.deepEqual(result.frames,Array.from({length:17},(_,i)=>i+1));
  assert.equal(result.elapsed,'5000');assert.equal(result.text,'HARIVED');assert.equal(result.logo,'1');assert.equal(result.gif,null);assert.equal(result.buttons,'1');
  assert.ok(result.samples.filter(s=>s.frame<10).every(s=>s.h===0));
  assert.ok(result.samples.some(s=>s.frame===10 && s.h>0));
  for(const name of ['Login','Register']){const button=page.getByRole('button',{name,exact:true});const box=await button.boundingBox();assert.ok(box.y>=0&&box.y+box.height<=height);await button.click();assert.equal(await page.evaluate(()=>window.entered),name.toLowerCase());}
  const brand=await page.locator('.splash-brand').boundingBox();assert.ok(brand.x>=0&&brand.x+brand.width<=width);
  assert.deepEqual(errors,[]);
  if(width===390)await page.screenshot({path:'task-splash-final.png'});
  await page.waitForTimeout(150);assert.equal(await page.locator('.harived-splash').getAttribute('data-stage'),'complete');
  console.log(`PASS ${width}x${height}: ordered frames, frame-10 HV, 5000ms completion, wordmark, one-shot bloom, buttons`);
  await page.close();
 }
 const reduced=await browser.newPage({viewport:{width:360,height:800},reducedMotion:'reduce'});
 await reduced.goto('http://127.0.0.1:5186/__splash');
 await reduced.waitForFunction(()=>document.querySelector('.harived-splash')?.dataset.stage==='complete');
 assert.equal(await reduced.locator('.splash-bloom').getAttribute('src'),null);
 await reduced.getByRole('button',{name:'Login',exact:true}).click();assert.equal(await reduced.evaluate(()=>window.entered),'login');await reduced.close();
 const failed=await browser.newPage();await failed.route('**/frame_008.jpg',route=>route.fulfill({status:404}));
 await failed.goto('http://127.0.0.1:5186/__splash');await failed.getByRole('status').waitFor();assert.match(await failed.getByRole('status').innerText(),/frame_008/);
 await failed.getByRole('button',{name:'Register',exact:true}).click();assert.equal(await failed.evaluate(()=>window.entered),'register');await failed.close();
 console.log('PASS reduced motion and missing-asset fallback');
}finally{await browser.close();server.httpServer?.closeAllConnections();await server.close();}
