import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { EmotionHealingPage } from '../src/components/healing/EmotionHealingPage';
import { BottomNav } from '../src/components/BottomNav';
import { getReadingStages } from '../src/components/healing/readingStages';
import type { SupabaseEmotion } from '../src/components/EmotionDetailView';

const topic = {
  id: 'anger', name: 'Anger', tagline: 'Published introduction',
  gita_sanskrit: 'Source Sanskrit', gita_reference: 'Source reference', gita_transliteration: 'Source transliteration', gita_translation: 'Source translation',
  what_it_means: Array.from({length:150}, (_,i) => `Paragraph ${i}`).join('\n\n'), example_text: 'Published example',
  how_to_overcome: [{title:'First practice',sub:'First instruction'}, {title:'Second practice',sub:'Second instruction'}],
  mantra_sanskrit: 'Source mantra', mantra_transliteration: 'Mantra transliteration', mantra_meaning: 'Mantra meaning',
} as SupabaseEmotion;

test('adapter retains source fields in five stable sections and does not fabricate missing causes', () => {
  const stages = getReadingStages(topic);
  assert.deepEqual(stages.map(s=>s.id), ['understanding','wisdom','meaning','application','practices']);
  assert.deepEqual(stages[3].blocks, []);
  const text = stages.flatMap(s=>s.blocks).map(b=>[b.heading,b.text].join('\n')).join('\n');
  for(const field of ['tagline','gita_sanskrit','gita_reference','gita_transliteration','gita_translation','what_it_means','example_text','mantra_sanskrit','mantra_transliteration','mantra_meaning'] as const) assert.ok(text.includes(topic[field]), field);
  assert.ok(text.indexOf('First practice') < text.indexOf('Second practice'));
  assert.equal(getReadingStages(topic,'healing')[1].title,'Relevant Spiritual Wisdom');
  assert.equal(getReadingStages(topic,'healing')[3].title,'Applying It in Everyday Life');
  assert.ok(getReadingStages({...topic,gita_translation:'Translated source'})[1].blocks.some(b=>b.text==='Translated source'));
});

test('reader source preserves step navigation, topic reset, back and bottom navigation contracts', () => {
  const source=readFileSync('src/components/healing/EmotionHealingPage.tsx','utf8');
  assert.ok(source.includes("setView('intro')"));
  assert.ok(source.includes('aria-label="Back to emotion overview"'));
  assert.ok(source.includes("aria-label={stepMenuOpen ? 'Close five-step menu' : 'Open five-step menu'}"));
  assert.ok(source.includes('setStepIndex(nextStep)'));
  assert.ok(source.includes('stepIndex + 1'));
});

test('healing library uses text-only cards and the existing active publication query', () => {
  const source=readFileSync('src/components/ExploreView.tsx','utf8');
  for(const value of ['placeholder="Search an emotion..."','Emotions & Healing','filteredEmotions.map','No matching emotions found',".eq('is_active', true)",".order('sort_order'",'src="/em.webp"','EmotionCardImage','outside_image_url','Open emotion search','Close emotion search','duration-[850ms]','duration-[700ms]']) assert.ok(source.includes(value),value);
  assert.equal(source.includes('url={emotion.card_image_url}'),false);
});

test('Gita Wisdom reuses the SacredScrollSurface and Supabase emotion fields', () => {
  const source=readFileSync('src/components/healing/EmotionHealingPage.tsx','utf8');
  const indexCss=readFileSync('src/index.css','utf8');
  for(const value of ["import { SacredScrollSurface } from '../SacredScrollSurface';",'horizontal','emotion.gita_sanskrit','emotion.gita_transliteration','emotion.gita_translation','emotion.gita_reference']) assert.ok(source.includes(value),value);
  assert.ok(indexCss.includes('@import "./components/SacredScroll.css";'));
  assert.equal(source.includes('Bhagavad Gita 2.48'),false);
});

test('Gita Wisdom keeps the parchment without a devotional image', () => {
  const source=readFileSync('src/components/healing/EmotionHealingPage.tsx','utf8');
  assert.ok(source.includes('<SacredScrollSurface'));
  assert.ok(source.includes('emotion.gita_sanskrit'));
  assert.equal(source.includes('GitaDevotionalImage'),false);
  assert.equal(source.includes('emotion.gita_image_url'),false);
});

test('five-step reader has a floating menu and no top progress track', () => {
  const source=readFileSync('src/components/healing/EmotionHealingPage.tsx','utf8');
  for(const value of ['Open five-step menu','Close five-step menu','Gita Wisdom','Understanding','Real-Life Example','Overcoming','Healing Mantra','stepIndex + 1','stepMenuOpen','selectFloatingStep']) assert.ok(source.includes(value),value);
  assert.equal(source.includes('const progress ='),false);
  assert.equal(source.includes('{progress}'),false);
  assert.equal(source.includes('>Previous<'),false);
  assert.equal(source.includes('aria-label="Next section"'),false);
  assert.equal(source.includes('<footer'),false);
  assert.equal(source.includes('aria-label="Emotion filters"'),false);
});

test('emotion overview and step headers contain only the back control and numeric counter', () => {
  const source=readFileSync('src/components/healing/EmotionHealingPage.tsx','utf8');
  assert.equal(source.includes('<span className="font-cinzel text-base font-bold text-[#e4bd72]">{emotion.name}</span>'),false);
  assert.equal(source.includes('<span className="truncate font-cinzel text-base font-bold text-[#e4bd72]">{emotion.name}</span>'),false);
  assert.ok(source.includes('aria-label="Back to emotion overview"'));
  assert.ok(source.includes('{stepIndex + 1} / 5'));
});
