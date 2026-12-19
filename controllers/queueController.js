const mongoose = require('mongoose');
const Student = require('../models/Student');

// Helper Function
const toTitleCase = (str) => {
    if (!str) return '';
    return str.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
};

// Helper: Validate MongoDB ObjectId
const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

exports.getQueue = async (req, res) => {
    try {
        const students = await Student.find({ status: { $ne: 'finished' } })
            .sort({ _id: 1 })
            .lean();
        res.json(students);
    } catch (err) {
        console.error('getQueue Error:', err);
        res.status(500).json({ error: 'Failed to load queue' });
    }
};

exports.addStudent = async (req, res) => {
    try {
        const { prn, name, branch, room, status } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ error: 'Name is required' });
        }

        const roomStr = String(room || 'Waiting Area');
        const pathArray = roomStr.includes(',')
            ? roomStr.split(',').map(s => s.trim()).filter(Boolean)
            : [roomStr.trim()];

        const student = await Student.create({
            prn: prn ? String(prn).trim() : 'N/A',
            name: toTitleCase(name.trim()),
            branch: branch ? String(branch).trim() : 'N/A',
            path: pathArray.length ? pathArray : ['Waiting Area'],
            status: status || 'unmarked'
        });

        req.app.get('io').emit('queueUpdated');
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

        const formattedStudents = students
            .filter(st => st && st.name && String(st.name).trim() !== '')
            .map(st => {
                const roomStr = String(st.room || 'Waiting Area');
                const pathArray = roomStr.includes(',')
                    ? roomStr.split(',').map(s => s.trim()).filter(Boolean)
                    : [roomStr.trim()];

                return {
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

        await Student.insertMany(formattedStudents);
        req.app.get('io').emit('queueUpdated');
        res.status(201).json({ message: 'Bulk upload successful', count: formattedStudents.length });
    } catch (err) {
        console.error('Bulk Upload Error:', err);
        res.status(500).json({ error: 'Failed to process excel data' });
    }
};

exports.editStudent = async (req, res) => {
    try {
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

        const student = await Student.findByIdAndUpdate(
            studentId,
            { $set: { path: pathArray } },
            { new: true }
        );

        if (!student) return res.status(404).json({ error: 'Student not found' });

        req.app.get('io').emit('queueUpdated');
        res.json({ message: 'Updated', student });
    } catch (err) {
        console.error('editStudent Error:', err);
        res.status(500).json({ error: 'Failed to update path' });
    }
};

exports.updateStatus = async (req, res) => {
    try {
        const { studentId, action } = req.body;
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }

        const allowedActions = ['call', 'absent', 'waiting', 'hold', 'pass', 'fail'];
        if (!allowedActions.includes(action)) {
            return res.status(400).json({ error: 'Invalid action' });
        }

        const student = await Student.findById(studentId);
        if (!student) return res.status(404).json({ error: 'Student not found' });

        const currentRoom = student.path[student.currentStep] || 'Unknown';

        if (action === 'call') {
            student.status = 'interviewing';
            req.app.get('io').emit('playChime', { studentId: student._id, room: currentRoom });
        } else if (action === 'absent') {
            student.status = 'absent';
        } else if (action === 'waiting') {
            student.status = 'waiting';
        } else if (action === 'hold') {
            student.status = 'hold';
        } else if (action === 'pass' || action === 'fail') {
            // Prevent double-clicking pass/fail when not interviewing
            if (student.status !== 'interviewing') {
                return res.status(409).json({ error: 'Candidate is not currently interviewing' });
            }

            const resultString = action === 'pass' ? 'Selected' : 'Rejected';
            student.history.push({ room: currentRoom, result: resultString });

            if (action === 'fail') {
                student.status = 'rejected';
            } else if (student.currentStep < student.path.length - 1) {
                student.currentStep += 1;
                student.status = 'waiting';
            } else {
                student.status = 'completed';
            }
        }

        await student.save();
        req.app.get('io').emit('queueUpdated');
        res.json({ success: true, student });
    } catch (err) {
        console.error('updateStatus Error:', err);
        res.status(500).json({ error: 'Failed to update status' });
    }
};

exports.updateFinalStatus = async (req, res) => {
    try {
        const { studentId, finalStatus } = req.body;
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }

        const student = await Student.findByIdAndUpdate(
            studentId,
            { $set: { finalStatus } },
            { new: true }
        );

        if (!student) return res.status(404).json({ error: 'Student not found' });

        req.app.get('io').emit('queueUpdated');
        res.json({ success: true, student });
    } catch (err) {
        console.error('updateFinalStatus Error:', err);
        res.status(500).json({ error: 'Failed to update final status' });
    }
};

exports.removeStudent = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }

        const deleted = await Student.findByIdAndDelete(id);
        if (!deleted) return res.status(404).json({ error: 'Student not found' });

        req.app.get('io').emit('queueUpdated');
        res.json({ message: 'Removed' });
    } catch (err) {
        console.error('removeStudent Error:', err);
        res.status(500).json({ error: 'Failed to remove student' });
    }
};

exports.resetAll = async (req, res) => {
    try {
        await Student.deleteMany({});
        req.app.get('io').emit('queueUpdated');
        res.json({ message: 'Reset' });
    } catch (err) {
        console.error('resetAll Error:', err);
        res.status(500).json({ error: 'Failed to reset system' });
    }
};

// --- MASTER OVERRIDE FUNCTION (ID-based & sparse-array safe) ---
exports.overrideStatus = async (req, res) => {
    try {
        const { studentId, target, newStatus } = req.body;
        if (!isValidId(studentId)) {
            return res.status(400).json({ error: 'Invalid studentId' });
        }

        const student = await Student.findById(studentId);
        if (!student) return res.status(404).json({ error: 'Student not found' });

        // OVERRIDE FINAL VERDICT
        if (target === 'final') {
            if (newStatus === 'pending') student.finalStatus = 'Pending';
            else if (newStatus === 'passed') student.finalStatus = 'Selected';
            else if (newStatus === 'failed') student.finalStatus = 'Rejected';
            else if (newStatus === 'hold') student.finalStatus = 'Put on Hold';
            else return res.status(400).json({ error: 'Invalid newStatus' });
        }
        // OVERRIDE A SPECIFIC INTERVIEW ROUND
        else {
            const roundIdx = parseInt(target, 10);
            if (Number.isNaN(roundIdx) || roundIdx < 0 || roundIdx >= student.path.length) {
                return res.status(400).json({ error: 'Invalid round target' });
            }

            // Rewind history cleanly to prevent sparse arrays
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
        req.app.get('io').emit('queueUpdated');
        res.json({ success: true, student });
    } catch (err) {
        console.error('Override Error:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};