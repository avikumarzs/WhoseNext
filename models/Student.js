const mongoose = require('mongoose');

const StudentSchema = new mongoose.Schema({
    prn: { type: String, default: 'N/A', trim: true },
    name: { type: String, required: true, trim: true },
    branch: { type: String, default: 'N/A', trim: true },
    path: { type: [String], default: ['Waiting Area'] },
    currentStep: { type: Number, default: 0, min: 0 },
    status: {
        type: String,
        default: 'unmarked',
        enum: ['unmarked', 'waiting', 'interviewing', 'hold', 'completed', 'rejected', 'absent', 'finished']
    },
    history: [{ room: String, result: String }],
    finalStatus: { type: String, default: 'Pending' }
}, { timestamps: true });

// Compound index for fast queue filtering and PRN lookups
StudentSchema.index({ status: 1, prn: 1 });

module.exports = mongoose.model('Student', StudentSchema);