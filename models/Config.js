const mongoose = require('mongoose');

const ConfigSchema = new mongoose.Schema({
    driveId: { type: String, default: 'default', trim: true, unique: true, index: true, maxlength: 80 },
    companyName: { type: String, default: 'Placement Drive', trim: true, maxlength: 120 },
    driveDate: { type: String, default: '', trim: true, maxlength: 32 }
}, { timestamps: true });

module.exports = mongoose.model('Config', ConfigSchema);