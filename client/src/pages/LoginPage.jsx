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

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const nextUrl = sanitizeNextUrl(searchParams.get('next'));

  const [view, setView] = useState('login'); // 'login' | 'register' | 'reset' | 'reset-confirm'
  const [msg, setMsg] = useState({ text: '', type: '' });

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regDrive, setRegDrive] = useState('default');

  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [showSpamWarning, setShowSpamWarning] = useState(false);

  useEffect(() => {
    const mode = searchParams.get('mode');
    const emailParam = searchParams.get('email');
    const tokenParam = searchParams.get('token');

    if (emailParam) setResetEmail(emailParam);
    if (tokenParam) setResetToken(tokenParam);

    if (mode === 'reset' || tokenParam) {
      setView(tokenParam ? 'reset-confirm' : 'reset');
      setShowSpamWarning(true);
    }
  }, [searchParams]);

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
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: resetEmail })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: data.error || 'Failed', type: 'err' });
    if (data.devResetToken) setResetToken(data.devResetToken);
    setShowSpamWarning(true);
    setView('reset-confirm');
    setMsg({
      text: data.devResetToken ? 'Dev token prefilled. Enter new password.' : (data.message || 'Check email.'),
      type: 'ok'
    });
  }

  async function handleResetConfirm(e) {
    e.preventDefault();
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: resetEmail, token: resetToken, newPassword: resetNewPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ text: data.error || 'Reset failed', type: 'err' });
    setResetToken('');
    setResetNewPassword('');
    setShowSpamWarning(false);
    setView('login');
    setMsg({ text: data.message || 'Password updated.', type: 'ok' });
  }

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0f172a', color: '#f8fafc', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 420, background: '#1e293b', border: '1px solid #334155', borderRadius: 14, padding: 28 }}>
        <h1 style={{ margin: '0 0 6px', fontSize: '1.4rem' }}>WhoseNext Admin</h1>
        <p style={{ margin: '0 0 20px', color: '#94a3b8', fontSize: '0.9rem' }}>Sign in to manage a placement drive pipeline.</p>

        <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
          {['login', 'register', 'reset'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setView(tab);
                setMsg({ text: '', type: '' });
                if (tab !== 'reset') setShowSpamWarning(false);
              }}
              style={{
                flex: 1, padding: 9, borderRadius: 8, border: '1px solid #334155', cursor: 'pointer', fontWeight: 600,
                background: (view === tab || (tab === 'reset' && view === 'reset-confirm')) ? '#3b82f6' : 'transparent',
                color: (view === tab || (tab === 'reset' && view === 'reset-confirm')) ? '#fff' : '#94a3b8'
              }}
            >
              {tab[0].toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        {view === 'login' && (
          <form onSubmit={handleLogin}>
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Email</label>
            <input type="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Password</label>
            <input type="password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <button type="submit" style={{ width: '100%', marginTop: 18, padding: 11, borderRadius: 8, border: 0, background: '#3b82f6', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Sign In</button>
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

        {view === 'reset' && (
          <form onSubmit={handleForgot}>
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Account Email</label>
            <input type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <button type="submit" style={{ width: '100%', marginTop: 18, padding: 11, borderRadius: 8, border: 0, background: '#3b82f6', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Send Reset Link</button>
          </form>
        )}

        {view === 'reset-confirm' && (
          <form onSubmit={handleResetConfirm}>
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Account Email</label>
            <input type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Reset Token</label>
            <input type="text" value={resetToken} onChange={(e) => setResetToken(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>New Password (min 8 chars)</label>
            <input type="password" minLength={8} value={resetNewPassword} onChange={(e) => setResetNewPassword(e.target.value)} required style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }} />
            <button type="submit" style={{ width: '100%', marginTop: 18, padding: 11, borderRadius: 8, border: 0, background: '#3b82f6', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Update Password</button>
          </form>
        )}

        {showSpamWarning && (
          <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 8, background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)', color: '#fcd34d', fontSize: '0.82rem', lineHeight: 1.45 }}>
            Emails sent via Gmail SMTP without a custom domain often land in <strong>Spam</strong> or <strong>Promotions</strong>. Check those folders first and mark it as Not spam if found.
          </div>
        )}

        {msg.text && (
          <div style={{ marginTop: 14, fontSize: '0.86rem', color: msg.type === 'err' ? '#ef4444' : '#22c55e' }}>
            {msg.text}
          </div>
        )}
      </div>
    </div>
  );
}