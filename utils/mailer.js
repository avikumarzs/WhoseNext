const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null;

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_SECURE === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });

  return transporter;
}

async function sendPasswordResetEmail({ to, resetUrl, expiresMinutes = 15 }) {
  const client = getTransporter();
  if (!client) {
    console.warn('[mailer] SMTP not configured; skipping email send for', to);
    return { sent: false, reason: 'smtp_unconfigured' };
  }

  const from = process.env.MAIL_FROM || process.env.SMTP_USER;

  await client.sendMail({
    from,
    to,
    subject: 'Reset your WhoseNext coordinator password',
    text: [
      'We received a password reset request for your WhoseNext account.',
      `Reset link (expires in ${expiresMinutes} minutes): ${resetUrl}`,
      'If you did not request this, you can ignore this email.'
    ].join('\n\n'),
    html: `
      <p>We received a password reset request for your <strong>WhoseNext</strong> account.</p>
      <p><a href="${resetUrl}">Reset Password</a> (expires in ${expiresMinutes} minutes)</p>
      <p style="color:#64748b;font-size:13px;">If you didn't request this, you can safely ignore this email.</p>
    `
  });

  return { sent: true };
}

module.exports = { sendPasswordResetEmail };