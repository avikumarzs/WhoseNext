const crypto = require('crypto');

const COOKIE_NAME = 'whosenext_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function getSessionSecret() {
    return process.env.SESSION_SECRET || 'dev-only-change-session-secret-in-prod';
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

function requireAuth(req, res, next) {
    const cookies = req.cookies || parseCookies(req.headers.cookie || '');
    const token = cookies[COOKIE_NAME];
    const session = token ? verifySessionToken(token) : null;

    if (!session) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    req.user = session;
    next();
}

function requireDriveAccess(req, res, next) {
    const rawDriveId = (req.body && req.body.driveId)
        || (req.query && req.query.driveId)
        || req.headers['x-drive-id'];

    const driveId = rawDriveId ? String(rawDriveId).trim() : 'default';
    if (!driveId) {
        return res.status(400).json({ error: 'driveId is required' });
    }

    const user = req.user;
    if (!user) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    const allowed = Array.isArray(user.allowedDriveIds) ? user.allowedDriveIds : [];
    const isSuperAdmin = user.role === 'superadmin';

    if (!isSuperAdmin && !allowed.includes(driveId)) {
        return res.status(403).json({ error: 'Forbidden: no access to this driveId' });
    }

    req.driveId = driveId;
    next();
}

module.exports = {
    COOKIE_NAME,
    parseCookies,
    signSessionToken,
    verifySessionToken,
    getSessionCookieOptions,
    optionalAuth,
    requireAuth,
    requireDriveAccess
};