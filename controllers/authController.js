const crypto = require('crypto');
const User = require('../models/User');
const { sendPasswordResetEmail } = require('../utils/mailer');
const {
    COOKIE_NAME,
    signSessionToken,
    getSessionCookieOptions
} = require('../middleware/auth');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, keyHex] = storedHash.split(':');
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function hashResetToken(rawToken) {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function timingSafeEqualsHex(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function buildSessionPayload(user) {
    return {
        userId: user._id.toString(),
        email: user.email,
        role: user.role,
        allowedDriveIds: user.allowedDriveIds,
        tokenVersion: user.tokenVersion ?? 0
    };
}

function getClearCookieOptions(req) {
    const opts = getSessionCookieOptions(req);
    const { maxAge, ...clearOpts } = opts;
    return clearOpts;
}

function getAppOrigin(req) {
    if (process.env.APP_URL) {
        return process.env.APP_URL.replace(/\/+$/, '');
    }
    if (process.env.NODE_ENV === 'production') {
        console.warn('[auth] APP_URL is not set in production; falling back to request Host header.');
    }
    const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    return `${proto}://${req.get('host')}`;
}

function withTimeout(promise, ms, label = 'operation') {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

exports.register = async (req, res) => {
    try {
        const { name, email, password, driveId, inviteCode } = req.body || {};

        const requiredInvite = process.env.REGISTRATION_INVITE_CODE;
        if (requiredInvite && !timingSafeEqualsHex(String(inviteCode || ''), String(requiredInvite))) {
            return res.status(403).json({ error: 'Invalid or missing registration invite code' });
        }

        if (!name || !email || !password || String(password).length < 8) {
            return res.status(400).json({ error: 'Name, email, and password (min 8 chars) are required' });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const existing = await User.findOne({ email: normalizedEmail }).lean();
        if (existing) {
            return res.status(409).json({ error: 'An account with this email already exists' });
        }

        const initialDrive = driveId ? String(driveId).trim() : 'default';
        const user = await User.create({
            name: String(name).trim(),
            email: normalizedEmail,
            passwordHash: hashPassword(String(password)),
            role: 'coordinator',
            allowedDriveIds: [initialDrive],
            tokenVersion: 0
        });

        const token = signSessionToken(buildSessionPayload(user));

        res.cookie(COOKIE_NAME, token, getSessionCookieOptions(req));
        res.status(201).json({
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                allowedDriveIds: user.allowedDriveIds,
                tokenVersion: user.tokenVersion
            }
        });
    } catch (err) {
        console.error('Register Error:', err);
        res.status(500).json({ error: 'Registration failed' });
    }
};

exports.login = async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const user = await User.findOne({ email: normalizedEmail });
        if (!user || !verifyPassword(String(password), user.passwordHash)) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const token = signSessionToken(buildSessionPayload(user));

        res.cookie(COOKIE_NAME, token, getSessionCookieOptions(req));
        res.json({
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                allowedDriveIds: user.allowedDriveIds,
                tokenVersion: user.tokenVersion ?? 0
            }
        });
    } catch (err) {
        console.error('Login Error:', err);
        res.status(500).json({ error: 'Login failed' });
    }
};

exports.logout = (req, res) => {
    res.clearCookie(COOKIE_NAME, getClearCookieOptions(req));
    res.json({ message: 'Logged out' });
};

exports.logoutAll = async (req, res) => {
    try {
        await User.findByIdAndUpdate(req.user.userId, { $inc: { tokenVersion: 1 } });
        res.clearCookie(COOKIE_NAME, getClearCookieOptions(req));
        res.json({ message: 'Logged out from all sessions' });
    } catch (err) {
        console.error('LogoutAll Error:', err);
        res.status(500).json({ error: 'Failed to revoke sessions' });
    }
};

exports.forgotPassword = async (req, res) => {
    try {
        const { email } = req.body || {};
        if (!email) {
            return res.status(400).json({ error: 'Email is required' });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const user = await User.findOne({ email: normalizedEmail });

        const genericResponse = {
            message: 'If an account exists for that email, a password reset link has been sent (valid for 15 minutes). Please check your Spam or Promotions folder if it doesn’t appear in your inbox.'
        };
        if (!user) return res.json(genericResponse);

        const expiresMinutes = 15;
        const rawToken = crypto.randomBytes(24).toString('hex');
        user.resetTokenHash = hashResetToken(rawToken);
        user.resetTokenExpires = new Date(Date.now() + expiresMinutes * 60 * 1000);
        await user.save();

        const resetUrl = `${getAppOrigin(req)}/reset-password#email=${encodeURIComponent(user.email)}&token=${encodeURIComponent(rawToken)}`;

        try {
            await withTimeout(
                sendPasswordResetEmail({
                    to: user.email,
                    resetUrl,
                    expiresMinutes
                }),
                12000,
                'SMTP send'
            );
        } catch (mailErr) {
            console.error('ForgotPassword Mail Error:', mailErr.message || mailErr);
        }

        res.json(genericResponse);
    } catch (err) {
        console.error('ForgotPassword Error:', err);
        res.status(500).json({ error: 'Could not initiate password reset' });
    }
};

exports.resetPassword = async (req, res) => {
    try {
        const { email, token, newPassword } = req.body || {};
        if (!email || !token || !newPassword || String(newPassword).length < 8) {
            return res.status(400).json({ error: 'Email, token, and newPassword (min 8 chars) are required' });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const tokenHash = hashResetToken(String(token).trim());

        const user = await User.findOne({
            email: normalizedEmail,
            resetTokenExpires: { $gt: new Date() }
        });

        if (!user || !user.resetTokenHash || !timingSafeEqualsHex(user.resetTokenHash, tokenHash)) {
            return res.status(400).json({ error: 'Invalid or expired reset token' });
        }

        user.passwordHash = hashPassword(String(newPassword));
        user.resetTokenHash = null;
        user.resetTokenExpires = null;
        user.tokenVersion = (user.tokenVersion ?? 0) + 1;
        await user.save();

        res.clearCookie(COOKIE_NAME, getClearCookieOptions(req));
        res.json({ message: 'Password updated. You can now sign in.' });
    } catch (err) {
        console.error('ResetPassword Error:', err);
        res.status(500).json({ error: 'Password reset failed' });
    }
};

exports.me = async (req, res) => {
    try {
        const user = await User.findById(req.user.userId)
            .select('name email role allowedDriveIds tokenVersion')
            .lean();
        if (!user) return res.status(404).json({ error: 'User not found' });
        res.json({ user });
    } catch (err) {
        console.error('Me Error:', err);
        res.status(500).json({ error: 'Failed to load profile' });
    }
};