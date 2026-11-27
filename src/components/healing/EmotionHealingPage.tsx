import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, Leaf, Menu, Mountain, Scale, Sprout, X } from 'lucide-react';
import gsap from 'gsap';
import type { SupabaseEmotion } from '../EmotionDetailView';
import { TextWizard } from '../journey/TextWizard';
import { getReadingStages, type StageId, type TopicKind } from './readingStages';
import { SacredScrollSurface } from '../SacredScrollSurface';

interface Props {
  emotion: SupabaseEmotion;
  onBack: () => void;
  topicKind?: TopicKind;
}

const STEP_TITLES = [
  'Gita Wisdom',
  'Understanding',
  'Real-Life Example',
  'How to Overcome',
  'Healing Mantra',
] as const;

const STEP_ICONS = [BookOpen, Sprout, Sprout, Sprout, Sprout];

const FLOAT_STEPS = [
  { title: 'Gita Wisdom', Icon: BookOpen },
  { title: 'Understanding', Icon: Leaf },
  { title: 'Real-Life Example', Icon: Scale },
  { title: 'Overcoming', Icon: Mountain },
  { title: 'Healing Mantra', Icon: null },
] as const;

function canUseCinematicMotion() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (/jsdom/i.test(window.navigator?.userAgent ?? '')) return false;
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function parseOvercome(value: unknown): { title: string; text: string }[] {
  const entries = Array.isArray(value) ? value : typeof value === 'object' && value !== null
    ? Object.values(value as Record<string, unknown>)
    : [];

  return entries.flatMap((entry, index) => {
    if (typeof entry === 'string') {
      return entry.trim() ? [{ title: `Practice ${index + 1}`, text: entry.trim() }] : [];
    }
    if (Array.isArray(entry)) {
      return entry.flatMap((item, itemIndex) =>
        typeof item === 'string' && item.trim()
          ? [{ title: `Practice ${index + itemIndex + 1}`, text: item.trim() }]
          : []
      );
    }
    if (typeof entry === 'object' && entry !== null) {
      const record = entry as Record<string, unknown>;
      const title = ['title', 'name', 'heading', 'step'].find(key => typeof record[key] === 'string');
      const text = ['sub', 'description', 'text', 'body', 'content'].find(key => typeof record[key] === 'string');
      const titleText = title ? String(record[title]).trim() : '';
      const bodyText = text ? String(record[text]).trim() : '';
      if (titleText || bodyText) return [{ title: titleText || `Practice ${index + 1}`, text: bodyText }];
      const remaining = Object.values(record).filter((item): item is string => typeof item === 'string');
      if (remaining.length) return [{ title: remaining[0].trim() || `Practice ${index + 1}`, text: remaining.slice(1).join(' ') }];
    }
    return [];
  });
}

export const EmotionHealingPage: React.FC<Props> = props => (
  <TopicReader key={`${props.topicKind ?? 'emotion'}:${props.emotion.id}`} {...props} />
);

const INTRO_SECTIONS = [
  { title: 'Gita Wisdom', description: 'A guiding verse from Bhagavad Gita.', step: 0, icon: BookOpen },
  { title: 'Understanding', description: 'What the verse teaches about this emotion.', step: 1, icon: Sprout },
  { title: 'Real-Life Example', description: 'A practical situation and its lesson.', step: 2, icon: Scale },
  { title: 'Overcoming', description: 'Daily actions to transform this emotion.', step: 3, icon: Mountain },
  { title: 'Healing Mantra', description: 'A sacred chant for inner peace.', step: 4, icon: Check },
] as const;

