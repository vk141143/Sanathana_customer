import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, Bookmark, ChevronRight, LogOut, MessageCircle, Pencil, Trash2, UserRound } from 'lucide-react';
import gsap from 'gsap';
import type { UserProfile, NavTab, Verse } from '../types';
import { ContactView } from './ContactView';
import { useAndroidBackHandler } from '../lib/androidBack';
import { TextWizard } from './journey/TextWizard';

interface ProfileViewProps {
  user: UserProfile;
  verses: Verse[];
  onTabChange: (tab: NavTab) => void;
  onSignOut: () => void | Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onRemoveBookmark: (verseId: string) => void;
}

type ProfileScreen = 'profile' | 'bookmarks' | 'contact' | 'signout' | 'delete-account';

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  verses,
  onSignOut,
  onDeleteAccount,
  onRemoveBookmark,
}) => {
  const [screen, setScreen] = useState<ProfileScreen>('profile');
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const transitionBusy = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const sweepRefs = useRef<Array<HTMLDivElement | null>>([]);
  const transitionTimeline = useRef<gsap.core.Timeline | null>(null);
  const unlockTimer = useRef<number | null>(null);
  const screenRef = useRef(screen);
  const previousScreen = useRef(screen);

  const transitionTo = (nextScreen: ProfileScreen, direction: 'forward' | 'reverse' = 'forward') => {
    if (transitionBusy.current || nextScreen === screenRef.current) return;
    transitionBusy.current = true;
    const content = contentRef.current;
    const [champagne, bronze] = sweepRefs.current;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!content || !champagne || !bronze || reducedMotion) {
      screenRef.current = nextScreen;
      setScreen(nextScreen);
      transitionBusy.current = false;
      return;
    }

    if (unlockTimer.current !== null) {
      window.clearTimeout(unlockTimer.current);
      unlockTimer.current = null;
    }

    transitionTimeline.current?.kill();
    const forward = direction === 'forward';
    gsap.set(champagne, { xPercent: forward ? 0 : 100, opacity: 0 });
    gsap.set(bronze, { xPercent: forward ? 0 : -100, opacity: 0 });
    const timeline = gsap.timeline({
      onComplete: () => {
        unlockTimer.current = window.setTimeout(() => {
          transitionBusy.current = false;
          unlockTimer.current = null;
        }, 1400);
      },
    });
    transitionTimeline.current = timeline;

    timeline
      .to([champagne, bronze], { opacity: 0.8, duration: 0.2, ease: 'sine.out' }, 0)
      .to(champagne, {
        xPercent: forward ? 100 : 0,
        duration: 0.96,
        ease: 'power1.inOut',
      }, 0)
      .to(bronze, {
        xPercent: forward ? -100 : 0,
        duration: 0.96,
        ease: 'power1.inOut',
      }, 0)
      .to(content, {
        autoAlpha: 0,
        scale: 0.99,
        filter: 'blur(1px)',
        duration: 0.18,
        ease: 'power1.inOut',
      }, 0.38)
      .to([champagne, bronze], {
        opacity: 0,
        duration: 0.22,
        ease: 'sine.inOut',
      }, 0.74);

    timeline
      .call(() => {
        screenRef.current = nextScreen;
        setScreen(nextScreen);
      }, [], 0.98);
  };
  useAndroidBackHandler(() => {
    if (screen === 'profile') return false;
    transitionTo('profile', 'reverse');
    return true;
  }, screen !== 'profile', 700);

  useLayoutEffect(() => {
    if (previousScreen.current === screen) return;
    previousScreen.current = screen;
    const content = contentRef.current;
    if (!content) return;

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      gsap.set(content, { clearProps: 'opacity,visibility,transform,filter' });
      return;
    }

    const reveal = gsap.fromTo(
      content,
      { autoAlpha: 0, y: 8, scale: 0.99, filter: 'blur(1px)' },
      {
        autoAlpha: 1,
        y: 0,
        scale: 1,
        filter: 'blur(0px)',
        duration: 0.28,
        ease: 'power2.out',
      },
    );
    return () => { reveal.kill(); };
  }, [screen]);

  useEffect(() => () => {
    transitionTimeline.current?.kill();
    if (unlockTimer.current !== null) window.clearTimeout(unlockTimer.current);
  }, []);

  const returnToProfile = () => transitionTo('profile', 'reverse');
  const showScreen = (nextScreen: ProfileScreen) => {
    if (nextScreen === 'signout') setSignOutError('');
    if (nextScreen === 'delete-account') {
      setDeleteConfirmed(false);
      setDeleteError('');
    }
    transitionTo(nextScreen, 'forward');
  };

  const confirmSignOut = async () => {
    if (signOutBusy) return;
    setSignOutBusy(true);
    setSignOutError('');
    try {
      await onSignOut();
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : 'Unable to sign out. Please try again.');
      setSignOutBusy(false);
    }
  };

  const confirmAccountDeletion = async () => {
    if (deleteBusy || !deleteConfirmed) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await onDeleteAccount();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Account deletion could not be completed.');
      setDeleteBusy(false);
    }
  };

  const wizardText = (text: string, delay = 0) => (
    <TextWizard variant="cinematic" delay={delay} duration={0.58} text={text} />
  );

  const renderSubpageControls = () => (
    <header className="flex shrink-0 items-center justify-between px-4 pt-4">
      <button
        type="button"
        onClick={returnToProfile}
        aria-label="Back to profile"
        className="grid h-9 w-9 place-items-center rounded-full border border-[#e4c47d]/28 bg-[#5b391c]/35 text-[#f2ce83] shadow-[0_0_14px_rgba(218,161,75,.12)] transition-colors hover:bg-white/[0.07]"
      >
        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
      </button>
      <span className="h-9 w-9" aria-hidden="true" />
    </header>
  );

  return (
    <div className="relative isolate min-h-[100dvh] w-full overflow-x-hidden text-[#f8eee0]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center"
        style={{ backgroundImage: "url('/pr.webp')" }}
      />
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[1] bg-[linear-gradient(180deg,rgba(18,9,4,.06)_0%,rgba(18,9,4,.14)_48%,rgba(15,8,4,.52)_100%)]" />

      <div className="relative z-10 mx-auto flex min-h-[100dvh] w-full tablet-page max-w-lg flex-col items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+18px)] pb-[calc(94px+env(safe-area-inset-bottom))]">
        <header className="flex shrink-0 flex-col items-center text-center">
          <img src="/lotus.png" alt="" className="h-7 w-9 object-contain drop-shadow-[0_0_8px_rgba(245,193,85,.55)]" />
          <h1 className="mt-0.5 font-garamond text-[30px] leading-8 text-[#f2d89a] drop-shadow-[0_2px_8px_rgba(0,0,0,.55)]">Harived</h1>
          <div className="mt-1 flex w-28 items-center gap-2 text-[#e2b95d]/90" aria-hidden="true">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#e2b95d]/75" />
            <span className="text-[length:var(--font-meta)]">❧</span>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#e2b95d]/75" />
          </div>
        </header>

        <section
          aria-label="Harived profile"
          className="relative isolate flex h-[min(660px,49dvh)] min-h-[280px] w-full shrink-0 tablet-profile-panel max-w-[410px] flex-col overflow-hidden rounded-[28px] border border-[#efc477]/45 bg-[rgba(83,51,27,.30)] shadow-[0_22px_60px_rgba(0,0,0,.38),0_0_34px_rgba(235,174,82,.16),inset_0_1px_0_rgba(255,239,195,.24),inset_0_-1px_0_rgba(225,170,91,.2)] backdrop-blur-[24px] backdrop-saturate-150"
        >
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[linear-gradient(145deg,rgba(255,229,177,.10)_0%,transparent_32%,rgba(211,153,76,.055)_100%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-[inherit]">
          <div
            ref={element => { sweepRefs.current[0] = element; }}
            className="profile-sweep-champagne pointer-events-none absolute opacity-0"
            style={{
              top: '-22%',
              left: '-35%',
              width: '78%',
              height: '144%',
              borderRadius: '48% 52% 38% 62% / 42% 55% 45% 58%',
              backgroundImage: 'radial-gradient(ellipse at 38% 43%, rgba(255,244,215,.66) 0%, rgba(249,218,156,.36) 30%, rgba(231,181,103,.14) 57%, transparent 76%), linear-gradient(112deg, transparent 10%, rgba(236,191,113,.22) 29%, rgba(255,239,198,.5) 47%, rgba(255,224,160,.22) 59%, transparent 84%)',
              filter: 'blur(8px)',
              mixBlendMode: 'screen',
              willChange: 'transform, opacity',
            }}
          />
          <div
            ref={element => { sweepRefs.current[1] = element; }}
            className="profile-sweep-bronze pointer-events-none absolute opacity-0"
            style={{
              top: '-22%',
              right: '-35%',
              width: '78%',
              height: '144%',
              borderRadius: '52% 48% 62% 38% / 55% 42% 58% 45%',
              backgroundImage: 'radial-gradient(ellipse at 62% 54%, rgba(177,102,43,.5) 0%, rgba(147,77,31,.36) 34%, rgba(107,55,26,.22) 60%, transparent 78%), linear-gradient(248deg, transparent 9%, rgba(139,79,35,.24) 29%, rgba(239,174,88,.38) 47%, rgba(186,112,49,.24) 60%, transparent 84%)',
              filter: 'blur(9px)',
              mixBlendMode: 'screen',
              willChange: 'transform, opacity',
            }}
          />
        </div>
        <div ref={contentRef} className="relative z-10 flex min-h-0 flex-1 flex-col">
          {screen === 'profile' && (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-4">
              <div className="mb-3 text-center">
                <div className="relative mx-auto h-[76px] w-[76px]">
                  <div className="h-[76px] w-[76px] overflow-hidden rounded-full border-2 border-[#f1c96e]/85 bg-[#21150f]/65 p-0.5 shadow-[0_0_24px_rgba(243,182,72,.25)]">
                    {user.avatar ? (
                      <img src={user.avatar} alt={`${user.name} profile`} className="h-full w-full object-cover" />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-[#e4c47d]">
                        <UserRound className="h-11 w-11" strokeWidth={1.3} aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 grid h-7 w-7 place-items-center rounded-full border border-[#f2dfb6]/70 bg-[#51331d] text-[#ffdb8d] shadow-[0_2px_10px_rgba(0,0,0,.45)]"
                  >
                    <Pencil className="h-3 w-3" />
                  </span>
                </div>
                <h2 className="mt-2 font-garamond text-xl font-semibold text-[#fff0cf]">
                  {wizardText(user.name.trim() || 'Name unavailable', 0.12)}
                </h2>
                <p className="mt-0.5 flex items-center justify-center gap-1.5 break-all text-xs text-[#f3e5cf]/85">
                  {wizardText(user.email?.trim() || 'Email unavailable', 0.22)}
                </p>
              </div>

              <div className="mt-auto space-y-1.5">
                <button
                  type="button"
                  onClick={() => showScreen('bookmarks')}
                  className="flex min-h-10 w-full items-center gap-3 rounded-[15px] border border-[#edbd68]/35 bg-[linear-gradient(105deg,rgba(196,132,52,.20),rgba(59,38,23,.32)_42%,rgba(35,24,17,.42))] px-3.5 text-left shadow-[inset_0_1px_0_rgba(255,232,186,.11),0_5px_14px_rgba(0,0,0,.16)] transition-colors hover:bg-[#a56a2e]/25 active:scale-[0.99]"
                >
                  <Bookmark className="h-5 w-5 text-[#ffcf69]" strokeWidth={1.7} aria-hidden="true" />
                  <span className="flex-1 font-garamond text-base font-semibold text-[#fff0d7]">{wizardText('My Bookmarks', 0.28)}</span>
                  <ChevronRight className="h-4 w-4 text-[#efc678]" aria-hidden="true" />
                </button>
                {/* <button
                  type="button"
                  onClick={() => showScreen('contact')}
                  className="flex min-h-10 w-full items-center gap-3 rounded-[15px] border border-[#edbd68]/35 bg-[linear-gradient(105deg,rgba(196,132,52,.20),rgba(59,38,23,.32)_42%,rgba(35,24,17,.42))] px-3.5 text-left shadow-[inset_0_1px_0_rgba(255,232,186,.11),0_5px_14px_rgba(0,0,0,.16)] transition-colors hover:bg-[#a56a2e]/25 active:scale-[0.99]"
                >
                  <MessageCircle className="h-5 w-5 text-[#ffcf69]" strokeWidth={1.7} aria-hidden="true" />
                  <span className="flex-1 font-garamond text-base font-semibold text-[#fff0d7]">{wizardText('Contact Us', 0.36)}</span>
                  <ChevronRight className="h-4 w-4 text-[#efc678]" aria-hidden="true" />
                </button> */}
                <button
                  type="button"
                  onClick={() => showScreen('signout')}
                  className="flex min-h-10 w-full items-center gap-3 rounded-[15px] border border-[#e89053]/45 bg-[linear-gradient(105deg,rgba(192,75,47,.23),rgba(81,43,27,.34)_48%,rgba(37,25,17,.42))] px-3.5 text-left shadow-[inset_0_1px_0_rgba(255,218,175,.10),0_5px_14px_rgba(0,0,0,.16)] transition-colors hover:bg-[#a44c3d]/20 active:scale-[0.99]"
                >
                  <LogOut className="h-5 w-5 text-[#ff795f]" strokeWidth={1.8} aria-hidden="true" />
                  <span className="flex-1 font-garamond text-base font-semibold text-[#ff9477]">{wizardText('Sign Out', 0.44)}</span>
                  <ChevronRight className="h-4 w-4 text-[#ff9477]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => showScreen('delete-account')}
                  className="flex min-h-10 w-full items-center gap-3 rounded-[15px] border border-[#ff7668]/35 bg-[linear-gradient(105deg,rgba(135,45,38,.22),rgba(62,29,25,.32)_48%,rgba(35,24,17,.42))] px-3.5 text-left shadow-[inset_0_1px_0_rgba(255,218,175,.08),0_5px_14px_rgba(0,0,0,.16)] transition-colors hover:bg-[#a44c3d]/20 active:scale-[0.99]"
                >
                  <Trash2 className="h-5 w-5 text-[#ff796d]" strokeWidth={1.8} aria-hidden="true" />
                  <span className="flex-1 font-garamond text-base font-semibold text-[#ff9a8f]">{wizardText('Delete Account', 0.5)}</span>
                  <ChevronRight className="h-4 w-4 text-[#ff9a8f]" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {screen === 'bookmarks' && (
            <>
              {renderSubpageControls()}
              <div className="shrink-0 px-4 pb-3 pt-1 text-center">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-[13px] border border-[#efbd58]/55 bg-[rgba(39,26,15,.64)] text-[#ffcf69] shadow-[0_0_18px_rgba(242,184,76,.18)]">
                  <Bookmark className="h-6 w-6" strokeWidth={1.7} aria-hidden="true" />
                </span>
                <h2 className="mt-2 font-garamond text-xl font-semibold text-[#fff0cf]">{wizardText('My Bookmarks')}</h2>
                <p className="mt-0.5 text-[length:var(--font-meta)] text-[#f1e0c3]/75">{wizardText('Your saved Slokas and content', 0.12)}</p>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-1">
                {user.bookmarks.length === 0 ? (
                  <p className="py-10 text-center text-sm text-[#eadcc8]/70">{wizardText('No bookmarks saved yet.', 0.2)}</p>
                ) : (
                  <div className="space-y-2.5">
                    {user.bookmarks.map((bookmarkId, index) => {
                      const verse = verses.find(item => item.id === bookmarkId);
                      const rowDelay = Math.min(0.18 + index * 0.08, 0.5);
                      return (
                        <article key={bookmarkId} className="flex min-h-[58px] items-center gap-2.5 rounded-[15px] border border-[#d99b43]/25 bg-[linear-gradient(105deg,rgba(153,96,39,.32),rgba(46,31,20,.48))] p-2.5 shadow-[inset_0_1px_0_rgba(255,226,176,.08),0_4px_12px_rgba(0,0,0,.16)]">
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-[#e9b755]/30 bg-[#3b281a]/70 text-[#f2c56b]">
                            <BookOpen className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate font-garamond text-[length:var(--font-body)] font-semibold leading-5 text-[#fff0d7]">
                              {wizardText(verse ? 'Bhagavad Gita' : 'Saved scripture', rowDelay)}
                            </h3>
                            <p className="truncate text-[length:var(--font-meta)] leading-4 text-[#e8d4b5]/75">
                              {wizardText(verse ? `Chapter ${verse.chapterNumber} · Sloka ${verse.verseNumber}` : 'Saved to your bookmarks', rowDelay + 0.08)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveBookmark(bookmarkId)}
                            aria-label={`Remove bookmark ${verse ? `${verse.chapterNumber}.${verse.verseNumber}` : ''}`.trim()}
                            className="grid h-9 w-8 shrink-0 place-items-center text-[#ffcf69] transition-opacity hover:opacity-70"
                          >
                            <Bookmark className="h-5 w-5" fill="currentColor" aria-hidden="true" />
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {screen === 'contact' && (
            <ContactView
              embedded
              onBack={returnToProfile}
            />
          )}

          {screen === 'signout' && (
            <>
              {renderSubpageControls()}
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-6 text-center">
                <span className="grid h-[58px] w-[58px] place-items-center rounded-[15px] border border-[#ed8959]/60 bg-[rgba(94,35,22,.55)] text-[#ff8668] shadow-[0_0_22px_rgba(241,104,68,.22)]">
                  <LogOut className="h-7 w-7" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <h2 className="mt-3 font-garamond text-xl font-semibold text-[#fff0cf]">{wizardText('Sign Out')}</h2>
                <p className="mt-2 max-w-[220px] text-xs leading-5 text-[#f1e0c3]/80">
                  {wizardText('Are you sure you want to sign out of your account?', 0.12)}
                </p>
                {signOutError && <p role="alert" className="mt-4 text-sm text-[#ffb4ab]">{signOutError}</p>}
                <div className="mt-5 flex w-full max-w-[250px] flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => { void confirmSignOut(); }}
                    disabled={signOutBusy}
                    className="min-h-10 rounded-full border border-[#ff9070]/55 bg-[linear-gradient(90deg,#c9573c,#e56b48,#bf4f36)] px-5 font-garamond text-sm font-semibold text-[#fff3df] shadow-[0_5px_16px_rgba(196,72,48,.24)] transition-[filter,transform] hover:brightness-110 active:scale-[0.99] disabled:opacity-55"
                  >
                    {wizardText(signOutBusy ? 'Signing out…' : 'Sign Out', 0.24)}
                  </button>
                  <button
                    type="button"
                    onClick={returnToProfile}
                    disabled={signOutBusy}
                    className="min-h-10 rounded-full border border-[#d9a14c]/55 bg-[rgba(84,52,25,.38)] px-5 font-garamond text-sm font-semibold text-[#f2d18a] transition-colors hover:bg-[#8e5e2c]/35 disabled:opacity-55"
                  >
                    {wizardText('Cancel', 0.32)}
                  </button>
                </div>
              </div>
            </>
          )}

          {screen === 'delete-account' && (
            <>
              {renderSubpageControls()}
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-6 text-center">
                <span className="grid h-[58px] w-[58px] place-items-center rounded-[15px] border border-[#ff7668]/55 bg-[rgba(94,35,22,.55)] text-[#ff8668] shadow-[0_0_22px_rgba(241,104,68,.22)]">
                  <Trash2 className="h-7 w-7" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <h2 className="mt-3 font-garamond text-xl font-semibold text-[#fff0cf]">{wizardText('Delete Account')}</h2>
                <p className="mt-2 max-w-[280px] text-xs leading-5 text-[#f1e0c3]/80">
                  {wizardText('This permanently deletes your account, profile, support tickets, saved activity, and push registrations. This action cannot be undone.', 0.12)}
                </p>
                <label className="mt-5 flex max-w-[280px] items-start gap-2 text-left text-xs leading-5 text-[#f1e0c3]/80">
                  <input
                    type="checkbox"
                    checked={deleteConfirmed}
                    onChange={event => setDeleteConfirmed(event.target.checked)}
                    disabled={deleteBusy}
                    className="mt-1 accent-[#ff796d]"
                  />
                  <span>I understand and want to permanently delete my account.</span>
                </label>
                {deleteError && <p role="alert" className="mt-4 text-sm text-[#ffb4ab]">{deleteError}</p>}
                <div className="mt-5 flex w-full max-w-[250px] flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => { void confirmAccountDeletion(); }}
                    disabled={!deleteConfirmed || deleteBusy}
                    className="min-h-10 rounded-full border border-[#ff9070]/55 bg-[linear-gradient(90deg,#c9573c,#e56b48,#bf4f36)] px-5 font-garamond text-sm font-semibold text-[#fff3df] shadow-[0_5px_16px_rgba(196,72,48,.24)] transition-[filter,transform] hover:brightness-110 active:scale-[0.99] disabled:opacity-55"
                  >
                    {wizardText(deleteBusy ? 'Deleting…' : 'Permanently Delete', 0.24)}
                  </button>
                  <button
                    type="button"
                    onClick={returnToProfile}
                    disabled={deleteBusy}
                    className="min-h-10 rounded-full border border-[#d9a14c]/55 bg-[rgba(84,52,25,.38)] px-5 font-garamond text-sm font-semibold text-[#f2d18a] transition-colors hover:bg-[#8e5e2c]/35 disabled:opacity-55"
                  >
                    {wizardText('Cancel', 0.32)}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
        </section>
      </div>
    </div>
  );
};
