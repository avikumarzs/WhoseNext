const mongoose = require('mongoose');
const Student = require('../models/Student');

const MAX_BULK_ROWS = 1000;
const ALLOWED_FINAL_STATUSES = ['Pending', 'Selected', 'Rejected', 'Put on Hold'];
const ALLOWED_ACTIONS = ['call', 'absent', 'waiting', 'hold', 'pass', 'fail'];
const ALLOWED_OVERRIDE_STATUSES = ['pending', 'passed', 'failed', 'hold'];

const toTitleCase = (str) => {
    if (!str) return '';
    return str.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
};

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const resolveDriveId = (req) => {
    if (req.driveId) return String(req.driveId).trim();
    const raw = (req.body && req.body.driveId)
        || (req.query && req.query.driveId)
        || req.headers['x-drive-id'];
    return raw ? String(raw).trim() : 'default';
};

const emitDriveEvent = (io, driveId, event, payload) => {
    if (!io || !driveId) return;
    io.to(`drive:${driveId}`).emit(event, payload);
};

const parsePathArray = (rawPath, fallback = 'Waiting Area') => {
    const str = String(rawPath || fallback).slice(0, 500);
    const parts = str.includes(',')
        ? str.split(',').map(s => s.trim().slice(0, 80)).filter(Boolean)
        : [str.trim().slice(0, 80)].filter(Boolean);
    return parts.length ? parts.slice(0, 20) : [fallback];
};

exports.getQueue = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const students = await Student.find({
            driveId,
            status: { $ne: 'finished' }
        })
            .sort({ _id: 1 })
            .lean();
        res.json(students);
    } catch (err) {
        console.error('getQueue Error:', err);
        res.status(500).json({ error: 'Failed to load queue' });
    }
};

exports.getStats = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const [summary] = await Student.aggregate([
            { $match: { driveId, status: { $ne: 'finished' } } },
            {
                $addFields: {
                    pathLen: { $size: { $ifNull: ['$path', []] } },
                    lowerStatus: { $toLower: { $ifNull: ['$status', 'unmarked'] } }
                }
            },
            {
                $addFields: {
                    isDone: {
                        $or: [
                            { $gte: ['$currentStep', '$pathLen'] },
                            { $in: ['$lowerStatus', ['completed', 'rejected']] }
                        ]
                    }
                }
            },
            {
                $group: {
                    _id: null,
                    total: { $sum: { $cond: [{ $ne: ['$lowerStatus', 'absent'] }, 1, 0] } },
                    active: { $sum: { $cond: [{ $eq: ['$lowerStatus', 'interviewing'] }, 1, 0] } },
                    waiting: {
                        $sum: {
                            $cond: [
                                { $in: ['$lowerStatus', ['waiting', 'hold']] },
                                1,
                                0
                            ]
                        }
                    },
                    completed: {
                        $sum: {
                            $cond: [
                                { $and: [{ $ne: ['$lowerStatus', 'absent'] }, '$isDone'] },
                                1,
                                0
                            ]
                        }
                    }
                }
            }
        ]);

        res.json(summary || { total: 0, active: 0, waiting: 0, completed: 0 });
    } catch (err) {
        console.error('getStats Error:', err);
        res.status(500).json({ error: 'Failed to compute stats' });
    }
};

exports.addStudent = async (req, res) => {
    try {
        const { prn, name, branch, room, status } = req.body || {};
        if (!name || !String(name).trim()) {
            return res.status(400).json({ error: 'Name is required' });
        }

        const driveId = resolveDriveId(req);
        const pathArray = parsePathArray(room, 'Waiting Area');

        const student = await Student.create({
            driveId,
            prn: prn ? String(prn).trim().slice(0, 64) : 'N/A',
            name: toTitleCase(String(name).trim().slice(0, 120)),
            branch: branch ? String(branch).trim().slice(0, 64) : 'N/A',
            path: pathArray,
            status: ['unmarked', 'waiting', 'hold', 'interviewing', 'absent'].includes(status) ? status : 'unmarked'
        });

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'studentAdded', student);
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.status(201).json({ message: 'Added', student });
    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({ error: 'Duplicate candidate in this drive' });
        }
        console.error('addStudent Error:', err);
        res.status(500).json({ error: 'Failed to add student' });
    }
};

