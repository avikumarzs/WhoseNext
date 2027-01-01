import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getDisplayKey, getDriveId } from '../api/client';
import { useDriveSocket } from '../hooks/useDriveSocket';

export default function DisplayPage() {
  const driveId = useMemo(() => getDriveId(), []);
  const displayKey = useMemo(() => getDisplayKey(), []);
  const driveQuery = `?driveId=${encodeURIComponent(driveId)}`;

  const [company, setCompany] = useState('Placement Drive');
  const [queue, setQueue] = useState([]);
  const [search, setSearch] = useState('');
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
  const [flashActive, setFlashActive] = useState(false);
  const [authNotice, setAuthNotice] = useState('');

  const chimeRef = useRef(null);
  const pendingFlashRef = useRef(false);
  const flashTimerRef = useRef(null);

  useEffect(() => {
    document.body.classList.toggle('dark-mode', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    const id = setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  const fetchUpdates = useCallback(async () => {
    try {
      const [metaRes, queueRes] = await Promise.all([
        fetch(`/get-company${driveQuery}`),
        fetch(`/get-queue${driveQuery}`)
      ]);
      if (metaRes.status === 403 || queueRes.status === 403) {
        setAuthNotice('Live updates require a valid display key for this drive.');
        return;
      }
      if (!metaRes.ok || !queueRes.ok) return;
      setAuthNotice('');
      const metaData = await metaRes.json();
      const queueData = await queueRes.json();
      if (metaData?.company) setCompany(metaData.company);
      setQueue(Array.isArray(queueData) ? queueData : []);
    } catch (err) {
      console.error(err);
    }
  }, [driveQuery]);

  useEffect(() => {
    fetchUpdates();
  }, [fetchUpdates]);

  const isSameDrive = (payload) => !payload?.driveId || payload.driveId === driveId;

  const handleRefresh = useCallback(async (payload) => {
    if (!isSameDrive(payload)) return;
    await fetchUpdates();
    if (pendingFlashRef.current) {
      pendingFlashRef.current = false;
      setFlashActive(true);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setFlashActive(false), 2000);
    }
  }, [fetchUpdates]);

  useDriveSocket({
    driveId,
    displayKey,
    handlers: {
      authError: (err) => setAuthNotice(err?.error || 'Live updates require a valid display key.'),
      queueUpdated: handleRefresh,
      studentAdded: handleRefresh,
      studentUpdated: handleRefresh,
      studentRemoved: handleRefresh,
      queueReset: handleRefresh,
      companyUpdated: handleRefresh,
      playChime: (payload) => {
        if (!isSameDrive(payload)) return;
        pendingFlashRef.current = true;
        if (chimeRef.current) {
          chimeRef.current.currentTime = 0;
          chimeRef.current.play().catch(() => {});
        }
      }
    }
  });

  const q = search.toLowerCase().trim();
  const matches = (s) => {
    const name = String(s.name || '').toLowerCase();
    const pathStr = Array.isArray(s.path) ? s.path.join(' ').toLowerCase() : '';
    return !q || name.includes(q) || pathStr.includes(q);
  };

  const interviewing = queue.filter((s) => s.status?.toLowerCase() === 'interviewing' && matches(s));
  const waiting = queue.filter((s) => s.status?.toLowerCase() === 'waiting' && matches(s));

  function toggleFullScreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <header>
        <h1 style={{ margin: 0, fontWeight: 800 }}>🎓 {company}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 15 }}>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="🔍 Search name or room..."
            className="global-search"
            style={{ margin: 0 }}
          />
          <button type="button" onClick={toggleFullScreen} title="Enter TV Mode" style={{ background: 'none', border: 0, fontSize: '1.4rem', cursor: 'pointer' }}>📺</button>
          <button type="button" onClick={() => setDark((d) => !d)} title="Toggle Dark Mode" style={{ background: 'none', border: 0, fontSize: '1.4rem', cursor: 'pointer' }}>
            {dark ? '☀️' : '🌙'}
          </button>
          <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--accent)', minWidth: 90, textAlign: 'right' }}>{clock}</div>
        </div>
      </header>

      <div className="tv-container">
        <div className={`active-section ${flashActive ? 'flash-active' : ''}`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <h3 style={{ color: 'var(--text-muted)', margin: 0, textTransform: 'uppercase', letterSpacing: 2, fontSize: '0.9rem' }}>🟢 Now Interviewing</h3>
            <span style={{ background: 'var(--accent)', color: '#fff', padding: '4px 12px', borderRadius: 20, fontSize: '0.8rem', fontWeight: 800 }}>
              {interviewing.length} Active
            </span>
          </div>

          {authNotice ? (
            <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-muted)' }}>🔒 {authNotice}</div>
          ) : interviewing.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '5rem', color: 'var(--text-muted)', opacity: 0.5 }}>
              <div style={{ fontSize: '3rem' }}>☕</div>No Active Interviews
            </div>
          ) : (
            <div className="now-serving-grid">
              {interviewing.map((s) => {
                const rawName = s.name || 'Unknown';
                const initials = rawName.split(' ').filter(Boolean).map((n) => n[0]).join('').slice(0, 2).toUpperCase() || '?';
                const pathArr = Array.isArray(s.path) ? s.path : [];
                const step = Number.isInteger(s.currentStep) ? s.currentStep : 0;
                const totalRounds = Math.max(pathArr.length, 1);
                const roundNum = step + 1;
                const pct = Math.min(100, (roundNum / totalRounds) * 100);
                return (
                  <div key={s._id} className="now-serving-card">
                    <div className="card-profile">
                      <div className="card-avatar">{initials}</div>
                      <div className="card-name-group">
                        <span className="card-label">Candidate</span>
                        <h2 className="now-name">{rawName}</h2>
                      </div>
                    </div>
                    <div className="card-room-box">
                      <span className="card-label">Currently At</span>
                      <span className="room-text">{pathArr[step] || 'Finish'}</span>
                    </div>
                    <div>
                      <div className="progress-text">
                        <span>Round {roundNum} of {totalRounds}</span>
                        <span>{pathArr[step + 1] ? `Next: ${pathArr[step + 1]}` : 'Final Round'}</span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="queue-section">
          <h3 style={{ color: 'var(--text-muted)', margin: '0 0 20px', textTransform: 'uppercase', letterSpacing: 2, fontSize: '0.9rem' }}>⏳ Up Next</h3>
          {waiting.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>☕ All clear!</div>
          ) : (
            waiting.map((s, i) => {
              const pathArr = Array.isArray(s.path) ? s.path : [];
              const step = Number.isInteger(s.currentStep) ? s.currentStep : 0;
              return (
                <div key={s._id} className="queue-item">
                  <div className="queue-left">
                    <div className="token-circle">{i + 1}</div>
                    <div className="queue-name">{s.name}</div>
                  </div>
                  <div className="queue-room-badge">{pathArr[step] || 'Waiting'}</div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <audio ref={chimeRef} src="/chime.mp3" preload="auto" />
    </div>
  );
}