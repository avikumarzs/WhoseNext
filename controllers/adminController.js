const Config = require('../models/Config');
const Student = require('../models/Student');
const xlsx = require('xlsx');

const resolveDriveId = (req) => {
    const raw = (req.body && req.body.driveId)
        || (req.query && req.query.driveId)
        || req.headers['x-drive-id'];
    return raw ? String(raw).trim() : 'default';
};

const emitDriveEvent = (io, driveId, event, payload) => {
    if (!io) return;
    if (driveId) {
        io.to(`drive:${driveId}`).emit(event, payload);
    } else {
        io.emit(event, payload);
    }
};

exports.getCompany = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        let config = await Config.findOne({ driveId }).lean();
        if (!config) {
            config = await Config.create({ driveId, companyName: 'Placement Drive', driveDate: '' });
        }
        res.json({ driveId, company: config.companyName, date: config.driveDate });
    } catch (err) {
        console.error('getCompany Error:', err);
        res.status(500).json({ error: 'Failed to load company config' });
    }
};

exports.setCompany = async (req, res) => {
    try {
        const driveId = resolveDriveId(req);
        const { company, date } = req.body;

        const config = await Config.findOneAndUpdate(
            { driveId },
            {
                $set: {
                    companyName: company ? String(company).trim() : 'Placement Drive',
                    driveDate: date ? String(date).trim() : ''
                }
            },
            { upsert: true, new: true }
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
        const compName = config ? config.companyName : 'Placement Drive';
        const compDate = config && config.driveDate ? config.driveDate : 'N/A';

        const allStudents = await Student.find({ driveId }).sort({ _id: 1 }).lean();
        const excelData = allStudents.map(s => {
            let attendanceStatus = 'Present';
            if (s.status === 'absent') attendanceStatus = 'Absent';
            else if (s.status === 'unmarked') attendanceStatus = 'Unmarked';

            const row = {
                'Student Roll No': s.prn || 'N/A',
                'Student Name': s.name,
                'Branch': s.branch || 'N/A',
                'Present/Absent': attendanceStatus
            };

            if (s.status !== 'absent') {
                (s.history || []).forEach((round, index) => {
                    row[`Round ${index + 1} Room`] = round.room;
                    row[`Round ${index + 1} Status`] = round.result;
                });
                row['Final Status'] = s.finalStatus || 'Pending';
            } else {
                row['Final Status'] = 'N/A';
            }

            return row;
        });

        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(excelData, { origin: 'A3' });

        xlsx.utils.sheet_add_aoa(ws, [
            [`Company Name: ${compName}`],
            [`Drive Date: ${compDate}`],
            [`Drive ID: ${driveId}`]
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