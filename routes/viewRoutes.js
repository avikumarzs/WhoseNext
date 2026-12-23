const express = require('express');
const router = express.Router();
const path = require('path');
const { optionalAuth } = require('../middleware/auth');

router.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'user.html'));
});

router.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'login.html'));
});

router.get('/admin', optionalAuth, (req, res) => {
    if (!req.user) {
        const nextUrl = encodeURIComponent(req.originalUrl || '/admin');
        return res.redirect(`/login?next=${nextUrl}`);
    }
    res.sendFile(path.join(__dirname, '../public', 'admin.html'));
});

module.exports = router;