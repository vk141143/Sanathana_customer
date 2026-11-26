import React, { useEffect, useState } from 'react';

interface SplashModalProps {
  onEnter: (mode: 'register' | 'login') => void;
}

export const SplashModal: React.FC<SplashModalProps> = ({ onEnter }) => {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    // Staggered entrance: bg(0) → title(1) → tagline(2) → buttons(3) → lotus(4)
    const timers = [
      setTimeout(() => setPhase(1), 300),
      setTimeout(() => setPhase(2), 900),
      setTimeout(() => setPhase(3), 1400),
      setTimeout(() => setPhase(4), 1900),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-end select-none overflow-hidden"
      style={{ background: '#0a0805' }}
    >
      {/* Background image */}
      <img
        src="/splash.png"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover object-top pointer-events-none"
        style={{ objectPosition: '50% 20%' }}
      />

      {/* Dark gradient overlay — bottom two-thirds for text readability */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(to bottom, rgba(0,0,0,0) 30%, rgba(5,3,1,0.55) 55%, rgba(5,3,1,0.88) 75%, rgba(5,3,1,0.97) 100%)',
        }}
      />

      {/* Content — sits above gradient */}
      <div
        className="relative z-10 h-full w-full flex flex-col items-center justify-between"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), clamp(24px, 6vh, 56px))',
          paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 16px)',
          boxSizing: 'border-box',
        }}
      >
        <div className="flex flex-col items-center text-center">
          {/* Centred lotus */}
          <div
            style={{
              opacity: phase >= 4 ? 0.75 : 0,
              transition: 'opacity 0.8s ease-out',
              marginBottom: '0.5rem',
            }}
          >
            <img
              src="/logo3.png"
              alt=""
              aria-hidden="true"
              style={{
                width: 80,
                height: 'auto',
                display: 'block',
              }}
            />
          </div>

          {/* HARIVED title */}
          <h1
            className="font-cinzel text-center tracking-[0.22em] select-none"
            style={{
              fontSize: 'clamp(2rem, 9vw, 3.25rem)',
              color: '#f2c377',
              textShadow: '0 0 32px rgba(242,195,119,0.55), 0 2px 8px rgba(0,0,0,0.8)',
              opacity: phase >= 1 ? 1 : 0,
              transform: phase >= 1 ? 'translateY(0)' : 'translateY(14px)',
              transition: 'opacity 0.7s ease-out, transform 0.7s ease-out',
              marginBottom: '0.5rem',
            }}
          >
            HARIVED
          </h1>

          {/* Tagline */}
          <p
            className="text-center font-garamond"
            style={{
              fontSize: 'clamp(0.95rem, 4vw, 1.15rem)',
              color: '#e8dcc8',
              maxWidth: '72vw',
              lineHeight: 1.55,
              opacity: phase >= 2 ? 1 : 0,
              transform: phase >= 2 ? 'translateY(0)' : 'translateY(10px)',
              transition: 'opacity 0.65s ease-out, transform 0.65s ease-out',
            }}
          >
            A journey of wisdom, values and spiritual growth.
          </p>
        </div>

        {/* Login + Register buttons */}
        <div
          className="flex flex-row gap-3 w-full justify-center px-6"
          style={{
            opacity: phase >= 3 ? 1 : 0,
            transform: phase >= 3 ? 'translateY(0)' : 'translateY(10px)',
            transition: 'opacity 0.6s ease-out, transform 0.6s ease-out',
            marginBottom: 24,
          }}
        >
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
              fontSize: '0.75rem',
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
              fontSize: '0.75rem',
              fontWeight: 700,
              boxShadow: '0 0 18px rgba(242,195,119,0.45)',
              minHeight: 44,
            }}
          >
            Register
          </button>
        </div>
      </div>
    </div>
  );
};
