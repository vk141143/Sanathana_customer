// Deterministic density exports of a code-defined icon layout; original artwork is embedded unchanged.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const source = await readFile('public/splash_screen/lotuswithbg.png');
const image = `data:image/png;base64,${source.toString('base64')}`;
const background = '#020b20';
function svg(kind, size) {
 const adaptive=kind==='foreground';
 const clip=kind==='round' ? '<circle cx="54" cy="54" r="36"/>' : '<rect x="18" y="18" width="72" height="72" rx="16"/>';
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${adaptive?'0 0 108 108':'18 18 72 72'}">
 <defs><clipPath id="mask">${clip}</clipPath></defs>
 <g ${!adaptive&&kind!=='store'?'clip-path="url(#mask)"':''}>
 ${adaptive?'':`<rect width="108" height="108" fill="${background}"/>`}
 <image href="${image}" x="18" y="30" width="72" height="48" preserveAspectRatio="xMidYMid meet"/>
 <rect x="20" y="20" width="68" height="68" rx="17" fill="none" stroke="#e8efed" stroke-opacity=".32" stroke-width=".65"/>
 </g></svg>`;
}
const browser=await chromium.launch({channel:'msedge'});
try {
 const page=await browser.newPage({deviceScaleFactor:1});
 async function render(kind,size,path) {
  await page.setViewportSize({width:size,height:size});
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg(kind,size)}`);
  await page.evaluate(async()=>{await Promise.all([...document.querySelectorAll('image')].map(el=>new Promise((resolve,reject)=>{const image=new Image();image.onload=resolve;image.onerror=reject;image.src=el.getAttribute('href')})));});
  await page.screenshot({path,omitBackground:true});
 }
 for(const [density,factor] of Object.entries({mdpi:1,hdpi:1.5,xhdpi:2,xxhdpi:3,xxxhdpi:4})) {
  const dir=`android/app/src/main/res/mipmap-${density}`;await mkdir(dir,{recursive:true});
  await render('legacy',48*factor,`${dir}/ic_launcher.png`);
  await render('round',48*factor,`${dir}/ic_launcher_round.png`);
  await render('foreground',108*factor,`${dir}/ic_launcher_foreground.png`);
 }
 await mkdir('artifacts/app-icon',{recursive:true});
 await render('store',512,'artifacts/app-icon/harived-play-store-512.png');
 await writeFile('artifacts/app-icon/harived-adaptive-layout.svg',svg('foreground',432));
 // Preview launcher masks with the same background and foreground assets.
 await page.setViewportSize({width:640,height:240});
 const base=svg('foreground',180).replace('<g >',`<g ><rect width="108" height="108" fill="${background}"/>`);
 await page.setContent(`<style>body{margin:20px;display:flex;gap:20px;background:#ddd}section{width:180px;text-align:center;font:14px Arial}div{width:180px;height:180px;overflow:hidden;background:${background}}svg{width:270px;height:270px;margin:-45px}</style><section><div style="border-radius:50%">${base}</div>Circle</section><section><div style="border-radius:25%">${base}</div>Rounded square</section><section><div style="border-radius:38%">${base}</div>Squircle approximation</section>`);
 await page.screenshot({path:'artifacts/app-icon/launcher-mask-preview.png'});
 console.log('Generated 15 Android density resources and a 512px Play Store export.');
} finally { await browser.close(); }
