import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';

test('actual Home Meditation circle reaches dedicated albums, tracks, audio, bells and back navigation', async () => {
  const requests: any[] = [];
  const album = (id: string) => ({ id, title: id, slug: id, category: 'Stillness', description: 'Published album', cover_image_url: `https://media.example/${id}.jpg`, is_featured: true, display_order: 0, status: 'published' });
  const track = (id: string, album_id: string, status = 'published') => ({ id, album_id, title: id, audio_url: `https://media.example/${id}.mp3`, thumbnail_url: null, duration_seconds: 90, language: 'Telugu', display_order: 0, status });
  const rows: Record<string, any[]> = {
    meditation_albums: [album('Album A'), album('Album B'), {...album('Draft album'), status: 'draft'}, {...album('Archived album'), status: 'archived'}],
    meditation_tracks: [track('Track A', 'Album A'), {...track('English Track', 'Album A'), language:'English'}, track('Track B', 'Album B'), track('Draft track', 'Album A', 'draft'), track('Archived track', 'Album A', 'archived')],
    meditation_bell_sounds: [ {id:'first',name:'First bell',audio_url:'https://media.example/first.mp3',status:'published'}, {id:'default',name:'Default bell',audio_url:'https://media.example/default.mp3',status:'published',is_default:true}, {id:'draft',name:'Draft bell',audio_url:'https://media.example/draft.mp3',status:'draft'} ],
  };
  let failingTable = '';
  (globalThis as any).__flowClient = { auth: {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    getSession: async () => ({ data: { session: null }, error: null }),
  }, from(table: string) {
    const filters: any[] = [];
    requests.push({table,filters});
    const query: any = {
      select: () => query, eq: (key: string, value: unknown) => { filters.push([key,value]); return query; }, order: () => query,
      limit: () => query, maybeSingle: async () => ({data:null,error:null}),
      then: (resolve: any, reject: any) => Promise.resolve({data:(rows[table]??[]).filter(row => filters.every(([key,value]) => row[key] === value)),error:table===failingTable?{code:'TEST_ERROR'}:null}).then(resolve,reject),
    }; return query;
  }};
  const compiled = await build({ define: { 'import.meta.env.DEV': 'false' },stdin:{contents:`export { HomeView } from './src/components/HomeView'; export { MeditationView } from './src/components/MeditationView'; export { GratitudeExperience } from './src/components/GratitudeExperience'; export { dispatchAndroidBack } from './src/lib/androidBack';`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'cjs',platform:'node',packages:'external',plugins:[{name:'flow-fixtures',setup(b) {
    b.onResolve({filter:/\.css$/}, args=>({path:args.path,namespace:'empty'}));
    b.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'',loader:'js'}));
    b.onResolve({filter:/(^gsap$|gsap\/MotionPathPlugin$|\/supabase$|\/practiceCatalog$|\/HomeHeroSequence$|\/ChantHomeSection$|\/customerNotifications$)/},args=>({path:args.path,namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'}, args=>{
      let contents = '';
      if(args.path.endsWith('/supabase')) contents='export const supabase=globalThis.__flowClient;';
      else if(args.path.endsWith('/practiceCatalog')) contents=`export const fetchActiveMeditationPractices=async()=>[]; export const fetchActiveMeditationCategories=async()=>[]; export const getPracticeCoverImage=()=>null; export const isPracticeComplete=()=>false; export const getPracticeTarget=()=>null; export const getPracticePresentation=()=>({}); export const isSafePlayableUrl=()=>false;`;
      else if(args.path.endsWith('/HomeHeroSequence')) contents='export const HomeHeroSequence=()=>null;';
      else if(args.path.endsWith('/ChantHomeSection')) contents='export const ChantHomeSection=()=>null;';
      else if(args.path.endsWith('/customerNotifications')) contents='export const countUnreadCustomerNotifications=async()=>0; export const listAllCustomerNotificationIds=async()=>[];';
      else if(args.path.endsWith('MotionPathPlugin')) contents='export const MotionPathPlugin={};';
      else contents=`const timeline=(opts={})=>{const t={to:()=>t,fromTo:()=>t,addLabel:()=>t,call:()=>t,pause:()=>t,resume:()=>t,progress:()=>t,play:()=>{opts.onStart?.();opts.onComplete?.();return t;},reverse:()=>{opts.onReverseComplete?.();return t;}};return t;}; export const gsap={registerPlugin:()=>{},set:()=>{},to:()=>timeline(),timeline,utils:{selector:()=>()=>[]},matchMedia:()=>({add:(_,fn)=>fn({conditions:{reduced:true}}),revert:()=>{}})}; export default gsap;`;
      return {contents,loader:'js'};
    });
  }}]});
  const mod={exports:{} as any};
  new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
  const {HomeView,MeditationView,GratitudeExperience,dispatchAndroidBack}=mod.exports;
  // Check the production tab dispatcher in addition to driving the actual Home callback below.
  assert.match(readFileSync('src/App.tsx','utf8'), /case 'meditation':\s*return\s*\(\s*<MeditationView/);
  const dom=new JSDOM('<div id="root"></div>',{url:'https://app.example/'});
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,sessionStorage:dom.window.sessionStorage,IS_REACT_ACT_ENVIRONMENT:true});
  const audios: any[]=[];
  class AudioFixture extends (dom.window.EventTarget as typeof EventTarget) {
    currentTime=0;duration=90;volume=1;
    constructor(public src: string){super();audios.push(this);}
    play(){this.dispatchEvent(new dom.window.Event('playing'));return Promise.resolve();}
    pause(){this.dispatchEvent(new dom.window.Event('pause'));}
  }
  (globalThis as any).Audio=AudioFixture;
  const root=createRoot(document.getElementById('root')!);
  const container=document.getElementById('root')!;
  const click=async(label:string)=>{const button=container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)??Array.from(container.querySelectorAll('button')).find(b=>b.textContent?.trim()===label);assert.ok(button,label);await act(async()=>button.click());};
  const settle=async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,30));});};
  const back=async()=>{await act(async()=>{window.history.back();await new Promise(resolve=>setTimeout(resolve,30));});};
  const tabs:string[]=[];
  function Flow(){const [tab,setTab]=React.useState('home');const[gratitudeOpen,setGratitudeOpen]=React.useState(false);const navigate=(next:string)=>{tabs.push(next);window.history.pushState({tab:next},'',`#${next}`);setTab(next);};return <>{tab==='meditation'?<MeditationView onTabChange={navigate}/>:<HomeView user={{id:'test',name:'Test'} as any} streakDays={0} onTabChange={navigate} onOpenGratitudeModal={()=>setGratitudeOpen(true)} onOpenChantingModal={()=>{}} playInitialHeroAnimation={false} initialRevealPhase="settled" onHeroAnimationStarted={()=>{}} onRevealComplete={()=>{}}/>}{gratitudeOpen&&<GratitudeExperience onClose={()=>setGratitudeOpen(false)}/>}</>;}
  try {
    await act(async()=>root.render(<Flow/>));await settle();
    await click('Open your inner journey');
    assert.deepEqual(Array.from(container.querySelectorAll('.inner-flame-path')).map(button=>button.getAttribute('aria-label')),[
      'Open Meditation','Open Chant','Open Scripture','Open Gratitude','Open Music','Open Sadhana',
    ]);
    await click('Open Gratitude');
    assert.match(container.textContent!,/Today's Prompt/);
    assert.doesNotMatch(container.textContent!,/Gratitude is resting|not available right now|Try again/i);
    await click('Close gratitude');
    await click('Open your inner journey');await click('Open Meditation');await click('View All');
    assert.deepEqual(tabs,['meditation']);assert.ok(container.querySelector('.meditation-album-library'));
    assert.match(container.textContent!,/Album A/);assert.doesNotMatch(container.textContent!,/Draft album|Archived album/);
    assert.equal(container.querySelector<HTMLSelectElement>('select')?.value,'default');
    assert.doesNotMatch(container.textContent!,/Draft bell/);
    const bellsBefore=requests.filter(r=>r.table==='meditation_bell_sounds').length;
    await click('Open Album A');assert.match(container.textContent!,/Track A/);assert.doesNotMatch(container.textContent!,/Track B|Draft track|Archived track/);
    assert.equal(container.querySelector('.meditation-library-card img')?.getAttribute('src'),'https://media.example/Album A.jpg');
    assert.match(container.textContent!,/Telugu/);assert.match(container.textContent!,/1:30/);
    await click('English');assert.match(container.textContent!,/English Track/);assert.equal(container.querySelector('button[aria-label="Play Track A"]'),null);
    await click('Telugu');assert.ok(container.querySelector('button[aria-label="Play Track A"]'));
    await click('Play Track A');assert.match(container.textContent!,/Track A/);assert.ok(container.querySelector('[aria-label="Meditation playback progress"]'));
    await click('Go back');await settle();assert.match(container.textContent!,/Meditation Library/);
    await click('Open Album B');assert.match(container.textContent!,/Track B/);assert.doesNotMatch(container.textContent!,/Track A/);
    assert.equal(requests.filter(r=>r.table==='meditation_bell_sounds').length,bellsBefore);
    await act(async()=>{assert.equal(dispatchAndroidBack(),true);await new Promise(resolve=>setTimeout(resolve,30));});assert.match(container.textContent!,/(Meditation Library|Album A)/);
    await click('Open Album A');await back();assert.ok(container.querySelector('.meditation-home-hero'));
    await click('Return to Home');await settle();assert.ok(container.querySelector('[data-home-reveal]'));
    failingTable='meditation_albums';
    await click('Open your inner journey');await click('Open Meditation');await click('View All');await settle();
    assert.match(container.querySelector('[role="alert"]')!.textContent!,/could not be loaded/);assert.doesNotMatch(container.textContent!,/Album A/);
    failingTable='';rows.meditation_albums=[];await click('Retry');assert.match(container.textContent!,/No published meditation albums/);assert.doesNotMatch(container.textContent!,/Album A|Track A/);
    rows.meditation_albums=[album('Album A')];await click('Go back');await settle();await click('Return to Home');await settle();await click('Open your inner journey');await click('Open Meditation');await click('View All');await settle();await click('Open Album A');
    rows.meditation_tracks=[];await click('Go back');await click('Open Album A');assert.match(container.textContent!,/No published tracks/);
    await click('Go back');failingTable='meditation_tracks';await click('Open Album A');assert.match(container.querySelector('[role="alert"]')!.textContent!,/tracks could not be loaded/);
    failingTable='';await click('Retry');assert.match(container.textContent!,/No published tracks/);
    assert.ok(requests.filter(r=>r.table.startsWith('meditation_')).every(r=>['meditation_albums','meditation_tracks','meditation_bell_sounds'].includes(r.table)));
    assert.ok(!requests.some(r=>['albums','audio_tracks','meditation_practices','meditation_audio_assets'].includes(r.table)));
  } finally {await act(async()=>root.unmount());dom.window.close();delete (globalThis as any).__flowClient;}
});
