import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const harness = `
import React from 'react';import{createRoot}from'react-dom/client';













import{BottomNav}from'/src/components/BottomNav.tsx';
import'/src/index.css';
const noop=()=>{};const user={name:'',email:'',id:'',bookmarks:[],notes:{},dayStreak:0,isLoggedIn:false};
const name=new URLSearchParams(location.search).get('screen')||'home';
const paths={"home": "/src/components/HomeView.tsx", "library": "/src/components/ScriptureReader.tsx", "chanting": "/src/components/chant/ChantHomeSection.tsx", "music": "/src/components/audio/DevotionalAudioView.tsx", "festivals": "/src/components/FestivalsListView.tsx", "meditation": "/src/components/MeditationView.tsx", "profile": "/src/components/ProfileView.tsx", "explore": "/src/components/ExploreView.tsx", "pravachanalu": "/src/components/PravachanaluView.tsx", "notifications": "/src/components/NotificationsView.tsx", "contact": "/src/components/ContactView.tsx", "auth": "/src/components/AuthView.tsx", "splash": "/src/components/SplashModal.tsx"};
const {HomeView=()=>null,ScriptureReader=()=>null,ChantHomeSection=()=>null,DevotionalAudioView=()=>null,FestivalsListView=()=>null,MeditationView=()=>null,ProfileView=()=>null,ExploreView=()=>null,PravachanaluView=()=>null,NotificationsView=()=>null,ContactView=()=>null,AuthView=()=>null,SplashModal=()=>null}=await import(paths[name]);
const screens={
home:<HomeView user={user} streakDays={0} onTabChange={noop} onOpenGratitudeModal={noop} onOpenChantingExperience={noop} playInitialHeroAnimation={false} initialRevealPhase="settled" onHeroAnimationStarted={noop} onRevealComplete={noop}/>,
library:<ScriptureReader bookmarks={[]} onToggleBookmark={noop} onTabChange={noop}/>,
chanting:<ChantHomeSection userId="" onClose={noop} bookmarks={[]} notes={{}} onToggleBookmark={noop} onSaveNote={noop}/>,
music:<DevotionalAudioView active onBack={noop}/>,
festivals:<FestivalsListView onTabChange={noop} onSelectFestival={noop}/>,
meditation:<MeditationView onTabChange={noop}/>,
profile:<ProfileView user={user} verses={[]} onTabChange={noop} onSignOut={noop} onDeleteAccount={async()=>{}} onRemoveBookmark={noop}/>,
explore:<ExploreView temples={[]} events={[]} emotions={[]} onTabChange={noop} onOpenTempleMap={noop}/>,
pravachanalu:<PravachanaluView onBack={noop} onTabChange={noop}/>,
notifications:<NotificationsView onTabChange={noop}/>,
contact:<ContactView onBack={noop}/>,auth:<AuthView onSignInSuccess={noop}/>,splash:<SplashModal onEnter={noop}/>};
createRoot(document.getElementById('root')).render(<>{screens[name]}{!['splash','auth','festivals','chanting','contact'].includes(name)&&<BottomNav currentTab={name} onTabChange={noop}/>}</>);`;
const server = await createServer({server:{host:'127.0.0.1',port:5194,hmr:false},logLevel:'error',plugins:[{
  name:'tablet-layout-harness',enforce:'pre',resolveId(id){if(id==='/__tablet.jsx')return id},load(id){if(id==='/__tablet.jsx')return harness},
  configureServer(s){s.middlewares.use((req,res,next)=>{if(!req.url.startsWith('/__tablet?'))return next();res.setHeader('Content-Type','text/html');void s.transformIndexHtml(req.url,'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/__tablet.jsx"></script>').then(html=>res.end(html));})}
}]});
await mkdir('artifacts/tablet',{recursive:true});await server.listen();
const browser=await chromium.launch();const results=[];
const sizes=[[390,844],[844,390],[600,960],[960,600],[800,1280],[1280,800],[1200,1920],[1920,1200],[1600,2560],[2560,1600]];
try {
 for(const [width,height] of (process.argv.includes('--quick')?[[1200,1920]]:sizes)){
  for(const screen of (process.argv.includes('--quick')?['home']:['home','library','chanting','music','festivals','meditation','profile','explore','pravachanalu','notifications','contact','auth','splash'])){
   const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>console.log('FAILED',r.url().split('?')[0],r.failure()?.errorText));
   console.log('CHECK',screen,width,height);
   page.on('console',m=>{if(m.type()==='error')console.log('BROWSER',m.text().slice(0,180))});
   await page.goto('http://127.0.0.1:5194/__tablet?screen='+screen,{waitUntil:'commit',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#root')?.textContent.length>0,{},{timeout:60000}).catch(async e=>{console.log('ERRORS',errors);await page.screenshot({path:'artifacts/tablet/failure.png'});throw e});
   await page.waitForTimeout(1500);
   const result=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,content:document.querySelector('#root').textContent.length,brokenImages:[...document.images].filter(i=>i.complete&&!i.naturalWidth).map(i=>i.getAttribute('src'))}));
   results.push({screen,width,height,...result,errors});
   if(width>=1200&&['home','library','chanting','music','festivals','meditation','profile'].includes(screen))await page.screenshot({path:'artifacts/tablet/'+screen+'-'+width+'x'+height+'.png',animations:'disabled'});
   assert.equal(result.overflow,false,screen+' '+width+' overflow');assert.ok(result.content>0,screen+' rendered');
   // Compare computed geometry with tablet stylesheet disabled on both phone orientations.
   if(width===390||height===390){
    const compare=await page.evaluate(()=>{const nodes=[...document.querySelectorAll('#root *')];const geometry=()=>nodes.map(e=>{const s=getComputedStyle(e);return [s.width,s.height,s.padding,s.margin,s.fontSize,s.display].join('|')});const before=geometry();const styles=[...document.querySelectorAll('style')].filter(s=>s.dataset.viteDevId?.endsWith('/src/index.css'));for(const s of styles){s.textContent=s.textContent.replace(/@media[^{}]*min-width:\s*600px[^{}]*min-height:\s*600px/g,'@media (min-width: 99999px)');}const after=geometry();return before.every((v,i)=>v===after[i]);});
    assert.ok(compare,screen+' mobile geometry unchanged');
   }
   await page.close();
  }
  console.log('PASS layout matrix '+width+'x'+height);
 }
}finally{await writeFile('artifacts/tablet/results.json',JSON.stringify(results,null,2));await browser.close();server.httpServer?.closeAllConnections();await server.close();}
