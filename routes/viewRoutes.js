const express = require('express');
const router = express.Router();
const path = require('path');
const User = require('../models/User');
const { optionalAuth } = require('../middleware/auth');

router.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'user.html'));
});

router.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'login.html'));
});

router.get('/admin', optionalAuth, async (req, res) => {
    if (!req.user) {
        const rawNext = req.originalUrl || '/admin';
        const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/admin';
        return res.redirect(`/login?next=${encodeURIComponent(safeNext)}`);
    }

    try {
        const dbUser = await User.findById(req.user.userId).select('tokenVersion').lean();
        if (!dbUser || (req.user.tokenVersion ?? 0) !== (dbUser.tokenVersion ?? 0)) {
            const rawNext = req.originalUrl || '/admin';
            const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/admin';
            return res.redirect(`/login?next=${encodeURIComponent(safeNext)}`);
        }
    } catch (err) {
        console.error('Admin view tokenVersion check error:', err);
        return res.redirect('/login');
    }

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.sendFile(path.join(__dirname, '../public', 'admin.html'));
});

module.exports = router;