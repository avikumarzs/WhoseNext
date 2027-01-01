import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

const secondaryBtnStyle = {
  display: 'block',
  width: '100%',
  marginTop: 12,
  padding: '10px 14px',
  borderRadius: 8,
  border: '1px solid #334155',
  background: '#0f172a',
  color: '#e2e8f0',
  fontSize: '0.88rem',
  fontWeight: 600,
  cursor: 'pointer',
  textAlign: 'center',
  textDecoration: 'none',
  boxSizing: 'border-box'
};

function parseResetParams(location) {
  const hashRaw = (location.hash || '').replace(/^#/, '');
  const hashParams = new URLSearchParams(hashRaw);
  const searchParams = new URLSearchParams(location.search || '');

  return {
    email: (hashParams.get('email') || searchParams.get('email') || '').trim(),
    token: (hashParams.get('token') || searchParams.get('token') || '').trim()
  };
}

export default function ResetPasswordPage() {
  const location = useLocation();
  const [email, setEmail] = useState(() => parseResetParams(location).email);
  const [token, setToken] = useState(() => parseResetParams(location).token);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [msg, setMsg] = useState({ text: '', type: '' });

  useEffect(() => {
    const parsed = parseResetParams(location);
    if (parsed.email) setEmail(parsed.email);
    if (parsed.token) setToken(parsed.token);

    if (location.hash || location.search) {
      window.history.replaceState({}, document.title, location.pathname);
    }
  }, [location]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    if (!email || !token) {
      return setMsg({ text: 'Invalid or missing reset link parameters.', type: 'err' });
    }
    if (newPassword !== confirmPassword) {
      return setMsg({ text: 'Passwords do not match.', type: 'err' });
    }

    setSubmitting(true);
    setMsg({ text: '', type: '' });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, token, newPassword }),
        signal: controller.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return setMsg({ text: data.error || 'Password reset failed.', type: 'err' });
      }
      setDone(true);
      setToken('');
      setNewPassword('');
      setConfirmPassword('');
      setMsg({ text: data.message || 'Password updated. You can now sign in.', type: 'ok' });
    } catch (err) {
      setMsg({
        text: err?.name === 'AbortError'
          ? 'Request timed out waiting on the server.'
          : 'Network error while updating password.',
        type: 'err'
      });
    } finally {
      clearTimeout(timeoutId);
      setSubmitting(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0f172a', color: '#f8fafc', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 420, background: '#1e293b', border: '1px solid #334155', borderRadius: 14, padding: 28 }}>
        <h1 style={{ margin: '0 0 6px', fontSize: '1.4rem' }}>Reset Password</h1>
        <p style={{ margin: '0 0 20px', color: '#94a3b8', fontSize: '0.9rem' }}>Choose a new password for your WhoseNext account.</p>

        {!done && (
          <form onSubmit={handleSubmit}>
            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Account Email</label>
            <input
              type="email"
              value={email}
              readOnly
              style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#94a3b8' }}
            />

            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>New Password (min 8 chars)</label>
            <input
              type="password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }}
            />

            <label style={{ display: 'block', fontSize: '0.82rem', color: '#94a3b8', margin: '12px 0 5px' }}>Confirm New Password</label>
            <input
              type="password"
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc' }}
            />

            <button
              type="submit"
              disabled={submitting}
              style={{ width: '100%', marginTop: 18, padding: 11, borderRadius: 8, border: 0, background: '#3b82f6', color: '#fff', fontWeight: 700, cursor: submitting ? 'not-allowed' : 'pointer', opacity: submitting ? 0.7 : 1 }}
            >
              {submitting ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        )}

        {msg.text && (
          <div style={{ marginTop: 14, fontSize: '0.86rem', lineHeight: 1.5, color: msg.type === 'err' ? '#ef4444' : '#22c55e' }}>
            {msg.text}
          </div>
        )}

        <a href="/login" style={secondaryBtnStyle}>Back to Sign In</a>
      </div>
    </div>
  );
}