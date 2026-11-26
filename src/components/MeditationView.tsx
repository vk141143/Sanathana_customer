import React, { useEffect, useRef, useState } from 'react';
import { getMeditationConfig } from '../services/sadhana/meditationConfig';
import { fetchActiveMeditationPractices, getPracticeCoverImage, type SadhanaPractice } from '../services/sadhana/practiceCatalog';
import type { NavTab } from '../types';
interface MeditationViewProps { onBack?:()=>void; onTabChange?:(tab:NavTab)=>void; onCompleteSession?:(minutes:number)=>void; initialPractice?:SadhanaPractice; preferredLanguage?:string }
export const MeditationView:React.FC<MeditationViewProps>=({onBack,onTabChange,initialPractice,preferredLanguage='en'})=>{
 const [practices,setPractices]=useState<SadhanaPractice[]>([]),[selected,setSelected]=useState<SadhanaPractice|null>(initialPractice??null);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const [running,setRunning]=useState(false),[elapsed,setElapsed]=useState(0),[finished,setFinished]=useState(false);
 const [duration,setDuration]=useState(initialPractice?getMeditationConfig(initialPractice).defaultDuration:600);
 const [ambient,setAmbient]=useState(true);
 const started=useRef(0),base=useRef(0);
 const guidedRef=useRef<HTMLAudioElement>(null),ambientRef=useRef<HTMLAudioElement>(null);
 const content=selected?getMeditationConfig(selected,preferredLanguage):null;
 useEffect(()=>{let active=true;setLoading(true);setError('');fetchActiveMeditationPractices().then(rows=>{if(active)setPractices(rows);}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Meditation content could not be loaded.');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[revision]);
 useEffect(()=>{if(!running)return;const timer=window.setInterval(()=>{const seconds=base.current+Math.floor((Date.now()-started.current)/1000);setElapsed(seconds);if(seconds>=duration){setRunning(false);setFinished(true);}},250);return()=>window.clearInterval(timer);},[running,duration]);
 useEffect(()=>{if(!running){guidedRef.current?.pause();ambientRef.current?.pause();}},[running]);
 function pause(){setElapsed(base.current+Math.floor((Date.now()-started.current)/1000));setRunning(false);}
 useEffect(()=>{const hide=()=>{if(document.hidden&&running)pause();};document.addEventListener('visibilitychange',hide);return()=>document.removeEventListener('visibilitychange',hide);},[running]);
 function begin(){base.current=elapsed;started.current=Date.now();setRunning(true);setFinished(false);}
 function choose(practice:SadhanaPractice){setRunning(false);setElapsed(0);setFinished(false);setSelected(practice);setDuration(getMeditationConfig(practice).defaultDuration);}
 const remaining=Math.max(0,duration-elapsed);
 return <main className="sadhana-page"><header><button onClick={()=>{if(selected){setRunning(false);setSelected(null);}else if(onBack)onBack();else onTabChange?.('home');}}>Back</button><h1>Meditation</h1></header>
 <p className="sadhana-notice">Practice with the timer and recordings. This session stays on this screen and is not saved or awarded XP. Saved history, resume and reflections are no longer available here.</p>
 {error&&<div role="alert">{error}<button onClick={()=>setRevision(v=>v+1)}>Retry content</button></div>}
 {selected&&content?<section className="sadhana-panel">
 {getPracticeCoverImage(selected)&&<img className="w-full rounded-xl" src={getPracticeCoverImage(selected)!} alt=""/>}<h2>{selected.name}</h2><p>{selected.subtitle}</p><p>{selected.description}</p>
 {!!selected.benefits.length&&<ul>{selected.benefits.map(b=><li key={b}>{b}</li>)}</ul>}
 {content.meaning&&<section><h3>Meaning</h3><p>{content.meaning}</p></section>}<p>{content.instructions}</p><p>{content.breathingGuidance}</p><p>{finished?content.endInstructions:content.beginInstructions}</p>
 <label>Session duration<select disabled={running||elapsed>0} value={duration} onChange={e=>setDuration(Number(e.target.value))}>{content.durations.map(d=><option key={d} value={d}>{Math.round(d/60)} minutes</option>)}</select></label>
 <p role="timer">{Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</p>
 {finished?<><p role="status">Practice finished. Nothing was saved and no XP was awarded.</p><button onClick={()=>choose(selected)}>Practice again</button></>:<><button onClick={running?pause:begin}>{running?'Pause':elapsed?'Resume':'Begin meditation'}</button><button onClick={()=>{setRunning(false);setFinished(true);}}>End practice</button></>}
 {content.guidedUrl&&<audio ref={guidedRef} aria-label="Guided audio" controls preload="none" src={content.guidedUrl} onError={()=>setError('Guided audio could not be played.')}/>}
 {content.ambientUrl&&<><label><input type="checkbox" checked={ambient} onChange={e=>setAmbient(e.target.checked)}/>Ambient audio</label>{ambient&&<audio ref={ambientRef} aria-label="Ambient audio" controls loop preload="none" src={content.ambientUrl} onError={()=>setError('Ambient audio could not be played.')}/>}</>}
 </section>:loading?<p role="status">Loading meditation practices...</p>:<section>{practices.map(p=><button className="sadhana-panel block w-full text-left" key={p.id} onClick={()=>choose(p)}><h2>{p.name}</h2><p>{p.subtitle||p.description}</p></button>)}{!error&&!practices.length&&<p>No published meditations are available yet.</p>}</section>}
 </main>;
};
