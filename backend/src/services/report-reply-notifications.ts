import { prisma } from "../config/env.js";
import { fromDateOnly } from "../utils/istanbul-date.js";
import { appUrl, sendMail } from "../utils/mailer.js";
import { pushConfigured, sendPushToUser } from "./push.service.js";

/**
 * Günlük rapora cevap yazılınca raporu yazan kişiye e-posta ve telefon /
 * bilgisayar bildirimi gider. Zildeki "raporuna yeni cevap" bundan bağımsızdır.
 *
 * - Kişinin kendi yazdığı mesaj için gitmez.
 * - Yazan "Kime" satırından raporun sahibini çıkardıysa gitmez.
 * - Pasif kişiye gitmez.
 *
 * Arka planda çalışır; hata cevabın kaydedilmesini etkilemez.
 */
export function notifyReportReply(commentId: number): void {
    void send(commentId).catch((error) => {
        console.error("[rapor cevabı] Bildirim hazırlanamadı:", error);
    });
}

async function send(commentId: number): Promise<void> {
    const comment = await prisma.reportComment.findUnique({
        where: { id: commentId },
        select: {
            body: true,
            authorId: true,
            hiddenFromIds: true,
            author: { select: { firstName: true, lastName: true } },
            report: {
                select: {
                    id: true,
                    title: true,
                    reportDate: true,
                    user: { select: { id: true, email: true, isActive: true } },
                },
            },
        },
    });
    if (!comment) return;

    const { report } = comment;
    const owner = report.user;
    if (
        !owner.isActive ||
        owner.id === comment.authorId ||
        comment.hiddenFromIds.includes(owner.id)
    ) {
        return;
    }

    const author = `${comment.author.firstName} ${comment.author.lastName}`;
    const date = fromDateOnly(report.reportDate);
    const reportTitle = report.title.trim() || "Başlıksız";
    // Bağlantı doğrudan o raporu ve yazışmasını açar
    const path = `/my-report?tarih=${date}&rapor=${report.id}`;

    await Promise.all([
        sendReplyMail(owner.email, { author, reportTitle, date, path, body: comment.body }),
        sendReplyPush(owner.id, {
            title: `${author} raporunuza cevap yazdı`,
            body: shorten(comment.body.replace(/\s+/g, " "), 160),
            url: path,
            tag: `rapor-cevap-${report.id}`,
        }),
    ]);
}

async function sendReplyPush(
    userId: number,
    payload: { title: string; body: string; url: string; tag: string },
): Promise<void> {
    if (!pushConfigured()) return;
    const result = await sendPushToUser(userId, payload);
    if (result.failed > 0 && result.delivered === 0) {
        console.warn(
            `[rapor cevabı] Telefona ulaşmadı (kullanıcı ${userId}): ${result.error ?? ""}`,
        );
    }
}

async function sendReplyMail(
    email: string,
    reply: { author: string; reportTitle: string; date: string; path: string; body: string },
): Promise<void> {
    const title = `${reply.author} raporunuza cevap yazdı`;
    const link = appUrl(reply.path);
    // Başlıkta tarih zaten varsa ("28/12/2026 Rapor") ayrıca yazılmaz
    const [year, month, day] = reply.date.split("-");
    const titleHasDate = reply.reportTitle.includes(`${day}/${month}/${year}`);
    const rows: [string, string][] = [["Rapor", reply.reportTitle]];
    if (!titleHasDate) rows.push(["Rapor tarihi", formatDay(reply.date)]);
    rows.push(["Cevaplayan", reply.author]);

    await sendMail({
        to: [email],
        subject: `Raporunuza cevap geldi: ${reply.reportTitle}`,
        text: `${title}\n\n${reply.body}\n\n${rows
            .map(([label, value]) => `${label}: ${value}`)
            .join("\n")}\n\n${link}`,
        html: layout({ title, message: reply.body, rows, link, preheader: shorten(reply.body, 120) }),
    });
}

function shorten(text: string, max: number): string {
    const clean = text.trim();
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/** "2026-12-15" → "15 Aralık 2026" */
function formatDay(value: string): string {
    return new Intl.DateTimeFormat("tr-TR", {
        timeZone: "UTC",
        day: "numeric",
        month: "long",
        year: "numeric",
    }).format(new Date(`${value}T00:00:00.000Z`));
}

/** Görev ve talep e-postalarıyla aynı tasarım (Outlook uyumlu) */
function layout(options: {
    preheader: string;
    title: string;
    message: string;
    rows: [string, string][];
    link: string;
}): string {
    const font = "font-family:Segoe UI,Arial,Helvetica,sans-serif";
    const rows = options.rows
        .map(
            ([label, value]) => `
        <tr>
          <td width="110" valign="top" style="${font};font-size:13px;color:#64748b;padding:6px 0">${escapeHtml(label)}</td>
          <td valign="top" style="${font};font-size:14px;color:#0f172a;font-weight:600;padding:6px 0">${escapeHtml(value)}</td>
        </tr>`,
        )
        .join("");
    const message = escapeHtml(options.message).replace(/\n/g, "<br>");

    return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${escapeHtml(options.title)}</title></head>
<body style="margin:0;padding:0;background:#eef2f6">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(options.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f6" style="background:#eef2f6">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
    <tr><td bgcolor="#0b3b47" style="background:#0b3b47;padding:18px 28px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="${font};font-size:15px;font-weight:800;letter-spacing:3px;color:#ffffff">AKKAŞ <span style="color:#5eead4">KOKPİT</span></td>
        <td align="right" style="${font};font-size:12px;color:#99f6e4">Rapor bildirimi</td>
      </tr></table>
    </td></tr>
    <tr><td height="4" bgcolor="#0ea5e9" style="height:4px;line-height:4px;font-size:0;background:#0ea5e9">&nbsp;</td></tr>
    <tr><td style="padding:26px 28px 8px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td bgcolor="#e0f2fe" style="background:#e0f2fe;border-radius:999px;padding:4px 12px;${font};font-size:11px;font-weight:700;letter-spacing:1px;color:#075985">RAPORUNUZA CEVAP</td>
      </tr></table>
      <h1 style="margin:14px 0 6px;${font};font-size:22px;line-height:28px;color:#0f172a">${escapeHtml(options.title)}</h1>
      <p style="margin:0;${font};font-size:14px;line-height:21px;color:#334155">${message}</p>
    </td></tr>
    <tr><td style="padding:18px 28px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px">
        <tr><td style="padding:10px 18px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
        </td></tr>
      </table>
    </td></tr>
    <tr><td style="padding:24px 28px 28px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td bgcolor="#0f766e" style="background:#0f766e;border-radius:8px">
          <a href="${escapeHtml(options.link)}" target="_blank" style="display:inline-block;padding:12px 22px;${font};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px"><span style="color:#ffffff">Cevabı oku &#8594;</span></a>
        </td>
      </tr></table>
    </td></tr>
  </table>
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:100%">
    <tr><td align="center" style="padding:14px 12px;${font};font-size:11px;line-height:16px;color:#94a3b8">
      Bu e-posta Akkaş Kokpit tarafından otomatik gönderildi, lütfen yanıtlamayın. Cevabınızı raporun altındaki yazışmadan yazabilirsiniz.
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}