import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const scenes = JSON.parse(readFileSync('src/lib/introFrames.json', 'utf8'));
const urls=(s,a=0,b=scenes[s].length)=>scenes[s].slice(a,b).map(f=>`/intro_video/${s}/${f}`);
const expected=[...urls('scene01'),...urls('scene02'),...urls('scene03'),...urls('scene04',0,38),...urls('scene08'),...urls('scene04',48),...urls('scene05'),...urls('scene06'),...urls('scene07')];
const fixture=`
const state=()=>window.fixture;
const wait=()=>new Promise(r=>setTimeout(r,200));
const customer=()=>({id:'test-auth-uuid',email:state().email,fullName:'Test Seeker',avatarUrl:null,dayStreak:0,booksRead:0,eventsCount:0,chantCount:108});
export async function requestRegisterOtp(email){state().sends++;await wait();if(state().failSend)throw Error('Could not send your code.');state().email=email;}
export async function verifyRegisterOtp(email,otp){state().verifies++;await wait();if(otp!=='12345678')throw Error('Invalid code');state().verified=true;return 'test-token-never-persist';}
export async function completeRegistration(email,token,name,password,mobile){state().completes++;await wait();if(state().failComplete)throw Error('Could not save profile. Please retry.');state().authenticated=true;state().mobile=mobile;return customer();}
export async function login(email,password){state().logins++;state().email=email;await wait();if(password!=='Test-password!')throw Error('Invalid email or password.');state().authenticated=true;return customer();}
export async function getSessionUser(){return state().authenticated?customer():null;}
export const supabase={auth:{getUser:async()=>({data:{user:state().verified||state().authenticated?{id:'test-auth-uuid',email:state().email,email_confirmed_at:'2026-11-23'}:null},error:null})}};
`;
const harness=`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{AuthenticationJourney}from'/src/components/journey/AuthenticationJourney.tsx';import{SplashModal}from'/src/components/SplashModal.tsx';import{readJourney}from'/src/lib/authJourneyState.ts';import'/src/index.css';function Harness(){const[mode,setMode]=useState(()=>readJourney()?.mode);const[done,setDone]=useState(false);return done?<h1>Test Home</h1>:mode?<AuthenticationJourney mode={mode} onEnter={()=>setDone(true)}/>:<SplashModal onEnter={setMode}/>;}createRoot(document.getElementById('root')).render(<React.StrictMode><Harness/></React.StrictMode>);`;
const server=await createServer({server:{host:'127.0.0.1',port:5182,hmr:false},logLevel:'error',plugins:[{name:'journey-test-fixture',enforce:'pre',load(id){if(id==='/__journey_harness.jsx')return harness;if(/src\/lib\/(auth|supabase)\.ts$/.test(id.replaceAll('\\','/')))return fixture;},configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url==='/__journey_test'){res.setHeader('Content-Type','text/html');void s.transformIndexHtml(req.url,'<div id="root"></div><script type="module" src="/__journey_harness.jsx"></script>').then(html=>res.end(html));}else next();});},resolveId(id){if(id==='/__journey_harness.jsx')return id;},transform(code,id){if(id==='/__journey_harness.jsx')return code;}}]});
// Serve the JSX harness through Vite's transformation pipeline.

