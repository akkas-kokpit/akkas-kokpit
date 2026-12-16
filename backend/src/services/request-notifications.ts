import type { RequestStatus } from "../generated/prisma/client.js";
import type {
  RequestNotificationRow,
  RequestRepository,
} from "../repositories/request.repository.js";
import { prisma } from "../config/env.js";
import { collectPermissions, PERMISSION_SOURCES } from "../utils/effective-permissions.js";
import { appUrl, sendMail } from "../utils/mailer.js";
import { requestNumber } from "../utils/request-sla.js";
import { pushConfigured, sendPushToUser } from "./push.service.js";

/**
 * Yeni talep açılınca telefonuna "Yeni talep geldi" bildirimi gidecek kişiler
 * (e-posta adresi). Talep kime atanırsa atansın gider. .env'de
 * REQUEST_PUSH_EMAILS ile değiştirilebilir (virgülle birden fazla).
 */
const DEFAULT_REQUEST_PUSH_EMAILS = "ilhansemerci@akkasgroup.com";

type PushText = { title: string; body: string };

/** Bir hareketin telefon bildirimleri: kime hangi metin */
type PushPlan = {
  /** REQUEST_PUSH_EMAILS'teki kişiler (ör. İlhan Bey); yalnız yeni talepte */
  watchers?: PushText;
  /** Talebin atandığı kişi */
  assignee?: PushText;
  /** Talebi açan kişi */
  requester?: PushText;
};

