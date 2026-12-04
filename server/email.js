/**
 * Email invitation helper for Logos y Trama.
 * Generates structured invitation emails, mailto links, and share URLs.
 * If SMTP environment variables are configured in production, this module
 * can be extended with an SMTP transport while working out-of-the-box locally.
 */

export function buildInvitationEmail({
  recipientEmail,
  inviterName,
  inviterEmail,
  documentId,
  documentTitle,
  role,
  message,
  originUrl,
}) {
  const roleLabel = role === 'editor' ? 'Editor/a (puede escribir y colaborar)' : 'Lector/a (puede leer y dejar notas)';
  const baseUrl = originUrl || 'http://localhost:3000';
  const shareUrl = `${baseUrl}/?doc=${encodeURIComponent(documentId)}&email=${encodeURIComponent(recipientEmail)}`;

  const subject = `${inviterName} te invitó a colaborar en «${documentTitle}» — Logos y Trama`;

  const bodyLines = [
    `Hola,`,
    ``,
    `${inviterName} (${inviterEmail}) te ha invitado a participar en el texto «${documentTitle}» en Logos y Trama.`,
    `Rol asignado: ${roleLabel}.`,
    message ? `\nNota personal:\n«${message}»` : '',
    ``,
    `Para entrar y editar directamente con tu correo (${recipientEmail}), abre este enlace:`,
    shareUrl,
    ``,
    `— Logos y Trama · Escribir tu visión`,
  ].filter((line) => line !== null);

  const textBody = bodyLines.join('\n');
  const mailtoUrl = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(textBody)}`;

  return {
    to: recipientEmail,
    from: inviterEmail,
    subject,
    textBody,
    shareUrl,
    mailtoUrl,
    deliveryMode: process.env.SMTP_HOST ? 'smtp' : 'in_app_and_mailto',
    sentAt: new Date().toISOString(),
  };
}
