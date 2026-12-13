import nodemailer from "nodemailer";
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

export function emailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD && process.env.SMTP_FROM);
}
export async function sendVerificationEmail(user: { name: string; email: string; token: string }): Promise<void> {
  const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD || !SMTP_FROM) throw new Error("SMTP is not configured");
  const port = Number(process.env.SMTP_PORT || "587");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid SMTP port");
  const secure = process.env.SMTP_SECURE === undefined ? port === 465 : process.env.SMTP_SECURE === "true";
  if (process.env.SMTP_SECURE && !["true", "false"].includes(process.env.SMTP_SECURE))
    throw new Error("Invalid SMTP secure setting");
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure,
    requireTLS: !secure,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
  });
  const verificationUrl = `${new URL("/verify-email", process.env.APP_URL || "http://127.0.0.1:3001").href}#${user.token}`;
  const safeUrl = escapeHtml(verificationUrl);
  const safeName = escapeHtml(user.name);
  try {
    await transport.sendMail({
      from: SMTP_FROM,
      to: user.email,
      subject: "Verify your FiberBounty email",
      html: `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Verify your FiberBounty email</title></head>
<body style="margin:0;padding:0;background:#f3f5f4;color:#172232;font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;overflow:hidden;">Confirm your email to get started on FiberBounty.</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f5f4;"><tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;">
      <tr><td style="padding:0 4px 22px;font-size:22px;letter-spacing:-1px;font-weight:400;color:#172232;">fiber<span style="font-weight:700;">bounty</span><span style="color:#3158e8;">.</span></td></tr>
      <tr><td style="background:#ffffff;border:1px solid #e3e7e9;border-radius:12px;padding:36px 32px;">
        <p style="margin:0 0 18px;color:#3158e8;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">One last step</p>
        <h1 style="margin:0 0 20px;font-size:30px;line-height:1.15;letter-spacing:-1px;color:#172232;">Verify your email.</h1>
        <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hi ${safeName},</p>
        <p style="margin:0 0 26px;font-size:15px;line-height:1.6;color:#465464;">Welcome to FiberBounty. Confirm your email address to finish setting up your account. You’ll be asked to enter the password you chose when signing up.</p>
        <table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#3158e8" style="border-radius:7px;"><a href="${safeUrl}" style="display:inline-block;padding:14px 24px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">Verify email address &rarr;</a></td></tr></table>
        <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#687787;">This link expires in 24 hours. If the button doesn’t work, copy and paste this link into your browser:</p>
        <p style="margin:8px 0 0;font-size:12px;line-height:1.6;word-break:break-all;"><a href="${safeUrl}" style="color:#3158e8;">${safeUrl}</a></p>
      </td></tr>
      <tr><td style="padding:22px 4px;color:#74808d;font-size:12px;line-height:1.6;">If you didn’t create a FiberBounty account, you can safely ignore this email.</td></tr>
    </table>
  </td></tr></table>
</body></html>`,
      text: `Hi ${user.name},\n\nConfirm your email address by opening this link and entering the password you chose when signing up:\n\n${verificationUrl}\n\nThis link expires in 24 hours. If you did not create an account, ignore this message.`,
    });
  } finally {
    transport.close();
  }
}