exports.addBulkStudents = async (req, res) => {
    try {
        const { students } = req.body || {};
        if (!Array.isArray(students) || students.length === 0) {
            return res.status(400).json({ error: 'No students provided' });
        }
        if (students.length > MAX_BULK_ROWS) {
            return res.status(400).json({ error: `Bulk upload exceeds limit of ${MAX_BULK_ROWS} rows` });
        }

        const driveId = resolveDriveId(req);
        const formattedStudents = students
            .filter(st => st && st.name && String(st.name).trim() !== '')
            .map(st => ({
                driveId,
                prn: String(st.prn || 'N/A').trim().slice(0, 64),
                name: toTitleCase(String(st.name).trim().slice(0, 120)),
                branch: String(st.branch || 'N/A').trim().slice(0, 64),
                path: parsePathArray(st.room, 'Waiting Area'),
                status: ['unmarked', 'waiting', 'hold', 'interviewing', 'absent'].includes(st.status) ? st.status : 'unmarked'
            }));

        if (formattedStudents.length === 0) {
            return res.status(400).json({ error: 'No valid student rows found' });
        }

        const io = req.app.get('io');
        try {
            const inserted = await Student.insertMany(formattedStudents, { ordered: false });
            emitDriveEvent(io, driveId, 'queueUpdated', { driveId, bulkCount: inserted.length });
            return res.status(201).json({ message: 'Bulk upload successful', count: inserted.length });
        } catch (bulkErr) {
            const insertedCount = Array.isArray(bulkErr?.insertedDocs)
                ? bulkErr.insertedDocs.length
                : (bulkErr?.result?.nInserted ?? 0);
            const writeErrors = Array.isArray(bulkErr?.writeErrors) ? bulkErr.writeErrors : [];
            const allDupes = writeErrors.length > 0 && writeErrors.every(e => e.code === 11000);

            if (allDupes && insertedCount > 0) {
                emitDriveEvent(io, driveId, 'queueUpdated', { driveId, bulkCount: insertedCount });
                return res.status(207).json({
                    message: 'Bulk upload partially completed; duplicates skipped',
                    count: insertedCount,
                    skippedDuplicates: writeErrors.length
                });
            }
            if (allDupes && insertedCount === 0) {
                return res.status(409).json({
                    error: 'All uploaded rows already exist in this drive',
                    skippedDuplicates: writeErrors.length
                });
            }
            throw bulkErr;
        }
    } catch (err) {
        console.error('Bulk Upload Error:', err);
        res.status(500).json({ error: 'Failed to process excel data' });
    }
};

exports.editStudent = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { studentId, newPath, expectedVersion } = req.body || {};
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }
        if (!newPath || !String(newPath).trim()) {
            return res.status(400).json({ error: 'newPath is required' });
        }

        const pathArray = parsePathArray(newPath);
        const filter = { _id: studentId, driveId };
        if (typeof expectedVersion === 'number' && Number.isInteger(expectedVersion)) {
            filter.__v = expectedVersion;
        }

        const student = await Student.findOneAndUpdate(
            filter,
            {
                $set: { path: pathArray, currentStep: 0 },
                $inc: { __v: 1 }
            },
            { returnDocument: 'after' }
        );

        if (!student) {
            const exists = await Student.exists({ _id: studentId, driveId });
            return exists
                ? res.status(409).json({ error: 'Candidate path changed concurrently. Refresh and retry.' })
                : res.status(404).json({ error: 'Student not found in this drive' });
        }

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'studentUpdated', student);
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.json({ message: 'Updated', student });
    } catch (err) {
        console.error('editStudent Error:', err);
        res.status(500).json({ error: 'Failed to update path' });
    }
};

exports.updateStatus = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { studentId, action, expectedVersion } = req.body || {};
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }
        if (!ALLOWED_ACTIONS.includes(action)) {
            return res.status(400).json({ error: 'Invalid action' });
        }

        const current = await Student.findOne({ _id: studentId, driveId }).lean();
        if (!current) return res.status(404).json({ error: 'Student not found in this drive' });

        if (typeof expectedVersion === 'number' && Number.isInteger(expectedVersion) && current.__v !== expectedVersion) {
            return res.status(409).json({ error: 'Candidate state changed concurrently. Refresh and retry.' });
        }

        const currentRoom = current.path[current.currentStep] || 'Unknown';
        const io = req.app.get('io');

        if (action === 'pass' || action === 'fail') {
            const resultString = action === 'pass' ? 'Selected' : 'Rejected';
            const hasMoreRounds = current.currentStep < current.path.length - 1;
            const nextStep = action === 'pass' && hasMoreRounds
                ? current.currentStep + 1
                : current.currentStep;
            const nextStatus = action === 'fail'
                ? 'rejected'
                : (hasMoreRounds ? 'waiting' : 'completed');

            const updated = await Student.findOneAndUpdate(
                {
                    _id: studentId,
                    driveId,
                    status: 'interviewing',
                    currentStep: current.currentStep,
                    __v: current.__v ?? 0
                },
                {
                    $push: { history: { room: currentRoom, result: resultString } },
                    $set: { currentStep: nextStep, status: nextStatus },
                    $inc: { __v: 1 }
                },
                { returnDocument: 'after' }
            );

            if (!updated) {
                return res.status(409).json({ error: 'Candidate state changed concurrently. Refresh and retry.' });
            }

            emitDriveEvent(io, driveId, 'studentUpdated', updated);
            emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
            return res.json({ success: true, student: updated });
        }

        const statusMap = {
            call: 'interviewing',
            absent: 'absent',
            waiting: 'waiting',
            hold: 'hold'
        };

        const updated = await Student.findOneAndUpdate(
            {
                _id: studentId,
                driveId,
                __v: current.__v ?? 0
            },
            {
                $set: { status: statusMap[action] },
                $inc: { __v: 1 }
            },
            { returnDocument: 'after' }
        );

        if (!updated) {
            return res.status(409).json({ error: 'Candidate state changed concurrently. Refresh and retry.' });
        }

        if (action === 'call') {
            emitDriveEvent(io, driveId, 'playChime', { driveId, studentId: updated._id, room: currentRoom });
        }
        emitDriveEvent(io, driveId, 'studentUpdated', updated);
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.json({ success: true, student: updated });
    } catch (err) {
        console.error('updateStatus Error:', err);
        res.status(500).json({ error: 'Failed to update status' });
    }
};

