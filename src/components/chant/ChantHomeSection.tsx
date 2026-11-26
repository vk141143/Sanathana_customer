import { useEffect, useRef, useState } from 'react';
import { chantLibrary, chantDetails, type Chant, type ChantMedia, type ChantTranslation } from '../../lib/chant';
import { ChantAudio } from './ChantAudio';
import { ChantTranslationContent } from './ChantTranslationContent';
export function ChantHomeSection({onOpen}:{onOpen:()=>void}) {
 const [chants,setChants]=useState<Chant[]>([]),[selected,setSelected]=useState<Chant|null>(null),[media,setMedia]=useState<ChantMedia[]>([]),[translations,setTranslations]=useState<ChantTranslation[]>([]);
 const [language,setLanguage]=useState('original'),[page,setPage]=useState(0),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 const generation=useRef(0);
 useEffect(()=>{let active=true;setLoading(true);setError('');chantLibrary('','',page).then(result=>{if(active)setChants(result.chants);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;generation.current++;};},[page,revision]);
 async function open(chant:Chant){const request=++generation.current;setSelected(chant);setMedia([]);setTranslations([]);setError('');setLanguage('original');try{const detail=await chantDetails(chant.id);if(request!==generation.current)return;setSelected(detail.chant);setMedia(detail.media);setTranslations(detail.translations);}catch(e){if(request===generation.current)setError((e as Error).message);}}
 return <section className="mx-5 my-8 rounded-2xl border p-5" aria-label="Daily chanting"><h2>Mantras and Japa</h2>
 <p>Explore published mantras and recordings. Saved favourites and legacy session history are unavailable.</p>
 {error&&<p role="alert">{error}<button onClick={()=>{setRevision(v=>v+1);if(selected)void open(selected);}}>Retry</button></p>}
 {selected?<article><button onClick={()=>{generation.current++;setSelected(null);}}>Back to mantras</button><h3>{selected.title}</h3><p>{selected.original_text}</p><p>{selected.transliteration}</p><p>{selected.pronunciation_guide}</p><p>{selected.source_title} {selected.source_reference}</p>
 <label>Meaning language<select value={language} onChange={e=>setLanguage(e.target.value)}><option value="original">Original</option>{translations.map(t=><option key={t.language_code} value={t.language_code}>{t.language_code}</option>)}</select></label>
 <ChantTranslationContent translation={translations.find(t=>t.language_code===language)}/><ChantAudio media={media} language={language}/></article>:loading?<p role="status">Loading mantras...</p>:<>{chants.map(c=><button key={c.id} className="block w-full py-3 text-left" onClick={()=>void open(c)}>{c.title}</button>)}{!error&&!chants.length&&<p>No published mantras available.</p>}<button disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous</button><button disabled={chants.length<24} onClick={()=>setPage(p=>p+1)}>Next</button></>}
 <button onClick={onOpen}>Open Japa counter</button></section>;
}
