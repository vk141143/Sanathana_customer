import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PRACTICE_CHANT_CATEGORIES, practiceChantArtwork, practiceChantContent, practiceChantCounter, practiceChantMedia, type ChantPractice } from '../../lib/practiceChantCatalog';
import type { practiceChantCatalogue } from '../../lib/practiceChant';
import { getPracticeTarget } from '../../services/sadhana/practiceCatalog';
import { usePracticeChants } from './usePracticeChants';
import { JapaMalaVisualization } from '../sadhana/JapaMalaVisualization';
import { useAndroidBackHandler } from '../../lib/androidBack';
export interface ChantExperienceProps { onClose:()=>void; onComplete:(count:number)=>void; preferredLanguage?:string }
export interface ChantExperienceServices { practices:Pick<typeof practiceChantCatalogue,'list'> }
export function ChantExperienceContent({onClose,onComplete,preferredLanguage='en',services}:ChantExperienceProps & {services:ChantExperienceServices}) {
 const [selectedPractice,setSelectedPractice]=useState<ChantPractice|null>(null);
 const [practiceCount,setPracticeCount]=useState(0),[practiceStarted,setPracticeStarted]=useState(false),[practiceCompleted,setPracticeCompleted]=useState(false),[failedPracticeAudio,setFailedPracticeAudio]=useState<string|null>(null);
 const [reload,setReload]=useState(0);
 const dialogRef=useRef<HTMLDivElement>(null);
 const loadPractices=useCallback(()=>services.practices.list(),[services]);
 const {practices,loading:practicesLoading,error:practicesError}=usePracticeChants(loadPractices,reload);
 useEffect(()=>{const prior=document.body.style.overflow,focused=document.activeElement as HTMLElement|null;document.body.style.overflow='hidden';dialogRef.current?.querySelector('button')?.focus();return()=>{document.body.style.overflow=prior;focused?.focus();};},[]);
 function openPractice(practice:ChantPractice){setSelectedPractice(practice);setPracticeCount(0);setPracticeStarted(false);setPracticeCompleted(false);setFailedPracticeAudio(null);}
 function back(){if(selectedPractice){setSelectedPractice(null);setPracticeStarted(false);}else onClose();}
 useAndroidBackHandler(()=>{back();return true;},true,900);
 const practicePresentation=selectedPractice?practiceChantContent(selectedPractice,preferredLanguage):null;
 const practiceCounter=selectedPractice?practiceChantCounter(selectedPractice):null;
 const practiceMedia=selectedPractice?practiceChantMedia(selectedPractice):[];
 const practiceTarget=selectedPractice?getPracticeTarget(selectedPractice):null;
 return <div ref={dialogRef} className="chant-shell" role="dialog" aria-modal="true" aria-label="Chant practice" onKeyDown={event=>{
  if(event.key==='Escape'){event.preventDefault();back();}
  if(event.key==='Tab'){const items=Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),audio[controls]')||[]) as HTMLElement[];const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
 }}><div className="chant-container"><header className="chant-header"><button onClick={back} aria-label="Go back">Back</button><h1>Japa</h1><button onClick={onClose} aria-label="Close Japa">Close</button></header>
 <p className="chant-muted">Practice and audio remain available. Saved sessions, favourites and legacy history are no longer available here. Local practice does not award XP.</p>
 {selectedPractice ? <section className="chant-detail">
   <button className="chant-link" aria-label="Go back" onClick={()=>void back()}>← Back to Japa practices</button>
   {practiceChantArtwork(selectedPractice)&&<img className="chant-cover" src={practiceChantArtwork(selectedPractice)!} alt="" onError={event=>{event.currentTarget.hidden=true;}}/>}
   <div className="chant-title-row"><h2>{selectedPractice.name}</h2><span className="chant-badge">{PRACTICE_CHANT_CATEGORIES[selectedPractice.category]}</span></div>
   {selectedPractice.subtitle&&<p className="chant-gold">{selectedPractice.subtitle}</p>}
   {selectedPractice.description&&<p>{selectedPractice.description}</p>}
   <p className="chant-muted">{selectedPractice.difficulty&&`${selectedPractice.difficulty} · `}{practiceCounter?.enabled&&practiceCounter.target?`${practiceCounter.target} repetitions`:practiceTarget?`${practiceTarget.value} ${practiceTarget.unit}`:''}</p>
   {practicePresentation?.mantraName&&<h3>{practicePresentation.mantraName}</h3>}
   {practicePresentation?.originalText&&<div className="chant-scripture"><p className="chant-original" lang="sa">{practicePresentation.originalText}</p></div>}
   {practicePresentation?.transliteration&&<p className="chant-transliteration">{practicePresentation.transliteration}</p>}
   {practicePresentation?.meaning&&<section className="chant-scripture"><h3>Meaning</h3><p>{practicePresentation.meaning}</p></section>}
   {practicePresentation?.instructions&&<section className="chant-scripture"><h3>Instructions</h3><p>{practicePresentation.instructions}</p></section>}
   {practicePresentation?.counterInstructions&&<p className="chant-muted">{practicePresentation.counterInstructions}</p>}
   {!!practiceMedia.length&&<section className="chant-practice-media"><h3>Practice audio</h3>{practiceMedia.map(item=><div className="chant-audio" key={item.url}>
    <label>{item.label}</label><audio controls preload="none" src={item.url} onError={()=>setFailedPracticeAudio(item.url)} onCanPlay={()=>setFailedPracticeAudio(null)}/>
    {failedPracticeAudio===item.url&&<p role="alert">This recording could not be played. Please try again later.</p>}
   </div>)}</section>}
   {practiceCounter?.enabled&&!practiceStarted&&<button className="chant-primary" onClick={()=>setPracticeStarted(true)}>Begin Japa practice</button>}
   {practiceCounter?.enabled&&practiceStarted&&<section className="chant-practice">
    <span className="chant-eyebrow">{practiceCompleted?'PRACTICE COMPLETE':'ONE REPETITION. ONE MOMENT OF PRESENCE.'}</span>
    <button className="chant-counter" disabled={practiceCompleted} onClick={()=>setPracticeCount(count=>count+1)} aria-label={`Count one repetition. Current count ${practiceCount}`}>
     <JapaMalaVisualization count={practiceCount} target={practiceCounter.target || 108} active={!practiceCompleted}/>
     <span>{practiceCount}</span><small>{practiceCounter.target?`OF ${practiceCounter.target} · TAP TO COUNT`:'TAP TO COUNT'}</small>
    </button>
    {practiceCounter.malaEnabled&&<p>{Math.floor(practiceCount/108)} malas · {practiceCount%108} repetitions</p>}
    {practiceCounter.target&&practiceCount>=practiceCounter.target&&<p className="chant-gold">Your configured repetition target is reached. Continue if you wish.</p>}
    {!practiceCompleted?<button className="chant-primary" disabled={practiceCount===0} onClick={()=>{setPracticeCompleted(true);onComplete(practiceCount);}}>Finish practice</button>:<p role="status">Practice finished on this device. This session is not saved and does not award XP.</p>}
   </section>}
  </section> : <section><h2>Published Japa practices</h2>
 {practicesError?<div role="alert">{practicesError}<button onClick={()=>setReload(v=>v+1)}>Retry</button></div>:practicesLoading?<p role="status">Loading Japa practices...</p>:practices.length?<div className="chant-grid">{practices.map(practice=><button className="chant-card" key={practice.id} onClick={()=>openPractice(practice)} aria-label={`View Japa practice: ${practice.name}`}>
 {practiceChantArtwork(practice)&&<img src={practiceChantArtwork(practice)!} alt=""/>}<div className="chant-card-body"><h3>{practice.name}</h3><p>{practice.subtitle || practice.description}</p><span>{PRACTICE_CHANT_CATEGORIES[practice.category]}</span></div></button>)}</div>:<p>No Japa practices available yet. Please check back later.</p>}
 </section>}</div></div>;
}
