require('dotenv').config();
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const connectDB = require('./config/db');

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

// Socket.io: Room isolation per drive
io.on('connection', (socket) => {
    socket.on('joinDrive', (driveId) => {
        const room = `drive:${String(driveId || 'default').trim()}`;
        socket.join(room);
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

// Middleware
app.use(express.static('public'));
app.use(express.json());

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