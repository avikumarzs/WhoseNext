const crypto = require('crypto');
const User = require('../models/User');

const COOKIE_NAME = 'whosenext_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const DEV_FALLBACK_SECRET = 'dev-only-change-session-secret-in-prod';

function getSessionSecret() {
    const secret = process.env.SESSION_SECRET;
    if (process.env.NODE_ENV === 'production' && (!secret || secret === DEV_FALLBACK_SECRET)) {
        throw new Error('SESSION_SECRET must be set to a strong value in production');
    }
    return secret || DEV_FALLBACK_SECRET;
}

function parseCookies(cookieHeader = '') {
    const cookies = {};
    if (!cookieHeader) return cookies;
    cookieHeader.split(';').forEach(part => {
        const idx = part.indexOf('=');
        if (idx === -1) return;
        const key = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (key) {
            try {
                cookies[key] = decodeURIComponent(val);
            } catch {
                cookies[key] = val;
            }
        }
    });
    return cookies;
}

function signSessionToken(payload) {
    const body = Buffer.from(JSON.stringify({
        ...payload,
        exp: Date.now() + SESSION_TTL_MS
    })).toString('base64url');

    const sig = crypto
        .createHmac('sha256', getSessionSecret())
        .update(body)
        .digest('base64url');

    return `${body}.${sig}`;
}

function verifySessionToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [body, sig] = parts;
    const expectedSig = crypto
        .createHmac('sha256', getSessionSecret())
        .update(body)
        .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    try {
        const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!data || !data.exp || Date.now() > data.exp) return null;
        return data;
    } catch {
        return null;
    }
}

function getSessionCookieOptions(req) {
    const isHttps = req && (req.secure || req.headers['x-forwarded-proto'] === 'https');
    return {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production' && isHttps,
        path: '/',
        maxAge: SESSION_TTL_MS
    };
}

function optionalAuth(req, res, next) {
    const cookies = req.cookies || parseCookies(req.headers.cookie || '');
    const token = cookies[COOKIE_NAME];
    req.user = token ? verifySessionToken(token) : null;
    next();
}

async function requireAuth(req, res, next) {
    try {
        const cookies = req.cookies || parseCookies(req.headers.cookie || '');
        const token = cookies[COOKIE_NAME];
        const session = token ? verifySessionToken(token) : null;

        if (!session || !session.userId) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const dbUser = await User.findById(session.userId)
            .select('role allowedDriveIds tokenVersion')
            .lean();

        if (!dbUser) {
            return res.status(401).json({ error: 'Session no longer valid' });
        }

        const tokenVersion = session.tokenVersion ?? 0;
        const dbVersion = dbUser.tokenVersion ?? 0;
        if (tokenVersion !== dbVersion) {
            return res.status(401).json({ error: 'Session revoked. Please sign in again.' });
        }

        req.user = {
            ...session,
            role: dbUser.role,
            allowedDriveIds: Array.isArray(dbUser.allowedDriveIds) ? dbUser.allowedDriveIds : [],
            tokenVersion: dbVersion
        };
        next();
    } catch (err) {
        console.error('requireAuth Error:', err);
        res.status(500).json({ error: 'Authentication check failed' });
    }
}

function normalizeDriveId(raw) {
    if (typeof raw !== 'string') return '';
    return raw.trim();
}

function requireDriveAccess(req, res, next) {
    const user = req.user;
    if (!user) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    const rawDriveId = (req.body && req.body.driveId)
        || (req.query && req.query.driveId)
        || (req.params && req.params.driveId)
        || req.headers['x-drive-id'];

    const allowed = Array.isArray(user.allowedDriveIds)
        ? user.allowedDriveIds.map(normalizeDriveId).filter(Boolean)
        : [];
    const isSuperAdmin = user.role === 'superadmin';

    const driveId = rawDriveId !== undefined
        ? normalizeDriveId(String(rawDriveId))
        : (isSuperAdmin ? 'default' : (allowed[0] || 'default'));

    if (!driveId || driveId.length > 80) {
        return res.status(400).json({ error: 'Invalid driveId' });
    }

    if (!isSuperAdmin && !allowed.includes(driveId)) {
        return res.status(403).json({ error: 'Forbidden: no access to this driveId' });
    }

    req.driveId = driveId;
    next();
}

function resolveClientIp(req) {
    if (req.app && req.app.get('trust proxy')) {
        return (req.ip || req.socket?.remoteAddress || 'unknown').toString().trim();
    }
    return (req.socket?.remoteAddress || req.ip || 'unknown').toString().trim();
}

function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 20, message = 'Too many requests, try again later.' } = {}) {
    const hits = new Map();

    const timer = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits.entries()) {
            if (now > entry.resetAt) hits.delete(key);
        }
    }, Math.min(windowMs, 5 * 60 * 1000));
    timer.unref?.();

    return (req, res, next) => {
        const ip = resolveClientIp(req);
        const key = `${ip}:${req.baseUrl || ''}${req.path}`;
        const now = Date.now();
        const entry = hits.get(key);

        if (!entry || now > entry.resetAt) {
            hits.set(key, { count: 1, resetAt: now + windowMs });
            return next();
        }

        entry.count += 1;
        if (entry.count > max) {
            const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
            res.set('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({ error: message, retryAfterSeconds });
        }
        next();
    };
}

module.exports = {
    COOKIE_NAME,
    parseCookies,
    signSessionToken,
    verifySessionToken,
    getSessionCookieOptions,
    optionalAuth,
    requireAuth,
    requireDriveAccess,
    createRateLimiter
};