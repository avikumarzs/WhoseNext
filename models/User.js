const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true }, // format: "<saltHex>:<derivedKeyHex>"
    role: { type: String, enum: ['coordinator', 'admin', 'superadmin'], default: 'coordinator' },
    allowedDriveIds: { type: [String], default: ['default'] },
    resetTokenHash: { type: String, default: null },
    resetTokenExpires: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('User', UserSchema);