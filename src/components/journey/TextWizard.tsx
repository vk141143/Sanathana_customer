import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import gsap from 'gsap';

export function TextWizard({ text, onRevealed, variant, active = true, delay = 0, duration = 0.72 }: {
  text: string; onRevealed?: () => void; variant?: 'navigation' | 'cinematic'; active?: boolean; delay?: number; duration?: number;
}) {
  if (variant === 'navigation') return <span className="nav-wizard" data-active={active}>
    {Array.from(text).map((character, index) => <span key={index}
      style={{ '--character': index } as CSSProperties}>{character}</span>)}
  </span>;
  if (variant === 'cinematic') return <CinematicTextReveal text={text} onRevealed={onRevealed} delay={delay} duration={duration} />;
  return <JourneyTextWizard text={text} onRevealed={onRevealed} />;
}

function CinematicTextReveal({ text, onRevealed, delay = 0, duration = 0.72 }: { text: string; onRevealed?: () => void; delay?: number; duration?: number }) {
  const clipRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = clipRef.current;
    if (!element) return;
    const reduced = typeof window !== 'undefined'
      && (/jsdom/i.test(window.navigator?.userAgent ?? '') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (reduced) {
      element.style.clipPath = 'inset(0 0 0 0)';
      element.style.filter = 'blur(0px)';
      element.style.opacity = '1';
      element.style.transform = 'none';
      element.style.textShadow = 'none';
      onRevealed?.();
      return;
    }
    const tween = gsap.fromTo(element,
      { clipPath: 'inset(0 100% 0 0)', opacity: 0.72, filter: 'blur(6px)', x: -10, textShadow: '0 0 0 rgba(223,184,98,0)' },
      {
        clipPath: 'inset(0 0% 0 0)',
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        textShadow: '0 0 12px rgba(223,184,98,.24)',
        delay,
        duration,
        ease: 'power3.out',
        onComplete: () => {
          gsap.set(element, { textShadow: 'none' });
          onRevealed?.();
        },
      });
    return () => { tween.kill(); };
  }, [text, onRevealed, delay, duration]);
  return (
    <span ref={clipRef} aria-label={text} className="cinematic-text-reveal block" style={{ willChange: 'clip-path, filter, transform, opacity' }}>
      {text}
    </span>
  );
}

function JourneyTextWizard({ text, onRevealed }: { text: string; onRevealed?: () => void }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    setCount(0);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setCount(text.length); onRevealed?.(); return;
    }
    let current = 0;
    const timer = window.setInterval(() => {
      current++;
      setCount(current);
      if (current >= text.length) { window.clearInterval(timer); onRevealed?.(); }
    }, 45);
    return () => window.clearInterval(timer);
  }, [text, onRevealed]);
  return <span aria-label={text} className="journey-wizard"><span aria-hidden="true">{text.slice(0, count)}</span></span>;
}
