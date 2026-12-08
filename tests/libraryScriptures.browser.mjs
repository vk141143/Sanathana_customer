import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
// Reuse the existing Chanting fixtures so both entry points receive identical content.
const referenceTest = await readFile('tests/chantRedesign.browser.mjs', 'utf8');
const scriptureFixture = referenceTest.match(/const scriptureFixture = `([\s\S]*?)`;/)[1];
const chantFixture = referenceTest.match(/const chantFixture\s*=\s*`([\s\S]*?)`;/)[1];
const harness = `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ChantHomeSection}from'/src/components/chant/ChantHomeSection.tsx';import{BottomNav}from'/src/components/BottomNav.tsx';import'/src/index.css';
function App(){const library=!location.search.includes('chant');const[tab,setTab]=useState(library?'library':'home');const[open,setOpen]=useState(true);const[detail,setDetail]=useState(false);const[language,setLanguage]=useState('te');const[bookmarks,setBookmarks]=useState(['1.1']);const[progress,setProgress]=useState(null);window.result={bookmarks,language,progress};return <>{!detail&&<BottomNav currentTab={tab} onTabChange={value=>{setTab(value);setOpen(false)}}/>}{open&&<ChantHomeSection onDetailScreenChange={setDetail} entryPoint={library?'library':'chanting'} userId="library-browser" onClose={()=>{setOpen(false);setTab('home')}} onNavigateToMusic={()=>setTab('music')} readingProgress={progress} preferredLanguage={language} onPreferredLanguageChange={setLanguage} bookmarks={bookmarks} onToggleBookmark={id=>setBookmarks(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id])} onReadingProgressChange={setProgress}/>}</>};history.replaceState(location.search.includes('chant')?{chantingExperience:true,chantingScreen:'home'}:{tab:'library'},'');createRoot(document.getElementById('root')).render(<App/>);`;
const server=await createServer({server:{host:'127.0.0.1',port:5193,hmr:false},logLevel:'error',plugins:[{name:'library-scripture-tests',enforce:'pre',resolveId(id){if(id==='/__library.jsx')return id},load(id){if(id==='/__library.jsx')return harness;const path=id.replaceAll('\\','/');if(path.endsWith('/src/lib/scriptureLibrary.ts'))return scriptureFixture;if(path.endsWith('/src/lib/chant.ts'))return chantFixture;if(path.endsWith('/src/lib/customerAccessToken.ts'))return 'export const getCustomerAccessToken=async()=>"fixture-token";';if(path.endsWith('/src/lib/phase2Features.ts'))return 'export const phase2Features={sarvamTts:true,xp:false,streaks:false,achievements:false};';if(path.endsWith('/src/lib/firebase.ts'))return 'export const auth={currentUser:{getIdToken:async()=>"test"}};';},configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url.split('?')[0]!='/__library')return next();res.setHeader('Content-Type','text/html');void s.transformIndexHtml(req.url,'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/__library.jsx"></script>').then(html=>res.end(html));})}}]});
const pcm=Buffer.alloc(44+8000*20*2);pcm.write('RIFF');pcm.writeUInt32LE(pcm.length-8,4);pcm.write('WAVEfmt ',8);pcm.writeUInt32LE(16,16);pcm.writeUInt16LE(1,20);pcm.writeUInt16LE(1,22);pcm.writeUInt32LE(8000,24);pcm.writeUInt32LE(16000,28);pcm.writeUInt16LE(2,32);pcm.writeUInt16LE(16,34);pcm.write('data',36);pcm.writeUInt32LE(pcm.length-44,40);
await mkdir('artifacts/library-scriptures',{recursive:true});await server.listen();const browser=await chromium.launch();
try {
  for (const width of (process.env.SLOKA_TEST_WIDTHS ? process.env.SLOKA_TEST_WIDTHS.split(',').map(Number) : [320,360,390,430,768,1024])) for (const entry of ['library','chant']) {
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:true,reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route(/https:\/\/(media\.test|pub-.*\.r2\.dev)\//,route=>route.fulfill({body:pcm,contentType:'audio/wav',headers:{'Access-Control-Allow-Origin':'*'}}));
    await page.goto(`http://127.0.0.1:5193/__library${entry==='chant'?'?chant':''}`,{waitUntil:'domcontentloaded',timeout:120000});
    if(entry==='chant')await page.getByRole('button',{name:'Slokas',exact:false}).first().click();
    await page.locator('.chant-exp-scripture-card').click();await page.locator('.chant-exp-chapter-row').click();await page.locator('.chant-exp-sloka-copy').first().click();
    await page.getByRole('button',{name:'Open Sloka sections',exact:true}).click();
    const menu=page.getByRole('tablist',{name:'Sloka sections',exact:true});
    const content=page.locator('#sloka-reader-content');
    await content.getByText('Test Sanskrit verse 1',{exact:true}).waitFor();
    assert.equal(await menu.count(),1);assert.equal(await menu.getByRole('tab').count(),4);
    assert.equal(await menu.locator('button').count(),4);
    assert.equal(await page.locator('.sloka-content-panel,.sloka-menu-orb').count(),0);
    assert.equal(await content.count(),1);
    assert.equal(await page.getByRole('navigation',{name:'Main navigation'}).count(),0);
    const box=await menu.boundingBox();console.log('Menu bounds',width,entry,box);await page.screenshot({path:'artifacts/library-scriptures/floating-debug.png'});assert.ok(box.height>=52&&box.height<=70&&box.width<=360&&box.x>=0&&box.x+box.width<=width);
    assert.equal(await menu.evaluate(el=>getComputedStyle(el).position),'absolute');
    const toggle=page.locator('.sloka-menu-toggle');
    assert.equal(await menu.getAttribute('data-horizontal'),'right');
    assert.equal(await menu.getAttribute('data-vertical'),'above');

    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    const start=await toggle.boundingBox();
    await page.mouse.move(start.x+22,start.y+22);await page.mouse.down();
    await page.mouse.move(width-30,35,{steps:12});await page.mouse.up();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false','drag must not open menu');
    await toggle.click();
    assert.equal(await menu.getAttribute('data-horizontal'),'left');
    assert.equal(await menu.getAttribute('data-vertical'),'below');
    let positioned=await menu.boundingBox();
    assert.ok(positioned.x>=0&&positioned.y>=0&&positioned.x+positioned.width<=width);
    await toggle.focus();await page.keyboard.press('ArrowLeft');
    assert.ok((await toggle.boundingBox()).x<width-44);
    await page.keyboard.press('Escape');
    const touch=await page.context().newCDPSession(page);
    const touchStart=await toggle.boundingBox();
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchStart.x+22,y:touchStart.y+22}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:30,y:100}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert.equal(await toggle.getAttribute('aria-expanded'),'false','touch drag must not open');
    await page.waitForFunction(()=>{const r=document.querySelector('.sloka-menu-toggle').getBoundingClientRect();return Math.abs(r.y-78)<2});
    await toggle.tap();
    await page.waitForFunction(()=>document.querySelector('.sloka-menu-toggle').getAttribute('aria-expanded')==='true',{},{timeout:3000});
    assert.equal(await toggle.getAttribute('aria-expanded'),'true','touch tap opens');
    await touch.detach();
    assert.equal(await menu.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    for(const tab of await menu.getByRole('tab').all()){
      assert.equal(await tab.isVisible(),true);
      assert.ok((await tab.boundingBox()).height>=44,'section tabs must have usable touch targets');
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await page.getByLabel('Reading language').locator('option').count(),7);
    await page.getByRole('button',{name:'Remove from favourites',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.result.bookmarks),[]);
    await page.getByRole('button',{name:'Add to favourites',exact:true}).click();
    for(const language of ['en','te','hi','kn','ml','ta','sa']) {
      await page.getByLabel('Reading language').selectOption(language);
      await menu.getByRole('tab',{name:'Lyrics',exact:true}).click();await content.getByText('Test Sanskrit verse 1',{exact:true}).waitFor();await content.getByText('Transliteration 1',{exact:true}).waitFor();
      if(language!=='sa')await content.getByText(language+' translation 1',{exact:true}).waitFor();
      await menu.getByRole('tab',{name:'Meaning',exact:true}).click();await content.getByText(language==='sa'?'Meaning is not available in this language.':language+' meaning 1',{exact:true}).waitFor();
      await menu.getByRole('tab',{name:'Real-Life Example',exact:true}).click();await content.getByText(language==='sa'?'No real-life example is available for this sloka in this language.':language+' published example 1',{exact:true}).waitFor();
      assert.equal(await menu.getByRole('tab',{name:'Real-Life Example',exact:true}).getAttribute('aria-selected'),'true');
      assert.equal(await page.evaluate(()=>window.result.language),language);
    }
    await page.getByLabel('Reading language').selectOption('en');
    await menu.getByRole('tab',{name:'Reference',exact:true}).click();await content.getByText('Published source 1',{exact:true}).waitFor();
    await page.screenshot({path:`artifacts/library-scriptures/${entry}-compact-reference-${width}.png`,fullPage:true});
    await menu.getByRole('tab',{name:'Lyrics',exact:true}).click();await page.screenshot({path:`artifacts/library-scriptures/${entry}-compact-lyrics-${width}.png`,fullPage:true});
    await menu.getByRole('tab',{name:'Lyrics',exact:true}).focus();await page.keyboard.press('ArrowRight');assert.equal(await menu.getByRole('tab',{name:'Meaning',exact:true}).getAttribute('aria-selected'),'true');
    await menu.getByRole('tab',{name:'Lyrics',exact:true}).click();
    await page.getByRole('button',{name:'Next Sloka',exact:true}).click();await content.getByText('Test Sanskrit verse 2',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Previous Sloka',exact:true}).click();await content.getByText('Test Sanskrit verse 1',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Play',exact:true}).click();await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
    await page.waitForFunction(async()=>{const{audioManager}=await import('/src/components/audio/audioManager.ts');return audioManager.getSnapshot().currentSec>0});
    const beforeSwitch=await page.evaluate(async()=>{const{audioManager}=await import('/src/components/audio/audioManager.ts');return audioManager.getSnapshot().currentSec});
    await menu.getByRole('tab',{name:'Meaning',exact:true}).click();
    await menu.getByRole('tab',{name:'Reference',exact:true}).click();
    const afterSwitch=await page.evaluate(async()=>{const{audioManager}=await import('/src/components/audio/audioManager.ts');return audioManager.getSnapshot()});
    assert.ok(afterSwitch.currentSec>=beforeSwitch,'section selection must not reset audio');
    await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
    await menu.getByRole('tab',{name:'Lyrics',exact:true}).click();
    await page.getByRole('button',{name:'Next Sloka',exact:true}).click();await content.getByText('Test Sanskrit verse 2',{exact:true}).waitFor();
    if(entry==='library')await page.waitForFunction(()=>window.result.progress?.verse_number===2);
    await menu.getByRole('tab',{name:'Real-Life Example',exact:true}).click();await content.getByText('en published example 2',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Next Sloka',exact:true}).click();await content.getByText('No real-life example is available for this sloka in this language.',{exact:true}).waitFor();
    if(width===320) {
      await page.route('**/api/tts/translation-audio',route=>route.fulfill({body:pcm,contentType:'audio/wav'}));
      await page.evaluate(()=>{const Original=window.Audio;window.Audio=new Proxy(Original,{construct(target,args){const audio=new target(...args);window.testTranslationAudio=audio;return audio}})});
      await menu.getByRole('tab',{name:'Meaning',exact:true}).click();
      await page.getByRole('button',{name:'Play translation audio',exact:true}).click();
      await page.getByRole('button',{name:'Pause translation audio',exact:true}).waitFor();
      await menu.getByRole('tab',{name:'Reference',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.testTranslationAudio.paused),false,'hidden meaning must keep translation audio playing');
      await menu.getByRole('tab',{name:'Meaning',exact:true}).click();
      await page.getByRole('button',{name:'Pause translation audio',exact:true}).click();
      assert.ok(await menu.evaluate(el=>getComputedStyle(el).transitionDuration.split(',').every(value=>parseFloat(value)<=0.001)),'reduced motion must be effectively immediate');
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('.sloka-content-menu')).visibility==='hidden');
      await toggle.focus();await page.keyboard.press('Enter');
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('.sloka-content-menu')).transform==='matrix(1, 0, 0, 1, 0, 0)');
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      await page.emulateMedia({reducedMotion:'reduce'});
    }
    await page.setViewportSize({width:640,height:360});
    const landscape=await menu.boundingBox();assert.ok(landscape.x>=0&&landscape.y>=0&&landscape.x+landscape.width<=640&&landscape.y+landscape.height<=360);
    await page.screenshot({path:`artifacts/library-scriptures/${entry}-compact-landscape-${width}.png`,fullPage:true});
    await page.evaluate(async()=>{const{dispatchAndroidBack}=await import('/src/lib/androidBack.ts');dispatchAndroidBack()});
    await page.locator('.chant-exp-sloka-row').first().waitFor();assert.equal(await menu.count(),0);
    assert.equal(await page.getByRole('navigation',{name:'Main navigation'}).count(),entry==='library'?1:0);
    assert.deepEqual(errors,[]);console.log(`PASS ${entry} ${width}: compact four tabs, inline content, seven languages, no popup, audio, bookmarks, progress and navigation`);await page.close();
  }
}finally{await browser.close();server.httpServer?.closeAllConnections();await server.close();}
