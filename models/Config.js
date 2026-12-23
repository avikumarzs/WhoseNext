const mongoose = require('mongoose');

const ConfigSchema = new mongoose.Schema({
    driveId: { type: String, default: 'default', trim: true, unique: true, index: true },
    companyName: { type: String, default: 'Placement Drive', trim: true },
    driveDate: { type: String, default: '', trim: true }
}, { timestamps: true });

module.exports = mongoose.model('Config', ConfigSchema);