exports.updateFinalStatus = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { studentId, finalStatus, expectedVersion } = req.body || {};
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }
        if (!ALLOWED_FINAL_STATUSES.includes(finalStatus)) {
            return res.status(400).json({ error: 'Invalid finalStatus' });
        }

        const filter = { _id: studentId, driveId };
        if (typeof expectedVersion === 'number' && Number.isInteger(expectedVersion)) {
            filter.__v = expectedVersion;
        }

        const student = await Student.findOneAndUpdate(
            filter,
            {
                $set: { finalStatus },
                $inc: { __v: 1 }
            },
            { returnDocument: 'after' }
        );

        if (!student) {
            const exists = await Student.exists({ _id: studentId, driveId });
            return exists
                ? res.status(409).json({ error: 'Final status changed concurrently. Refresh and retry.' })
                : res.status(404).json({ error: 'Student not found in this drive' });
        }

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'studentUpdated', student);
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.json({ success: true, student });
    } catch (err) {
        console.error('updateFinalStatus Error:', err);
        res.status(500).json({ error: 'Failed to update final status' });
    }
};

exports.removeStudent = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }

        const deleted = await Student.findOneAndDelete({ _id: id, driveId });
        if (!deleted) return res.status(404).json({ error: 'Student not found in this drive' });

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'studentRemoved', { _id: deleted._id, driveId });
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.json({ message: 'Removed' });
    } catch (err) {
        console.error('removeStudent Error:', err);
        res.status(500).json({ error: 'Failed to remove student' });
    }
};

exports.resetAll = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        if (!driveId) {
            return res.status(400).json({ error: 'driveId is required to reset a drive' });
        }

        const result = await Student.deleteMany({ driveId });

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'queueReset', { driveId });
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.json({ message: 'Reset', driveId, deletedCount: result.deletedCount ?? 0 });
    } catch (err) {
        console.error('resetAll Error:', err);
        res.status(500).json({ error: 'Failed to reset system' });
    }
};

exports.overrideStatus = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { studentId, target, newStatus, expectedVersion } = req.body || {};
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }
        if (!ALLOWED_OVERRIDE_STATUSES.includes(newStatus)) {
            return res.status(400).json({ error: 'Invalid newStatus' });
        }

        const student = await Student.findOne({ _id: studentId, driveId });
        if (!student) return res.status(404).json({ error: 'Student not found in this drive' });

        if (typeof expectedVersion === 'number' && Number.isInteger(expectedVersion) && student.__v !== expectedVersion) {
            return res.status(409).json({ error: 'Candidate changed concurrently. Refresh and retry.' });
        }

        if (target === 'final') {
            const verdictMap = {
                pending: 'Pending',
                passed: 'Selected',
                failed: 'Rejected',
                hold: 'Put on Hold'
            };
            student.finalStatus = verdictMap[newStatus];
        } else {
            const roundIdx = Number.isInteger(target) ? target : parseInt(String(target), 10);
            if (!Number.isInteger(roundIdx) || roundIdx < 0 || roundIdx >= student.path.length) {
                return res.status(400).json({ error: 'Invalid round target' });
            }

            const priorHistory = Array.isArray(student.history)
                ? student.history.slice(0, roundIdx).filter(Boolean)
                : [];

            student.finalStatus = 'Pending';

            if (newStatus === 'pending') {
                student.history = priorHistory;
                student.currentStep = roundIdx;
                student.status = 'waiting';
            } else if (newStatus === 'hold') {
                student.history = priorHistory;
                student.currentStep = roundIdx;
                student.status = 'hold';
            } else if (newStatus === 'passed') {
                priorHistory.push({ room: student.path[roundIdx], result: 'Selected' });
                student.history = priorHistory;

                if (roundIdx < student.path.length - 1) {
                    student.currentStep = roundIdx + 1;
                    student.status = 'waiting';
                } else {
                    student.currentStep = roundIdx + 1;
                    student.status = 'completed';
                }
            } else if (newStatus === 'failed') {
                priorHistory.push({ room: student.path[roundIdx], result: 'Rejected' });
                student.history = priorHistory;
                student.currentStep = roundIdx;
                student.status = 'rejected';
            }

            student.markModified('history');
        }

        student.increment();
        await student.save();

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'studentUpdated', student);
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.json({ success: true, student });
    } catch (err) {
        if (err && err.name === 'VersionError') {
            return res.status(409).json({ error: 'Candidate changed concurrently. Refresh and retry.' });
        }
        console.error('Override Error:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};