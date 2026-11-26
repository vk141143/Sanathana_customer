import express from 'express';
import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Resend } from 'resend';

// ── helpers ──────────────────────────────────────────────────
function adminDb(env: NodeJS.ProcessEnv) {
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('AUTH_NOT_CONFIGURED');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function resendClient(env: NodeJS.ProcessEnv) {
  const key = env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_NOT_CONFIGURED');
  return new Resend(key);
}

function generateOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

function hashToken(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

function generateSessionToken(): string {
  return crypto.randomBytes(48).toString('hex');
}

const OTP_RATE_LIMIT_MS = 60_000;
const OTP_MAX_ATTEMPTS = 5;

function otpEmailHtml(otp: string, purpose: 'register' | 'reset'): string {
  const action = purpose === 'register' ? 'verify your email' : 'reset your password';
  return `<!DOCTYPE html><html><body style="background:#0A0A0A;color:#e5e2e1;font-family:Georgia,serif;padding:40px 20px;text-align:center;">
  <div style="max-width:480px;margin:0 auto;background:#1a1510;border:1px solid #4e4539;border-radius:12px;padding:40px;">
    <div style="font-size:48px;color:#f2c377;margin-bottom:8px;">ॐ</div>
    <h1 style="font-size:22px;letter-spacing:0.3em;color:#f2c377;text-transform:uppercase;margin:0 0 4px;">Harived</h1>
    <p style="font-size:10px;color:#e7c680;letter-spacing:0.2em;text-transform:uppercase;margin:0 0 32px;">Eternal Wisdom. Timeless Truth.</p>
    <p style="color:#d2c4b3;margin-bottom:24px;">Your one-time code to ${action}:</p>
    <div style="font-size:40px;font-weight:bold;letter-spacing:0.3em;color:#f2c377;background:#0A0A0A;border-radius:8px;padding:20px;margin-bottom:24px;">${otp}</div>
    <p style="color:#d2c4b3;font-size:13px;">This code expires in <strong style="color:#f2c377;">10 minutes</strong>.</p>
    <p style="color:#d2c4b3;font-size:12px;margin-top:24px;opacity:0.6;">If you did not request this, please ignore this email.</p>
  </div></body></html>`;
}

// ── router ────────────────────────────────────────────────────
export function createAuthRouter(env: NodeJS.ProcessEnv = process.env) {
  const router = express.Router();
  router.use(express.json({ limit: '8kb' }));

  const fail = (res: express.Response, status: number, code: string, message?: string) =>
    res.status(status).json({ error: code, message: message ?? code });

  // POST /api/auth/register/request-otp
  router.post('/register/request-otp', async (req, res) => {
    const { email } = req.body ?? {};
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return fail(res, 400, 'INVALID_EMAIL');
    }
    const normalEmail = email.trim().toLowerCase();
    try {
      const db = adminDb(env);
      const { data: existing } = await db.from('users').select('id,email_verified').eq('email', normalEmail).maybeSingle();
      if (existing?.email_verified) {
        return fail(res, 409, 'EMAIL_ALREADY_REGISTERED', 'This email already has an account. Please sign in.');
      }
      const { data: recent } = await db.from('auth_otps')
        .select('created_at').eq('email', normalEmail).eq('purpose', 'register')
        .gt('created_at', new Date(Date.now() - OTP_RATE_LIMIT_MS).toISOString())
        .order('created_at', { ascending: false }).limit(1);
      if (recent && recent.length > 0) {
        return fail(res, 429, 'OTP_RATE_LIMIT', 'Please wait a moment before requesting another code.');
      }
      const otp = generateOtp();
      await db.from('auth_otps').insert({ email: normalEmail, otp_hash: hashToken(otp), purpose: 'register' });
      const { error: sendError } = await resendClient(env).emails.send({
        from: 'Harived <noreply@lendrixventech.com>',
        to: normalEmail,
        subject: 'Your Harived verification code',
        html: otpEmailHtml(otp, 'register'),
      });
      if (sendError) {
        console.error('[auth] register/request-otp: resend send failed:', sendError);
        return fail(res, 502, 'EMAIL_SEND_FAILED', 'Could not send verification email. Please try again.');
      }
      return res.json({ ok: true });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '';
      if (msg === 'AUTH_NOT_CONFIGURED') {
        console.error('[auth] register/request-otp: SUPABASE_SERVICE_ROLE_KEY or SUPABASE_URL is not set in environment');
        return fail(res, 503, msg, 'Auth backend is not configured. Set SUPABASE_SERVICE_ROLE_KEY and SUPABASE_URL (or VITE_SUPABASE_URL) in .env.local and restart the server.');
      }
      if (msg === 'RESEND_NOT_CONFIGURED') {
        console.error('[auth] register/request-otp: RESEND_API_KEY is not set in environment');
        return fail(res, 503, msg, 'Email service is not configured. Set RESEND_API_KEY in .env.local and restart the server.');
      }
      console.error('[auth] register/request-otp', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  // POST /api/auth/register/verify-otp
  router.post('/register/verify-otp', async (req, res) => {
    const { email, otp } = req.body ?? {};
    if (!email || !otp || typeof otp !== 'string' || !/^\d{6}$/.test(otp)) return fail(res, 400, 'INVALID_REQUEST');
    const normalEmail = email.trim().toLowerCase();
    try {
      const db = adminDb(env);
      const { data: record } = await db.from('auth_otps')
        .select('id,otp_hash,attempts')
        .eq('email', normalEmail).eq('purpose', 'register').eq('used', false)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!record) return fail(res, 400, 'OTP_INVALID_OR_EXPIRED', 'Code is invalid or expired. Please request a new one.');
      if (record.attempts >= OTP_MAX_ATTEMPTS) return fail(res, 429, 'OTP_TOO_MANY_ATTEMPTS', 'Too many attempts. Please request a new code.');

      await db.from('auth_otps').update({ attempts: record.attempts + 1 }).eq('id', record.id);
      if (hashToken(otp) !== record.otp_hash) return fail(res, 400, 'OTP_INCORRECT', 'Incorrect code. Please try again.');

      await db.from('auth_otps').update({ used: true }).eq('id', record.id);
      // Issue a short-lived verified token for the complete step
      const verifiedToken = crypto.randomBytes(32).toString('hex');
      await db.from('auth_otps').insert({
        email: normalEmail, otp_hash: hashToken(verifiedToken), purpose: 'register',
        used: false, expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
      return res.json({ ok: true, verifiedToken });
    } catch (e) {
      console.error('[auth] register/verify-otp', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  // POST /api/auth/register/complete
  router.post('/register/complete', async (req, res) => {
    const { email, verifiedToken, fullName, password } = req.body ?? {};
    if (!email || !verifiedToken || !fullName?.trim() || !password || password.length < 8) {
      return fail(res, 400, 'INVALID_REQUEST', 'Name and password (min 8 chars) are required.');
    }
    const normalEmail = email.trim().toLowerCase();
    try {
      const db = adminDb(env);
      const { data: marker } = await db.from('auth_otps')
        .select('id').eq('email', normalEmail).eq('purpose', 'register').eq('used', false)
        .eq('otp_hash', hashToken(verifiedToken))
        .gt('expires_at', new Date().toISOString()).limit(1).maybeSingle();
      if (!marker) return fail(res, 400, 'VERIFICATION_EXPIRED', 'Verification expired. Please start again.');

      await db.from('auth_otps').update({ used: true }).eq('id', marker.id);
      const passwordHash = await hashPassword(password);
      const { data: user, error: upsertErr } = await db.from('users')
        .upsert({ email: normalEmail, full_name: fullName.trim(), password_hash: passwordHash, email_verified: true },
          { onConflict: 'email' })
        .select('id,full_name,email').single();
      if (upsertErr || !user) {
        console.error('[auth] register/complete upsert', upsertErr);
        return fail(res, 500, 'REGISTRATION_FAILED');
      }
      const token = generateSessionToken();
      await db.from('sessions').insert({ user_id: user.id, token_hash: hashToken(token) });
      return res.json({ ok: true, token, user: { id: user.id, email: user.email, fullName: user.full_name } });
    } catch (e) {
      console.error('[auth] register/complete', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  // POST /api/auth/login
  router.post('/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    if (!email || !password) return fail(res, 400, 'INVALID_REQUEST');
    const normalEmail = email.trim().toLowerCase();
    try {
      const db = adminDb(env);
      const { data: user } = await db.from('users')
        .select('id,full_name,email,password_hash,email_verified,avatar_url,day_streak,books_read,events_count,chant_count')
        .eq('email', normalEmail).maybeSingle();
      if (!user || !user.password_hash) return fail(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      if (!user.email_verified) return fail(res, 403, 'EMAIL_NOT_VERIFIED', 'Please verify your email first.');
      if (!await verifyPassword(password, user.password_hash)) return fail(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');

      const token = generateSessionToken();
      await db.from('sessions').insert({ user_id: user.id, token_hash: hashToken(token) });
      return res.json({
        ok: true, token,
        user: { id: user.id, email: user.email, fullName: user.full_name, avatarUrl: user.avatar_url,
          dayStreak: user.day_streak, booksRead: user.books_read, eventsCount: user.events_count, chantCount: user.chant_count },
      });
    } catch (e) {
      console.error('[auth] login', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  // POST /api/auth/forgot/request-otp
  router.post('/forgot/request-otp', async (req, res) => {
    const { email } = req.body ?? {};
    if (!email || typeof email !== 'string') return fail(res, 400, 'INVALID_EMAIL');
    const normalEmail = email.trim().toLowerCase();
    try {
      const db = adminDb(env);
      const { data: user } = await db.from('users').select('id').eq('email', normalEmail).eq('email_verified', true).maybeSingle();
      // Always return ok — no email enumeration
      if (!user) return res.json({ ok: true });

      const { data: recent } = await db.from('auth_otps')
        .select('created_at').eq('email', normalEmail).eq('purpose', 'reset')
        .gt('created_at', new Date(Date.now() - OTP_RATE_LIMIT_MS).toISOString()).limit(1);
      if (recent && recent.length > 0) return fail(res, 429, 'OTP_RATE_LIMIT', 'Please wait before requesting another code.');

      const otp = generateOtp();
      await db.from('auth_otps').insert({ email: normalEmail, otp_hash: hashToken(otp), purpose: 'reset' });
      const { error: sendError } = await resendClient(env).emails.send({
        from: 'Harived <noreply@lendrixventech.com>',
        to: normalEmail,
        subject: 'Reset your Harived password',
        html: otpEmailHtml(otp, 'reset'),
      });
      if (sendError) {
        console.error('[auth] forgot/request-otp: resend send failed:', sendError);
        return fail(res, 502, 'EMAIL_SEND_FAILED', 'Could not send reset email. Please try again.');
      }
      return res.json({ ok: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg === 'AUTH_NOT_CONFIGURED') {
        console.error('[auth] forgot/request-otp: SUPABASE_SERVICE_ROLE_KEY or SUPABASE_URL is not set in environment');
        return fail(res, 503, msg);
      }
      if (msg === 'RESEND_NOT_CONFIGURED') {
        console.error('[auth] forgot/request-otp: RESEND_API_KEY is not set in environment');
        return fail(res, 503, msg);
      }
      console.error('[auth] forgot/request-otp', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  // POST /api/auth/forgot/verify-otp
  router.post('/forgot/verify-otp', async (req, res) => {
    const { email, otp } = req.body ?? {};
    if (!email || !otp || !/^\d{6}$/.test(otp)) return fail(res, 400, 'INVALID_REQUEST');
    const normalEmail = email.trim().toLowerCase();
    try {
      const db = adminDb(env);
      const { data: record } = await db.from('auth_otps')
        .select('id,otp_hash,attempts').eq('email', normalEmail).eq('purpose', 'reset')
        .eq('used', false).gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!record) return fail(res, 400, 'OTP_INVALID_OR_EXPIRED', 'Code is invalid or expired.');
      if (record.attempts >= OTP_MAX_ATTEMPTS) return fail(res, 429, 'OTP_TOO_MANY_ATTEMPTS');

      await db.from('auth_otps').update({ attempts: record.attempts + 1 }).eq('id', record.id);
      if (hashToken(otp) !== record.otp_hash) return fail(res, 400, 'OTP_INCORRECT', 'Incorrect code. Please try again.');

      await db.from('auth_otps').update({ used: true }).eq('id', record.id);
      const resetToken = crypto.randomBytes(32).toString('hex');
      await db.from('auth_otps').insert({
        email: normalEmail, otp_hash: hashToken(resetToken), purpose: 'reset',
        used: false, expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
      return res.json({ ok: true, resetToken });
    } catch (e) {
      console.error('[auth] forgot/verify-otp', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  // POST /api/auth/forgot/reset
  router.post('/forgot/reset', async (req, res) => {
    const { email, resetToken, newPassword } = req.body ?? {};
    if (!email || !resetToken || !newPassword || newPassword.length < 8) return fail(res, 400, 'INVALID_REQUEST');
    const normalEmail = email.trim().toLowerCase();
    try {
      const db = adminDb(env);
      const { data: marker } = await db.from('auth_otps')
        .select('id').eq('email', normalEmail).eq('purpose', 'reset').eq('used', false)
        .eq('otp_hash', hashToken(resetToken))
        .gt('expires_at', new Date().toISOString()).limit(1).maybeSingle();
      if (!marker) return fail(res, 400, 'RESET_TOKEN_EXPIRED', 'Reset session expired. Please start again.');

      await db.from('auth_otps').update({ used: true }).eq('id', marker.id);
      const passwordHash = await hashPassword(newPassword);
      const { data: user } = await db.from('users').select('id').eq('email', normalEmail).single();
      if (!user) return fail(res, 400, 'USER_NOT_FOUND');
      await db.from('users').update({ password_hash: passwordHash }).eq('id', user.id);
      // Invalidate all existing sessions
      await db.from('sessions').delete().eq('user_id', user.id);
      return res.json({ ok: true });
    } catch (e) {
      console.error('[auth] forgot/reset', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  // POST /api/auth/logout
  router.post('/logout', async (req, res) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return res.json({ ok: true });
    try {
      const db = adminDb(env);
      await db.from('sessions').delete().eq('token_hash', hashToken(token));
    } catch { /* best-effort */ }
    return res.json({ ok: true });
  });

  // GET /api/auth/me
  router.get('/me', async (req, res) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return fail(res, 401, 'AUTH_REQUIRED');
    try {
      const db = adminDb(env);
      const { data: session } = await db.from('sessions')
        .select('user_id,expires_at').eq('token_hash', hashToken(token)).maybeSingle();
      if (!session || new Date(session.expires_at) < new Date()) return fail(res, 401, 'SESSION_EXPIRED');

      const { data: user } = await db.from('users')
        .select('id,full_name,email,avatar_url,day_streak,books_read,events_count,chant_count')
        .eq('id', session.user_id).maybeSingle();
      if (!user) return fail(res, 401, 'AUTH_REQUIRED');

      await db.from('sessions').update({ last_seen: new Date().toISOString() }).eq('token_hash', hashToken(token));
      return res.json({ id: user.id, email: user.email, fullName: user.full_name, avatarUrl: user.avatar_url,
        dayStreak: user.day_streak, booksRead: user.books_read, eventsCount: user.events_count, chantCount: user.chant_count });
    } catch (e) {
      console.error('[auth] me', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  // PUT /api/auth/profile
  router.put('/profile', async (req, res) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return fail(res, 401, 'AUTH_REQUIRED');
    const { fullName, mobile } = req.body ?? {};
    try {
      const db = adminDb(env);
      const { data: session } = await db.from('sessions')
        .select('user_id,expires_at').eq('token_hash', hashToken(token)).maybeSingle();
      if (!session || new Date(session.expires_at) < new Date()) return fail(res, 401, 'SESSION_EXPIRED');

      const updates: Record<string, unknown> = {};
      if (fullName?.trim()) updates.full_name = fullName.trim();
      if (mobile?.trim()) updates.mobile = mobile.trim();
      if (!Object.keys(updates).length) return fail(res, 400, 'NOTHING_TO_UPDATE');

      const { data: user, error } = await db.from('users').update(updates)
        .eq('id', session.user_id)
        .select('id,full_name,email,avatar_url,day_streak,books_read,events_count,chant_count').single();
      if (error || !user) return fail(res, 500, 'UPDATE_FAILED');
      return res.json({ ok: true, user });
    } catch (e) {
      console.error('[auth] profile', e);
      return fail(res, 500, 'SERVER_ERROR');
    }
  });

  return router;
}
