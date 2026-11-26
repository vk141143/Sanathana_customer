import React, { useEffect, useRef } from 'react';
import { IntroAnimationController } from '../lib/IntroAnimationController';
import { INTRO_END_MS } from '../lib/introSequence';
export { INTRO_FRAMES, INTRO_FRAME_MS, INTRO_BUFFER_SIZE, INTRO_END_MS } from '../lib/introSequence';

export const TempleJourney: React.FC<{ onComplete: () => void }> = ({ onComplete }) => {
  const host = useRef<HTMLDivElement>(null);
  const complete = useRef(onComplete);
  complete.current = onComplete;
  useEffect(() => {
    if (!host.current) return;
    const element = host.current;
    let timer = 0;
    const controller = new IntroAnimationController(element, { onEnd: () => {
      element.style.transition = `opacity ${INTRO_END_MS}ms ease`;
      element.style.opacity = '0';
      timer = window.setTimeout(() => complete.current(), INTRO_END_MS);
    } });
    element.style.opacity = '1';
    controller.play();
    return () => { window.clearTimeout(timer); controller.destroy(); };
  }, []);
  return <div ref={host} aria-hidden="true" style={{position:'fixed', inset:0, zIndex:200, background:'#000', overflow:'hidden'}} />;
};
