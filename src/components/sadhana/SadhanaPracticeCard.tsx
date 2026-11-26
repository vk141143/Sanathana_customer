import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { getPracticeCoverImage, getPracticeTarget, type SadhanaPractice, type PracticeRuntimeState, isPracticeComplete } from '../../services/sadhana/practiceCatalog';
import { practiceImages } from './SadhanaVisuals';

export function SadhanaPracticeCard({ practice, runtime, onOpen, index }: { practice: SadhanaPractice; runtime?: PracticeRuntimeState; onOpen: () => void; index: number }) {
  const reduced = useReducedMotion(), target = getPracticeTarget(practice);
  const done = !!runtime && isPracticeComplete(practice, runtime);
  const art = getPracticeCoverImage(practice) ?? practiceImages[practice.category];
  return <motion.button className="sadhana-practice-card" onClick={onOpen} initial={reduced ? false : { opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .1 }} transition={{ duration: .35, delay: Math.min(index * .04, .16) }}>
    <span className="sadhana-practice-art"><img src={art} alt="" loading="lazy" onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = practiceImages[practice.category]; }}/></span>
    <span className="sadhana-practice-copy"><span className="sadhana-eyebrow">{practice.category.replace('_', ' ')}{practice.is_featured ? ' · FEATURED' : ''}</span><strong>{practice.name}</strong><span className="sadhana-practice-description">{practice.subtitle || practice.description || 'Make space for your daily practice.'}</span><span className="sadhana-practice-target">{target ? `Daily target: ${target.value} ${target.unit}` : 'Make time for yourself'}</span><span className="sadhana-practice-cta">{practice.category === 'scripture_reading' ? 'Continue Reading' : 'Start Practice'}</span></span>
    <span className="sadhana-practice-arrow">{done ? <Check size={18}/> : <ChevronRight size={18}/>}</span>
  </motion.button>;
}
