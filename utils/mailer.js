const nodemailer = require('nodemailer');

let transporter = null;
let cachedKey = '';

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    transporter = null;
    cachedKey = '';
    return null;
  }

  const port = Number(SMTP_PORT || 587);
  const secure = SMTP_SECURE === 'true' || port === 465;
  const currentKey = `${SMTP_HOST}|${port}|${secure}|${SMTP_USER}|${SMTP_PASS}`;

  if (transporter && cachedKey === currentKey) return transporter;

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
    tls: { servername: SMTP_HOST }
  });
  cachedKey = currentKey;

  return transporter;
}

async function sendPasswordResetEmail({ to, resetUrl, expiresMinutes = 15 }) {
  const client = getTransporter();
  if (!client) {
    return { sent: false, reason: 'smtp_unconfigured' };
  }

  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  const safeUrl = escapeHtml(resetUrl);

  await client.sendMail({
    from,
    to,
    subject: 'WhoseNext — Password Reset Request',
    text: [
      'WhoseNext Admin Support',
      '-----------------------',
      'We received a request to reset the password for your WhoseNext coordinator account.',
      `Reset your password using the link below (valid for ${expiresMinutes} minutes):\n${resetUrl}`,
      'If you did not request a password reset, no action is needed and your account remains secure.',
      'This is an automated message. Please do not reply directly to this email.'
    ].join('\n\n'),
    html: `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Reset your WhoseNext password</title>
      </head>
      <body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;padding:32px 16px;">
          <tr>
            <td align="center">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#1e293b;border:1px solid #334155;border-radius:12px;overflow:hidden;">
                <tr>
                  <td style="padding:24px 28px;border-bottom:1px solid #334155;">
                    <span style="font-size:20px;font-weight:700;color:#f8fafc;letter-spacing:-0.01em;">WhoseNext</span>
                    <span style="font-size:13px;color:#94a3b8;margin-left:8px;">Admin Security</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding:28px;">
                    <h1 style="margin:0 0 12px;font-size:18px;font-weight:600;color:#f8fafc;">Reset your password</h1>
                    <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#cbd5e1;">
                      We received a request to reset the password for your WhoseNext coordinator account. Click the button below to choose a new password.
                    </p>
                    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 22px;">
                      <tr>
                        <td align="center" style="border-radius:8px;background-color:#3b82f6;">
                          <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">
                            Reset Password
                          </a>
                        </td>
                      </tr>
                    </table>
                    <p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#94a3b8;">
                      This link will expire in <strong style="color:#f8fafc;">${expiresMinutes} minutes</strong> and can only be used once.
                    </p>
                    <p style="margin:0 0 8px;font-size:12px;color:#94a3b8;">
                      If the button doesn&apos;t work, copy and paste this URL into your browser:
                    </p>
                    <p style="margin:0 0 20px;font-size:12px;line-height:1.5;word-break:break-all;background-color:#0f172a;border:1px solid #334155;border-radius:6px;padding:10px 12px;color:#60a5fa;">
                      ${safeUrl}
                    </p>
                    <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;border-top:1px solid #334155;padding-top:16px;">
                      If you didn&apos;t request a password reset, you can safely ignore this email. Your password will remain unchanged.
                    </p>
                  </td>
                </tr>
              </table>
              <p style="margin:16px 0 0;font-size:11px;color:#64748b;">
                Automated security message from WhoseNext Placement Queue. Please do not reply.
              </p>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `
  });

  return { sent: true };
}

module.exports = { sendPasswordResetEmail };