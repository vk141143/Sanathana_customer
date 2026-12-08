import type { SupabaseClient } from '@supabase/supabase-js';
import { getLocalizedPracticeText, normalizeSadhanaPractice, PRACTICE_COLUMNS, getPracticeCoverImage, getPracticeMedia, isMalaCounterEnabled, type SadhanaPractice } from '../services/sadhana/practiceCatalog';

export type ChantPractice = SadhanaPractice & { category:'mantra'|'japa'; created_at:string|null; updated_at:string|null };
export const CHANT_PRACTICE_COLUMNS = `${PRACTICE_COLUMNS},created_at,updated_at`;
export const PRACTICE_CHANT_CATEGORIES = {mantra:'Mantra',japa:'Japa'} as const;
export const PRACTICE_CHANT_MEANING_LANGUAGES = {
  en:'English',te:'తెలుగు',hi:'हिन्दी',kn:'ಕನ್ನಡ',ta:'தமிழ்',ml:'മലയാളം',
} as const;
const record = (value:unknown):Record<string,unknown> => value!==null && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
const text = (value:unknown) => typeof value==='string' && value.trim() ? value : null;
const count = (value:unknown) => typeof value==='number' && Number.isSafeInteger(value) && value>0 && value<=1000000 ? value : null;

export function normalizeChantPractice(value:unknown):ChantPractice|null {
  const practice=normalizeSadhanaPractice(value),raw=record(value);
  if(!practice || !['mantra','japa'].includes(practice.category) || !practice.is_active || practice.archived_at!==null)return null;
  return {...practice,category:practice.category as ChantPractice['category'],created_at:text(raw.created_at),updated_at:text(raw.updated_at)};
}

export function practiceChantContent(practice:ChantPractice,language:string) {
  const config=practice.category_config;
  const languageCode=language.trim().toLowerCase().split(/[-_]/)[0];
  const selected=record(record(config.localized_content)[languageCode]);
  const localizedMeaning=text(selected.meaning),localizedInstructions=text(selected.instructions);
  return {
    mantraName:text(config.mantra_name),originalText:text(config.mantra_text),transliteration:text(config.transliteration),
    meaning:getLocalizedPracticeText(practice,'meaning',languageCode),meaningIsLocalized:!!localizedMeaning,
    instructions:getLocalizedPracticeText(practice,'instructions',languageCode),instructionsAreLocalized:!!localizedInstructions,
    counterInstructions:text(config.counter_instructions),
  };
}

export function practiceChantMeaningContent(practice:ChantPractice,language:string) {
  const languageCode=language.trim().toLowerCase().split(/[-_]/)[0];
  if(!Object.prototype.hasOwnProperty.call(PRACTICE_CHANT_MEANING_LANGUAGES,languageCode)){
    return {meaning:null,instructions:null};
  }
  const config=practice.category_config;
  const localized=record(record(config.localized_content)[languageCode]);
  return {
    meaning:text(localized.meaning)??(languageCode==='en'?text(config.meaning):null),
    instructions:text(localized.instructions)??(languageCode==='en'?text(practice.instructions):null),
  };
}

export function practiceChantCounter(practice:ChantPractice) {
  const config=practice.category_config;
  const target=count(config.count_preset)??(practice.target_type==='repetitions'?count(practice.target_count):null);
  const enabled=config.counter_enabled===true || (config.counter_enabled===undefined && practice.practice_mode==='repetition' && practice.target_type==='repetitions');
  return {enabled:enabled&&config.counter_enabled!==false,target,malaEnabled:isMalaCounterEnabled(practice),instructions:text(config.counter_instructions)};
}

export function practiceChantArtwork(practice:ChantPractice) {
  return getPracticeCoverImage(practice);
}
export {getPracticeMedia as practiceChantMedia};

export function filterChantPractices(practices:ChantPractice[],search='',category='') {
  const term=search.trim().toLocaleLowerCase();
  return practices.filter(practice=>{
    if(category&&practice.category!==category)return false;
    const content=practiceChantContent(practice,'original');
    return !term || [practice.name,practice.subtitle,practice.description,content.mantraName,content.originalText,content.transliteration]
      .some(value=>value?.toLocaleLowerCase().includes(term));
  });
}

export function createPracticeChantCatalogue(client:SupabaseClient, category?: 'mantra') {
  const query=()=>{
    const base=client.from('sadhana_practices').select(CHANT_PRACTICE_COLUMNS).eq('is_active',true).is('archived_at',null);
    return category ? base.eq('category',category) : base.in('category',['mantra','japa']);
  };
  let pending:Promise<ChantPractice[]>|null=null;
  async function fetchAll() {
    const records:ChantPractice[]=[];
    // Explicit stable ranges avoid silently truncating at Supabase's row limit.
    for(let offset=0;;offset+=200){
      const {data,error}=await query().order('display_order',{ascending:true}).order('name',{ascending:true}).order('id',{ascending:true}).range(offset,offset+199);
      if(error){console.error('Chant practice catalogue failed',{operation:category?'active mantra list':'active mantra/japa list',code:error.code,message:error.message,details:error.details,hint:error.hint});throw new Error(category?'Unable to load active Chants. Please retry.':'Unable to load mantra and Japa practices. Please retry.');}
      for(const row of data??[]){const practice=normalizeChantPractice(row);if(practice && (!category || practice.category===category))records.push(practice);}
      if((data?.length??0)<200)break;
    }
    if(import.meta.env?.DEV)console.info('Chant practice catalogue fetched',{category:category??'mantra/japa',count:records.length});
    return records;
  }
  return {
    async list():Promise<ChantPractice[]> {
      if(pending)return pending;
      const request=fetchAll();pending=request;
      try{return await request;}finally{if(pending===request)pending=null;}
    },
    async detail(id:string):Promise<ChantPractice> {
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('Invalid practice ID.');
      const {data,error}=await query().eq('id',id).maybeSingle();
      if(error){console.warn('Chant practice detail failed',{operation:'active practice detail',code:error.code,message:error.message,details:error.details,hint:error.hint});throw new Error('Unable to load this practice. Please retry.');}
      const practice=normalizeChantPractice(data);
      if(!practice || (category && practice.category!==category))throw new Error(category?'This Chant is no longer available.':'This mantra or Japa practice is no longer available.');
      return practice;
    },
  };
}
