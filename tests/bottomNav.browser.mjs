import assert from 'node:assert/strict';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const harness = `import React,{useState,useEffect} from 'react';import{createRoot}from'react-dom/client';import{BottomNav}from'/src/components/BottomNav.tsx';import'/src/index.css';function App(){const[tab,setTab]=useState('home');window.navigate=next=>{history.pushState({tab:next},'');setTab(next)};useEffect(()=>{history.replaceState({tab:'home'},'');const back=()=>setTab(history.state.tab);addEventListener('popstate',back);return()=>removeEventListener('popstate',back)},[]);return <><input aria-label="Keyboard check"/><output>{tab}</output><BottomNav currentTab={tab} onTabChange={next=>{window.changes=(window.changes||0)+1;window.navigate(next)}}/></>};createRoot(document.getElementById('root')).render(<App/>);`;
const server = await createServer({server:{host:'127.0.0.1',port:5183,hmr:false},logLevel:'error',plugins:[{name:'nav-fixture',resolveId(id){if(id==='/__nav.jsx')return id},load(id){if(id==='/__nav.jsx')return harness},configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url!='/__nav')return next();res.setHeader('Content-Type','text/html');void s.transformIndexHtml(req.url,'<div id="root"></div><script type="module" src="/__nav.jsx"></script>').then(html=>res.end(html));})}}]});
await server.listen();const browser=await chromium.launch(process.env.PLAYWRIGHT_CHANNEL ? {channel:process.env.PLAYWRIGHT_CHANNEL} : {});
async function checkLabel(nav) {
 assert.equal(await nav.innerText(),'','navbar has no visible text');
 assert.equal(await nav.locator('.bottom-nav-label,[data-label-visible],[title]').count(),0);
}
try {
 for(const width of [320,360,390,430,768]) {
  const page=await browser.newPage({viewport:{width,height:844}});
  await page.goto('http://127.0.0.1:5183/__nav',{waitUntil:'networkidle',timeout:120000});
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  assert.equal(await nav.locator('button').count(),5);
  await checkLabel(nav);
  const initialBounds=await nav.boundingBox();
  assert.equal(initialBounds.height,66);
  assert.equal(await page.getByRole('navigation').count(),1);
  // Direct navigation and history keep the navbar icon-only.
  await page.evaluate(()=>window.navigate('library'));await checkLabel(nav);
  await page.goBack();await checkLabel(nav);
  await page.goForward();await checkLabel(nav);
  const tabs=[['Home','home'],['Scriptures','library'],['Explore divine guidance','explore'],['Pravachanas','pravachanalu'],['Profile','profile']];
  for(const [label,route] of tabs){
   const button=nav.getByRole('button',{name:label,exact:true});await button.click();
   assert.equal(await page.locator('output').textContent(),route);
   await button.hover();
   await button.focus();
   await checkLabel(nav);
   assert.equal(await button.locator('.bottom-nav-icon').count(),1);
   if(route!=='explore')assert.equal(await button.locator('.bottom-nav-icon').evaluate(n=>getComputedStyle(n).width),'24px');
   assert.deepEqual(await nav.boundingBox(),initialBounds,'label changes do not shift navbar');
   assert.equal(await nav.locator('[aria-current="page"]').count(),1);
   const boxes=await nav.locator('button').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}}));
   assert.ok(boxes.every(b=>b.left>=0 && b.right<=width && b.width>=44));
   for(let i=1;i<boxes.length;i++)assert.ok(boxes[i].left>=boxes[i-1].right);
   const circle=await nav.locator('.bottom-nav-lotus').boundingBox();
   const surface=await nav.boundingBox();
   assert.ok(circle.y < surface.y-20);
   assert.ok(Math.abs(circle.x+circle.width/2-width/2)<1);
   const changes=await page.evaluate(()=>window.changes||0);await button.click();assert.equal(await page.evaluate(()=>window.changes||0),changes);
  }
  await page.evaluate(()=>{window.navigate('home')});
  await page.waitForTimeout(70);
  await page.evaluate(()=>window.navigate('explore'));
  await checkLabel(nav);
  await page.evaluate(()=>window.navigate('achievements'));
  await checkLabel(nav);
  assert.equal(await nav.getByRole('button',{name:'Profile',exact:true}).getAttribute('aria-current'),'page');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>window.navigate('home'));
  await checkLabel(nav);
  assert.equal(await nav.locator('.bottom-nav-lotus').evaluate(n=>getComputedStyle(n).transitionDuration),'0s');
  await page.evaluate(()=>document.documentElement.style.setProperty('--safe-area-inset-bottom','24px'));
  assert.equal(await nav.evaluate(n=>getComputedStyle(n).paddingBottom),'24px');
  assert.equal(Math.round((await nav.boundingBox()).height),90);
  await page.setViewportSize({width,height:500});
  const resized=await nav.boundingBox();assert.ok(Math.abs(resized.y+resized.height-500)<1);
  await page.evaluate(()=>window.navigate('auth'));
  assert.equal(await page.getByRole('navigation').count(),0);
  await page.evaluate(()=>window.navigate('explore'));
  await page.setViewportSize({width,height:844});
  if(width===390)await page.screenshot({path:'task-floating-nav.png'});
  console.log(`PASS ${width}px: routes, raised centred lotus, bounds, repeat taps, safe area, reduced motion`);await page.close();
 }
}finally{await browser.close();server.httpServer?.closeAllConnections();await server.close();}
