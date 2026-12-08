import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { UserProfile, NavTab } from '../types';
import { cache } from '../lib/cache';
import { publicContent } from '../lib/publicContentCache';
import { ContentSkeleton } from './ContentSkeleton';
import { supabase } from '../lib/supabase';
import { countUnreadCustomerNotifications, listAllCustomerNotificationIds } from '../services/customerNotifications';
import { startHomeNotificationRefresh } from '../lib/homeNotificationRefresh';
const InnerFlameGateway = lazy(() => import('./InnerFlameGateway').then(m => ({ default: m.InnerFlameGateway })));
import { HomeHeroSequence } from './HomeHeroSequence';
import type { HomeRevealPhase } from '../lib/homeHeroSession';

interface ContinueReadingInfo {
  scriptureName: string;
  chapterTitle: string;
  chapterNumber: number;
  verseNumber: number;
  slokaCount: number;
  coverImageUrl: string;
}

interface HomeViewProps {
  user: UserProfile;
  streakDays: number;
  onTabChange: (tab: NavTab) => void;
  onOpenGratitudeModal: () => void;
  onOpenChantingExperience: () => void;
  readingProgress?: { scripture_id: string; chapter_id: string; verse_number: number; language: string } | null;
  playInitialHeroAnimation: boolean;
  initialRevealPhase: HomeRevealPhase;
  onHeroAnimationStarted: () => void;
  onRevealComplete: () => void;
}

interface DailyQuote {
  title: string;
  sanskrit: string;
  source: string;
}

const SEEN_KEY = 'sanatana_seen_notif_ids';
const getSeenIds = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); }
};

