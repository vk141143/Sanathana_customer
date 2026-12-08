import React, { useCallback, useEffect, useRef, useState } from 'react';
import { startSplash, SPLASH_FRAMES, SPLASH_LOGO } from '../lib/splashTimeline';
import './splash.css';

interface SplashModalProps {
  onEnter: (mode: 'register' | 'login') => void;
}

export const SplashModal: React.FC<SplashModalProps> = ({ onEnter }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const completed = useRef(false);
  const [assetError, setAssetError] = useState('');
  const initializeActions = useCallback((element: HTMLDivElement | null) => { if (element) element.inert = true; }, []);
  useEffect(() => startSplash(rootRef.current!, completed, setAssetError), []);
  return (
    <div ref={rootRef} className="harived-splash" data-stage="loading" style={{ backgroundImage: `url("${SPLASH_FRAMES[0]}")` }}>
      <canvas className="splash-background" aria-hidden="true" />
      <div className="splash-brand">
        <div className="splash-lotus" aria-hidden="true">
          <img className="splash-bloom" alt="" />
          <img className="splash-static" src={SPLASH_LOGO} alt="" />
        </div>
        <h1 className="splash-wordmark font-cinzel" aria-label="HARIVED">
          {'HARIVED'.split('').map((letter, index) => <span key={index} aria-hidden="true" data-letter={index}>{letter}</span>)}
        </h1>
      </div>
      {assetError && <p className="splash-error" role="status">{assetError}</p>}
      <div className="splash-actions flex flex-row gap-3 w-full justify-center px-6" aria-hidden="true" ref={initializeActions}>
          {/* Login — outlined */}
          <button
            onClick={() => onEnter('login')}
            className="flex-1 font-label-sm uppercase tracking-widest"
            style={{
              maxWidth: 160,
              padding: '0.75rem 1rem',
              borderRadius: 999,
              border: '1.5px solid rgba(242,195,119,0.6)',
              background: 'rgba(10,8,5,0.55)',
              color: '#f2c377',
              fontSize: 'var(--font-caption)',
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
              minHeight: 44,
            }}
          >
            Login
          </button>

          {/* Register — golden gradient */}
          <button
            onClick={() => onEnter('register')}
            className="flex-1 font-label-sm uppercase tracking-widest"
            style={{
              maxWidth: 160,
              padding: '0.75rem 1rem',
              borderRadius: 999,
              border: 'none',
              background: 'linear-gradient(135deg, #f2c377 0%, #c9922a 55%, #a06c10 100%)',
              color: '#1a0f00',
              fontSize: 'var(--font-caption)',
              fontWeight: 700,
              boxShadow: '0 0 18px rgba(242,195,119,0.45)',
              minHeight: 44,
            }}
          >
            Register
          </button>
      </div>
    </div>
  );
};
