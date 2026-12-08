import { registerAudioFocus } from '../../lib/audioFocus';
import { useAndroidBackHandler } from '../../lib/androidBack';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { IntroAnimationController } from '../../lib/IntroAnimationController';
import { CHECKPOINTS, INTRO_SYNCED_FRAME_MS, checkpointsFor, type Checkpoint, type JourneyMode } from '../../lib/introSequence';
import { clearJourney, newJourney, normalizeMobile, readJourney, saveJourney, type JourneyState } from '../../lib/authJourneyState';
import {
  cancelForgotPassword, completeRegistration, getSessionUser, login,
  requestForgotOtp, requestRegisterOtp, resetPassword, verifyForgotOtp, verifyRegisterOtp,
} from '../../lib/auth';
import { clearRegistrationDraft } from '../../lib/registrationDraft';
import { supabase } from '../../lib/supabase';
import { keepScreenAwake } from '../../lib/screenWakeLock';
import { EMAIL_OTP_LENGTH } from '../../lib/authSettings';
import type { RegistrationProfile } from '../../lib/registrationCompletion';
import type { UserProfile } from '../../types';
import { TextWizard } from './TextWizard';
import { DivineVoicePrompt } from './DivineVoicePrompt';
import './journey.css';

/** Wraps a promise with a timeout. Rejects with a typed error on expiry. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    ),
  ]);
}

/** True when the error is a transient network/timeout problem, not a logic error. */
function isNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return msg.includes('fetch') || msg.includes('network') || msg.includes('timed out') ||
    msg.includes('failed to fetch') || msg.includes('load failed') || msg.includes('dns');
}

const AUDIO_SRC = '/intro_video/b8711a52-8a99-4946-b87e-b23063bb520e.mp3';

const PROMPTS: Record<Checkpoint, string> = {
  email: 'Enter your email.', otp: 'Enter your verification code.', name: 'What shall we call you?',
  mobile: 'Enter your mobile number.', password: 'Create your password.', final: 'Start your journey.',
};

const maskEmail = (email: string): string => {
  const [localPart, domain] = email.split('@');
  return localPart && domain ? `${localPart[0]}***@${domain}` : 'your email address';
};

type RecoveryStep = 'none' | 'otp' | 'reset';

interface CheckpointSnapshot {
  phase: Checkpoint;
  position: number;
  email: string;
  fullName: string;
  mobile: string;
  secret: string;
}

