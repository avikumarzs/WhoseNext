require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const http = require('http');
const crypto = require('crypto');
const socketIo = require('socket.io');
const connectDB = require('./config/db');
const User = require('./models/User');
const { parseCookies, verifySessionToken, COOKIE_NAME } = require('./middleware/auth');

// Import Routes
const viewRoutes = require('./routes/viewRoutes');
const apiRoutes = require('./routes/apiRoutes');

const app = express();
app.set('trust proxy', 1);

const server = http.createServer(app);
const io = socketIo(server);

// Make io accessible to our controllers
app.set('io', io);

// Connect to Database
connectDB();

// Baseline security headers
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
});

// Middleware (parse JSON + cookies before routes)
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
    req.cookies = parseCookies(req.headers.cookie || '');
    next();
});

// Static assets: prefer Vite React build (client/dist), fall back to public/
const clientDistDir = path.join(__dirname, 'client', 'dist');
const clientIndexHtml = path.join(clientDistDir, 'index.html');
const publicDir = path.join(__dirname, 'public');
const hasReactBuild = fs.existsSync(clientIndexHtml);

if (hasReactBuild) {
    app.use(express.static(clientDistDir));
    if (fs.existsSync(publicDir)) {
        app.use(express.static(publicDir, { index: false }));
    }
} else {
    app.get('/admin.html', (req, res) => res.redirect('/admin'));
    if (fs.existsSync(publicDir)) {
        app.use(express.static(publicDir));
    }
}

// Optional per-drive read-only TV display keys via env JSON:
// DISPLAY_KEYS_JSON='{"drive-a":"secret-key-a","drive-b":"secret-key-b"}'
function getDisplayKeysMap() {
    const raw = process.env.DISPLAY_KEYS_JSON;
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function timingSafeMatch(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

// Socket.io: Handshake auth + tokenVersion revocation check + room-spoofing guard
io.use(async (socket, next) => {
    try {
        const cookies = parseCookies(socket.handshake.headers.cookie || '');
        const token = cookies[COOKIE_NAME];
        const session = token ? verifySessionToken(token) : null;

        if (!session || !session.userId) {
            socket.data.user = null;
            return next();
        }

        const dbUser = await User.findById(session.userId)
            .select('role allowedDriveIds tokenVersion')
            .lean();

        if (!dbUser || (session.tokenVersion ?? 0) !== (dbUser.tokenVersion ?? 0)) {
            socket.data.user = null;
            return next();
        }

        socket.data.user = {
            ...session,
            role: dbUser.role,
            allowedDriveIds: Array.isArray(dbUser.allowedDriveIds) ? dbUser.allowedDriveIds : [],
            tokenVersion: dbUser.tokenVersion ?? 0
        };
        next();
    } catch (err) {
        console.error('Socket auth error:', err);
        socket.data.user = null;
        next();
    }
});

io.on('connection', (socket) => {
    socket.on('joinDrive', (payload) => {
        const isObj = payload && typeof payload === 'object' && !Array.isArray(payload);
        const rawDrive = isObj && typeof payload.driveId === 'string' ? payload.driveId : (typeof payload === 'string' ? payload : '');
        const cleanDriveId = rawDrive.trim();
        const displayKey = isObj && typeof payload.displayKey === 'string' ? payload.displayKey.trim() : '';
        if (!cleanDriveId || cleanDriveId.length > 80) return;

        const user = socket.data.user;
        const allowed = Array.isArray(user?.allowedDriveIds) ? user.allowedDriveIds.map(d => String(d).trim()) : [];
        const isSuperAdmin = user?.role === 'superadmin';

        // Authenticated coordinators can only join drives they own
        if (user && !isSuperAdmin && !allowed.includes(cleanDriveId)) {
            socket.emit('authError', { error: 'Forbidden drive room' });
            return;
        }

        // Unauthenticated display clients: allow 'default' or a matching per-drive displayKey
        if (!user && cleanDriveId !== 'default') {
            const displayKeys = getDisplayKeysMap();
            const expectedKey = displayKeys[cleanDriveId];
            if (!expectedKey || !timingSafeMatch(displayKey, String(expectedKey))) {
                socket.emit('authError', { error: 'Authentication required for drive room' });
                return;
            }
        }

        const targetRoom = `drive:${cleanDriveId}`;
        for (const room of socket.rooms) {
            if (room !== socket.id && room.startsWith('drive:') && room !== targetRoom) {
                socket.leave(room);
            }
        }
        socket.join(targetRoom);
    });
});

// Optional horizontal-scale hook: only activates when REDIS_URL is configured
let redisClients = null;
if (process.env.REDIS_URL) {
    (async () => {
        try {
            const { createAdapter } = require('@socket.io/redis-adapter');
            const { createClient } = require('redis');
            const pubClient = createClient({ url: process.env.REDIS_URL });
            const subClient = pubClient.duplicate();
            await Promise.all([pubClient.connect(), subClient.connect()]);
            io.adapter(createAdapter(pubClient, subClient));
            redisClients = [pubClient, subClient];
            console.log('✅ Socket.io Redis adapter connected');
        } catch (err) {
            console.warn('⚠️ Redis adapter skipped:', err.message);
        }
    })();
}

// Mount API routes first, then SPA fallback (or legacy viewRoutes)
app.use('/', apiRoutes);

if (hasReactBuild) {
    // Express 5 compatible SPA catch-all for non-API, non-Socket GET/HEAD routes
    app.get(/^(?!\/api(?:\/|$)|\/socket\.io(?:\/|$)).*/, (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        res.sendFile(clientIndexHtml, (err) => {
            if (err && !res.headersSent) next(err);
        });
    });
} else {
    app.use('/', viewRoutes);
}

// Centralized Express error handler
app.use((err, req, res, next) => {
    console.error('Unhandled Express Error:', err);
    if (res.headersSent) return next(err);
    const status = err.status || err.statusCode || 500;
    const message = process.env.NODE_ENV === 'production' && status >= 500
        ? 'Internal server error'
        : (err.message || 'Request failed');
    res.status(status).json({ error: message });
});

// Start Server
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`🚀 Live on port ${PORT}`));

// Graceful shutdown for Render / container restarts
const shutdown = async () => {
    console.log('Shutting down gracefully...');
    io.close();
    if (redisClients) {
        await Promise.allSettled(redisClients.map(client => client.quit()));
    }
    server.close(() => process.exit(0));
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);