await server.listen();
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
try{
 for(const mode of ['register','login']){
  const page=await browser.newPage({viewport:mode==='register'?{width:360,height:800}:{width:430,height:932}});
  page.on('pageerror',error=>console.error('Browser error:',error.message));
  await page.addInitScript(()=>{
   window.fixture={sends:0,verifies:0,completes:0,logins:0,failSend:false,failComplete:false,verified:false,authenticated:false,email:'test@example.com'};
   window.played=[];
   const NativeAudio=window.Audio;
   window.Audio=function(src){const a=new NativeAudio(src);if(src?.endsWith('.mp3'))window.introAudio=a;return a;};
   const original=Element.prototype.replaceChildren;
   Element.prototype.replaceChildren=function(...nodes){if(nodes[0]?.src?.includes('/intro_video/'))window.played.push(new URL(nodes[0].src).pathname);return original.apply(this,nodes);};
  });
  await page.goto('http://127.0.0.1:5182/__journey_test',{waitUntil:'domcontentloaded',timeout:120000});
  await page.getByRole('button',{name:mode==='register'?'Register':'Login',exact:true}).click();
  await page.waitForFunction(()=>window.introAudio && !window.introAudio.paused && window.played.length>0);
  assert.equal(await page.getByRole('button',{name:'Restart',exact:true}).count(),0);
  assert.ok(await page.evaluate(()=>window.introAudio.currentTime<2));
  console.log('Runtime audio duration:',await page.evaluate(()=>window.introAudio.duration));
  const checkpoint=async(phase,last)=>{
   await page.locator(`[data-checkpoint="${phase}"] .journey-controls.is-revealed`).waitFor({timeout:45000});
   assert.equal(await page.locator('.journey-frames img').getAttribute('src'),last);
   assert.equal(await page.evaluate(()=>window.introAudio.paused),true);
   const count=await page.evaluate(()=>window.played.length);await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>window.played.length),count);
  };
  const submit=async()=>page.locator('.journey-controls button[type="submit"]').click();
  await checkpoint('email',urls('scene02').at(-1));
  await page.getByLabel('Email address',{exact:true}).fill('test@example.com');
  if(mode==='register'){
   await page.evaluate(()=>window.fixture.failSend=true);await submit();await page.getByRole('alert').waitFor();
   assert.equal(await page.locator('.auth-journey').getAttribute('data-checkpoint'),'email');
   await page.evaluate(()=>window.fixture.failSend=false);
  }
  await page.locator('.journey-controls').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  if(mode==='register'){
   await checkpoint('otp','/intro_video/scene03/frame-0057.jpg');
   assert.equal(await page.evaluate(()=>window.fixture.sends),2,'one failure plus one success, no double send');
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await page.locator('.auth-journey').getAttribute('data-checkpoint'),'otp');
   assert.equal(await page.evaluate(()=>window.fixture.sends),2);
   await page.getByLabel('Verification code',{exact:true}).fill('00000000');await submit();await page.getByRole('alert').waitFor();
   await checkpoint('otp','/intro_video/scene03/frame-0057.jpg');
   await page.getByLabel('Verification code',{exact:true}).fill('12345678');await submit();
   await checkpoint('name','/intro_video/scene03/frame-0081.jpg');
   await page.getByLabel('Your name',{exact:true}).fill('Test Seeker');await submit();
   await checkpoint('mobile','/intro_video/scene05/frame-0117.jpg');
   await page.getByLabel('Mobile number',{exact:true}).fill('123');await submit();await page.getByRole('alert').waitFor();
   await page.getByLabel('Mobile number',{exact:true}).fill('9876543210');await submit();
  }
  await checkpoint('password','/intro_video/scene07/frame-0077.jpg');
  if(mode==='register')await page.evaluate(()=>window.fixture.failComplete=true);
  await page.getByLabel('Password',{exact:true}).fill(mode==='register'?'Test-password!':'Wrong-password!');await submit();await page.getByRole('alert').waitFor();
  await checkpoint('password','/intro_video/scene07/frame-0077.jpg');
  if(mode==='register')await page.evaluate(()=>window.fixture.failComplete=false);
  await page.getByLabel('Password',{exact:true}).fill('Test-password!');await submit();
  await checkpoint('final',expected.at(-1));
  assert.deepEqual(await page.evaluate(()=>window.played),expected);
  const stored=await page.evaluate(()=>localStorage.getItem('sanatana_auth_journey_v1'));
  assert.doesNotMatch(stored,/Test-password|12345678|test-token/);
  if(mode==='login')assert.equal(await page.evaluate(()=>window.fixture.sends),0);
  await page.getByRole('button',{name:'Replay voice prompt'}).click();
  await submit();await page.getByRole('heading',{name:'Test Home'}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('sanatana_auth_journey_v1')),null);
  console.log(JSON.stringify({mode,frames:expected.length,result:'PASS',fixture:await page.evaluate(()=>window.fixture)}));
  await page.close();
 }
 // Full page recreation at OTP: no Restart UI and no automatic resend.
 const page=await browser.newPage({viewport:{width:360,height:640}});
 page.on('pageerror',error=>console.error('Browser error:',error.message));
  await page.addInitScript(()=>{
  window.fixture={sends:0,verified:false,authenticated:false,email:'test@example.com'};
  if(!sessionStorage.getItem('seeded')){localStorage.setItem('sanatana_auth_journey_v1',JSON.stringify({mode:'register',position:108,phase:'otp',completed:['email'],email:'test@example.com',fullName:'',mobile:'',requestedAt:Date.now(),verified:false,authenticated:false,spoken:['email','otp']}));sessionStorage.setItem('seeded','1');}
 });
 await page.goto('http://127.0.0.1:5182/__journey_test',{waitUntil:'domcontentloaded',timeout:120000});
 await page.getByLabel('Verification code',{exact:true}).waitFor({state:'visible'});
 await page.reload({waitUntil:'domcontentloaded',timeout:120000});await page.getByLabel('Verification code',{exact:true}).waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>window.fixture.sends),0);
 assert.equal(await page.locator('.journey-frames img').getAttribute('src'),'/intro_video/scene03/frame-0057.jpg');
 assert.equal(await page.getByRole('button',{name:'Restart',exact:true}).count(),0);
 assert.equal(await page.getByRole('alertdialog').count(),0);
 assert.equal(await page.locator('.auth-journey').getAttribute('data-checkpoint'),'otp');
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sanatana_auth_journey_v1')).email),'test@example.com');
 console.log('PASS: reload at OTP, no automatic resend, Restart absent, checkpoint and email preserved');
 await page.close();
}catch(error){console.error(error);process.exitCode=1;}finally{await browser.close();server.httpServer?.closeAllConnections();await server.close();}