// ── Main HomeView ─────────────────────────────────────────────────────────────
export const HomeView: React.FC<HomeViewProps> = ({
  user,
  streakDays,
  onTabChange,
  onOpenGratitudeModal,
  onOpenChantingExperience,
  readingProgress,
  playInitialHeroAnimation,
  initialRevealPhase,
  onHeroAnimationStarted,
  onRevealComplete,
}) => {
  const [runHeroAnimation] = useState(playInitialHeroAnimation);
  const [revealPhase, setRevealPhase] = useState<HomeRevealPhase>(
    initialRevealPhase === 'pending' ? 'revealing' : initialRevealPhase
  );
  const quoteKey = `home_quote_${new Date().toISOString().slice(0, 10)}`;
  const [dailyQuote, setDailyQuote] = useState<DailyQuote | null>(() => cache.get<DailyQuote>(quoteKey));
  const [quoteError, setQuoteError] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(() => cache.get(quoteKey) === null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [continueReading, setContinueReading] = useState<ContinueReadingInfo | null>(null);
  const [showExplanationModal, setShowExplanationModal] = useState(false);
  const [heroBannerImage, setHeroBannerImage] = useState<string | null>(null);
  const homeRevealed = revealPhase !== 'pending';
  const revealCompletedRef = useRef(!playInitialHeroAnimation || initialRevealPhase === 'settled');

  useEffect(() => {
    if (runHeroAnimation) onHeroAnimationStarted();
  }, [onHeroAnimationStarted, runHeroAnimation]);

  const completeHomeReveal = useCallback(() => {
    if (revealCompletedRef.current) return;
    revealCompletedRef.current = true;
    setRevealPhase('revealing');
    onRevealComplete();
  }, [onRevealComplete]);

  const fetchQuote = useCallback(async () => {
    setQuoteError(false);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const quote = await publicContent<DailyQuote | null>(`home_quote_${today}`, async () => {
        const scheduled = await supabase.from('quote_schedules').select('title, sloka, source')
          .eq('status', 'published').eq('scheduled_date', today)
          .order('scheduled_datetime', { ascending: false }).limit(1).maybeSingle();
        if (scheduled.error) throw scheduled.error;
        if (scheduled.data) return { title: scheduled.data.title, sanskrit: scheduled.data.sloka, source: scheduled.data.source ?? '' };
        const result = await supabase.from('daily_quotes').select('title, sanskrit, source').eq('is_active', true).limit(1).maybeSingle();
        if (result.error) throw result.error;
        return result.data;
      });
      setDailyQuote(quote);
    } catch { setQuoteError(true); }
    finally { setQuoteLoading(false); }
  }, []);

  useEffect(() => {
    // Decorative remote content cannot gate the bundled Krishna sequence.
    let active = true;
    void publicContent('home_banner', async () => {
      const result = await supabase.from('banner_images').select('image_url').eq('is_active', true).limit(1).maybeSingle();
      if (result.error) throw result.error;
      return result.data?.image_url ?? '';
    }).then(url => { if (active) setHeroBannerImage(url); }).catch(() => {});

    fetchQuote();
    const stopNotificationRefresh = startHomeNotificationRefresh(
      () => countUnreadCustomerNotifications([...getSeenIds()]),
      count => setUnreadCount(count),
      error => console.error('[notifications] Unread count could not be refreshed:', error),
    );
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchQuote();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      stopNotificationRefresh();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [completeHomeReveal, fetchQuote, user.id]);

  useEffect(() => {
    if (!readingProgress?.scripture_id || !readingProgress?.chapter_id) {
      setContinueReading(null);
      return;
    }
    Promise.all([
      supabase.from('scriptures').select('name, cover_image_url').eq('id', readingProgress.scripture_id).maybeSingle(),
      supabase.from('chapters').select('title, chapter_number, sloka_count').eq('id', readingProgress.chapter_id).maybeSingle(),
    ]).then(([sRes, cRes]) => {
      if (sRes.data && cRes.data) {
        setContinueReading({
          scriptureName: sRes.data.name,
          chapterTitle: cRes.data.title,
          chapterNumber: cRes.data.chapter_number,
          verseNumber: readingProgress.verse_number,
          slokaCount: cRes.data.sloka_count || 1,
          coverImageUrl: sRes.data.cover_image_url || '',
        });
      }
    });
  }, [readingProgress?.scripture_id, readingProgress?.chapter_id, readingProgress?.verse_number]);

  const handleLotusAction = (id: string) => {
    switch (id) {
      case 'meditate': onTabChange('meditation'); break;
      case 'chant': onOpenChantingExperience(); break;
      case 'gratitude': onOpenGratitudeModal(); break;
      case 'read': onTabChange('library'); break;
      case 'music': onTabChange('music'); break;
      case 'sadhana': onTabChange('sadhana'); break;
    }
  };

  return (
    <div
      className="home-view min-h-screen bg-[#080604] text-[#e5e7eb] font-garamond pb-28 tablet-page max-w-md mx-auto relative select-none overflow-x-hidden"
      data-home-reveal={revealPhase}
    >

      {/* ── KRISHNA HERO ─────────────────────────────────────────────────── */}
      <section
        className="relative w-full overflow-hidden"
        style={{ height: '62vh', minHeight: 380, maxHeight: 560 }}
      >
        {/* Hero banner from Supabase */}
        <div className="absolute inset-0">
          <HomeHeroSequence
            finalImageUrl={heroBannerImage ?? ''}
            onComplete={completeHomeReveal}
            playAnimation={runHeroAnimation}
          />
        </div>
        <div className="home-divine-glow" aria-hidden="true" />

        {/* Cinematic vignette edges */}
        <div className="absolute inset-0 pointer-events-none" style={{
          background: 'radial-gradient(ellipse at 50% 40%, transparent 40%, rgba(4,3,2,0.55) 100%)',
        }} />
        {/* Left dark edge */}
        <div className="absolute inset-y-0 left-0 w-16 pointer-events-none"
          style={{ background: 'linear-gradient(to right, rgba(4,3,2,0.7), transparent)' }} />
        {/* Right dark edge */}
        <div className="absolute inset-y-0 right-0 w-16 pointer-events-none"
          style={{ background: 'linear-gradient(to left, rgba(4,3,2,0.7), transparent)' }} />
        {/* Bottom fade into page */}
        <div className="absolute bottom-0 left-0 right-0 h-40 pointer-events-none"
          style={{ background: 'linear-gradient(to bottom, transparent, rgba(8,6,4,0.92) 80%, #080604)' }} />
        {/* Top fade for header */}
        <div className="absolute top-0 left-0 right-0 h-28 pointer-events-none"
          style={{ background: 'linear-gradient(to bottom, rgba(4,3,2,0.75), transparent)' }} />

        {/* ── TOP HEADER ─────────────────────────────────────────────────── */}
        <header
          className="home-reveal-hidden home-reveal-header absolute top-0 left-0 right-0 z-30 flex items-center justify-between px-5 home-header-inset pb-3"
          aria-hidden={!homeRevealed}
          ref={element => {
            if (element) element.inert = !homeRevealed;
          }}
        >
          {/* Om symbol */}
          <button
            onClick={() => onTabChange('profile')}
            className="home-reveal-logo flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
          >
            <img
              src="/logo3.png"
              alt="Harived"
              style={{
                width: 36,
                height: 36,
                objectFit: 'contain',
                borderRadius: '8px',
                filter: 'drop-shadow(0 0 8px rgba(242,195,119,0.5))',
                
              }}
            />
          </button>

          {/* Center title */}
          <div className="flex flex-col items-center">
            <span
              className="home-reveal-title font-cinzel font-bold tracking-[0.22em]"
              style={{
                fontSize: 'var(--font-body)',
                background: 'linear-gradient(135deg, #f2c377 0%, #d4a85f 60%, #b98d28 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                filter: 'drop-shadow(0 1px 6px rgba(212,168,95,0.4))',
              }}
            >
              {'Harived'.split('').map((letter, index) => (
                <span
                  key={`${letter}-${index}`}
                  className="home-title-letter"
                  style={{ animationDelay: `${index * 65}ms` }}
                >
                  {letter}
                </span>
              ))}
            </span>
            <span
              className="home-reveal-subtitle text-[#a6834d]/70 tracking-widest"
              style={{ fontSize: 'var(--font-meta)', letterSpacing: '0.18em' }}
            >
              YOUR JOURNEY WITHIN
            </span>
          </div>

          {/* Notification */}
          <button
            onClick={() => {
              void (async () => {
                try {
                  const ids = await listAllCustomerNotificationIds();
                  const seen = getSeenIds();
                  ids.forEach(id => seen.add(id));
                  localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
                  setUnreadCount(0);
                } catch (error) {
                  console.error('[notifications] Could not mark notifications as seen:', error);
                } finally {
                  onTabChange('notifications');
                }
              })();
            }}
            className="home-reveal-bell relative p-1 active:scale-90 transition-transform"
            style={{ color: '#d4a85f' }}
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
            </svg>
            {unreadCount > 0 && (
              <span className="absolute top-0 right-0 min-w-[16px] h-[16px] bg-red-500 rounded-full flex items-center justify-center text-white font-bold"
                style={{ fontSize: 'var(--font-meta)', padding: '0 3px' }}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </header>

        <Suspense fallback={null}><InnerFlameGateway onAction={handleLotusAction} revealPending={!homeRevealed} /></Suspense>
      </section>

      {/* ── TODAY'S VERSE ─────────────────────────────────────────────────── */}
      <section className="px-5 mt-2">
        <div
          className="home-reveal-hidden home-verse-reveal relative overflow-hidden rounded-2xl"
          aria-hidden={!homeRevealed}
          ref={element => {
            if (element) element.inert = !homeRevealed;
          }}
          style={{
            background: 'linear-gradient(135deg, rgba(26,18,10,0.95) 0%, rgba(14,10,6,0.98) 100%)',
            border: '1px solid rgba(212,168,95,0.12)',
            boxShadow: '0 2px 24px rgba(0,0,0,0.4)',
          }}
        >
          {/* Gold left accent */}
          <div className="home-verse-accent absolute left-0 top-4 bottom-4 w-[2px] rounded-full"
            style={{ background: 'linear-gradient(to bottom, transparent, #d4a85f, transparent)' }} />

          <div className="px-6 py-5">
            <div className="flex items-center justify-between mb-4">
              <span className="home-verse-label font-cinzel text-[#a6834d] tracking-widest" style={{ fontSize: 'var(--font-meta)', letterSpacing: '0.2em' }}>
                TODAY'S VERSE
              </span>
              <button
                onClick={() => setShowExplanationModal(true)}
                className="home-verse-bookmark active:scale-90 transition-transform"
                style={{ color: 'rgba(212,168,95,0.5)' }}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                  <path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>

            <div className="home-verse-content">
              {quoteLoading ? (
                <ContentSkeleton kind="quote" />
              ) : quoteError && !dailyQuote ? (
                <div role="alert"><p>Unable to load today's verse.</p><button onClick={() => { setQuoteLoading(true); void fetchQuote(); }}>Retry</button></div>
              ) : (
                <>
                  <p
                    className="text-center text-white/90 leading-loose mb-1 whitespace-pre-line"
                    style={{
                      fontFamily: "'Noto Serif Devanagari', serif",
                      fontSize: 20,
                      textShadow: '0 0 20px rgba(212,168,95,0.15)',
                    }}
                  >
                    {dailyQuote?.sanskrit ?? ''}
                  </p>
                  <div className="flex items-center justify-center gap-3 mt-4 mb-1">
                    <div className="h-px flex-1" style={{ background: 'linear-gradient(to right, transparent, rgba(212,168,95,0.3))' }} />
                    <span className="text-[#a6834d]/70 font-cinzel" style={{ fontSize: 'var(--font-meta)', letterSpacing: '0.12em' }}>
                      {dailyQuote?.source || ''}
                    </span>
                    <div className="h-px flex-1" style={{ background: 'linear-gradient(to left, transparent, rgba(212,168,95,0.3))' }} />
                  </div>
                  <button
                    onClick={() => setShowExplanationModal(true)}
                    className="w-full flex items-center justify-center gap-2 mt-4 group"
                    style={{ color: 'rgba(212,168,95,0.7)', fontSize: 'var(--font-meta)', letterSpacing: '0.16em' }}
                  >
                    <span className="font-cinzel group-hover:text-[#d4a85f] transition-colors">READ THE WISDOM</span>
                    <svg className="w-3 h-3 group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                      <path d="M14 5l7 7m0 0l-7 7m7-7H3" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── SADHANA PROGRESS ──────────────────────────────────────────────── */}
      <section
        className="home-reveal-hidden home-sadhana-reveal px-5 mt-5"
        aria-hidden={!homeRevealed}
        ref={element => {
          if (element) element.inert = !homeRevealed;
        }}
      >
        <div
          className="rounded-2xl overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, rgba(22,15,8,0.97) 0%, rgba(12,8,4,0.99) 100%)',
            border: '1px solid rgba(212,168,95,0.1)',
          }}
        >
          <div className="px-5 pt-5 pb-4">
            <div className="flex items-center justify-between mb-4">
              <span className="font-cinzel text-[#a6834d] tracking-widest" style={{ fontSize: 'var(--font-meta)', letterSpacing: '0.2em' }}>
                YOUR JOURNEY
              </span>
              <button
                onClick={() => onTabChange('sadhana')}
                className="font-cinzel text-[#d4a85f] flex items-center gap-1 active:scale-95 transition-transform"
                style={{ fontSize: 'var(--font-meta)', letterSpacing: '0.14em' }}
              >
                CONTINUE SADHANA
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                  <path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>

            {/* Progress bar */}
            <div className="mb-4">
              <div className="flex justify-between items-baseline mb-2">
                <span className="font-cinzel text-[#d4a85f] font-bold" style={{ fontSize: 22 }}>
                  {streakDays > 0 ? `${Math.min(streakDays * 4, 100)}%` : '0%'}
                </span>
                <span className="text-white/30" style={{ fontSize: 'var(--font-meta)' }}>COMPLETE</span>
              </div>
              <div className="w-full h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${Math.min(streakDays * 4, 100)}%`,
                    background: 'linear-gradient(to right, #b98d28, #f2c377)',
                    boxShadow: '0 0 8px rgba(212,168,95,0.4)',
                  }}
                />
              </div>
            </div>

            {/* Practice items */}
            <div className="space-y-2.5">
              {[
                { label: 'Meditation', done: streakDays > 0 },
                { label: 'Japa', done: streakDays > 1 },
                { label: 'Scripture', done: !!readingProgress },
                { label: 'Gratitude', done: false },
              ].map(item => (
                <div key={item.label} className="flex items-center justify-between">
                  <span className="text-white/50" style={{ fontSize: 'var(--font-caption)' }}>{item.label}</span>
                  <div
                    className="flex items-center justify-center rounded-full"
                    style={{
                      width: 18,
                      height: 18,
                      background: item.done ? 'rgba(212,168,95,0.15)' : 'transparent',
                      border: item.done ? '1px solid rgba(212,168,95,0.5)' : '1px solid rgba(255,255,255,0.12)',
                    }}
                  >
                    {item.done && (
                      <svg className="w-2.5 h-2.5" fill="none" stroke="#d4a85f" viewBox="0 0 24 24" strokeWidth="2.5">
                        <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── CONTINUE READING ──────────────────────────────────────────────── */}
      {continueReading && (
        <section
          className="home-reveal-hidden home-content-reveal home-continue-reading px-5 mt-5"
          aria-hidden={!homeRevealed}
          ref={element => {
            if (element) element.inert = !homeRevealed;
          }}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="font-cinzel text-white/40 tracking-widest" style={{ fontSize: 'var(--font-meta)', letterSpacing: '0.2em' }}>
              CONTINUE READING
            </span>
            <button onClick={() => onTabChange('library')} className="text-[#d4a85f]/60 font-cinzel" style={{ fontSize: 'var(--font-meta)' }}>
              SEE ALL →
            </button>
          </div>
          <div
            onClick={() => onTabChange('library')}
            className="flex overflow-hidden rounded-xl cursor-pointer active:scale-[0.99] transition-transform"
            style={{
              height: 88,
              background: 'rgba(18,12,6,0.95)',
              border: '1px solid rgba(212,168,95,0.1)',
            }}
          >
            <div className="w-24 relative flex-shrink-0">
              {continueReading.coverImageUrl
                ? <img src={continueReading.coverImageUrl} alt="" className="w-full h-full object-cover" />
                : <div className="w-full h-full" style={{ background: 'rgba(30,20,10,1)' }} />
              }
              <div className="absolute inset-0" style={{ background: 'linear-gradient(to right, transparent, rgba(18,12,6,0.6))' }} />
            </div>
            <div className="flex-1 px-4 py-3 flex flex-col justify-between">
              <div>
                <p className="font-cinzel text-white/90 font-bold leading-tight" style={{ fontSize: 'var(--font-caption)' }}>
                  {continueReading.scriptureName}
                </p>
                <p className="text-white/40 mt-0.5" style={{ fontSize: 'var(--font-meta)' }}>
                  Ch. {continueReading.chapterNumber} · {continueReading.chapterTitle}
                </p>
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-white/30" style={{ fontSize: 'var(--font-meta)' }}>
                    {Math.round((continueReading.verseNumber / continueReading.slokaCount) * 100)}%
                  </span>
                  <span className="font-cinzel text-[#d4a85f]" style={{ fontSize: 'var(--font-meta)' }}>RESUME →</span>
                </div>
                <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.round((continueReading.verseNumber / continueReading.slokaCount) * 100)}%`,
                      background: 'linear-gradient(to right, #b98d28, #f2c377)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── DISCOVER ──────────────────────────────────────────────────────── */}
      <section
        className="home-reveal-hidden home-content-reveal home-discover mt-8 pb-4"
        aria-hidden={!homeRevealed}
        ref={element => {
          if (element) element.inert = !homeRevealed;
        }}
      >
        <div className="px-5 mb-4">
          <span className="font-cinzel text-white/40 tracking-widest" style={{ fontSize: 'var(--font-meta)', letterSpacing: '0.2em' }}>
            DISCOVER
          </span>
        </div>
        <div className="flex gap-3 px-5 overflow-x-auto no-scrollbar pb-2">
          {[
            {
              label: 'SACRED MUSIC',
              sub: 'Divine melodies',
              action: () => onTabChange('music'),
              color: 'from-[#1a0e06] to-[#0a0604]',
              accent: '#d4a85f',
            },
            {
              label: 'FESTIVALS',
              sub: 'Upcoming sacred days',
              action: () => onTabChange('festivals'),
              color: 'from-[#0e1206] to-[#060a04]',
              accent: '#8fba5a',
            },
            {
              label: 'HEALING',
              sub: 'Inner journey',
              action: () => onTabChange('explore'),
              color: 'from-[#0e0612] to-[#060408]',
              accent: '#a07ad4',
            },
            {
              label: 'LIBRARY',
              sub: 'Sacred wisdom',
              action: () => onTabChange('library'),
              color: 'from-[#120a06] to-[#080604]',
              accent: '#d4a85f',
            },
          ].map(card => (
            <button
              key={card.label}
              type="button"
              onClick={card.action}
              className={`flex-shrink-0 rounded-2xl bg-gradient-to-br ${card.color} flex flex-col justify-end p-4 active:scale-95 transition-transform`}
              style={{
                width: 140,
                height: 100,
                border: `1px solid ${card.accent}18`,
                boxShadow: `0 2px 16px rgba(0,0,0,0.4)`,
              }}
            >
              <div className="h-px w-8 mb-2 rounded-full" style={{ background: card.accent, opacity: 0.5 }} />
              <p className="font-cinzel font-bold text-left leading-tight" style={{ fontSize: 'var(--font-meta)', color: card.accent, letterSpacing: '0.1em' }}>
                {card.label}
              </p>
              <p className="text-left mt-0.5" style={{ fontSize: 'var(--font-meta)', color: 'rgba(255,255,255,0.35)' }}>
                {card.sub}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* ── EXPLANATION MODAL ─────────────────────────────────────────────── */}
      {showExplanationModal && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-5"
          style={{ background: 'rgba(0,0,0,0.88)', backdropFilter: 'blur(12px)' }}>
          <div className="tablet-dialog w-full max-w-sm rounded-2xl p-6 relative"
            style={{ background: 'rgba(18,12,6,0.98)', border: '1px solid rgba(212,168,95,0.2)' }}>
            <div className="flex justify-between items-start mb-5">
              <div>
                <span className="font-cinzel text-[#a6834d] tracking-widest" style={{ fontSize: 'var(--font-meta)' }}>
                  {dailyQuote?.source || 'DAILY VERSE'}
                </span>
                <h3 className="font-cinzel text-[#d4a85f] font-bold mt-1" style={{ fontSize: 'var(--font-reading)' }}>
                  {dailyQuote?.title || ''}
                </h3>
              </div>
              <button onClick={() => setShowExplanationModal(false)} className="text-[#a6834d] hover:text-white text-lg leading-none">✕</button>
            </div>
            <p className="text-center text-white/85 leading-loose mb-4 whitespace-pre-line"
              style={{ fontFamily: "'Noto Serif Devanagari', serif", fontSize: 18 }}>
              {dailyQuote?.sanskrit || ''}
            </p>
            <p className="text-[#a6834d]/70 text-sm italic mb-5">
              {dailyQuote?.source ? `— ${dailyQuote.source}` : ''}
            </p>
            <button
              onClick={() => { setShowExplanationModal(false); onTabChange('library'); }}
              className="w-full py-3 rounded-xl font-cinzel font-bold text-[#0d0804] tracking-widest"
              style={{ fontSize: 'var(--font-meta)', background: 'linear-gradient(135deg, #d4a85f, #b98d28)' }}
            >
              OPEN FULL CHAPTER
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
