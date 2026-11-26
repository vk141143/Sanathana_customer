import assert from 'node:assert/strict';
import { test } from 'node:test';
import React, { StrictMode } from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { ChantExperienceContent } from '../src/components/chant/ChantExperienceContent';
import { normalizeChantPractice } from '../src/lib/practiceChantCatalog';

test('Japa retains published content, audio and local counting without private API requests',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
 const previousFetch=globalThis.fetch;let requests=0;
 globalThis.fetch=async()=>{requests++;throw new Error('Unexpected network request');};
 const practice=normalizeChantPractice({id:'one',name:'Morning Japa',slug:'morning-japa',category:'japa',is_active:true,practice_mode:'repetition',target_type:'repetitions',target_count:27,guided_audio_url:'https://media.example/japa.mp3',category_config:{counter_enabled:true,count_preset:27,mantra_text:'Om Namah Shivaya',meaning:'I bow to Shiva.'}})!;
 const root=createRoot(document.getElementById('root')!);const completed:number[]=[];
 const button=(text:string)=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent===text)!;
 try{
  await act(async()=>root.render(<StrictMode><ChantExperienceContent services={{practices:{list:async()=>[practice]}}} onClose={()=>{}} onComplete={n=>completed.push(n)}/></StrictMode>));
  await act(async()=>document.querySelector<HTMLButtonElement>('.chant-card')!.click());
  assert.match(document.body.textContent!,/Om Namah Shivaya/);
  assert.equal(document.querySelector('audio')?.getAttribute('src'),'https://media.example/japa.mp3');
  await act(async()=>button('Begin Japa practice').click());
  await act(async()=>document.querySelector<HTMLButtonElement>('.chant-counter')!.click());
  await act(async()=>button('Finish practice').click());
  assert.deepEqual(completed,[1]);
  assert.match(document.body.textContent!,/not saved and does not award XP/);
  assert.equal(requests,0);
 }finally{await act(async()=>root.unmount());globalThis.fetch=previousFetch;dom.window.close();}
});
