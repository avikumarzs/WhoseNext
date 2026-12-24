const params = new URLSearchParams(window.location.search);
const activeDriveId = (params.get('driveId') || 'default').trim() || 'default';
const displayKey = (params.get('displayKey') || '').trim();
const driveQuery = `?driveId=${encodeURIComponent(activeDriveId)}`;

(function() {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark') document.body.classList.add('dark-mode');
})();

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function showDisplayNotice(message) {
    const grid = document.getElementById('nowServingGrid');
    if (!grid) return;
    grid.innerHTML = `
        <div style="grid-column:1/-1; text-align:center; padding:3rem; color:var(--text-muted);">
            <div style="font-size:2rem; margin-bottom:0.5rem;">🔒</div>
            <div>${escapeHtml(message)}</div>
        </div>`;
}

window.addEventListener('DOMContentLoaded', () => {
    const savedTheme = localStorage.getItem('theme');
    const toggleBtn = document.querySelector('.theme-toggle');
    if (savedTheme === 'dark' && toggleBtn) toggleBtn.innerText = '☀️';
    fetchUpdates(true);
});

function toggleTheme() {
    document.body.classList.toggle('dark-mode');
    const isDark = document.body.classList.contains('dark-mode');
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
    const toggleBtn = document.querySelector('.theme-toggle');
    if (toggleBtn) toggleBtn.innerText = isDark ? '☀️' : '🌙';
}

// --- FULL SCREEN API LOGIC ---
function toggleFullScreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            console.error(`Error attempting to enable fullscreen: ${err.message}`);
        });
    } else if (document.exitFullscreen) {
        document.exitFullscreen();
    }
}

