const express = require('express');
const router = express.Router();

const authController = require('../controllers/authController');
const adminController = require('../controllers/adminController');
const queueController = require('../controllers/queueController');
const { requireAuth, requireDriveAccess, createRateLimiter } = require('../middleware/auth');

const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Too many login attempts. Please try again in 15 minutes.'
});

const registerLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: 'Too many registration attempts. Please try again later.'
});

const forgotPasswordLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: 'Too many password reset requests. Please try again later.'
});

const resetPasswordLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 15,
    message: 'Too many password reset attempts. Please try again later.'
});

// Health Check
router.get('/health', (req, res) => res.status(200).send('OK'));

// Auth Routes (DB-backed credentials + forgot/reset password)
router.post('/api/auth/register', registerLimiter, authController.register);
router.post('/api/auth/login', loginLimiter, authController.login);
router.post('/api/auth/logout', authController.logout);
router.post('/api/auth/logout-all', requireAuth, authController.logoutAll);
router.post('/api/auth/forgot-password', forgotPasswordLimiter, authController.forgotPassword);
router.post('/api/auth/reset-password', resetPasswordLimiter, authController.resetPassword);
router.get('/api/auth/me', requireAuth, authController.me);

// Public Read Routes (drive-scoped in controllers; display view uses these)
router.get('/get-company', adminController.getCompany);
router.get('/get-queue', queueController.getQueue);
router.get('/api/stats', queueController.getStats);

// Protected Admin / Config Routes
router.post('/set-company', requireAuth, requireDriveAccess, adminController.setCompany);
router.get('/download-excel', requireAuth, requireDriveAccess, adminController.downloadExcel);

// Protected Queue / Candidate Mutations
router.post('/add-student', requireAuth, requireDriveAccess, queueController.addStudent);
router.post('/add-bulk-students', requireAuth, requireDriveAccess, queueController.addBulkStudents);
router.post('/edit-student', requireAuth, requireDriveAccess, queueController.editStudent);
router.post('/update-status', requireAuth, requireDriveAccess, queueController.updateStatus);
router.post('/update-final-status', requireAuth, requireDriveAccess, queueController.updateFinalStatus);
router.post('/override-status', requireAuth, requireDriveAccess, queueController.overrideStatus);
router.delete('/remove-student/:id', requireAuth, requireDriveAccess, queueController.removeStudent);
router.post('/reset-all', requireAuth, requireDriveAccess, queueController.resetAll);

module.exports = router;