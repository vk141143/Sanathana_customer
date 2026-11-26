import { useEffect, useState, type CSSProperties } from 'react';

export function TextWizard({ text, onRevealed, variant, active = true }: {
  text: string; onRevealed?: () => void; variant?: 'navigation'; active?: boolean;
}) {
  if (variant === 'navigation') return <span className="nav-wizard" data-active={active}>
    {Array.from(text).map((character, index) => <span key={index}
      style={{ '--character': index } as CSSProperties}>{character}</span>)}
  </span>;
  return <JourneyTextWizard text={text} onRevealed={onRevealed} />;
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
