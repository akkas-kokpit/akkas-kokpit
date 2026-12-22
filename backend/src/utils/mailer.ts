import nodemailer, { type Transporter } from "nodemailer";

/**
 * E-posta gönderimi. .env'de SMTP_HOST yoksa e-posta gönderilmez,
 * uygulama normal çalışmaya devam eder (yalnızca uygulama içi bildirim).
 *
 * .env örneği (Office 365):
 *   SMTP_HOST=smtp.office365.com
 *   SMTP_PORT=587
 *   SMTP_USER=bildirim@sirket.com.tr
 *   SMTP_PASS=********
 *   SMTP_FROM="Akkaş Kokpit <bildirim@sirket.com.tr>"
 *   APP_PUBLIC_URL=https://kokpit.sirket.com.tr
 *
 * Aç / kapat:
 *   MAIL_ENABLED=false   → hiçbir e-posta gitmez (ne gideceği yalnızca kayda düşer)
 *   MAIL_TEST_TO=adres   → e-postalar yalnızca bu adrese gider (test modu)
 *   İkisi de yoksa bütün e-postalar normal gider.
 */
let transporter: Transporter | null | undefined;

function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;

  const host = process.env.SMTP_HOST;
  if (!host) {
    console.info("[mail] SMTP_HOST tanımlı değil; e-posta bildirimleri kapalı.");
    transporter = null;
    return null;
  }

  const port = Number(process.env.SMTP_PORT ?? 587);
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" }
      : undefined,
  });
  return transporter;
}

/** Uygulamanın tarayıcıdaki adresi (e-postadaki bağlantılar için) */
export function appUrl(path: string): string {
  const base = (
    process.env.APP_PUBLIC_URL ??
    process.env.CORS_ORIGIN ??
    "http://localhost:3000"
  ).replace(/\/$/, "");
  return `${base}${path}`;
}

/** sent: gitti · off: gönderim kapalı ya da SMTP yok · failed: hata / alıcı yok */
export type MailResult = "sent" | "off" | "failed";

/** E-posta gönderir; hata olursa yalnızca kaydeder, işlemi durdurmaz. */
export async function sendMail(message: {
  to: string[];
  /** Bilgi (CC): alıcılar bu adresleri görür */
  cc?: string[];
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
}): Promise<MailResult> {
  const realTo = [...new Set(message.to.filter(Boolean))];
  if (realTo.length === 0) return "failed";
  const realCc = [...new Set((message.cc ?? []).filter(Boolean))].filter((email) => !realTo.includes(email));
  // Kayıtlarda ve test şeridinde görünen alıcı yazısı
  const recipients = realTo.join(", ") + (realCc.length > 0 ? ` (bilgi: ${realCc.join(", ")})` : "");

  // KAPALI: .env'de MAIL_ENABLED=false ise hiçbir e-posta gitmez; ne gideceği kayda düşer.
  if (process.env.MAIL_ENABLED?.trim().toLowerCase() === "false") {
    console.info(
      `[mail] Gönderim kapalı (MAIL_ENABLED=false); gitmedi → ${recipients} | ${message.subject}`,
    );
    return "off";
  }

  const mailer = getTransporter();
  if (!mailer) return "off";

  // TEST MODU: .env'de MAIL_TEST_TO varsa bütün e-postalar yalnızca o adrese gider;
  // asıl alıcılar konu satırında ve e-postanın üstünde yazar. Canlıda bu satır olmamalı.
  const testTo = process.env.MAIL_TEST_TO?.trim();
  const to = testTo ? [testTo] : realTo;
  // Test modunda bilgi alıcılarına da gitmez
  const cc = testTo ? [] : realCc;
  const subject = testTo
    ? `[TEST · asıl alıcı: ${recipients}] ${message.subject}`
    : message.subject;
  const html = testTo
    ? message.html.replace(
        /<body([^>]*)>/,
        `<body$1><div style="background:#fef3c7;color:#92400e;font-family:Segoe UI,Arial,sans-serif;font-size:13px;padding:10px 16px;text-align:center;border-bottom:1px solid #f59e0b"><b>TEST MODU</b> · Bu e-posta normalde şu kişilere gidecekti: ${recipients}</div>`,
      )
    : message.html;

  try {
    const info = await mailer.sendMail({
      from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
      to,
      cc,
      subject,
      html,
      text: testTo
        ? `TEST MODU - asıl alıcılar: ${recipients}\n\n${message.text}`
        : message.text,
      attachments: message.attachments,
    });
    const rejected = (info.rejected ?? []).map(String);
    console.info(
      `[mail] Gönderildi → ${testTo ? `${testTo} (TEST; asıl alıcı: ${recipients})` : recipients} | ${message.subject}` +
        (rejected.length > 0 ? ` | KABUL EDİLMEYEN: ${rejected.join(", ")}` : ""),
    );
    return "sent";
  } catch (error) {
    console.error("[mail] E-posta gönderilemedi:", error);
    return "failed";
  }
}
