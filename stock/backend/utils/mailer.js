const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

const escapeHtml = value => String(value || '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]));

const sendContractEmail = async (clientEmail, contractId, clientName, fromName, companyEmail, signingToken) => {
  const configuredUrl = process.env.FRONTEND_URL;
  if (!configuredUrl) throw new Error('FRONTEND_URL must be configured before sending signing links.');
  const parsedUrl = new URL(configuredUrl);
  if (process.env.NODE_ENV === 'production' && parsedUrl.protocol !== 'https:') {
    throw new Error('FRONTEND_URL must use HTTPS in production.');
  }
  if (!signingToken) throw new Error('A signing token is required.');
  const signUrl = new URL('/sign/' + encodeURIComponent(contractId), parsedUrl.origin);
  signUrl.searchParams.set('token', signingToken);

  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.warn('[MAIL MOCK] SMTP credentials are missing; contract signing email was not sent.');
    return { mock: true };
  }

  return transporter.sendMail({
    from: '"' + escapeHtml(fromName) + '" <' + process.env.EMAIL_USER + '>',
    replyTo: companyEmail || process.env.EMAIL_USER,
    to: clientEmail,
    subject: 'Contrat à signer — ' + String(fromName || 'Votre entreprise').slice(0, 120),
    html: '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:32px 36px;border:1px solid #e2e8f0;">' +
      '<h2 style="color:#1e40af;margin:0 0 16px;">Contrat à signer</h2>' +
      '<p style="color:#334155;font-size:14px;line-height:1.6;">Bonjour <strong>' + escapeHtml(clientName) + '</strong>,</p>' +
      '<p style="color:#334155;font-size:14px;line-height:1.6;">Un contrat a été préparé pour vous. Utilisez le lien sécurisé ci-dessous pour le consulter et le signer.</p>' +
      '<p style="text-align:center;"><a href="' + escapeHtml(signUrl.toString()) + '" style="display:inline-block;background:#4f46e5;color:#fff;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:700;">Signer le contrat</a></p>' +
      '<p style="margin-top:28px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;text-align:center;">Lien valable 7 jours — ' + escapeHtml(fromName) + '</p>' +
      '</div>'
  });
};

const sendSignedContractEmail = async (clientEmail, contractId, clientName, fromName, companyEmail, htmlBody, pdfBuffer, refId) => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.warn('[MAIL MOCK] SMTP credentials are missing; signed contract email was not sent.');
    return { mock: true };
  }
  return transporter.sendMail({
    from: '"' + String(fromName || 'Stock').replace(/["\r\n]/g, '') + '" <' + process.env.EMAIL_USER + '>',
    replyTo: companyEmail || process.env.EMAIL_USER,
    to: clientEmail,
    subject: 'Votre contrat signé — ' + String(fromName || 'Votre entreprise').slice(0, 120),
    html: htmlBody,
    attachments: pdfBuffer ? [{
      filename: 'Contrat_' + String(refId || contractId.substring(0, 8)).replace(/[^a-zA-Z0-9_-]/g, '') + '.pdf',
      content: pdfBuffer,
      contentType: 'application/pdf'
    }] : []
  });
};

module.exports = { sendContractEmail, sendSignedContractEmail };
