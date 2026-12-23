const mongoose = require('mongoose');
const Student = require('../models/Student');

// Helper Function
const toTitleCase = (str) => {
    if (!str) return '';
    return str.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
};

// Helper: Validate MongoDB ObjectId
const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// Helper: Resolve driveId consistently (never returns null -> prevents cross-tenant leaks)
const resolveDriveId = (req) => {
    if (req.driveId) return req.driveId;
    const raw = (req.body && req.body.driveId)
        || (req.query && req.query.driveId)
        || req.headers['x-drive-id'];
    return raw ? String(raw).trim() : 'default';
};

// Helper: Emit strictly to the drive's Socket.io room
const emitDriveEvent = (io, driveId, event, payload) => {
    if (!io || !driveId) return;
    io.to(`drive:${driveId}`).emit(event, payload);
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
        const { prn, name, branch, room, status } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ error: 'Name is required' });
        }

        const driveId = resolveDriveId(req);
        const roomStr = String(room || 'Waiting Area');
        const pathArray = roomStr.includes(',')
            ? roomStr.split(',').map(s => s.trim()).filter(Boolean)
            : [roomStr.trim()];

        const student = await Student.create({
            driveId,
            prn: prn ? String(prn).trim() : 'N/A',
            name: toTitleCase(name.trim()),
            branch: branch ? String(branch).trim() : 'N/A',
            path: pathArray.length ? pathArray : ['Waiting Area'],
            status: status || 'unmarked'
        });

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'studentAdded', student);
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.status(201).json({ message: 'Added', student });
    } catch (err) {
        console.error('addStudent Error:', err);
        res.status(500).json({ error: 'Failed to add student' });
    }
};

exports.addBulkStudents = async (req, res) => {
    try {
        const { students } = req.body;
        if (!students || !Array.isArray(students) || students.length === 0) {
            return res.status(400).json({ error: 'No students provided' });
        }

        const driveId = resolveDriveId(req);
        const formattedStudents = students
            .filter(st => st && st.name && String(st.name).trim() !== '')
            .map(st => {
                const roomStr = String(st.room || 'Waiting Area');
                const pathArray = roomStr.includes(',')
                    ? roomStr.split(',').map(s => s.trim()).filter(Boolean)
                    : [roomStr.trim()];

                return {
                    driveId,
                    prn: String(st.prn || 'N/A').trim(),
                    name: toTitleCase(String(st.name).trim()),
                    branch: String(st.branch || 'N/A').trim(),
                    path: pathArray.length ? pathArray : ['Waiting Area'],
                    status: st.status || 'unmarked'
                };
            });

        if (formattedStudents.length === 0) {
            return res.status(400).json({ error: 'No valid student rows found' });
        }

        const inserted = await Student.insertMany(formattedStudents, { ordered: false });
        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId, bulkCount: inserted.length });
        res.status(201).json({ message: 'Bulk upload successful', count: inserted.length });
    } catch (err) {
        console.error('Bulk Upload Error:', err);
        res.status(500).json({ error: 'Failed to process excel data' });
    }
};

exports.editStudent = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { studentId, newPath } = req.body;
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }
        if (!newPath || !String(newPath).trim()) {
            return res.status(400).json({ error: 'newPath is required' });
        }

        const pathArray = String(newPath).includes(',')
            ? String(newPath).split(',').map(s => s.trim()).filter(Boolean)
            : [String(newPath).trim()];

        const student = await Student.findOneAndUpdate(
            { _id: studentId, driveId },
            { $set: { path: pathArray } },
            { new: true }
        );

        if (!student) return res.status(404).json({ error: 'Student not found in this drive' });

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
        const { studentId, action } = req.body;
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }

        const allowedActions = ['call', 'absent', 'waiting', 'hold', 'pass', 'fail'];
        if (!allowedActions.includes(action)) {
            return res.status(400).json({ error: 'Invalid action' });
        }

        const current = await Student.findOne({ _id: studentId, driveId }).lean();
        if (!current) return res.status(404).json({ error: 'Student not found in this drive' });

        const currentRoom = current.path[current.currentStep] || 'Unknown';
        const io = req.app.get('io');

        if (action === 'pass' || action === 'fail') {
            // Atomic CAS guard: must match both interviewing status AND exact currentStep snapshot
            const resultString = action === 'pass' ? 'Selected' : 'Rejected';
            const nextStep = action === 'pass' && current.currentStep < current.path.length - 1
                ? current.currentStep + 1
                : current.currentStep;
            const nextStatus = action === 'fail'
                ? 'rejected'
                : (current.currentStep < current.path.length - 1 ? 'waiting' : 'completed');

            const updated = await Student.findOneAndUpdate(
                {
                    _id: studentId,
                    driveId,
                    status: 'interviewing',
                    currentStep: current.currentStep
                },
                {
                    $push: { history: { room: currentRoom, result: resultString } },
                    $set: { currentStep: nextStep, status: nextStatus }
                },
                { new: true }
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
            { _id: studentId, driveId },
            { $set: { status: statusMap[action] } },
            { new: true }
        );

        if (!updated) return res.status(404).json({ error: 'Student not found in this drive' });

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
        const { studentId, finalStatus } = req.body;
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }

        const allowedFinal = ['Pending', 'Selected', 'Rejected', 'Put on Hold'];
        if (!allowedFinal.includes(finalStatus)) {
            return res.status(400).json({ error: 'Invalid finalStatus' });
        }

        const student = await Student.findOneAndUpdate(
            { _id: studentId, driveId },
            { $set: { finalStatus } },
            { new: true }
        );

        if (!student) return res.status(404).json({ error: 'Student not found in this drive' });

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

        await Student.deleteMany({ driveId });

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'queueReset', { driveId });
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.json({ message: 'Reset', driveId });
    } catch (err) {
        console.error('resetAll Error:', err);
        res.status(500).json({ error: 'Failed to reset system' });
    }
};

// --- MASTER OVERRIDE FUNCTION (drive-scoped, ID-based & sparse-array safe) ---
exports.overrideStatus = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { studentId, target, newStatus } = req.body;
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }

        const student = await Student.findOne({ _id: studentId, driveId });
        if (!student) return res.status(404).json({ error: 'Student not found in this drive' });

        if (target === 'final') {
            if (newStatus === 'pending') student.finalStatus = 'Pending';
            else if (newStatus === 'passed') student.finalStatus = 'Selected';
            else if (newStatus === 'failed') student.finalStatus = 'Rejected';
            else if (newStatus === 'hold') student.finalStatus = 'Put on Hold';
            else return res.status(400).json({ error: 'Invalid newStatus' });
        } else {
            const roundIdx = parseInt(target, 10);
            if (Number.isNaN(roundIdx) || roundIdx < 0 || roundIdx >= student.path.length) {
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
            } else {
                return res.status(400).json({ error: 'Invalid newStatus' });
            }

            student.markModified('history');
        }

        await student.save();
        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'studentUpdated', student);
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });
        res.json({ success: true, student });
    } catch (err) {
        console.error('Override Error:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};