setInterval(() => {
    const clockEl = document.getElementById('clock');
    if (clockEl) {
        clockEl.innerText = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
}, 1000);

function globalFilter() {
    const searchEl = document.getElementById('globalSearch');
    if (!searchEl) return;
    const query = searchEl.value.toLowerCase().trim();
    const cards = document.querySelectorAll('.now-serving-card, .queue-item');
    cards.forEach(card => {
        const nameEl = card.querySelector('.now-name') || card.querySelector('.queue-name');
        const nameText = (nameEl ? nameEl.textContent : '').toLowerCase();
        card.style.display = (nameText.includes(query) || card.innerText.toLowerCase().includes(query)) ? '' : 'none';
    });
}

async function fetchUpdates(firstLoad = false) {
    try {
        const [metaRes, queueRes] = await Promise.all([
            fetch(`/get-company${driveQuery}`),
            fetch(`/get-queue${driveQuery}`)
        ]);
        if (!metaRes.ok || !queueRes.ok) {
            throw new Error(`HTTP ${metaRes.status} / ${queueRes.status}`);
        }

        const metaData = await metaRes.json();
        const data = await queueRes.json();

        const headerTitle = document.getElementById('headerTitle');
        if (headerTitle) {
            headerTitle.textContent = `🎓 ${metaData.company || 'Placement Drive'}`;
        }

        const grid = document.getElementById('nowServingGrid');
        const list = document.getElementById('upNextList');
        if (!grid || !list) return;

        const interviewing = Array.isArray(data)
            ? data.filter(s => s.status && s.status.toLowerCase() === 'interviewing')
            : [];
        const waiting = Array.isArray(data)
            ? data.filter(s => s.status && s.status.toLowerCase() === 'waiting')
            : [];

        const badge = document.getElementById('activeCountBadge');
        if (badge) badge.textContent = `${interviewing.length} Active`;

        // --- 1. RENDER ACTIVE CARDS ---
        grid.innerHTML = interviewing.length === 0
            ? `<div style="grid-column:1/-1; text-align:center; padding:5rem; color:var(--text-muted); opacity: 0.5;"><div style="font-size: 3rem;">☕</div>No Active Interviews</div>`
            : interviewing.map(s => {
                const rawName = s.name || 'Unknown';
                const initials = rawName.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase() || '?';
                const pathArr = Array.isArray(s.path) ? s.path : [];
                const step = Number.isInteger(s.currentStep) ? s.currentStep : 0;
                const currentRoom = pathArr[step] || 'Finish';

                const totalRounds = Math.max(pathArr.length, 1);
                const currentRoundNum = step + 1;
                const progressPercent = Math.min(100, (currentRoundNum / totalRounds) * 100);
                const nextStepText = pathArr[step + 1] ? `Next: ${pathArr[step + 1]}` : 'Final Round';

                return `
                <div class="now-serving-card">
                    <div class="card-profile">
                        <div class="card-avatar">${escapeHtml(initials)}</div>
                        <div class="card-name-group">
                            <span class="card-label">Candidate</span>
                            <h2 class="now-name">${escapeHtml(rawName)}</h2>
                        </div>
                    </div>
                    <div class="card-room-box">
                        <span class="card-label">Currently At</span>
                        <span class="room-text">${escapeHtml(currentRoom)}</span>
                    </div>
                    <div class="progress-container">
                        <div class="progress-text">
                            <span>Round ${currentRoundNum} of ${totalRounds}</span>
                            <span>${escapeHtml(nextStepText)}</span>
                        </div>
                        <div class="progress-track">
                            <div class="progress-fill" style="width: ${progressPercent}%;"></div>
                        </div>
                    </div>
                </div>`;
            }).join('');

        // --- 2. RENDER WAITING QUEUE ---
        list.innerHTML = waiting.length === 0
            ? `<div class="empty-state" style="text-align:center; padding:2rem;"><div style="font-size:40px;">☕</div><p>All clear!</p></div>`
            : waiting.map((s, i) => {
                const pathArr = Array.isArray(s.path) ? s.path : [];
                const step = Number.isInteger(s.currentStep) ? s.currentStep : 0;
                const roomLabel = pathArr[step] || 'Waiting';
                return `
                <div class="queue-item">
                    <div class="queue-left">
                        <div class="token-circle">${i + 1}</div>
                        <div class="queue-name">${escapeHtml(s.name || 'Unknown')}</div>
                    </div>
                    <div class="queue-room-badge">
                        ${escapeHtml(roomLabel)}
                    </div>
                </div>`;
            }).join('');

        globalFilter();
    } catch (err) {
        console.error(err);
    }
}

const socket = io();
socket.emit('joinDrive', displayKey ? { driveId: activeDriveId, displayKey } : activeDriveId);

socket.on('authError', (err) => {
    console.warn('Display socket auth error:', err);
    showDisplayNotice(err?.error || 'Live updates require a valid display key for this drive.');
});

function isSameDrive(payload) {
    if (!payload || !payload.driveId) return true;
    return payload.driveId === activeDriveId;
}

async function handleDriveRefresh(payload) {
    if (!isSameDrive(payload)) return;
    await fetchUpdates();

    if (window.pendingFlash) {
        const activePanel = document.querySelector('.active-section');
        if (activePanel) {
            activePanel.classList.add('flash-active');
            setTimeout(() => {
                activePanel.classList.remove('flash-active');
            }, 2000);
        }
        window.pendingFlash = false;
    }
}

socket.on('queueUpdated', handleDriveRefresh);
socket.on('studentAdded', handleDriveRefresh);
socket.on('studentUpdated', handleDriveRefresh);
socket.on('studentRemoved', handleDriveRefresh);
socket.on('queueReset', handleDriveRefresh);
socket.on('companyUpdated', handleDriveRefresh);

socket.on('playChime', (payload) => {
    if (!isSameDrive(payload)) return;
    const chime = document.getElementById('chimeSound');
    if (chime) {
        chime.currentTime = 0;
        chime.play().catch(() => console.log('Audio needs interaction'));
    }
    window.pendingFlash = true;
});