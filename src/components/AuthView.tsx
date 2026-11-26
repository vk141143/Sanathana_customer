import React, { useState, useEffect, useRef } from 'react';
import { UserProfile, NavTab } from '../types';
import {
  requestRegisterOtp, verifyRegisterOtp, completeRegistration,
  login, requestForgotOtp, verifyForgotOtp, resetPassword,
} from '../lib/auth';

import { readRegistrationDraft, saveRegistrationDraft, clearRegistrationDraft, type RegistrationStage } from '../lib/registrationDraft';
import { supabase } from '../lib/supabase';

interface AuthViewProps {
  onReplayIntro?: () => void;
  startRegistration?: boolean;
  onSignInSuccess: (user: Partial<UserProfile>) => void;
  onTabChange: (tab: NavTab) => void;
}

type AuthMode =
  | 'login'
  | 'register-email'   // enter email → request OTP
  | 'register-otp'     // enter configured email OTP
  | 'register-complete'// enter name + password
  | 'forgot-email'
  | 'forgot-otp'
  | 'forgot-reset';

const EyeIcon = ({ open }: { open: boolean }) => open ? (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
  </svg>
) : (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>
  </svg>
);

export const AuthView: React.FC<AuthViewProps> = ({ onSignInSuccess, onTabChange, startRegistration = false, onReplayIntro }) => {
  const [draft] = useState(readRegistrationDraft);
  const [mode, setMode] = useState<AuthMode>(draft?.stage ?? 'login');
  useEffect(() => {
    if (startRegistration && !draft) setMode('register-email');
  }, [startRegistration, draft]);
  const [requestedAt, setRequestedAt] = useState(draft?.requestedAt ?? 0);
  const [now, setNow] = useState(Date.now);
  const busy = useRef(false);
  const [email, setEmail] = useState(draft?.email ?? '');
  const [otp, setOtp] = useState('');
  const [fullName, setFullName] = useState(draft?.fullName ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Tokens from OTP verification steps
  const [verifiedToken, setVerifiedToken] = useState('');
  const [resetToken, setResetToken] = useState('');

  const clearMessages = () => { setError(''); setSuccessMsg(''); };
  const go = (m: AuthMode) => { if (busy.current) return; if (m === 'login') clearRegistrationDraft(); setMode(m); clearMessages(); };
  useEffect(() => {
    if (!mode.startsWith('register-')) return;
    try { saveRegistrationDraft({ stage: mode as RegistrationStage, email, fullName, requestedAt }); }
    catch { setError('Could not save registration progress on this device. Keep this screen open until registration finishes.'); }
  }, [mode, email, fullName, requestedAt]);
  useEffect(() => {
    if (mode !== 'register-otp') return;
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [mode]);
  useEffect(() => {
    if (mode !== 'register-complete') return;
    let active = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) { setError(error.message); return; }
      if (data.session?.user.email?.toLowerCase() !== email.trim().toLowerCase()) {
        setMode('register-otp');
        setError('Please verify your email again to continue.');
      }
    }).catch(error => { if (active) setError(error.message || 'Could not restore your verified session.'); });
    return () => { active = false; };
  }, [mode, email]);
  const resendSeconds = Math.max(0, Math.ceil((requestedAt + 60000 - now) / 1000));

  const inputClass = "bg-transparent border-none outline-none focus:ring-0 w-full text-sm text-[#e5e2e1] placeholder:text-[#d2c4b3]/40";
  const fieldClass = "relative border-b border-[#4e4539]/40 focus-within:border-[#f2c377] transition-all py-2.5";
  const iconClass = "w-5 h-5 text-[#f2c377]/60 shrink-0";

  const EmailIcon = () => (
    <svg className={iconClass} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>
    </svg>
  );
  const LockIcon = () => (
    <svg className={iconClass} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/>
    </svg>
  );
  const UserIcon = () => (
    <svg className={iconClass} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/>
    </svg>
  );

  const modeTitle: Record<AuthMode, string> = {
    'login': 'Welcome Back, Seeker',
    'register-email': 'Begin Your Sacred Journey',
    'register-otp': 'Verify Your Email',
    'register-complete': 'Complete Your Profile',
    'forgot-email': 'Reset Your Password',
    'forgot-otp': 'Enter Reset Code',
    'forgot-reset': 'Create New Password',
  };
  const modeSubtitle: Record<AuthMode, string> = {
    'login': 'Sign in to continue your spiritual path.',
    'register-email': 'Enter your email to receive a verification code.',
    'register-otp': `We sent an 8-digit code to ${email}`,
    'register-complete': 'Set your name and password to complete registration.',
    'forgot-email': 'Enter your email to receive a reset code.',
    'forgot-otp': `We sent an 8-digit code to ${email}`,
    'forgot-reset': 'Enter your new password.',
  };

  // ── LOGIN ──
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy.current) return; clearMessages(); setLoading(true); busy.current = true;
    try {
      const u = await login(email.trim(), password);
      clearRegistrationDraft();
      onSignInSuccess({
        id: u.id, name: u.fullName, email: u.email, isLoggedIn: true,
        avatar: u.avatarUrl || '', dayStreak: u.dayStreak, booksRead: u.booksRead,
        eventsCount: u.eventsCount, chantCount: u.chantCount,
      });
      onTabChange('home');
    } catch (err) {
      const pending = readRegistrationDraft();
      if (pending?.stage === 'register-complete' && pending.email.toLowerCase() === email.trim().toLowerCase()) setMode('register-complete');
      setError((err as Error).message || 'Login failed.');
    }
    busy.current = false; setLoading(false);
  };

  // ── REGISTER: request OTP ──
  const handleRegisterRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy.current) return; clearMessages(); setLoading(true); busy.current = true;
    try {
      if (Date.now() < requestedAt + 60000) throw new Error('Please wait before requesting another code.');
      await requestRegisterOtp(email.trim());
      const sentAt = Date.now();
      setRequestedAt(sentAt);
      setMode('register-otp');
      saveRegistrationDraft({ stage: 'register-otp', email: email.trim(), fullName, requestedAt: sentAt });
    } catch (err) {
      setError((err as Error).message || 'Could not send code.');
    }
    busy.current = false; setLoading(false);
  };

  // ── REGISTER: verify OTP ──
  const handleRegisterVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy.current) return; clearMessages(); setLoading(true); busy.current = true;
    try {
      const token = await verifyRegisterOtp(email.trim(), otp.trim());
      setVerifiedToken(token);
      setMode('register-complete');
      saveRegistrationDraft({ stage: 'register-complete', email: email.trim(), fullName, requestedAt });
      setOtp('');
    } catch (err) {
      setError((err as Error).message || 'Invalid code.');
    }
    busy.current = false; setLoading(false);
  };

  // ── REGISTER: complete ──
  const handleRegisterComplete = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy.current) return; clearMessages();
    if (!fullName.trim()) { setError('Please enter your name.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setLoading(true); busy.current = true;
    try {
      const u = await completeRegistration(email.trim(), verifiedToken, fullName.trim(), password);
      clearRegistrationDraft();
      onSignInSuccess({
        id: u.id, name: u.fullName, email: u.email, isLoggedIn: true,
        avatar: u.avatarUrl || '', dayStreak: u.dayStreak, booksRead: u.booksRead, eventsCount: u.eventsCount, chantCount: u.chantCount,
      });
      onTabChange('home');
    } catch (err) {
      setError((err as Error).message || 'Registration failed.');
    }
    busy.current = false; setLoading(false);
  };

  // ── FORGOT: request OTP ──
  const handleForgotRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy.current) return; clearMessages(); setLoading(true); busy.current = true;
    try {
      await requestForgotOtp(email.trim());
      setMode('forgot-otp');
    } catch (err) {
      setError((err as Error).message || 'Could not send code.');
    }
    busy.current = false; setLoading(false);
  };

  // ── FORGOT: verify OTP ──
  const handleForgotVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy.current) return; clearMessages(); setLoading(true); busy.current = true;
    try {
      const token = await verifyForgotOtp(email.trim(), otp.trim());
      setResetToken(token);
      setOtp('');
      setMode('forgot-reset');
    } catch (err) {
      setError((err as Error).message || 'Invalid code.');
    }
    busy.current = false; setLoading(false);
  };

  // ── FORGOT: reset password ──
  const handleForgotReset = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy.current) return; clearMessages();
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setLoading(true); busy.current = true;
    try {
      await resetPassword(email.trim(), resetToken, password);
      setSuccessMsg('Password reset! Please sign in with your new password.');
      setPassword(''); setConfirmPassword('');
      setMode('login');
    } catch (err) {
      setError((err as Error).message || 'Reset failed.');
    }
    busy.current = false; setLoading(false);
  };

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#e5e2e1] relative overflow-x-hidden flex flex-col justify-center items-center px-5 py-10">
      {/* Background */}
      <div className="fixed inset-0 z-0 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center scale-110 blur-sm opacity-30"
          style={{ backgroundImage: `url('https://lh3.googleusercontent.com/aida-public/AB6AXuCAX860SnS8qk21-r8Fx7q4ahjrSLs3ofpUYRJ7K-xvI33MIRR6Rmt1vGvL2S_8vEpR0OkzzWztNjzT0DioZqCcrY_HxXjbIVLtPNqcVSBOaJwRaamQqfWSyEjI-anj20jwIokGpK5t6XUuOPBmu-QxBbMJCHNBJODL-95VWRlHC9XFsgcCzNdEz75n_ZGh1-uHEAfFXlCMcdlR5LmrELabU1r2qy-lACg5I8XEu58GRAX6uWa-POGecyIvZQW6YrMnFL4QURYXpOo')` }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0%,rgba(10,10,10,0.9)_100%)]" />
      </div>

      <div className="relative z-10 w-full max-w-sm">

        <header className="text-center mb-7">
          <div className="text-5xl text-[#f2c377] leading-none mb-2 select-none font-sanskrit">ॐ</div>
          <h1 className="font-cinzel text-2xl tracking-[0.3em] text-[#f2c377] uppercase font-bold">Harived</h1>
          <p className="font-label-sm text-[10px] text-[#e7c680]/70 tracking-[0.2em] uppercase mt-0.5">Eternal Wisdom. Timeless Truth.</p>
          <div className="mt-5">
            <h2 className="font-garamond text-xl text-[#e5e2e1] font-bold">{modeTitle[mode]}</h2>
            <p className="text-xs text-[#d2c4b3]/70 mt-1">{modeSubtitle[mode]}</p>
          </div>
        </header>

        {/* Card */}
        <div className="glass-panel p-6">
          {error && (
            <div role="alert" className="mb-4 px-4 py-2.5 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 text-xs">{error}</div>
          )}
          {successMsg && (
            <div className="mb-4 px-4 py-2.5 bg-[#f2c377]/10 border border-[#f2c377]/30 rounded-lg text-[#f2c377] text-xs">{successMsg}</div>
          )}

          {/* ── LOGIN ── */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-1">
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <EmailIcon />
                  <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="Email Address" className={inputClass} />
                </div>
              </div>
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <LockIcon />
                  <input type={showPassword ? 'text' : 'password'} required value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" className={inputClass} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="text-[#d2c4b3]/50 hover:text-[#f2c377]"><EyeIcon open={showPassword} /></button>
                </div>
              </div>
              <div className="text-right pt-1">
                <button type="button" onClick={() => go('forgot-email')} className="text-[10px] text-[#f2c377]/70 hover:text-[#f2c377] transition-colors">Forgot Password?</button>
              </div>
              <div className="pt-3">
                <button type="submit" disabled={loading} className="gold-button w-full h-12 rounded-xl font-label-sm text-[#432c00] font-bold uppercase tracking-widest text-xs disabled:opacity-50">
                  {loading ? 'Signing In…' : 'Sign In'}
                </button>
              </div>
            </form>
          )}

          {/* ── REGISTER: email ── */}
          {mode === 'register-email' && (
            <form onSubmit={handleRegisterRequestOtp} className="space-y-1">
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <EmailIcon />
                  <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="Email Address" className={inputClass} />
                </div>
              </div>
              <div className="pt-4">
                <button type="submit" disabled={loading} className="gold-button w-full h-12 rounded-xl font-label-sm text-[#432c00] font-bold uppercase tracking-widest text-xs disabled:opacity-50">
                  {loading ? 'Sending Code…' : 'Send Verification Code'}
                </button>
              </div>
            </form>
          )}

          {/* ── REGISTER: OTP ── */}
          {mode === 'register-otp' && (
            <form onSubmit={handleRegisterVerifyOtp} className="space-y-1">
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <svg className={iconClass} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                  </svg>
                  <input
                    type="text" inputMode="numeric" pattern="\d{8}" maxLength={8} required
                    value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="8-digit code" className={inputClass}
                  />
                </div>
              </div>
              <div className="pt-4">
                <button type="submit" disabled={loading || otp.length !== 8} className="gold-button w-full h-12 rounded-xl font-label-sm text-[#432c00] font-bold uppercase tracking-widest text-xs disabled:opacity-50">
                  {loading ? 'Verifying…' : 'Verify Code'}
                </button>
              </div>
              <div className="text-center pt-2">
                <button type="button" disabled={loading} onClick={() => go('register-email')} className="text-xs text-[#f2c377]/70 hover:text-[#f2c377]">← Change email</button>
                <button type="button" disabled={loading || resendSeconds > 0} onClick={handleRegisterRequestOtp} className="block mx-auto mt-3 text-xs text-[#f2c377]/70 disabled:opacity-50">{resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend code'}</button>
              </div>
            </form>
          )}

          {/* ── REGISTER: complete ── */}
          {mode === 'register-complete' && (
            <form onSubmit={handleRegisterComplete} className="space-y-1">
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <UserIcon />
                  <input type="text" required value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Full Name" className={inputClass} />
                </div>
              </div>
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <LockIcon />
                  <input type={showPassword ? 'text' : 'password'} required value={password} onChange={e => setPassword(e.target.value)} placeholder="Password (min 8 chars)" className={inputClass} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="text-[#d2c4b3]/50 hover:text-[#f2c377]"><EyeIcon open={showPassword} /></button>
                </div>
              </div>
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <LockIcon />
                  <input type={showPassword ? 'text' : 'password'} required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm Password" className={inputClass} />
                </div>
              </div>
              <div className="pt-4">
                <button type="submit" disabled={loading} className="gold-button w-full h-12 rounded-xl font-label-sm text-[#432c00] font-bold uppercase tracking-widest text-xs disabled:opacity-50">
                  {loading ? 'Creating Account…' : 'Create Account'}
                </button>
              </div>
            </form>
          )}

          {/* ── FORGOT: email ── */}
          {mode === 'forgot-email' && (
            <form onSubmit={handleForgotRequestOtp} className="space-y-1">
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <EmailIcon />
                  <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="Your Email Address" className={inputClass} />
                </div>
              </div>
              <div className="pt-4">
                <button type="submit" disabled={loading} className="gold-button w-full h-12 rounded-xl font-label-sm text-[#432c00] font-bold uppercase tracking-widest text-xs disabled:opacity-50">
                  {loading ? 'Sending Code…' : 'Send Reset Code'}
                </button>
              </div>
              <div className="text-center pt-2">
                <button type="button" onClick={() => go('login')} className="text-xs text-[#f2c377]/70 hover:text-[#f2c377]">← Back to Sign In</button>
              </div>
            </form>
          )}

          {/* ── FORGOT: OTP ── */}
          {mode === 'forgot-otp' && (
            <form onSubmit={handleForgotVerifyOtp} className="space-y-1">
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <svg className={iconClass} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                  </svg>
                  <input
                    type="text" inputMode="numeric" pattern="\d{8}" maxLength={8} required
                    value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="8-digit code" className={inputClass}
                  />
                </div>
              </div>
              <div className="pt-4">
                <button type="submit" disabled={loading || otp.length !== 8} className="gold-button w-full h-12 rounded-xl font-label-sm text-[#432c00] font-bold uppercase tracking-widest text-xs disabled:opacity-50">
                  {loading ? 'Verifying…' : 'Verify Code'}
                </button>
              </div>
              <div className="text-center pt-2">
                <button type="button" onClick={() => go('forgot-email')} className="text-xs text-[#f2c377]/70 hover:text-[#f2c377]">← Change email / resend</button>
              </div>
            </form>
          )}

          {/* ── FORGOT: reset ── */}
          {mode === 'forgot-reset' && (
            <form onSubmit={handleForgotReset} className="space-y-1">
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <LockIcon />
                  <input type={showPassword ? 'text' : 'password'} required value={password} onChange={e => setPassword(e.target.value)} placeholder="New Password (min 8 chars)" className={inputClass} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="text-[#d2c4b3]/50 hover:text-[#f2c377]"><EyeIcon open={showPassword} /></button>
                </div>
              </div>
              <div className={fieldClass}>
                <div className="flex items-center gap-3 px-1">
                  <LockIcon />
                  <input type={showPassword ? 'text' : 'password'} required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm New Password" className={inputClass} />
                </div>
              </div>
              <div className="pt-4">
                <button type="submit" disabled={loading} className="gold-button w-full h-12 rounded-xl font-label-sm text-[#432c00] font-bold uppercase tracking-widest text-xs disabled:opacity-50">
                  {loading ? 'Resetting…' : 'Reset Password'}
                </button>
              </div>
            </form>
          )}

          {/* Toggle login / register */}
          {(mode === 'login' || mode === 'register-email') && (
            <p className="text-center text-xs text-[#d2c4b3]/60 mt-5">
              {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
              <button
                onClick={() => go(mode === 'login' ? 'register-email' : 'login')}
                className="text-[#f2c377] font-bold hover:underline"
              >
                {mode === 'login' ? 'Register' : 'Sign In'}
              </button>
            </p>
          )}

          <p className="text-center font-label-sm text-[10px] text-[#d2c4b3]/40 mt-4">
            By continuing, you agree to our{' '}
            <span className="text-[#e7c680]/60 underline cursor-pointer">Terms</span>
            {' '}•{' '}
            <span className="text-[#e7c680]/60 underline cursor-pointer">Privacy Policy</span>
          </p>
        </div>
      </div>
    </div>
  );
};
