const Config = require('../models/Config');
const Student = require('../models/Student');
const xlsx = require('xlsx');

const resolveDriveId = (req) => {
    if (req.driveId) return req.driveId;
    const raw = (req.body && req.body.driveId)
        || (req.query && req.query.driveId)
        || req.headers['x-drive-id'];
    return raw ? String(raw).trim() : 'default';
};

const emitDriveEvent = (io, driveId, event, payload) => {
    if (!io || !driveId) return;
    io.to(`drive:${driveId}`).emit(event, payload);
};

function sanitizeSpreadsheetCell(value) {
    if (value === null || value === undefined) return '';
    const str = String(value);
    return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

exports.getCompany = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const config = await Config.findOneAndUpdate(
            { driveId },
            { $setOnInsert: { driveId, companyName: 'Placement Drive', driveDate: '' } },
            { upsert: true, returnDocument: 'after' }
        ).lean();
        res.json({ driveId, company: config.companyName, date: config.driveDate });
    } catch (err) {
        console.error('getCompany Error:', err);
        res.status(500).json({ error: 'Failed to load company config' });
    }
};

exports.setCompany = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { company, date } = req.body || {};

        const cleanCompany = company ? String(company).trim().slice(0, 120) : 'Placement Drive';
        const cleanDate = date ? String(date).trim().slice(0, 40) : '';

        const config = await Config.findOneAndUpdate(
            { driveId },
            {
                $set: {
                    companyName: cleanCompany || 'Placement Drive',
                    driveDate: cleanDate
                }
            },
            { upsert: true, returnDocument: 'after' }
        );

        const io = req.app.get('io');
        emitDriveEvent(io, driveId, 'companyUpdated', {
            driveId,
            company: config.companyName,
            date: config.driveDate
        });
        emitDriveEvent(io, driveId, 'queueUpdated', { driveId });

        res.json({ message: 'Updated', driveId, company: config.companyName, date: config.driveDate });
    } catch (err) {
        console.error('setCompany Error:', err);
        res.status(500).json({ error: 'Failed to update company config' });
    }
};

exports.downloadExcel = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const config = await Config.findOne({ driveId }).lean();
        const compName = sanitizeSpreadsheetCell(config ? config.companyName : 'Placement Drive');
        const compDate = sanitizeSpreadsheetCell(config && config.driveDate ? config.driveDate : 'N/A');

        const allStudents = await Student.find({ driveId }).sort({ _id: 1 }).lean();
        const excelData = allStudents.map(s => {
            let attendanceStatus = 'Present';
            if (s.status === 'absent') attendanceStatus = 'Absent';
            else if (s.status === 'unmarked') attendanceStatus = 'Unmarked';

            const row = {
                'Student Roll No': sanitizeSpreadsheetCell(s.prn || 'N/A'),
                'Student Name': sanitizeSpreadsheetCell(s.name),
                'Branch': sanitizeSpreadsheetCell(s.branch || 'N/A'),
                'Present/Absent': attendanceStatus
            };

            if (s.status !== 'absent') {
                (s.history || []).forEach((round, index) => {
                    row[`Round ${index + 1} Room`] = sanitizeSpreadsheetCell(round.room);
                    row[`Round ${index + 1} Status`] = sanitizeSpreadsheetCell(round.result);
                });
                row['Final Status'] = sanitizeSpreadsheetCell(s.finalStatus || 'Pending');
            } else {
                row['Final Status'] = 'N/A';
            }

            return row;
        });

        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(excelData, { origin: 'A5' });

        xlsx.utils.sheet_add_aoa(ws, [
            [`Company Name: ${compName}`],
            [`Drive Date: ${compDate}`],
            [`Drive ID: ${sanitizeSpreadsheetCell(driveId)}`]
        ], { origin: 'A1' });

        xlsx.utils.book_append_sheet(wb, ws, 'Placement Report');
        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });

        const safeDrive = driveId.replace(/[^a-zA-Z0-9_-]/g, '_');
        res.setHeader('Content-Disposition', `attachment; filename="Final_Report_${safeDrive}.xlsx"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buffer);
    } catch (err) {
        console.error('Excel Download Error:', err);
        res.status(500).send('Error generating excel');
    }
};