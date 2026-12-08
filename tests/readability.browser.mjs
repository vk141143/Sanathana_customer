import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const harness = `
import React from 'react';import{createRoot}from'react-dom/client';

import{SacredScroll}from'/src/components/SacredScroll.tsx';import{BottomNav}from'/src/components/BottomNav.tsx';
import'/src/index.css';
const noop=()=>{};const user={name:'',email:'',id:'',bookmarks:[],notes:{},dayStreak:0,isLoggedIn:false};
const name=new URLSearchParams(location.search).get('screen')||'home';
const paths={"home": "/src/components/HomeView.tsx", "library": "/src/components/ScriptureReader.tsx", "chanting": "/src/components/chant/ChantHomeSection.tsx", "music": "/src/components/audio/DevotionalAudioView.tsx", "festivals": "/src/components/FestivalsListView.tsx", "meditation": "/src/components/MeditationView.tsx", "profile": "/src/components/ProfileView.tsx", "explore": "/src/components/ExploreView.tsx", "pravachanalu": "/src/components/PravachanaluView.tsx", "notifications": "/src/components/NotificationsView.tsx", "contact": "/src/components/ContactView.tsx", "auth": "/src/components/AuthView.tsx", "splash": "/src/components/SplashModal.tsx"};
const {HomeView=()=>null,ScriptureReader=()=>null,ChantHomeSection=()=>null,DevotionalAudioView=()=>null,FestivalsListView=()=>null,MeditationView=()=>null,ProfileView=()=>null,ExploreView=()=>null,PravachanaluView=()=>null,NotificationsView=()=>null,ContactView=()=>null,AuthView=()=>null,SplashModal=()=>null}=await import(paths[name]||'/src/components/SacredScroll.tsx');
const samples={sa:'???????????? ???????????? ?????? ??????????',te:'???????? ?????????? ???? ?????? ??????.',hi:'???? ?? ?? ????? ???? ?? ???? ??? ????? ?????',en:'May the mind be peaceful and the heart filled with compassion.',kn:'????????? ???????????? ????? ????.',ml:'???????? ??????????? ???????????.',ta:'???? ???????? ?????? ??????? ???????????.'};
const screens={
reader:<main style={{padding:"20px 20px 200px",maxWidth:512,margin:"auto"}}>{Object.entries(samples).map(([language,text])=><SacredScroll key={language} verseLabel={language} sanskrit={samples.sa} transliteration="dharmakshetre kurukshetre" language={language} languageLabel={language} content={{translation:text.repeat(8),meaning:text.repeat(8),explanation:text.repeat(8)}} bookmarked={false} onBookmark={noop} canListen={false} listenToSanskrit={false} onListen={noop}/>)}</main>,
home:<HomeView user={user} streakDays={0} onTabChange={noop} onOpenGratitudeModal={noop} onOpenChantingExperience={noop} playInitialHeroAnimation={false} initialRevealPhase="settled" onHeroAnimationStarted={noop} onRevealComplete={noop}/>,
library:<ScriptureReader bookmarks={[]} onToggleBookmark={noop} onTabChange={noop}/>,
chanting:<ChantHomeSection userId="" preferredLanguage="en" readingProgress={null} onPreferredLanguageChange={noop} onNavigateToMusic={noop} onClose={noop} bookmarks={[]} notes={{}} onToggleBookmark={noop} onSaveNote={noop}/>,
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
await mkdir('artifacts/readability/layout',{recursive:true});await server.listen();
const browser=await chromium.launch();const results=[];
try {
 for(const [width,height] of ([[320,740],[430,932],[800,1280]])){
  for(const screen of (process.argv.includes('--reader-only')?['reader']:process.argv.includes('--quick')?['meditation','reader']:['home','library','chanting','music','festivals','meditation','profile','explore','pravachanalu','notifications','contact','auth','splash'])){
   const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>console.log('FAILED',r.url().split('?')[0],r.failure()?.errorText));
   console.log('CHECK',screen,width,height);
   page.on('console',m=>{if(m.type()==='error')console.log('BROWSER',m.text().slice(0,180))});
   await page.goto('http://127.0.0.1:5194/__tablet?screen='+screen,{waitUntil:'commit',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#root')?.textContent.length>0,{},{timeout:60000}).catch(async e=>{console.log('ERRORS',errors);await page.screenshot({path:'artifacts/readability/layout/failure.png'});throw e});
   await page.waitForTimeout(1500);
   if(screen==='reader') {
    const manuscripts=page.getByRole('region',{name:'Scripture manuscript'});
    for(const manuscript of await manuscripts.all()) {
      await manuscript.getByRole('button',{name:'Explore verse',exact:true}).click();
      await manuscript.getByRole('button',{name:'Meaning',exact:true}).click();
    }
    await page.waitForFunction(()=>document.querySelectorAll('.sacred-prose').length===7);
    assert.equal(await page.locator('.sacred-prose').evaluateAll(nodes=>nodes.every(e=>e.scrollWidth<=e.clientWidth)),true,'translations wrap without clipping');
   }
   const result=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,content:document.querySelector('#root').textContent.length,brokenImages:[...document.images].filter(i=>i.complete&&!i.naturalWidth).map(i=>i.getAttribute('src'))}));
   results.push({screen,width,height,...result,errors});
   if(width===320&&['home','library','chanting','music','festivals','meditation','profile','reader'].includes(screen))await page.screenshot({path:'artifacts/readability/layout/'+screen+'-'+width+'x'+height+'.png',animations:'disabled',fullPage:true});
   assert.deepEqual(errors,[],screen+' runtime errors');assert.equal(result.overflow,false,screen+' '+width+' overflow');assert.ok(result.content>0,screen+' rendered');
   await page.close();
  }
  console.log('PASS layout matrix '+width+'x'+height);
 }
}finally{await writeFile('artifacts/readability/layout/'+(process.argv.includes('--reader-only')?'reader-results.json':'results.json'),JSON.stringify(results,null,2));await browser.close();server.httpServer?.closeAllConnections();await server.close();}
