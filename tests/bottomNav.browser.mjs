import assert from 'node:assert/strict';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const harness = `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{BottomNav}from'/src/components/BottomNav.tsx';import'/src/index.css';function App(){const[tab,setTab]=useState('home');window.navigate=setTab;return <><input aria-label="Keyboard check"/><output>{tab}</output><BottomNav currentTab={tab} onTabChange={next=>{window.changes=(window.changes||0)+1;setTab(next)}}/></>};createRoot(document.getElementById('root')).render(<App/>);`;
const server = await createServer({server:{host:'127.0.0.1',port:5183,hmr:false},logLevel:'error',plugins:[{name:'nav-fixture',resolveId(id){if(id==='/__nav.jsx')return id},load(id){if(id==='/__nav.jsx')return harness},configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url!='/__nav')return next();res.setHeader('Content-Type','text/html');void s.transformIndexHtml(req.url,'<div id="root"></div><script type="module" src="/__nav.jsx"></script>').then(html=>res.end(html));})}}]});
await server.listen();const browser=await chromium.launch();
try {
 for(const width of [320,360,390,430,768]) {
  const page=await browser.newPage({viewport:{width,height:844}});
  await page.goto('http://127.0.0.1:5183/__nav',{waitUntil:'domcontentloaded',timeout:120000});
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  assert.equal(await nav.locator('button').count(),6);
  const lotus=await nav.locator('img[src="/lotus.png"]').boundingBox();
  assert.equal(lotus.width,42);assert.equal(lotus.height,42);
  assert.equal(await nav.locator('[data-expanded="true"]').count(),0);
  const tabs=[['Home','home'],['Scriptures','library'],['Explore divine guidance','explore'],['Pravachanas','pravachanalu'],['Music','music'],['Profile','profile']];
  for(const [label,route] of tabs){
   const button=nav.getByRole('button',{name:label,exact:true});await button.click();
   assert.equal(await page.locator('output').textContent(),route);
   assert.equal(await nav.locator('[data-expanded="true"]').count(),1);
   await page.waitForTimeout(340);
   if(label!=='Music'){
   await button.locator('.nav-wizard').evaluate(n=>{for(const a of n.getAnimations({subtree:true})){a.pause();a.currentTime=340;}});
   const opacity=await button.locator('.nav-wizard > span').evaluateAll(nodes=>nodes.map(n=>Number(getComputedStyle(n).opacity)));
   assert.ok(opacity[0]>opacity.at(-1),'characters reveal in order');
   await button.locator('.nav-wizard').evaluate(n=>{for(const a of n.getAnimations({subtree:true}))a.finish();});
   await page.waitForTimeout(300);
   }else{assert.equal(await button.locator('svg,img').count(),0);assert.equal(await button.innerText(),'Music');}
   const boxes=await nav.locator('button').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}}));
   assert.ok(boxes.every(b=>b.left>=0 && b.right<=width && b.width>=44));
   for(let i=1;i<boxes.length;i++)assert.ok(boxes[i].left>=boxes[i-1].right);
   if(label!=='Music')assert.equal(await button.locator('.nav-wizard').evaluate(n=>n.scrollWidth<=n.clientWidth),true,`${width}: ${label} label fits`);
   const changes=await page.evaluate(()=>window.changes||0);await button.click();assert.equal(await page.evaluate(()=>window.changes||0),changes);
  }
  await nav.getByRole('button',{name:'Home',exact:true}).click();await nav.getByRole('button',{name:'Scriptures',exact:true}).click();await nav.getByRole('button',{name:'Profile',exact:true}).click();
  assert.equal(await nav.locator('[data-expanded="true"]').count(),1);
  await page.emulateMedia({reducedMotion:'reduce'});await nav.getByRole('button',{name:'Pravachanas',exact:true}).click();
  assert.equal(await nav.locator('[data-expanded="true"] .nav-wizard > span').first().evaluate(n=>getComputedStyle(n).opacity),'1');
  await page.evaluate(()=>window.navigate('achievements'));
  await nav.getByRole('button',{name:'Profile',exact:true}).click();
  assert.equal(await page.locator('output').textContent(),'profile');
  await page.setViewportSize({width,height:500});
  await page.getByLabel('Keyboard check').focus();
  assert.ok(Math.abs((await nav.boundingBox()).y+(await nav.boundingBox()).height-500)<1);
  await page.setViewportSize({width,height:844});
  await page.evaluate(()=>document.documentElement.style.setProperty('--safe-area-inset-bottom','24px'));
  assert.equal(await nav.evaluate(n=>getComputedStyle(n).paddingBottom),'38px');
  await page.evaluate(()=>window.navigate('auth'));
  assert.equal(await page.getByRole('navigation').count(),0);
  await page.evaluate(()=>window.navigate('pravachanalu'));
  if(width===390)await page.screenshot({path:'task-bottom-nav.png'});
  console.log(`PASS ${width}px: routes, stagger, bounds, rapid/repeated taps, reduced motion`);await page.close();
 }
}finally{await browser.close();server.httpServer?.closeAllConnections();await server.close();}
