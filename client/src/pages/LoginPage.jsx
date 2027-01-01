import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

function sanitizeNextUrl(raw) {
  if (!raw || typeof raw !== 'string') return '/admin';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/admin';
  }
  return trimmed;
}

const secondaryBtnStyle = {
  flex: 1,
  padding: '10px 14px',
  borderRadius: 8,
  border: '1px solid #334155',
  background: '#0f172a',
  color: '#e2e8f0',
  fontSize: '0.88rem',
  fontWeight: 600,
  cursor: 'pointer',
  textAlign: 'center',
  textDecoration: 'none'
};

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const nextUrl = sanitizeNextUrl(searchParams.get('next'));

  // 'login' | 'register' | 'forgot' | 'forgot-sent'
  const [view, setView] = useState('login');
  const [msg, setMsg] = useState({ text: '', type: '' });
  const [sendingReset, setSendingReset] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regDrive, setRegDrive] = useState('default');

  const [resetEmail, setResetEmail] = useState('');

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  function switchTab(tab) {
    setMsg({ text: '', type: '' });
    setView(tab);
  }

  async function handleLogin(e) {
    e.preventDefault();
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: loginEmail, password: loginPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: data.error || 'Login failed', type: 'err' });
    window.location.href = nextUrl;
  }

  async function handleRegister(e) {
    e.preventDefault();
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: regName, email: regEmail, password: regPassword, driveId: regDrive })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: data.error || 'Registration failed', type: 'err' });
    window.location.href = nextUrl;
  }

  async function handleForgot(e) {
    e.preventDefault();
    if (sendingReset) return;
    setSendingReset(true);
    setMsg({ text: '', type: '' });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
        signal: controller.signal
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 429) {
        const wait = data.retryAfterSeconds ? ` Try again in ~${data.retryAfterSeconds}s.` : '';
        return setMsg({ text: (data.error || 'Too many reset requests.') + wait, type: 'err' });
      }
      if (!res.ok) {
        return setMsg({ text: data.error || 'Failed to send reset link.', type: 'err' });
      }

      setResendCooldown(60);
      setView('forgot-sent');
      setMsg({
        text: data.message || 'If an account exists for that email, a password reset link has been sent.',
        type: 'ok'
      });
    } catch (err) {
      setMsg({
        text: err?.name === 'AbortError'
          ? 'Request timed out waiting on the server.'
          : 'Network error while requesting reset link.',
        type: 'err'
      });
    } finally {
      clearTimeout(timeoutId);
      setSendingReset(false);
    }
  }

  const activeAuthTab = view === 'register' ? 'register' : 'login';

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0f172a', color: '#f8fafc', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 420, background: '#1e293b', border: '1px solid #334155', borderRadius: 14, padding: 28 }}>
        <h1 style={{ margin: '0 0 6px', fontSize: '1.4rem' }}>WhoseNext Admin</h1>
        <p style={{ margin: '0 0 20px', color: '#94a3b8', fontSize: '0.9rem' }}>Sign in to manage a placement drive pipeline.</p>

        <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
          {['login', 'register'].map((tab) => {
            const active = activeAuthTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => switchTab(tab)}
                style={{
                  flex: 1, padding: 9, borderRadius: 8, border: '1px solid #334155', cursor: 'pointer', fontWeight: 600,
                  background: active ? '#3b82f6' : 'transparent',
                  color: active ? '#fff' : '#94a3b8'
                }}
              >
                {tab[0].toUpperCase() + tab.slice(1)}
              </button>
            );
          })}
        </div>

        {view === 'login' && (
          <form onSubmit={handleLogin}>
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Email</label>
            <input type="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Password</label>
            <input type="password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <div style={{ marginTop: 10, textAlign: 'right' }}>
              <button
                type="button"
                onClick={() => { setMsg({ text: '', type: '' }); setView('forgot'); }}
                style={{ background: 'none', border: 0, padding: 0, color: '#60a5fa', fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Forgot password?
              </button>
            </div>
            <button type="submit" style={{ width: '100%', marginTop: 14, padding: 11, borderRadius: 8, border: 0, background: '#3b82f6', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Sign In</button>
          </form>
        )}

        {view === 'register' && (
          <form onSubmit={handleRegister}>
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Full Name</label>
            <input type="text" value={regName} onChange={(e) => setRegName(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Email</label>
            <input type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Password (min 8 chars)</label>
            <input type="password" minLength={8} value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Initial Drive ID</label>
            <input type="text" value={regDrive} onChange={(e) => setRegDrive(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <button type="submit" style={{ width: '100%', marginTop: 18, padding: 11, borderRadius: 8, border: 0, background: '#3b82f6', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Create Account</button>
          </form>
        )}

        {view === 'forgot' && (
          <form onSubmit={handleForgot}>
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Account Email</label>
            <input type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <button type="submit" disabled={sendingReset} style={{ width: '100%', marginTop: 18, padding: 11, borderRadius: 8, border: 0, background: '#3b82f6', color: '#fff', fontWeight: 700, cursor: sendingReset ? 'not-allowed' : 'pointer', opacity: sendingReset ? 0.7 : 1 }}>
              {sendingReset ? 'Sending...' : 'Send Reset Link'}
            </button>
            <button
              type="button"
              onClick={() => { setMsg({ text: '', type: '' }); setView('login'); }}
              style={{ ...secondaryBtnStyle, width: '100%', marginTop: 10 }}
            >
              Back to Sign In
            </button>
          </form>
        )}

        {view === 'forgot-sent' && (
          <div style={{ marginTop: 10, display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={() => { setMsg({ text: '', type: '' }); setView('login'); }}
              style={secondaryBtnStyle}
            >
              Back to Sign In
            </button>
            <button
              type="button"
              disabled={resendCooldown > 0}
              onClick={() => { setMsg({ text: '', type: '' }); setView('forgot'); }}
              style={{
                ...secondaryBtnStyle,
                color: resendCooldown > 0 ? '#64748b' : '#e2e8f0',
                cursor: resendCooldown > 0 ? 'not-allowed' : 'pointer',
                opacity: resendCooldown > 0 ? 0.65 : 1
              }}
            >
              {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend'}
            </button>
          </div>
        )}

        {msg.text && (
          <div style={{ marginTop: 14, fontSize: '0.86rem', lineHeight: 1.5, color: msg.type === 'err' ? '#ef4444' : '#22c55e' }}>
            {msg.text}
          </div>
        )}
      </div>
    </div>
  );
}