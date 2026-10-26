import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LoginOtpError, safeNextPath, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import { useStore } from '../state/store';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const token = useStore((s) => s.token);
  const applySession = useStore((s) => s.applySession);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<'phone' | 'otp'>('phone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [otpLength, setOtpLength] = useState(6);

  useEffect(() => {
    if (token) navigate(next, { replace: true });
  }, [token, next, navigate]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = window.setInterval(() => setResendIn((n) => (n <= 1 ? 0 : n - 1)), 1000);
    return () => window.clearInterval(id);
  }, [resendIn]);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const policy = await sendLoginOtp(API_BASE, phone);
      setOtpLength(policy.otpLength);
      setResendIn(policy.resendAfter);
      setPhase('otp');
    } catch (e) {
      setError(e instanceof LoginOtpError ? e.message : 'Could not send OTP');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError('');
    try {
      const session = await verifyLoginOtp(API_BASE, phone, code);
      if (!applySession) throw new LoginOtpError(500, 'CLIENT', 'Sign-in is not ready. Reload and try again.');
      await applySession(session.token, session.refreshToken);
      navigate(next, { replace: true });
    } catch (e) {
      setError(e instanceof LoginOtpError ? e.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const phoneReady = phone.replace(/\D/g, '').length === 10;

  return (
    <main className="wrap" style={{ maxWidth: 420, margin: '2rem auto', padding: '0 1rem' }}>
      <h1>Sign in to Faltu</h1>
      <p className="muted">Groceries and food. We text a code to your mobile. No password.</p>
      {error ? <p role="alert" className="badge status-error">{error}</p> : null}
      {phase === 'phone' ? (
        <form
          onSubmit={(e) => { e.preventDefault(); if (phoneReady && !busy) void send(); }}
        >
          <label htmlFor="login-phone">Mobile number</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span aria-hidden="true">+91</span>
            <input
              id="login-phone"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={10}
              value={phone}
              placeholder="9876543210"
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
            />
          </div>
          <button type="submit" className="primary" disabled={!phoneReady || busy} style={{ marginTop: 12 }}>
            {busy ? 'Sending…' : 'Continue'}
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (code.length >= otpLength && !busy) void verify(); }}>
          <label htmlFor="login-otp">Code sent to +91 {phone}</label>
          <input
            id="login-otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={otpLength}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, otpLength))}
          />
          <button type="submit" className="primary" disabled={code.length < otpLength || busy} style={{ marginTop: 12 }}>
            {busy ? 'Checking…' : 'Verify'}
          </button>
          <button type="button" className="ghost" disabled={resendIn > 0 || busy} onClick={() => void send()}>
            {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
          </button>
          <button type="button" className="ghost" onClick={() => { setPhase('phone'); setCode(''); setError(''); }}>
            Change number
          </button>
        </form>
      )}
    </main>
  );
}