function requestPushEmails(): string[] {
  return (process.env.REQUEST_PUSH_EMAILS ?? DEFAULT_REQUEST_PUSH_EMAILS)
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

type Person = { firstName: string; lastName: string };

type Tone = "amber" | "sky" | "green" | "red" | "gray" | "violet";

const TONES: Record<Tone, { bg: string; fg: string; border: string }> = {
  amber: { bg: "#fef3c7", fg: "#92400e", border: "#f59e0b" },
  sky: { bg: "#e0f2fe", fg: "#075985", border: "#0ea5e9" },
  green: { bg: "#dcfce7", fg: "#166534", border: "#22c55e" },
  red: { bg: "#fee2e2", fg: "#991b1b", border: "#ef4444" },
  gray: { bg: "#f1f5f9", fg: "#475569", border: "#94a3b8" },
  violet: { bg: "#ede9fe", fg: "#5b21b6", border: "#8b5cf6" },
};

const STATUS_INFO: Record<RequestStatus, { label: string; tone: Tone }> = {
  NEW: { label: "Yeni", tone: "sky" },
  IN_PROGRESS: { label: "İşlemde", tone: "amber" },
  DONE: { label: "Çözüldü", tone: "green" },
  REJECTED: { label: "Reddedildi", tone: "red" },
  CANCELLED: { label: "Geri çekildi", tone: "gray" },
};

const PRIORITY_LABELS: Record<string, string> = {
  HIGH: "Yüksek",
  NORMAL: "Normal",
  LOW: "Düşük",
};

function fullName(person: Person): string {
  return `${person.firstName} ${person.lastName}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function shorten(text: string, max = 600): string {
  const clean = text.trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Talep e-posta bildirimleri. Hepsi arka planda gönderilir; hata işlemi
 * durdurmaz. İşlemi yapan kişiye e-posta gitmez. Tasarım Outlook uyumludur.
 *
 * - Yeni talep → seçilen kişi; kişi seçilmediyse "Talepleri yönet" yetkisi olanlar
 * - Atama / devir → yeni atanan kişi
 * - Durum değişikliği ve yanıt → talep eden, takipçiler, atanan kişi
 * - Talep edenin yanıtı → atanan kişi (yoksa yöneticiler) ve takipçiler
 * - Hedef süre yaklaştı / aşıldı → atanan kişi (yoksa yöneticiler)
 *
 * Telefon bildirimleri (hareketi kişinin kendisi yaptıysa gitmez; aynı kişiye
 * bir hareket için tek bildirim):
 * - REQUEST_PUSH_EMAILS'teki kişiler → yalnız yeni talep ("Yeni talep geldi")
 * - Atanan kişi → talep kendisine gelince ("Yeni talebiniz geldi"), yanıtlar
 * - Talep eden → yalnız talebi çözülünce
 */
export class RequestNotifier {
  constructor(private readonly repository: RequestRepository) {}

  private run(task: () => Promise<void>): void {
    void task().catch((error) => {
      console.error("[mail] Talep bildirimi hazırlanamadı:", error);
    });
  }

  created(requestId: number, actorId: number): void {
    this.run(async () => {
      const request = await this.repository.findForNotification(requestId);
      if (!request) return;

      const to = this.recipients(
        actorId,
        request.assignee ? [request.assignee] : await this.repository.findManagers(),
      );

      const name = fullName(request.requester);
      await this.send(request, to, {
        subject: `Yeni talep: ${request.title}`,
        badge: request.assignee ? "SİZE YENİ TALEP" : "YENİ TALEP · ATANMADI",
        tone: "sky",
        title: request.assignee
          ? `${name} size bir talep gönderdi`
          : `${name} yeni bir talep açtı; kimin karşılayacağını seçmedi`,
        message: shorten(request.description),
        button: "Talebi incele",
      });
    });

    this.push(requestId, actorId, "yeni", (request) => ({
      watchers: {
        title: `Yeni talep geldi · ${fullName(request.requester)}`,
        body: request.title,
      },
      assignee: {
        title: `Yeni talebiniz geldi · ${fullName(request.requester)}`,
        body: request.title,
      },
    }));
  }

  assigned(requestId: number, actorId: number): void {
    this.run(async () => {
      const request = await this.repository.findForNotification(requestId);
      if (!request?.assignee) return;

      const to = this.recipients(actorId, [request.assignee]);
      await this.send(request, to, {
        subject: `Size atandı: ${request.title}`,
        badge: "SİZE ATANDI",
        tone: "violet",
        title: "Bir talep size atandı",
        message: shorten(request.description),
        button: "Talebi aç",
      });
    });

    this.push(requestId, actorId, "atama", (request) => ({
      assignee: {
        title: `Yeni talebiniz geldi · ${fullName(request.requester)}`,
        body: request.title,
      },
    }));
  }

  statusChanged(
    requestId: number,
    actorId: number,
    status: RequestStatus,
    note: string | null,
  ): void {
    this.run(async () => {
      const request = await this.repository.findForNotification(requestId);
      if (!request) return;

      const info = STATUS_INFO[status];
      const to = this.recipients(actorId, [
        request.requester,
        ...this.followers(request),
        ...(request.assignee ? [request.assignee] : []),
      ]);

      const message =
        status === "REJECTED"
          ? `Red gerekçesi: ${note ?? ""}`
          : note
            ? note
            : `Talebin durumu “${info.label}” olarak güncellendi.`;

      await this.send(request, to, {
        subject: `${info.label}: ${request.title}`,
        badge: info.label.toLocaleUpperCase("tr-TR"),
        tone: info.tone,
        title: `Talep durumu: ${info.label}`,
        message: shorten(message),
        button: "Talebi aç",
      });
    });

    this.push(requestId, actorId, `durum-${status}`, (request) => ({
      // Talep edene yalnız "Çözüldü" bildirilir
      requester:
        status === "DONE"
          ? { title: "Talebiniz çözüldü", body: note ? `${request.title} — ${note}` : request.title }
          : undefined,
    }));
  }

  commented(requestId: number, actorId: number, body: string): void {
    this.run(async () => {
      const request = await this.repository.findForNotification(requestId);
      if (!request) return;

      const fromRequester = actorId === request.requesterId;
      const staff = request.assignee
        ? [request.assignee]
        : fromRequester
          ? await this.repository.findManagers()
          : [];

      const to = this.recipients(actorId, [
        ...(fromRequester ? [] : [request.requester]),
        ...staff,
        ...this.followers(request),
      ]);

      await this.send(request, to, {
        subject: `Yeni yanıt: ${request.title}`,
        badge: "YENİ YANIT",
        tone: "sky",
        title: fromRequester ? `${fullName(request.requester)} yanıt yazdı` : "Talebinize yanıt geldi",
        message: shorten(body),
        button: "Yanıtı oku",
      });
    });

    this.push(requestId, actorId, `yanit-${Date.now()}`, (request) => ({
      assignee: { title: `Talebe yanıt yazıldı · ${request.title}`, body },
    }));
  }

  /** Hedef süre yaklaştı (ya da aşıldı). Dönüş: e-posta gönderilecek biri var mıydı */
  async deadline(requestId: number, kind: "soon" | "overdue"): Promise<void> {
    const request = await this.repository.findForNotification(requestId);
    if (!request) return;

    const managers =
      kind === "overdue" || !request.assignee ? await this.repository.findManagers() : [];
    const to = this.recipients(null, [
      ...(request.assignee ? [request.assignee] : []),
      ...managers,
    ]);

    const due = dateTimeFormatter.format(request.dueAt);
    await this.send(request, to, {
      subject:
        kind === "soon"
          ? `Hedef süre yaklaşıyor: ${request.title}`
          : `Hedef süre aşıldı: ${request.title}`,
      badge: kind === "soon" ? "HEDEF SÜRE YAKLAŞIYOR" : "HEDEF SÜRE AŞILDI",
      tone: kind === "soon" ? "amber" : "red",
      title: kind === "soon" ? "Talebin hedef süresi yaklaşıyor" : "Talebin hedef süresi aşıldı",
      message:
        kind === "soon"
          ? `Bu talep ${due} tarihine kadar sonuçlanmalı.`
          : `Bu talebin ${due} olan hedef süresi geçti. Lütfen öncelikli ele alın.`,
      button: "Talebi aç",
    });

  }

  /* ---------------- Yardımcılar ---------------- */

  /**
   * Telefon bildirimi: plandaki her gruba kendi metni gider. Hareketi yapan
   * kişiye gitmez; bir kişi birden fazla gruptaysa tek bildirim alır
   * (öncelik: atanan, talep eden, izleyen).
   */
  private push(
    requestId: number,
    actorId: number | null,
    event: string,
    make: (request: RequestNotificationRow) => PushPlan,
  ): void {
    if (!pushConfigured()) return;

    this.run(async () => {
      const request = await this.repository.findForNotification(requestId);
      if (!request) return;

      const plan = make(request);
      const targets = new Map<number, PushText>();
      const add = (person: { id: number } | null, text?: PushText) => {
        if (!person || !text) return;
        if (person.id === actorId || targets.has(person.id)) return;
        targets.set(person.id, text);
      };

      add(request.assignee, plan.assignee);
      add(request.requester, plan.requester);

      const emails = requestPushEmails();
      if (plan.watchers && emails.length > 0) {
        const watchers = await prisma.user.findMany({
          where: {
            isActive: true,
            OR: emails.map((email) => ({ email: { equals: email, mode: "insensitive" as const } })),
          },
          select: { id: true },
        });
        for (const watcher of watchers) add(watcher, plan.watchers);
      }
      if (targets.size === 0) return;

      // Pasif kişilere ve Yazılım Talepleri sayfasını görme yetkisi
      // (requests:view) olmayanlara gitmez
      const active = await prisma.user.findMany({
        where: { id: { in: [...targets.keys()] }, isActive: true },
        select: { id: true, ...PERMISSION_SOURCES },
      });
      const activeIds = new Set(
        active
          .filter((user) => (collectPermissions(user) as string[]).includes("requests:view"))
          .map((user) => user.id),
      );

      for (const [userId, text] of targets) {
        if (!activeIds.has(userId)) continue;
        const result = await sendPushToUser(userId, {
          title: shorten(text.title, 120),
          body: shorten(text.body, 160),
          url: `/talepler/${request.id}`,
          tag: `request-${request.id}-${event}`,
        });
        if (result.failed > 0 && result.delivered === 0) {
          console.warn(`[talep bildirimi] Telefona ulaşmadı (kullanıcı ${userId}): ${result.error ?? ""}`);
        }
      }
    });
  }

  private followers(request: RequestNotificationRow) {
    return request.followers.map((item) => item.user).filter((user) => user.isActive);
  }

  /** Tekrarsız e-posta listesi; işlemi yapan kişi çıkarılır */
  private recipients(
    actorId: number | null,
    people: { id: number; email: string }[],
  ): string[] {
    const seen = new Set<number>();
    const emails: string[] = [];

    for (const person of people) {
      if (person.id === actorId || seen.has(person.id)) continue;
      seen.add(person.id);
      emails.push(person.email);
    }

    return emails;
  }

  private async send(
    request: RequestNotificationRow,
    to: string[],
    options: {
      subject: string;
      badge: string;
      tone: Tone;
      title: string;
      message: string;
      button: string;
    },
  ): Promise<void> {
    if (to.length === 0) return;

    const number = requestNumber(request.id, request.createdAt);
    const link = appUrl(`/talepler/${request.id}`);
    const rows: [string, string][] = [
      ["Talep", `${number} · ${request.title}`],
      ["Talep eden", fullName(request.requester)],
      ["Atanan", request.assignee ? fullName(request.assignee) : "Henüz atanmadı"],
      ["Aciliyet", PRIORITY_LABELS[request.priority] ?? request.priority],
      ["Durum", STATUS_INFO[request.status].label],
      ["Hedef tarih", dateTimeFormatter.format(request.dueAt)],
    ];

    await sendMail({
      to,
      subject: `[${number}] ${options.subject}`,
      text: `${options.title}\n\n${options.message}\n\n${rows
        .map(([label, value]) => `${label}: ${value}`)
        .join("\n")}\n\n${link}`,
      html: this.layout({ ...options, rows, link, preheader: `${number} · ${options.title}` }),
    });
  }

  private layout(options: {
    preheader: string;
    badge: string;
    tone: Tone;
    title: string;
    message: string;
    rows: [string, string][];
    button: string;
    link: string;
  }): string {
    const tone = TONES[options.tone];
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
        <td align="right" style="${font};font-size:12px;color:#99f6e4">Talep bildirimi</td>
      </tr></table>
    </td></tr>
    <tr><td height="4" bgcolor="${tone.border}" style="height:4px;line-height:4px;font-size:0;background:${tone.border}">&nbsp;</td></tr>
    <tr><td style="padding:26px 28px 8px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td bgcolor="${tone.bg}" style="background:${tone.bg};border-radius:999px;padding:4px 12px;${font};font-size:11px;font-weight:700;letter-spacing:1px;color:${tone.fg}">${escapeHtml(options.badge)}</td>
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
          <a href="${options.link}" target="_blank" style="display:inline-block;padding:12px 22px;${font};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px"><span style="color:#ffffff">${escapeHtml(options.button)} &#8594;</span></a>
        </td>
      </tr></table>
    </td></tr>
  </table>
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:100%">
    <tr><td align="center" style="padding:14px 12px;${font};font-size:11px;line-height:16px;color:#94a3b8">
      Bu e-posta Akkaş Kokpit tarafından otomatik gönderildi, lütfen yanıtlamayın. Yanıtınızı talep sayfasından yazabilirsiniz.
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
  }
}