function EmotionIntroCard({ section, index, emotionName, onOpen }: {
  section: typeof INTRO_SECTIONS[number];
  index: number;
  emotionName: string;
  onOpen: (step: number) => void;
}) {
  const cardRef = useRef<HTMLButtonElement>(null);
  const iconRef = useRef<HTMLSpanElement>(null);
  const [iconReady, setIconReady] = useState(false);
  const [descriptionReady, setDescriptionReady] = useState(false);
  const descriptionTimer = useRef<number | null>(null);
  const Icon = section.icon;
  const revealDescription = useCallback(() => {
    if (descriptionTimer.current !== null) window.clearTimeout(descriptionTimer.current);
    descriptionTimer.current = window.setTimeout(() => setDescriptionReady(true), 130);
  }, []);

  useLayoutEffect(() => () => {
    if (descriptionTimer.current !== null) window.clearTimeout(descriptionTimer.current);
  }, []);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    if (!canUseCinematicMotion()) {
      setIconReady(true);
      return;
    }
    const delay = 850 + index * 210;
    const tween = gsap.fromTo(card,
      { autoAlpha: 0, x: index % 2 === 0 ? -42 : 42 },
      {
        autoAlpha: 1,
        x: 0,
        duration: 0.82,
        delay: delay / 1000,
        ease: 'power3.out',
        onComplete: () => setIconReady(true),
      });
    return () => { tween.kill(); };
  }, [index, emotionName]);

  useLayoutEffect(() => {
    if (!iconReady || !iconRef.current) return;
    if (!canUseCinematicMotion()) return;
    const iconTween = gsap.fromTo(iconRef.current,
      { autoAlpha: 0.15, scale: 0.94 },
      { autoAlpha: 1, scale: 1, duration: 0.55, ease: 'power2.out' });
    return () => { iconTween.kill(); };
  }, [iconReady]);

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={() => onOpen(section.step)}
      aria-label={`Open ${section.title}`}
      className="emotion-intro-card flex min-h-[82px] w-full items-center gap-4 rounded-[16px] border border-[#d8b16a]/32 bg-[linear-gradient(100deg,#321d14_0%,#20140f_72%,#17100d_100%)] px-4 py-3 text-left shadow-[0_10px_24px_rgba(0,0,0,.18)] transition-[transform,border-color] duration-200 active:scale-[0.985] active:border-[#e0b85b]"
    >
      <span ref={iconRef} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#d8b16a]/24 text-[#dfb862]">
        <Icon className="h-6 w-6" strokeWidth={1.45} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        {iconReady ? (
          <span className="block font-cinzel text-[16px] font-bold text-[#f3dfa9]">
            <TextWizard variant="cinematic" text={section.title} onRevealed={revealDescription} />
          </span>
        ) : <span className="block font-cinzel text-[16px] font-bold text-[#f3dfa9] opacity-0">{section.title}</span>}
        {iconReady && descriptionReady ? (
          <span className="mt-1 block text-xs leading-5 text-[#cbb79d]">
            <TextWizard variant="cinematic" text={section.description} />
          </span>
        ) : <span className="mt-1 block text-xs leading-5 text-[#cbb79d] opacity-0">{section.description}</span>}
      </span>
      <ArrowRight className={`h-5 w-5 shrink-0 text-[#d8b16a]/75 transition-opacity duration-500 ${iconReady ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />
    </button>
  );
}

function TopicReader({ emotion, onBack, topicKind = 'emotion' }: Props) {
  const [view, setView] = useState<'intro' | 'step' | 'complete'>('intro');
  const [stepIndex, setStepIndex] = useState(0);
  const [stepMenuOpen, setStepMenuOpen] = useState(false);
  const stepMenuLock = useRef(false);
  const stepMenuButtonRef = useRef<HTMLButtonElement>(null);
  const floatingItemsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const introHeroRef = useRef<HTMLDivElement>(null);
  const stages = getReadingStages(emotion, topicKind);

  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [view, stepIndex]);

  useLayoutEffect(() => {
    if (view !== 'intro' || !introHeroRef.current) return;
    if (!canUseCinematicMotion()) return;
    const tween = gsap.fromTo(introHeroRef.current,
      { autoAlpha: 0, y: 14 },
      { autoAlpha: 1, y: 0, duration: 0.85, ease: 'power3.out' });
    return () => { tween.kill(); };
  }, [view, emotion.id]);

  useLayoutEffect(() => {
    if (!stepMenuOpen || view !== 'step') return;
    const items = floatingItemsRef.current.filter((item): item is HTMLButtonElement => Boolean(item));
    if (!canUseCinematicMotion()) return;
    const tween = gsap.fromTo(items,
      { autoAlpha: 0, y: 18, scale: 0.92 },
      { autoAlpha: 1, y: 0, scale: 1, duration: 0.48, stagger: 0.07, ease: 'power3.out' });
    if (stepMenuButtonRef.current) {
      gsap.fromTo(stepMenuButtonRef.current, { scale: 0.96 }, { scale: 1, duration: 0.35, ease: 'power2.out' });
    }
    return () => { tween.kill(); };
  }, [stepMenuOpen, view]);

  const closeStepMenu = (onClosed?: () => void) => {
    if (stepMenuLock.current) return;
    stepMenuLock.current = true;
    const items = floatingItemsRef.current.filter((item): item is HTMLButtonElement => Boolean(item));
    if (canUseCinematicMotion() && stepMenuOpen) {
      gsap.to(items, {
        autoAlpha: 0,
        y: 12,
        scale: 0.94,
        duration: 0.38,
        stagger: 0.04,
        ease: 'power2.in',
        onComplete: () => {
          setStepMenuOpen(false);
          stepMenuLock.current = false;
          onClosed?.();
        },
      });
    } else {
      setStepMenuOpen(false);
      stepMenuLock.current = false;
      onClosed?.();
    }
  };

  const toggleStepMenu = () => {
    if (stepMenuLock.current) return;
    if (stepMenuOpen) closeStepMenu();
    else {
      setStepMenuOpen(true);
    }
  };

  const selectFloatingStep = (nextStep: number) => {
    if (stepMenuLock.current) return;
    closeStepMenu(() => {
      if (nextStep !== stepIndex) setStepIndex(nextStep);
      setView('step');
    });
  };

  const beginJourney = () => {
    setStepIndex(0);
    setView('step');
  };

  const goBack = () => {
    if (view === 'complete') {
      setView('step');
      setStepIndex(4);
      return;
    }
    if (view === 'step') setView('intro');
  };

  if (view === 'intro') {
    return (
      <div className="no-scrollbar fixed inset-x-0 bottom-[100px] top-0 z-40 mx-auto max-w-lg overflow-y-auto bg-[radial-gradient(circle_at_top,#28180f_0%,#140d09_42%,#090706_100%)] text-[#f8ebd2]">
        <header className="relative z-20 flex h-[68px] items-center gap-3 px-5">
          <button type="button" onClick={onBack} aria-label="Back to Emotions & Healing" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#d8b16a]/25 bg-[#120b08]/45 text-[#e4bd72]">
            <ArrowLeft className="h-5 w-5" />
          </button>
        </header>

        <div ref={introHeroRef} className="relative mx-auto h-[280px] max-w-lg overflow-hidden">
          <img
            src="/em.png"
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-[center_44%]"
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,7,6,.08)_0%,rgba(9,7,6,.05)_42%,rgba(20,13,9,.78)_82%,#140d09_100%)]" />
          <div className="absolute inset-x-0 bottom-0 px-5 pb-4 text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-[#d8b16a]/35 bg-[#1b110b]/70 text-2xl text-[#dfb862]">☼</div>
            <h1 className="font-cinzel text-4xl font-bold text-[#f2dc9d] drop-shadow-[0_3px_14px_rgba(0,0,0,.8)]"><TextWizard variant="cinematic" text={emotion.name} /></h1>
          </div>
        </div>

        <main className="flex flex-col items-center px-5 pb-6 text-center">
          {emotion.tagline && <p className="mt-3 max-w-xs text-sm leading-6 text-[#cfbca2]"><TextWizard variant="cinematic" text={emotion.tagline} /></p>}
          <section className="mt-6 w-full max-w-sm space-y-3" aria-label="Emotion journey sections">
            {INTRO_SECTIONS.map((section, index) => (
              <EmotionIntroCard
                key={`${emotion.id}-${section.step}`}
                section={section}
                index={index}
                emotionName={emotion.name}
                onOpen={step => {
                  setStepIndex(step);
                  setView('step');
                }}
              />
            ))}
          </section>
        </main>
      </div>
    );
  }

  if (view === 'complete') {
    return (
      <div className="fixed inset-x-0 bottom-[100px] top-0 z-40 mx-auto max-w-lg overflow-y-auto bg-[radial-gradient(circle_at_top,#28180f_0%,#140d09_42%,#090706_100%)] px-5 text-center text-[#f8ebd2]">
        <header className="flex items-center gap-3 py-5 text-left">
          <button type="button" onClick={goBack} aria-label="Back to Emotions & Healing" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#d8b16a]/25 text-[#e4bd72]">
            <ArrowLeft className="h-5 w-5" />
          </button>
        </header>
        <main className="mx-auto flex min-h-[calc(100%-82px)] max-w-sm flex-col items-center justify-center pb-10">
          <span className="grid h-20 w-20 place-items-center rounded-full border border-[#d8b16a]/45 text-[#dfb862] shadow-[0_0_35px_rgba(216,177,106,.12)]"><Check className="h-9 w-9" /></span>
          <h1 className="mt-6 font-cinzel text-3xl font-bold text-[#f2dc9d]">Journey Complete</h1>
          <p className="mt-4 text-sm leading-7 text-[#cfbca2]">Carry this moment of clarity gently into the rest of your day.</p>
          <button type="button" onClick={onBack} aria-label="Return to emotion library" className="mt-9 h-12 w-full rounded-full border border-[#d8b16a]/55 bg-[linear-gradient(90deg,#71501f,#9a7130,#71501f)] text-sm font-bold text-[#fff1bd]">
            Return to Emotion Library
          </button>
        </main>
      </div>
    );
  }

  const stage = stages[stepIndex];
  const overcome = parseOvercome(emotion.how_to_overcome);
  const Icon = STEP_ICONS[stepIndex];

  return (
    <div className="healing-reader fixed inset-x-0 bottom-[100px] top-0 z-40 mx-auto max-w-lg bg-[radial-gradient(circle_at_top,#28180f_0%,#140d09_42%,#090706_100%)] text-[#f8ebd2]">
      <div className="flex h-full flex-col">
        <header className="shrink-0 px-5 pb-3 pt-4">
          <div className="flex items-center gap-3">
            <button type="button" onClick={goBack} aria-label="Back to emotion overview" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#d8b16a]/25 text-[#e4bd72]">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <span className="ml-auto text-xs text-[#cfbca2]">{stepIndex + 1} / 5</span>
          </div>
        </header>

        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-5 pb-24" key={`${emotion.id}:${stage.id}`}>
          <article className="mx-auto max-w-md pb-3 pt-3" aria-labelledby="healing-stage-title">
            <div className="mb-5 flex items-center justify-center gap-3">
              <Icon className="h-7 w-7 text-[#dfb862]" strokeWidth={1.4} />
              <h2 id="healing-stage-title" className="font-cinzel text-2xl font-bold text-[#f2dc9d] healing-heading-enter" aria-live="polite">
                {STEP_TITLES[stepIndex]}
              </h2>
            </div>

            {stepIndex === 0 && (
              <div className="space-y-5">
                {emotion.gita_sanskrit || emotion.gita_transliteration || emotion.gita_translation || emotion.gita_reference ? (
                  <SacredScrollSurface
                    horizontal
                    label={`${emotion.gita_reference || emotion.name} — Gita Wisdom`}
                    language="sa"
                  >
                    <p className="sacred-eyebrow">{emotion.gita_reference || 'Bhagavad Gita'} · Gita Wisdom</p>
                    {emotion.gita_sanskrit ? (
                      <div className="sacred-verse font-sanskrit">
                        {emotion.gita_sanskrit.split(/\r?\n/).map((line, index) => (
                          <span
                            className="sacred-line"
                            key={index}
                            style={{ '--line-delay': `${260 + index * 120}ms` } as React.CSSProperties}
                          >
                            {line || '\u00a0'}
                          </span>
                        ))}
                      </div>
                    ) : <p>Sanskrit text is not available for this emotion.</p>}
                    {emotion.gita_transliteration && (
                      <p className="sacred-transliteration" lang="sa-Latn">{emotion.gita_transliteration}</p>
                    )}
                    {emotion.gita_translation && (
                      <div className="sacred-prose mt-5">
                        <p>{emotion.gita_translation}</p>
                      </div>
                    )}
                    <div className="sacred-seal" aria-hidden="true">✧</div>
                  </SacredScrollSurface>
                ) : <EmptyContent name={emotion.name} />}
              </div>
            )}

            {stepIndex === 1 && (
              emotion.what_it_means
                ? <p className="text-[16px] leading-8 text-[#eadcc1] whitespace-pre-wrap">{emotion.what_it_means}</p>
                : <EmptyContent name={emotion.name} />
            )}

            {stepIndex === 2 && (
              emotion.example_text
                ? <p className="border-l border-[#d8b16a]/45 pl-5 text-[16px] leading-8 text-[#eadcc1] whitespace-pre-wrap">{emotion.example_text}</p>
                : <EmptyContent name={emotion.name} />
            )}

            {stepIndex === 3 && (
              overcome.length > 0
                ? <div className="space-y-5">
                    {overcome.map((item, index) => (
                      <section key={`${item.title}-${index}`} className="relative flex gap-4">
                        {index < overcome.length - 1 && <span className="absolute left-[17px] top-9 h-[calc(100%+20px)] w-px bg-[#d8b16a]/35" />}
                        <span className="z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#d8b16a]/55 bg-[#2a190f] text-sm font-bold text-[#dfb862]">{index + 1}</span>
                        <div className="pt-1">
                          <h3 className="font-cinzel text-sm font-bold text-[#e8c77e]">{item.title}</h3>
                          {item.text && <p className="mt-1 text-sm leading-7 text-[#cfbca2] whitespace-pre-wrap">{item.text}</p>}
                        </div>
                      </section>
                    ))}
                  </div>
                : <EmptyContent name={emotion.name} />
            )}

            {stepIndex === 4 && (
              <div className="space-y-5 text-center">
                {emotion.mantra_sanskrit ? <p lang="sa" className="font-sanskrit text-[24px] leading-[1.9] text-[#f2dc9d] whitespace-pre-wrap">{emotion.mantra_sanskrit}</p> : <EmptyContent name={emotion.name} />}
                {emotion.mantra_transliteration && <p lang="sa-Latn" className="text-sm italic leading-7 text-[#cfbca2] whitespace-pre-wrap">{emotion.mantra_transliteration}</p>}
                {emotion.mantra_meaning && <p className="rounded-2xl border border-[#d8b16a]/18 bg-[#1e130e]/55 px-4 py-4 text-sm leading-7 text-[#eadcc1] whitespace-pre-wrap">{emotion.mantra_meaning}</p>}
              </div>
            )}
          </article>
        </div>

        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[45] mx-auto h-0 max-w-lg">
          <div className="pointer-events-auto absolute right-5 bottom-[calc(116px+env(safe-area-inset-bottom))] flex flex-col-reverse items-end gap-2">
            {stepMenuOpen && FLOAT_STEPS.map(({ title, Icon }, index) => (
              <button
                ref={element => { floatingItemsRef.current[index] = element; }}
                key={title}
                type="button"
                data-floating-step={title}
                aria-label={`Open ${title}`}
                onClick={() => selectFloatingStep(index)}
                className={`flex min-h-11 items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs text-[#f1dda9] shadow-[0_6px_18px_rgba(0,0,0,.38)] transition-colors ${
                  index === stepIndex
                    ? 'border-[#edc875] bg-[#4b3520]/95'
                    : 'border-[#d8b16a]/45 bg-[#1b110b]/95'
                }`}
              >
                <span className="order-2 grid h-9 w-9 place-items-center rounded-full border border-[#d8b16a]/35 bg-[#24150f] text-[#dfb862]">
                  {Icon ? <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} /> : <span className="text-lg">ॐ</span>}
                </span>
                <span className="order-1 whitespace-nowrap">{title}</span>
              </button>
            ))}
            <button
              ref={stepMenuButtonRef}
              type="button"
              onClick={toggleStepMenu}
              aria-label={stepMenuOpen ? 'Close five-step menu' : 'Open five-step menu'}
              aria-expanded={stepMenuOpen}
              className="grid h-14 w-14 place-items-center rounded-full border border-[#d8b16a]/55 bg-[#24150f]/95 text-[#efc979] shadow-[0_8px_24px_rgba(0,0,0,.42),0_0_18px_rgba(223,184,98,.12)] backdrop-blur-md transition-[transform,border-color,box-shadow] duration-300 active:scale-95"
            >
              {stepMenuOpen
                ? <X className="h-6 w-6" aria-hidden="true" />
                : <Menu className="h-6 w-6" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function EmptyContent({ name }: { name: string }) {
  return <p className="py-8 text-center text-sm leading-7 text-[#bba98f]">Content for this section of {name} has not been published yet.</p>;
}
