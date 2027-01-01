import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { apiFetch, getDriveId } from '../api/client';
import { useDriveSocket } from '../hooks/useDriveSocket';

function toTitleCase(str) {
  if (!str) return '';
  return str.toLowerCase().split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export default function AdminPage() {
  const initialDriveId = useMemo(() => getDriveId(), []);
  const [driveId, setDriveId] = useState(initialDriveId);
  const [allowedDriveIds, setAllowedDriveIds] = useState([initialDriveId]);

  const driveQuery = `?driveId=${encodeURIComponent(driveId)}`;
  const panelStorageKey = `openPanelStudentId:${driveId}`;

  const [userEmail, setUserEmail] = useState('');
  const [companyHeader, setCompanyHeader] = useState('Active Pipeline');
  const [companyForm, setCompanyForm] = useState({ company: '', date: '' });
  const [showCompanyModal, setShowCompanyModal] = useState(false);

  const [queue, setQueue] = useState([]);
  const [stats, setStats] = useState({ total: 0, active: 0, waiting: 0, completed: 0 });
  const [showStats, setShowStats] = useState(false);
  const [statModalCategory, setStatModalCategory] = useState(null);

  const [search, setSearch] = useState('');
  const [uploadToast, setUploadToast] = useState('');
  const [notice, setNotice] = useState(null); // { title, desc }

  const [showAddModal, setShowAddModal] = useState(false);
  const [candidateForm, setCandidateForm] = useState({ prn: '', name: '', branch: '', room: '' });

  const [showResetModal, setShowResetModal] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null); // student object awaiting delete confirm

  const [panelStudentId, setPanelStudentId] = useState(() => sessionStorage.getItem(panelStorageKey));
  const [overrideState, setOverrideState] = useState(null); // { studentId, target, newStatus }
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');

  const panelStudentIdRef = useRef(panelStudentId);
  panelStudentIdRef.current = panelStudentId;

  const closePanel = useCallback(() => {
    sessionStorage.removeItem(panelStorageKey);
    setPanelStudentId(null);
  }, [panelStorageKey]);

  useEffect(() => {
    document.body.classList.toggle('dark-mode', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    setPanelStudentId(sessionStorage.getItem(panelStorageKey));
  }, [panelStorageKey]);

  // Close topmost modal or slide-out panel on Escape
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key !== 'Escape') return;
      if (notice) return setNotice(null);
      if (removeTarget) return setRemoveTarget(null);
      if (showResetModal) return setShowResetModal(false);
      if (overrideState) return setOverrideState(null);
      if (statModalCategory) return setStatModalCategory(null);
      if (showAddModal) return setShowAddModal(false);
      if (showCompanyModal) return setShowCompanyModal(false);
      if (panelStudentIdRef.current) return closePanel();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    notice,
    removeTarget,
    showResetModal,
    overrideState,
    statModalCategory,
    showAddModal,
    showCompanyModal,
    closePanel
  ]);

  const showNotice = useCallback((title, desc) => {
    setNotice({ title, desc });
  }, []);

  const handleDriveChange = useCallback((nextDriveId) => {
    const clean = String(nextDriveId || '').trim();
    if (!clean || clean === driveId) return;
    setQueue([]);
    setStats({ total: 0, active: 0, waiting: 0, completed: 0 });
    setCompanyHeader('Active Pipeline');
    setCompanyForm({ company: '', date: '' });
    setPanelStudentId(null);
    setOverrideState(null);
    setRemoveTarget(null);
    setDriveId(clean);

    const url = new URL(window.location.href);
    url.searchParams.set('driveId', clean);
    window.history.replaceState({}, '', url.toString());
  }, [driveId]);

  const refreshStats = useCallback(async () => {
    try {
      const res = await fetch(`/api/stats${driveQuery}`);
      if (!res.ok) return;
      const data = await res.json();
      setStats({
        total: data.total ?? 0,
        active: data.active ?? 0,
        waiting: data.waiting ?? 0,
        completed: data.completed ?? 0
      });
    } catch {}
  }, [driveQuery]);

  const loadQueue = useCallback(async () => {
    try {
      const [metaRes, queueRes] = await Promise.all([
        fetch(`/get-company${driveQuery}`),
        fetch(`/get-queue${driveQuery}`)
      ]);
      if (metaRes.status === 403 || queueRes.status === 403) {
        showNotice('Access Denied', `You do not have access to drive "${driveId}".`);
        return;
      }
      if (metaRes.ok) {
        const meta = await metaRes.json();
        if (meta?.company) {
          setCompanyHeader(meta.company !== 'Placement Drive' ? meta.company : 'Active Pipeline');
          setCompanyForm({ company: meta.company !== 'Placement Drive' ? meta.company : '', date: meta.date || '' });
        }
      }
      if (queueRes.ok) {
        const rows = await queueRes.json();
        setQueue(Array.isArray(rows) ? rows : []);
      }
      await refreshStats();
    } catch (err) {
      console.error(err);
    }
  }, [driveId, driveQuery, refreshStats, showNotice]);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/auth/me');
      if (res.status === 401) {
        const nextUrl = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.replace(`/login?next=${nextUrl}`);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (data?.user?.email) setUserEmail(data.user.email);
        const drives = Array.isArray(data?.user?.allowedDriveIds)
          ? data.user.allowedDriveIds.map((d) => String(d).trim()).filter(Boolean)
          : [];
        if (drives.length > 0) {
          setAllowedDriveIds(drives);
          if (!drives.includes(driveId) && data?.user?.role !== 'superadmin') {
            setDriveId(drives[0]);
            return;
          }
        }
      }
      await loadQueue();
    })();
  }, [driveId, loadQueue]);

  useDriveSocket({
    driveId,
    handlers: {
      authError: (p) => showNotice('Realtime Access Error', p?.error || 'Could not join this drive room.'),
      studentAdded: (student) => {
        if (!student?._id) return;
        setQueue((prev) => {
          const idx = prev.findIndex((s) => s._id === student._id);
          return idx === -1 ? [...prev, student] : prev.map((s, i) => (i === idx ? student : s));
        });
        refreshStats();
      },
      studentUpdated: (student) => {
        if (!student?._id) return;
        setQueue((prev) => prev.map((s) => (s._id === student._id ? student : s)));
        refreshStats();
      },
      studentRemoved: ({ _id }) => {
        setQueue((prev) => prev.filter((s) => s._id !== _id));
        if (panelStudentIdRef.current === _id) {
          closePanel();
        }
        refreshStats();
      },
      queueReset: () => {
        setQueue([]);
        closePanel();
        refreshStats();
      },
      queueUpdated: (p) => {
        if (p?.bulkCount) loadQueue();
      }
    }
  });

  const mutate = useCallback(async (url, options = {}) => {
    return apiFetch(url, options, {
      driveId,
      onConflict: async (msg) => {
        await showNotice('Already Updated', msg);
        await loadQueue();
      },
      onError: async (msg, status) => {
        await showNotice(status === 403 ? 'Access Denied' : 'Request Failed', msg);
      }
    });
  }, [driveId, loadQueue, showNotice]);

  async function saveCompanyDetails(e) {
    e.preventDefault();
    const out = await mutate('/set-company', {
      method: 'POST',
      body: JSON.stringify({
        driveId,
        company: companyForm.company || 'Placement Drive',
        date: companyForm.date
      })
    });
    if (out) {
      setShowCompanyModal(false);
      await loadQueue();
    }
  }

  async function addCandidate(e) {
    e.preventDefault();
    if (!candidateForm.name.trim()) return;
    const out = await mutate('/add-student', {
      method: 'POST',
      body: JSON.stringify({
        driveId,
        prn: candidateForm.prn || 'N/A',
        name: toTitleCase(candidateForm.name.trim()),
        branch: candidateForm.branch || 'N/A',
        room: candidateForm.room,
        status: 'unmarked'
      })
    });
    if (out) {
      setCandidateForm({ prn: '', name: '', branch: '', room: '' });
      setShowAddModal(false);
    }
  }

  async function handleExcelUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadToast('Reading file...');

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      const students = rows.map((row) => {
        const pick = (keys) => {
          const k = Object.keys(row).find((key) => keys.includes(key.trim().toLowerCase()));
          return k ? row[k] : null;
        };
        const rawName = pick(['name', 'student name']);
        if (!rawName || !String(rawName).trim()) return null;
        return {
          prn: String(pick(['prn', 'id', 'rollno']) || 'N/A').trim(),
          name: toTitleCase(String(rawName).trim()),
          branch: String(pick(['branch', 'department', 'dept']) || 'N/A').trim(),
          room: String(pick(['room', 'interview line', 'interview', 'location']) || 'Waiting Area').trim(),
          status: 'unmarked'
        };
      }).filter(Boolean);

      if (!students.length) {
        setUploadToast('');
        return showNotice('Data Error', "Could not locate an exact 'Name' or 'Student Name' header column.");
      }

      const out = await mutate('/add-bulk-students', {
        method: 'POST',
        body: JSON.stringify({ driveId, students })
      });
      if (out) {
        setUploadToast(
          out.res.status === 207
            ? `Added ${out.data.count ?? 0}, skipped ${out.data.skippedDuplicates ?? 0} duplicates.`
            : 'Upload Complete!'
        );
        setTimeout(() => setUploadToast(''), 4000);
        await loadQueue();
      } else {
        setUploadToast('');
      }
    } catch (err) {
      setUploadToast('');
      showNotice('Upload Failed', err.message);
    }
  }

  async function sendAction(student, action) {
    await mutate('/update-status', {
      method: 'POST',
      body: JSON.stringify({ driveId, studentId: student._id, action, expectedVersion: student.__v })
    });
  }

  async function saveFinalStatus(student, finalStatus) {
    await mutate('/update-final-status', {
      method: 'POST',
      body: JSON.stringify({ driveId, studentId: student._id, finalStatus, expectedVersion: student.__v })
    });
  }

  async function confirmRemoveCandidate() {
    if (!removeTarget) return;
    const id = removeTarget._id;
    const out = await mutate(`/remove-student/${id}${driveQuery}`, { method: 'DELETE' });
    setRemoveTarget(null);
    if (out && panelStudentIdRef.current === id) {
      closePanel();
    }
  }

  async function resetDriveQueue() {
    const out = await mutate('/reset-all', {
      method: 'POST',
      body: JSON.stringify({ driveId })
    });
    if (out) {
      setShowResetModal(false);
      setQueue([]);
      closePanel();
      await refreshStats();
    }
  }

  async function submitOverride(e) {
    e.preventDefault();
    const student = queue.find((s) => s._id === overrideState.studentId);
    const out = await mutate('/override-status', {
      method: 'POST',
      body: JSON.stringify({
        driveId,
        studentId: overrideState.studentId,
        target: overrideState.target,
        newStatus: overrideState.newStatus,
        expectedVersion: student?.__v
      })
    });
    if (out) setOverrideState(null);
  }

  async function logoutAdmin() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.replace('/login');
  }

  const visibleRows = queue.filter((s) => {
    if (s.status?.toLowerCase() === 'absent') return false;
    const q = search.toLowerCase().trim();
    return !q || String(s.name || '').toLowerCase().includes(q);
  });

  const panelStudent = queue.find((s) => s._id === panelStudentId) || null;
  const overrideStudent = overrideState ? queue.find((s) => s._id === overrideState.studentId) : null;
  const driveOptions = allowedDriveIds.includes(driveId) ? allowedDriveIds : [driveId, ...allowedDriveIds];

  return (
    <div>
      <header style={{ padding: '1.2rem 2rem', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1>⚙️ Control Center</h1>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: 'var(--text-muted)', background: 'var(--bg-main)', border: '1px solid var(--border)', padding: '4px 10px', borderRadius: 999 }}>
            <span>Drive:</span>
            <select
              value={driveId}
              onChange={(e) => handleDriveChange(e.target.value)}
              style={{ background: 'transparent', border: 0, color: 'var(--text-main)', fontFamily: 'monospace', fontWeight: 700, cursor: 'pointer', outline: 'none' }}
            >
              {driveOptions.map((id) => (
                <option key={id} value={id} style={{ background: 'var(--surface)', color: 'var(--text-main)' }}>
                  {id}
                </option>
              ))}
            </select>
            {userEmail ? <span>· {userEmail}</span> : null}
          </label>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <button type="button" onClick={() => setShowStats((v) => !v)} title="Toggle Stats" style={{ background: 'none', border: 0, cursor: 'pointer', fontSize: '1.2rem' }}>📊</button>
          <button type="button" onClick={() => setShowCompanyModal(true)} title="Company Details" style={{ background: 'none', border: 0, cursor: 'pointer', fontSize: '1.2rem' }}>🏢</button>
          <button type="button" onClick={() => setShowAddModal(true)} title="Add Candidate" style={{ background: 'none', border: 0, cursor: 'pointer', fontSize: '1.2rem' }}>➕</button>
          <label title="Upload Excel" style={{ cursor: 'pointer', fontSize: '1.2rem' }}>
            📂
            <input type="file" accept=".xlsx" onChange={handleExcelUpload} style={{ display: 'none' }} />
          </label>
          <a href={`/download-excel${driveQuery}`} title="Download Report" style={{ textDecoration: 'none', fontSize: '1.2rem' }}>📥</a>
          <button type="button" onClick={() => setShowResetModal(true)} title="Reset Drive Queue" style={{ background: 'none', border: 0, cursor: 'pointer', fontSize: '1.2rem' }}>🗑️</button>
          <button type="button" onClick={() => setDark((d) => !d)} title="Theme" style={{ background: 'none', border: 0, cursor: 'pointer', fontSize: '1.2rem' }}>{dark ? '☀️' : '🌙'}</button>
          <button type="button" onClick={logoutAdmin} className="btn-logout">Logout</button>
        </div>
      </header>

      <div className="dashboard-container">
        {uploadToast && <div className="upload-status-toast">{uploadToast}</div>}

        {showStats && (
          <div className="stats-container">
            <div className="stat-card" onClick={() => setStatModalCategory('total')}><span className="label">Total in Queue</span><span className="value">{stats.total}</span></div>
            <div className="stat-card" style={{ borderTop: '4px solid var(--success)' }} onClick={() => setStatModalCategory('active')}><span className="label">Interviewing</span><span className="value">{stats.active}</span></div>
            <div className="stat-card" style={{ borderTop: '4px solid var(--warning)' }} onClick={() => setStatModalCategory('waiting')}><span className="label">Waiting</span><span className="value">{stats.waiting}</span></div>
            <div className="stat-card" style={{ borderTop: '4px solid var(--primary)' }} onClick={() => setStatModalCategory('completed')}><span className="label">Completed</span><span className="value">{stats.completed}</span></div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ fontSize: '1.1rem', color: 'var(--text-muted)', textTransform: 'uppercase', margin: 0 }}>{companyHeader}</h2>
          <button type="button" onClick={loadQueue} style={{ background: 'none', border: 0, fontSize: '1.2rem', cursor: 'pointer' }}>🔄</button>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="🔍 Search for candidate by name..."
          style={{ width: '100%', padding: '12px 15px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text-main)', marginBottom: '1.5rem' }}
        />

        <div className="table-responsive-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>PRN</th>
                <th className="align-left">Name</th>
                <th>Branch</th>
                <th>Interview Path</th>
                <th>Status</th>
                <th>Attendance</th>
                <th>Manage</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: '3rem', color: 'var(--text-muted)' }}>Active pipeline is empty.</td></tr>
              ) : (
                visibleRows.map((s) => {
                  const status = (s.status || 'unmarked').toLowerCase();
                  const pathArr = Array.isArray(s.path) ? s.path : [];
                  const isDone = s.currentStep >= pathArr.length || status === 'completed' || status === 'rejected';
                  return (
                    <tr key={s._id}>
                      <td style={{ fontFamily: 'monospace', color: 'var(--text-muted)' }}>{s.prn || 'N/A'}</td>
                      <td className="align-left" style={{ fontWeight: 800 }}>{s.name}</td>
                      <td style={{ color: 'var(--text-muted)' }}>{s.branch || 'N/A'}</td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                          {pathArr.map((room, idx) => (
                            <span
                              key={`${room}-${idx}`}
                              style={{
                                padding: '4px 10px',
                                borderRadius: 8,
                                fontSize: '0.8rem',
                                background: !isDone && idx === s.currentStep ? 'var(--accent)' : !isDone && idx < s.currentStep ? 'var(--success)' : 'var(--surface-hover)',
                                color: !isDone && idx <= s.currentStep ? '#fff' : 'var(--text-muted)'
                              }}
                            >
                              {room}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>{isDone ? 'Completed' : status === 'interviewing' ? `Inside ${pathArr[s.currentStep] || 'Room'}` : 'Waiting'}</td>
                      <td>
                        {status === 'unmarked' ? (
                          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                            <button type="button" className="btn-done" onClick={() => sendAction(s, 'waiting')}>✓</button>
                            <button type="button" className="btn-del" onClick={() => sendAction(s, 'absent')}>✕</button>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--success)', fontWeight: 700 }}>✓ Marked</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => {
                            sessionStorage.setItem(panelStorageKey, s._id);
                            setPanelStudentId(s._id);
                          }}
                          style={{ padding: '6px 14px', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-main)', cursor: 'pointer', fontWeight: 600 }}
                        >
                          Open ↗
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {panelStudent && (
        <>
          <div className="panel-overlay" onClick={closePanel} />
          <aside className="side-panel">
            <div className="panel-header">
              <div>
                <h3 style={{ margin: 0 }}>{panelStudent.name}</h3>
                <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '0.85rem' }}>
                  {panelStudent.path?.[panelStudent.currentStep] ? `Currently: ${panelStudent.path[panelStudent.currentStep]}` : 'Pipeline Completed'}
                </span>
              </div>
              <button type="button" onClick={closePanel} style={{ background: 'none', border: 0, fontSize: '1.4rem', cursor: 'pointer' }}>✕</button>
            </div>
            <div className="panel-content" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {panelStudent.status === 'waiting' && (
                <button type="button" className="btn-call" onClick={() => sendAction(panelStudent, 'call')}>📢 Call In</button>
              )}
              {panelStudent.status === 'interviewing' && (
                <>
                  <button type="button" className="btn-done" onClick={() => sendAction(panelStudent, 'pass')}>✅ Mark Passed</button>
                  <button type="button" className="btn-del" onClick={() => sendAction(panelStudent, 'fail')}>👎 Mark Rejected</button>
                  <button type="button" className="btn-primary" style={{ background: 'var(--warning)', color: '#000' }} onClick={() => sendAction(panelStudent, 'hold')}>⏸️ Put on Hold</button>
                </>
              )}
              {(panelStudent.currentStep >= (panelStudent.path?.length || 0) || panelStudent.status === 'completed') && !panelStudent.finalStatus && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn-done" style={{ flex: 1 }} onClick={() => saveFinalStatus(panelStudent, 'Selected')}>Selected</button>
                  <button type="button" className="btn-del" style={{ flex: 1 }} onClick={() => saveFinalStatus(panelStudent, 'Rejected')}>Rejected</button>
                </div>
              )}
              <hr style={{ width: '100%', border: 0, borderTop: '1px solid var(--border)', margin: '12px 0' }} />
              <button type="button" className="btn-cancel" onClick={() => setOverrideState({ studentId: panelStudent._id, target: '0', newStatus: 'pending' })}>🔄 Rewrite Status</button>
              <button type="button" className="btn-del" onClick={() => setRemoveTarget(panelStudent)}>✕ Remove from Pipeline</button>
            </div>
          </aside>
        </>
      )}

      {showCompanyModal && (
        <div className="modal-overlay" onClick={() => setShowCompanyModal(false)}>
          <form className="modal-box" onSubmit={saveCompanyDetails} onClick={(e) => e.stopPropagation()}>
            <h3>🏢 Company Details</h3>
            <input type="text" placeholder="Company Name" value={companyForm.company} onChange={(e) => setCompanyForm((f) => ({ ...f, company: e.target.value }))} />
            <input type="date" value={companyForm.date} onChange={(e) => setCompanyForm((f) => ({ ...f, date: e.target.value }))} />
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setShowCompanyModal(false)}>Cancel</button>
              <button type="submit" className="btn-primary">Save</button>
            </div>
          </form>
        </div>
      )}

      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <form className="modal-box" onSubmit={addCandidate} onClick={(e) => e.stopPropagation()}>
            <h3>➕ Add Candidate</h3>
            <input type="text" placeholder="PRN" value={candidateForm.prn} onChange={(e) => setCandidateForm((f) => ({ ...f, prn: e.target.value }))} />
            <input type="text" placeholder="Name" required value={candidateForm.name} onChange={(e) => setCandidateForm((f) => ({ ...f, name: e.target.value }))} />
            <input type="text" placeholder="Branch" value={candidateForm.branch} onChange={(e) => setCandidateForm((f) => ({ ...f, branch: e.target.value }))} />
            <input type="text" placeholder="Rooms (comma separated)" value={candidateForm.room} onChange={(e) => setCandidateForm((f) => ({ ...f, room: e.target.value }))} />
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setShowAddModal(false)}>Cancel</button>
              <button type="submit" className="btn-primary">Add</button>
            </div>
          </form>
        </div>
      )}

      {overrideState && overrideStudent && (
        <div className="modal-overlay" onClick={() => setOverrideState(null)}>
          <form className="modal-box" onSubmit={submitOverride} onClick={(e) => e.stopPropagation()}>
            <h3>🔄 Rewrite Status</h3>
            <select value={overrideState.target} onChange={(e) => setOverrideState((s) => ({ ...s, target: e.target.value }))} style={{ width: '100%', padding: 10, marginBottom: 12 }}>
              {(overrideStudent.path || []).map((room, i) => <option key={i} value={String(i)}>Round {i + 1}: {room}</option>)}
              <option value="final">Final Verdict</option>
            </select>
            <select value={overrideState.newStatus} onChange={(e) => setOverrideState((s) => ({ ...s, newStatus: e.target.value }))} style={{ width: '100%', padding: 10, marginBottom: 12 }}>
              <option value="pending">Reset / Unlock (Pending)</option>
              <option value="passed">Passed</option>
              <option value="failed">Failed / Rejected</option>
              <option value="hold">Put on Hold</option>
            </select>
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setOverrideState(null)}>Cancel</button>
              <button type="submit" className="btn-del">Force Rewrite</button>
            </div>
          </form>
        </div>
      )}

      {removeTarget && (
        <div className="modal-overlay" onClick={() => setRemoveTarget(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>Remove Candidate?</h3>
            <p>
              Remove <strong>{removeTarget.name}</strong> from drive <strong>{driveId}</strong>? This action cannot be undone.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setRemoveTarget(null)}>Cancel</button>
              <button type="button" className="btn-del" onClick={confirmRemoveCandidate}>Yes, Remove</button>
            </div>
          </div>
        </div>
      )}

      {showResetModal && (
        <div className="modal-overlay" onClick={() => setShowResetModal(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>⚠️ Reset Entire Pipeline?</h3>
            <p>
              This will permanently clear all candidates from drive <strong>{driveId}</strong>.
              Make sure you&apos;ve downloaded the Excel report first.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setShowResetModal(false)}>Cancel</button>
              <button type="button" className="btn-del" onClick={resetDriveQueue}>Yes, Reset All</button>
            </div>
          </div>
        </div>
      )}

      {statModalCategory && (
        <div className="modal-overlay" onClick={() => setStatModalCategory(null)}>
          <div className="modal-box" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <h3>Candidates ({statModalCategory})</h3>
            <div style={{ maxHeight: 320, overflowY: 'auto' }}>
              <table className="data-table">
                <thead><tr><th>PRN</th><th className="align-left">Name</th><th>Branch</th></tr></thead>
                <tbody>
                  {queue.filter((s) => {
                    if (statModalCategory === 'total') return s.status !== 'absent';
                    if (statModalCategory === 'active') return s.status?.toLowerCase() === 'interviewing';
                    if (statModalCategory === 'waiting') return ['waiting', 'hold'].includes(s.status?.toLowerCase());
                    return s.status !== 'absent' && (s.currentStep >= (s.path?.length || 0) || ['completed', 'rejected'].includes(s.status));
                  }).map((s) => (
                    <tr key={s._id}><td>{s.prn || 'N/A'}</td><td className="align-left">{s.name}</td><td>{s.branch || 'N/A'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-actions"><button type="button" className="btn-primary" onClick={() => setStatModalCategory(null)}>Close</button></div>
          </div>
        </div>
      )}

      {notice && (
        <div className="modal-overlay" onClick={() => setNotice(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>{notice.title}</h3>
            <p>{notice.desc}</p>
            <div className="modal-actions"><button type="button" className="btn-primary" onClick={() => setNotice(null)}>OK</button></div>
          </div>
        </div>
      )}
    </div>
  );
}