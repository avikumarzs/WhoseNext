require('dotenv').config();
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const connectDB = require('./config/db');
const { parseCookies, verifySessionToken, COOKIE_NAME } = require('./middleware/auth');

// Import Routes
const viewRoutes = require('./routes/viewRoutes');
const apiRoutes = require('./routes/apiRoutes');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Make io accessible to our controllers
app.set('io', io);

// Connect to Database
connectDB();

// Middleware (parse JSON + cookies before routes)
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
    req.cookies = parseCookies(req.headers.cookie || '');
    next();
});

// Block direct unauthenticated access to admin.html static file
app.get('/admin.html', (req, res) => res.redirect('/admin'));
app.use(express.static('public'));

// Socket.io: Handshake auth + room-spoofing guard
io.use((socket, next) => {
    const cookies = parseCookies(socket.handshake.headers.cookie || '');
    const token = cookies[COOKIE_NAME];
    socket.data.user = token ? verifySessionToken(token) : null;
    next();
});

io.on('connection', (socket) => {
    socket.on('joinDrive', (driveId) => {
        const cleanDriveId = String(driveId || '').trim();
        if (!cleanDriveId) return;

        const user = socket.data.user;
        const allowed = Array.isArray(user?.allowedDriveIds) ? user.allowedDriveIds : [];
        const isSuperAdmin = user?.role === 'superadmin';

        // Authenticated coordinators can only join drives they own
        if (user && !isSuperAdmin && !allowed.includes(cleanDriveId)) {
            socket.emit('authError', { error: 'Forbidden drive room' });
            return;
        }

        // Unauthenticated display clients can only join explicit public display rooms
        // (or keep 'default' for legacy display tabs until you add a display token)
        if (!user && cleanDriveId !== 'default') {
            socket.emit('authError', { error: 'Authentication required for drive room' });
            return;
        }

        socket.join(`drive:${cleanDriveId}`);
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

// Mount Routes
app.use('/', viewRoutes);
app.use('/', apiRoutes);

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