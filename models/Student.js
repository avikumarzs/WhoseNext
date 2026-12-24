const mongoose = require('mongoose');

const HistoryEntrySchema = new mongoose.Schema({
    room: { type: String, required: true, trim: true, maxlength: 80 },
    result: { type: String, required: true, enum: ['Selected', 'Rejected'] }
}, { _id: false });

const StudentSchema = new mongoose.Schema({
    driveId: { type: String, default: 'default', trim: true, index: true },
    prn: { type: String, default: 'N/A', trim: true, maxlength: 64 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    branch: { type: String, default: 'N/A', trim: true, maxlength: 64 },
    path: {
        type: [String],
        default: ['Waiting Area'],
        validate: {
            validator: (arr) => Array.isArray(arr) && arr.length > 0 && arr.length <= 20,
            message: 'path must contain between 1 and 20 rooms'
        }
    },
    currentStep: { type: Number, default: 0, min: 0 },
    status: {
        type: String,
        default: 'unmarked',
        enum: ['unmarked', 'waiting', 'interviewing', 'hold', 'completed', 'rejected', 'absent', 'finished']
    },
    history: { type: [HistoryEntrySchema], default: [] },
    finalStatus: {
        type: String,
        default: 'Pending',
        enum: ['Pending', 'Selected', 'Rejected', 'Put on Hold']
    }
}, {
    timestamps: true,
    optimisticConcurrency: true
});

// Compound indexes for drive-scoped queue filtering, deterministic sorting, and PRN lookups
StudentSchema.index({ driveId: 1, status: 1, _id: 1 });
StudentSchema.index(
    { driveId: 1, prn: 1 },
    {
        unique: true,
        partialFilterExpression: {
            prn: { $type: 'string', $nin: ['', 'N/A', 'n/a'] }
        }
    }
);

module.exports = mongoose.model('Student', StudentSchema);