export function AuthenticationJourney({ mode: initialMode, onEnter, onSwitchToLogin, onBackToSplash }: {
  mode: JourneyMode; onEnter: (profile: Partial<UserProfile>) => void; onSwitchToLogin?: () => void;
  onBackToSplash?: () => void;
}) {
  const [state, setState] = useState<JourneyState>(() => readJourney() ?? newJourney(initialMode));
  const current = useRef(state);
  const mode = state.mode;
  const host = useRef<HTMLDivElement>(null);
  const controller = useRef<IntroAnimationController | null>(null);
  const profile = useRef<RegistrationProfile | null>(null);
  const alive = useRef(true);
  const exiting = useRef(false);
  const confirmingRestart = useRef(false);
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [run, setRun] = useState(0);
  const [error, setError] = useState('');
  const [storageWarning, setStorageWarning] = useState('');
  const [secret, setSecret] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [restartConfirm, setRestartConfirm] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [recoveryStep, setRecoveryStep] = useState<RecoveryStep>('none');
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [recoveryRequestedAt, setRecoveryRequestedAt] = useState(0);
  const [recoverySuccess, setRecoverySuccess] = useState('');
  const input = useRef<HTMLInputElement>(null);

  // Audio
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);

  // Back navigation history
  const checkpointHistory = useRef<CheckpointSnapshot[]>([]);
  const audioPause = () => audio.current?.pause();

  const persist = useCallback((next: JourneyState) => {
    if (exiting.current) return;
    try { saveJourney(next); }
    catch { setStorageWarning('Progress cannot be saved on this device. Keep this screen open until you finish.'); }
  }, []);
  const commit = useCallback((next: JourneyState) => {
    current.current = next;
    setState(next);
    persist(next);
  }, [persist]);
  const onRevealed = useCallback(() => setRevealed(true), []);

  useEffect(() => {
    alive.current = true;
    // Create audio element once — no loop; audio plays once and stops at its natural end.
    const a = registerAudioFocus(new Audio(AUDIO_SRC));
    a.loop = false;
    a.volume = 0.55;
    a.preload = 'auto';
    audio.current = a;
    const handleAudioError = () => setPlaybackBlocked(true);
    a.addEventListener('error', handleAudioError);
    return () => {
      alive.current = false;
      a.removeEventListener('error', handleAudioError);
      a.pause();
      a.src = '';
      audio.current = null;
    };
  }, []);

  // Validate restored authentication hints with Supabase, never trust browser storage as proof.
  // Rules:
  //  - Always call setReady(true) — never leave the user stuck on "Restoring your journey…".
  //  - Network/timeout errors show a retry but still mark ready so the journey is usable.
  //  - Incomplete-profile errors (registration interrupted after OTP) degrade to the correct
  //    checkpoint rather than throwing a generic "could not restore" message.
  //  - Session-missing / 401 / 403 are not errors — they mean logged-out, handle gracefully.
  useEffect(() => {
    let cancelled = false;
    const TIMEOUT_MS = 8000;

    const restore = async () => {
      const saved = current.current;

      // Fast path: no auth hints to validate — go straight to ready.
      if (!saved.authenticated && !saved.verified) {
        if (!cancelled) { persist(saved); setReady(true); }
        return;
      }

      try {
        // Step 1: check whether the Supabase session still matches the saved email.
        const { data, error: sessionError } = await withTimeout(
          supabase.auth.getUser(),
          TIMEOUT_MS,
          'session check'
        );
        if (cancelled) return;

        // 401/403/missing are normal logged-out states, not errors.
        const isAuthMissing = !sessionError ||
          sessionError.name === 'AuthSessionMissingError' ||
          sessionError.status === 401 ||
          sessionError.status === 403;
        if (!isAuthMissing) throw sessionError;

        const sameUser =
          data.user?.email?.toLowerCase() === saved.email.toLowerCase() &&
          !!data.user?.email_confirmed_at;

        if (!sameUser) {
          // Session gone or belongs to a different email.
          if (saved.mode === 'register' && saved.verified) {
            // OTP was verified but session expired — go back to OTP checkpoint.
            commit({
              ...saved, verified: false, authenticated: false,
              phase: 'otp', position: CHECKPOINTS.otp,
              completed: saved.completed.filter(key => key === 'email'),
            });
            if (!cancelled) setError('Your verification session expired. Please enter the code again or request a new one.');
          } else if (saved.authenticated) {
            // Was authenticated but session is gone — go back to password.
            commit({
              ...saved, authenticated: false,
              phase: 'password', position: CHECKPOINTS.password,
              completed: saved.completed.filter(key => key !== 'password' && key !== 'final'),
            });
          }
          // For login mode with no session, just let the journey continue from saved position.
          if (!cancelled) { persist(current.current); setReady(true); }
          return;
        }

        // Step 2: session matches — try to load the full profile.
        if (saved.authenticated) {
          try {
            const restored = await withTimeout(getSessionUser(), TIMEOUT_MS, 'profile load');
            if (cancelled) return;
            if (restored && restored.email.toLowerCase() === saved.email.toLowerCase()) {
              profile.current = restored;
            } else {
              // Profile incomplete (registration interrupted after OTP+password but before profile write).
              // Degrade to password checkpoint so the user can retry completeRegistration.
              commit({
                ...saved, authenticated: false,
                phase: 'password', position: CHECKPOINTS.password,
                completed: saved.completed.filter(key => key !== 'password' && key !== 'final'),
              });
            }
          } catch (profileError) {
            if (cancelled) return;
            // getSessionUser throws for incomplete profiles (email verified, no full_name).
            // This is NOT a network error — it means registration was interrupted after OTP.
            // Degrade to password checkpoint so completeRegistration can finish the profile.
            const isIncomplete =
              profileError instanceof Error &&
              (profileError.message.includes('profile could not be found') ||
               profileError.message.includes('finish your name and password'));
            if (isIncomplete) {
              commit({
                ...saved, authenticated: false,
                phase: 'password', position: CHECKPOINTS.password,
                completed: saved.completed.filter(key => key !== 'password' && key !== 'final'),
              });
            } else if (isNetworkError(profileError)) {
              // Transient network failure — show retry but keep the journey usable.
              if (!cancelled) setError('Could not reach the server. Check your connection and tap Retry.');
            } else {
              // Unknown error — degrade safely rather than staying stuck.
              commit({
                ...saved, authenticated: false,
                phase: 'password', position: CHECKPOINTS.password,
                completed: saved.completed.filter(key => key !== 'password' && key !== 'final'),
              });
            }
          }
        }

        if (!cancelled) { persist(current.current); setReady(true); }
      } catch (outerError) {
        if (cancelled) return;
        // Timeout or unexpected outer error.
        // Always mark ready so the user is never permanently stuck.
        // Show a retry message for network issues; for anything else degrade gracefully.
        if (isNetworkError(outerError)) {
          setError('Could not reach the server. Check your connection and tap Retry.');
        } else {
          // Non-network outer error (e.g. corrupt session data) — reset auth hints and continue.
          commit({ ...saved, verified: false, authenticated: false });
        }
        persist(current.current);
        setReady(true);
      }
    };

    void restore();
    return () => { cancelled = true; };
  }, [restoreAttempt, commit, persist]);

  useEffect(() => {
    if (!ready || !host.current) return;
    const initial = current.current;
    const checkpoints = new Set(checkpointsFor(initial.mode)
      .filter(key => !initial.completed.includes(key)).map(key => CHECKPOINTS[key]));
    const engine = new IntroAnimationController(host.current, {
      start: initial.position,
      audio: audio.current ?? undefined,
      holdAtStart: initial.phase !== 'playing',
      onPlaybackBlocked: setPlaybackBlocked,
      // Runtime audio metadata determines the frame interval.
      frameMs: INTRO_SYNCED_FRAME_MS,
      checkpoints,
      onPosition: position => { current.current = { ...current.current, position }; },
      onCheckpoint: position => {
        const phase = checkpointsFor(current.current.mode).find(key => CHECKPOINTS[key] === position);
        if (!phase) return;
        audioPause();
        setRevealed(false); setSecret(''); setShowPassword(false);
        commit({ ...current.current, phase, position });
      },
      onEnd: () => { audioPause(); },
    });
    controller.current = engine;
    setPlaybackBlocked(false);
    engine.play();
    let wasPlaying = false;
    const visibility = () => {
      if (document.hidden) {
        wasPlaying = !engine.paused;
        engine.pause();
        audioPause();
        persist(current.current);
      } else {
        setNow(Date.now());
        if (wasPlaying && !confirmingRestart.current) {
          // Only resume audio if not at a checkpoint question
          if (current.current.phase === 'playing') engine.play();
        }
        wasPlaying = false;
      }
    };
    const pagehide = () => { engine.pause(); persist(current.current); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pagehide);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pagehide);
      persist(current.current);
      engine.destroy(); controller.current = null;
    };
  }, [ready, run, commit, persist]);

  useEffect(() => {
    if (state.phase !== 'otp' && recoveryStep !== 'otp' &&
      !(state.phase === 'password' && state.mode === 'login' && recoveryRequestedAt > 0)) return;
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [state.phase, state.mode, recoveryStep, recoveryRequestedAt]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const resize = () => document.documentElement.style.setProperty('--journey-height', `${viewport?.height ?? window.innerHeight}px`);
    resize();
    viewport?.addEventListener('resize', resize);
    return () => { viewport?.removeEventListener('resize', resize); document.documentElement.style.removeProperty('--journey-height'); };
  }, []);

  // When mode prop changes (Register→Login switch), restart the journey in login mode
  const prevMode = useRef(initialMode);
  useEffect(() => {
    if (initialMode === prevMode.current) return;
    prevMode.current = initialMode;
    if (busy.current) return;
    controller.current?.pause();
    audioPause();
    const a = audio.current;
    if (a) { a.currentTime = 0; }
    checkpointHistory.current = [];
    commit(newJourney(initialMode));
    setSecret(''); setError(''); setRevealed(false); setShowPassword(false); setRestartConfirm(false);
    setRecoveryStep('none'); setRecoveryOtp(''); setNewPassword(''); setConfirmNewPassword('');
    setShowNewPassword(false); setShowConfirmNewPassword(false);
    setRecoverySuccess('');
    confirmingRestart.current = false;
    profile.current = null;
    clearRegistrationDraft();
    setRun(v => v + 1);
  }, [initialMode, commit]);

  const advance = (changes: Partial<JourneyState> = {}) => {
    const saved = current.current;
    const phase = saved.phase as Checkpoint;
    // Push snapshot for back navigation before advancing
    checkpointHistory.current.push({
      phase,
      position: saved.position,
      email: saved.email,
      fullName: saved.fullName,
      mobile: saved.mobile,
      secret,
    });
    commit({ ...saved, ...changes, phase: 'playing', completed: [...new Set([...saved.completed, phase])] });
    setRevealed(false); setError(''); setSecret(''); setShowPassword(false);
    input.current?.blur();
    // Resume the shared clock at the next frame boundary.
    controller.current?.resume();
  };

  const goBack = () => {
    if (busy.current) return;
    const saved = current.current;
    const snap = checkpointHistory.current.pop() ?? (() => {
      const previousPhase = checkpointsFor(saved.mode)
        .filter(key => saved.completed.includes(key))
        .at(-1);
      return previousPhase ? {
        phase: previousPhase,
        position: CHECKPOINTS[previousPhase],
        email: saved.email,
        fullName: saved.fullName,
        mobile: saved.mobile,
        secret: '',
      } : undefined;
    })();
    if (!snap) return;
    audioPause();
    // Restore state to the previous checkpoint without replaying animation
    const restored: JourneyState = {
      ...saved,
      phase: snap.phase,
      position: snap.position,
      email: snap.email,
      fullName: snap.fullName,
      mobile: snap.mobile,
      completed: saved.completed.filter(key => key !== snap.phase),
    };
    commit(restored);
    setSecret(snap.secret);
    setRevealed(false);
    setError('');
    setShowPassword(false);
    // Seek controller to the checkpoint frame without replaying
    setRun(value => value + 1);
  };

  const changeField = (key: 'email' | 'fullName' | 'mobile', value: string) => {
    commit({ ...current.current, [key]: value });
  };
  const sendRecoveryCode = async (resend = false) => {
    const saved = current.current;
    if (busy.current || saved.phase !== 'password' || saved.mode !== 'login' ||
      (resend && recoveryStep !== 'otp')) return;
    if (Date.now() < recoveryRequestedAt + 60000) {
      setError('Please wait before requesting another reset code.');
      return;
    }

    busy.current = true;
    setLoading(true);
    setError('');
    setRecoverySuccess('');
    const sentAt = Date.now();
    setRecoveryRequestedAt(sentAt);
    setNow(sentAt);
    setSecret('');
    setShowPassword(false);
    if (resend) setRecoveryOtp('');

    try {
      await withTimeout(requestForgotOtp(saved.email), 10000, 'password recovery request');
      if (!alive.current) return;
      setRecoveryStep('otp');
      setRecoverySuccess(`If an account exists for ${maskEmail(saved.email)}, a reset code has been sent.`);
    } catch (failure) {
      if (alive.current) {
        setError(failure instanceof TypeError || (failure instanceof Error && failure.message.includes('timed out'))
          ? 'Could not send a reset code. Check your connection and try again.'
          : failure instanceof Error ? failure.message : 'Could not send a reset code. Please try again.');
      }
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  };
  const cancelRecovery = async () => {
    if (busy.current || recoveryStep === 'none') return;
    busy.current = true;
    setLoading(true);
    setError('');
    try {
      await cancelForgotPassword();
      if (!alive.current) return;
      setRecoveryStep('none');
      setRecoveryOtp('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSecret('');
      setShowPassword(false);
      setShowNewPassword(false);
      setShowConfirmNewPassword(false);
      setRecoverySuccess('');
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : 'Could not close the recovery session.');
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  };
  const backFromPasswordReset = async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError('');
    try {
      await cancelForgotPassword();
      if (!alive.current) return;
      setRecoveryStep('otp');
      setRecoveryOtp('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowNewPassword(false);
      setShowConfirmNewPassword(false);
      setRecoveryRequestedAt(0);
      setRecoverySuccess('Your reset session was closed. Request a new reset code to continue.');
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : 'Could not close the password reset session.');
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  };
  useAndroidBackHandler(() => {
    if (!ready || busy.current) return true;
    if (restartConfirm) {
      confirmingRestart.current = false;
      setRestartConfirm(false);
      if (current.current.phase === 'playing') controller.current?.play();
      return true;
    }
    if (recoveryStep === 'reset') {
      void backFromPasswordReset();
      return true;
    }
    if (recoveryStep === 'otp') {
      void cancelRecovery();
      return true;
    }
    if (checkpointHistory.current.length > 0 || current.current.completed.length > 0) {
      if (current.current.phase === 'playing') controller.current?.pause();
      goBack();
      return true;
    }
    if (current.current.phase === 'email') onBackToSplash?.();
    return true;
  }, true, 1000);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current || !ready) return;
    busy.current = true; setLoading(true); setError('');
    const saved = current.current;
    try {
      if (saved.phase === 'password' && saved.mode === 'login' && recoveryStep === 'otp') {
        if (!new RegExp(`^\\d{${EMAIL_OTP_LENGTH}}$`).test(recoveryOtp.trim())) {
          throw new Error(`Enter the ${EMAIL_OTP_LENGTH}-digit reset code.`);
        }
        try {
          await withTimeout(verifyForgotOtp(saved.email, recoveryOtp.trim()), 10000, 'recovery OTP verification');
        } catch (failure) {
          if (failure instanceof TypeError || (failure instanceof Error && failure.message.includes('timed out')))
            throw new Error('Could not verify the reset code. Check your connection and retry.');
          throw failure;
        }
        if (alive.current) {
          setRecoveryStep('reset');
          setRecoveryOtp('');
          setRecoverySuccess('');
        }
      } else if (saved.phase === 'password' && saved.mode === 'login' && recoveryStep === 'reset') {
        if (newPassword.length < 8) throw new Error('Password must be at least 8 characters.');
        if (newPassword !== confirmNewPassword) throw new Error('Passwords do not match.');
        const result = await withTimeout(resetPassword(saved.email, newPassword), 15000, 'password reset');
        if (!alive.current) return;
        setRecoveryStep('none');
        setRecoveryOtp('');
        setNewPassword('');
        setConfirmNewPassword('');
        setSecret('');
        setShowPassword(false);
        setShowNewPassword(false);
        setShowConfirmNewPassword(false);
        setRecoverySuccess('Your password has been reset successfully.');
        if (!result.sessionCleared) {
          setError('Your password was reset, but the recovery session could not be closed. Please sign out before continuing.');
        }
      } else if (saved.phase === 'email') {
        const email = saved.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
        if (saved.mode === 'register') {
          if (Date.now() < saved.requestedAt + 60000) throw new Error('Please wait before requesting another code.');
          await withTimeout(requestRegisterOtp(email), 10000, 'OTP request');
          if (!alive.current) return;
          advance({ email, requestedAt: Date.now() });
        } else advance({ email });
      } else if (saved.phase === 'otp') {
        if (!new RegExp(`^\\d{${EMAIL_OTP_LENGTH}}$`).test(secret.trim())) throw new Error(`Enter the ${EMAIL_OTP_LENGTH}-digit verification code.`);
        try { await withTimeout(verifyRegisterOtp(saved.email, secret.trim()), 10000, 'OTP verification'); }
        catch (failure) {
          if (failure instanceof TypeError || (failure instanceof Error && failure.message.includes('timed out')))
            throw new Error('Could not verify the code. Check your connection and retry.');
          throw new Error('Invalid verification code. Please try again. If it has expired, resend the code.');
        }
        if (alive.current) advance({ verified: true });
      } else if (saved.phase === 'name') {
        if (saved.fullName.trim().length < 2 || saved.fullName.trim().length > 100) throw new Error('Enter your name using 2 to 100 characters.');
        advance({ fullName: saved.fullName.trim() });
      } else if (saved.phase === 'mobile') {
        const mobile = normalizeMobile(saved.mobile);
        if (!mobile) throw new Error('Enter a valid 10-digit Indian mobile number.');
        advance({ mobile });
      } else if (saved.phase === 'password') {
        if (saved.mode === 'register' && secret.length < 8) throw new Error('Password must be at least 8 characters.');
        if (!secret) throw new Error('Enter your password.');
        const result = saved.mode === 'register'
          ? await withTimeout(completeRegistration(saved.email, '', saved.fullName, secret, saved.mobile), 15000, 'registration')
          : await withTimeout(login(saved.email, secret), 10000, 'login');
        if (!alive.current) return;
        profile.current = result;
        clearRegistrationDraft();
        advance({ authenticated: true });
      } else if (saved.phase === 'final') {
        const result = await withTimeout(getSessionUser(), 10000, 'session confirm');
        if (!alive.current) return;
        if (!result || result.email.toLowerCase() !== saved.email.toLowerCase()) {
          // Profile incomplete or session mismatch — go back to password to retry completeRegistration.
          commit({
            ...saved, authenticated: false,
            phase: 'password', position: CHECKPOINTS.password,
            completed: saved.completed.filter(key => key !== 'password' && key !== 'final'),
          });
          throw new Error('Your session could not be confirmed. Please re-enter your password to complete setup.');
        }
        exiting.current = true;
        audioPause();
        clearJourney(); clearRegistrationDraft();
        onEnter({ id: result.id, name: result.fullName, email: result.email, avatar: result.avatarUrl ?? '',
          dayStreak: result.dayStreak, booksRead: result.booksRead, eventsCount: result.eventsCount,
          chantCount: result.chantCount, isLoggedIn: true });
      }
    } catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : 'Please check your connection and retry.'); }
    finally { busy.current = false; if (alive.current) setLoading(false); }
  };
  const resend = async () => {
    if (busy.current || Date.now() < current.current.requestedAt + 60000) return;
    busy.current = true; setLoading(true); setError('');
    try {
      await withTimeout(requestRegisterOtp(current.current.email), 10000, 'OTP resend');
      if (alive.current) { commit({ ...current.current, requestedAt: Date.now() }); setNow(Date.now()); setSecret(''); }
    } catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : 'Could not send your code.'); }
    finally { busy.current = false; if (alive.current) setLoading(false); }
  };
  const restart = () => {
    if (busy.current) return;
    const nextMode = current.current.authenticated || profile.current ? 'login' : current.current.mode;
    controller.current?.pause();
    audioPause();
    const a = audio.current;
    if (a) { a.currentTime = 0; }
    checkpointHistory.current = [];
    commit(newJourney(nextMode));
    setSecret(''); setError(''); setRevealed(false); setShowPassword(false); setRestartConfirm(false);
    setRecoveryStep('none'); setRecoveryOtp(''); setNewPassword(''); setConfirmNewPassword('');
    setShowNewPassword(false); setShowConfirmNewPassword(false);
    setRecoverySuccess('');
    confirmingRestart.current = false;
    profile.current = null;
    clearRegistrationDraft();
    setRun(value => value + 1);
  };
  const requestRestart = () => {
    if (busy.current) return;
    if (current.current.email || current.current.fullName || current.current.mobile || current.current.verified || secret) {
      controller.current?.pause(); audioPause(); confirmingRestart.current = true; setRestartConfirm(true);
    } else restart();
  };
  const phase = state.phase;
  const prompt = phase === 'playing' ? '' : phase === 'password' && state.mode === 'login'
    ? recoveryStep === 'otp' ? 'Verify your email.' : recoveryStep === 'reset' ? 'Create a new password.' : 'Enter your password.'
    : PROMPTS[phase];
  const seconds = Math.max(0, Math.ceil((state.requestedAt + 60000 - now) / 1000));
  const recoverySeconds = Math.max(0, Math.ceil((recoveryRequestedAt + 60000 - now) / 1000));
  const fieldValue = phase === 'email' ? state.email : phase === 'name' ? state.fullName : phase === 'mobile' ? state.mobile : secret;
  const label = recoveryStep === 'otp' ? 'Reset code' : phase === 'email' ? 'Email address' : phase === 'otp' ? 'Verification code' : phase === 'name' ? 'Your name' : phase === 'mobile' ? 'Mobile number' : 'Password';
  const button = recoveryStep === 'otp' ? 'Verify code' : recoveryStep === 'reset' ? 'Reset password' : phase === 'final' ? 'Enter Harived' : phase === 'email' && state.mode === 'register' || phase === 'otp' ? 'Verify' : phase === 'password' ? 'OK' : 'Next';
  const canGoBack = checkpointHistory.current.length > 0 || state.completed.length > 0;
  useEffect(() => {
    if (phase !== 'playing' || playbackBlocked || restartConfirm) return;
    return keepScreenAwake();
  }, [phase, playbackBlocked, restartConfirm]);

  return <section className="auth-journey" aria-label={`${state.mode === 'register' ? 'Registration' : 'Login'} journey`} data-checkpoint={phase}>
    <div className="journey-frames" ref={host} aria-hidden="true" />
    <div className="journey-top">
      <span className="journey-brand">Harived</span>
    </div>
    {playbackBlocked && phase === 'playing' && <div className="journey-question">
      <button type="button" onClick={() => { setPlaybackBlocked(false); controller.current?.play(); }}>Start intro with sound</button>
    </div>}
    {storageWarning && <p className="journey-storage" role="status">{storageWarning}</p>}
    {!ready && <div className="journey-question">
      <p role="status">Restoring your journey…</p>
      {error && <>
        <p role="alert">{error}</p>
        <button onClick={() => { setError(''); setRestoreAttempt(value => value + 1); }}>Retry</button>
        <button type="button" className="journey-escape" onClick={() => {
          // Safe escape: clear auth hints but preserve email/name for convenience.
          // Never deletes the Supabase account or profile.
          const saved = current.current;
          commit({ ...saved, verified: false, authenticated: false, phase: 'email',
            position: CHECKPOINTS.email, completed: [] });
          setError('');
          setReady(true);
        }}>Start over (keep my email)</button>
      </>
      }
    </div>}
    {ready && phase !== 'playing' && <div key={phase} className={`journey-question journey-question-${phase}`}>
      {recoveryStep !== 'none' ? (
      <button type="button" className="journey-back"
        onClick={recoveryStep === 'reset' ? () => { void backFromPasswordReset(); } : cancelRecovery}
        disabled={loading}>
        {recoveryStep === 'reset' ? '← Back to Reset Code' : '← Back to Password'}
        </button>
      ) : canGoBack && (
        <button type="button" className="journey-back" aria-label="Go back" onClick={goBack} disabled={loading}>
          ← Back
        </button>
      )}
      <div className="journey-prompt-row">
        <h1><TextWizard text={prompt} onRevealed={onRevealed} /></h1>
        <DivineVoicePrompt prompt={prompt} autoPlay={!state.spoken.includes(phase)} onAttempt={() => {
          if (!current.current.spoken.includes(phase)) commit({ ...current.current, spoken: [...current.current.spoken, phase] });
        }} />
      </div>
      <form onSubmit={submit} className={`journey-controls ${revealed ? 'is-revealed' : ''}`} aria-hidden={!revealed}>
        <fieldset disabled={!revealed || loading || restartConfirm}>
          {phase === 'password' && state.mode === 'login' && recoveryStep === 'reset' ? <>
            <label htmlFor="journey-new-password" className="sr-only">New password</label>
            <div className="journey-field">
              <input id="journey-new-password" aria-label="New password" type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password" value={newPassword} required
                onChange={event => setNewPassword(event.target.value)} placeholder="New password (min 8 characters)" />
              <button type="button" aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                onClick={() => setShowNewPassword(value => !value)}>{showNewPassword ? <EyeOff size={20} /> : <Eye size={20} />}</button>
            </div>
            <label htmlFor="journey-confirm-new-password" className="sr-only">Confirm new password</label>
            <div className="journey-field">
              <input id="journey-confirm-new-password" aria-label="Confirm new password"
                type={showConfirmNewPassword ? 'text' : 'password'} autoComplete="new-password"
                value={confirmNewPassword} required onChange={event => setConfirmNewPassword(event.target.value)}
                placeholder="Confirm new password" />
              <button type="button" aria-label={showConfirmNewPassword ? 'Hide confirm password' : 'Show confirm password'}
                onClick={() => setShowConfirmNewPassword(value => !value)}>{showConfirmNewPassword ? <EyeOff size={20} /> : <Eye size={20} />}</button>
            </div>
          </> : phase !== 'final' && <>
            <label htmlFor="journey-answer" className="sr-only">{label}</label>
            <div className="journey-field">
              <input ref={input} id="journey-answer" aria-label={label}
                value={recoveryStep === 'otp' ? recoveryOtp : fieldValue} required
                type={phase === 'password' && !showPassword ? 'password' : phase === 'email' ? 'email' : phase === 'mobile' ? 'tel' : 'text'}
                inputMode={phase === 'otp' || phase === 'mobile' || recoveryStep === 'otp' ? 'numeric' : phase === 'email' ? 'email' : 'text'}
                autoComplete={phase === 'otp' || recoveryStep === 'otp' ? 'one-time-code' : phase === 'password' ? state.mode === 'register' ? 'new-password' : 'current-password' : phase === 'email' ? 'email' : phase === 'name' ? 'name' : 'tel'}
                maxLength={phase === 'otp' || recoveryStep === 'otp' ? EMAIL_OTP_LENGTH : phase === 'name' ? 100 : phase === 'mobile' ? 18 : 254}
                placeholder={recoveryStep === 'otp' ? `${EMAIL_OTP_LENGTH}-digit reset code` : phase === 'mobile' ? '+91 mobile number' : label}
                onChange={event => {
                  const value = event.target.value;
                  if (recoveryStep === 'otp') setRecoveryOtp(value.replace(/\D/g, ''));
                  else if (phase === 'email') changeField('email', value);
                  else if (phase === 'name') changeField('fullName', value);
                  else if (phase === 'mobile') changeField('mobile', value);
                  else setSecret(phase === 'otp' ? value.replace(/\D/g, '') : value);
                }} />
              {phase === 'password' && recoveryStep === 'none' && <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={20} /> : <Eye size={20} />}</button>}
            </div>
            {phase === 'otp' && <p className="journey-hint">Code sent to {state.email}</p>}
            {phase === 'password' && state.mode === 'register' && <p className="journey-hint">At least 8 characters</p>}
            {phase === 'password' && state.mode === 'login' && recoveryStep === 'otp' &&
              <p className="journey-hint">If an account exists for {maskEmail(state.email)}, a reset code has been sent.</p>}
            {phase === 'password' && state.mode === 'login' && recoveryStep === 'none' && <>
              <button type="button" className="journey-switch-login" onClick={() => { void sendRecoveryCode(); }}
                disabled={loading || recoverySeconds > 0}>Forgot Password?</button>
              {recoverySeconds > 0 && <p className="journey-hint">Try again in {recoverySeconds}s</p>}
            </>}
          </>}
          <button type="submit" className="journey-continue">{loading ? 'Please wait…' : button}</button>
          {phase === 'otp' && <button type="button" className="journey-resend" onClick={resend} disabled={seconds > 0 || loading}>{seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}</button>}
          {recoveryStep === 'otp' && <button type="button" className="journey-resend" onClick={() => { void sendRecoveryCode(true); }}
            disabled={recoverySeconds > 0 || loading}>{recoverySeconds > 0 ? `Resend reset code in ${recoverySeconds}s` : 'Resend reset code'}</button>}
          {phase === 'email' && state.mode === 'register' && onSwitchToLogin && (
            <button type="button" className="journey-switch-login" onClick={onSwitchToLogin}>Already have an account? Login</button>
          )}
        </fieldset>
      </form>
      {recoverySuccess && <p className="journey-hint" role="status">{recoverySuccess}</p>}
      {error && <p className="journey-error" role="alert"><TextWizard text={error} /></p>}
    </div>}
    {restartConfirm && <div className="journey-confirm-backdrop"><div role="alertdialog" aria-modal="true" aria-labelledby="restart-title" className="journey-confirm">
      <h2 id="restart-title">Restart your journey?</h2>
      <p>Your entered details will be cleared. Your signed-in session and account will remain safe.</p>
      <button autoFocus type="button" onClick={() => { confirmingRestart.current = false; setRestartConfirm(false); if (current.current.phase === 'playing') { controller.current?.play(); } }}>Keep going</button>
      <button type="button" onClick={restart}>Restart</button>
    </div></div>}
  </section>;
}
