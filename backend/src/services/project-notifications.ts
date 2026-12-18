import type { TaskPriority, TaskStatus } from "../generated/prisma/client.js";
import type {
  ProjectRepository,
  TaskNotificationRow,
} from "../repositories/project.repository.js";
import { fromDateOnly } from "../utils/istanbul-date.js";
import { appUrl, sendMail } from "../utils/mailer.js";

type Person = { firstName: string; lastName: string };
type Recipient = { id: number; email: string; isActive: boolean };

type Tone = "amber" | "sky" | "green" | "red" | "gray" | "violet";

const TONES: Record<Tone, { bg: string; fg: string; border: string }> = {
  amber: { bg: "#fef3c7", fg: "#92400e", border: "#f59e0b" },
  sky: { bg: "#e0f2fe", fg: "#075985", border: "#0ea5e9" },
  green: { bg: "#dcfce7", fg: "#166534", border: "#22c55e" },
  red: { bg: "#fee2e2", fg: "#991b1b", border: "#ef4444" },
  gray: { bg: "#f1f5f9", fg: "#475569", border: "#94a3b8" },
  violet: { bg: "#ede9fe", fg: "#5b21b6", border: "#8b5cf6" },
};

const STATUS_INFO: Record<TaskStatus, { label: string; tone: Tone }> = {
  TODO: { label: "Yapılacak", tone: "gray" },
  IN_PROGRESS: { label: "Devam ediyor", tone: "amber" },
  IN_REVIEW: { label: "İncelemede", tone: "violet" },
  DONE: { label: "Tamamlandı", tone: "green" },
  CANCELLED: { label: "İptal", tone: "gray" },
};

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  LOW: "Düşük",
  NORMAL: "Normal",
  HIGH: "Yüksek",
  URGENT: "Acil",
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

/** "2026-12-15" → "15 Aralık 2026" */
function formatDay(value: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function shorten(text: string, max = 600): string {
  const clean = text.trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

type MailOptions = {
  subject: string;
  badge: string;
  tone: Tone;
  title: string;
  message: string;
  button: string;
};

/**
 * Proje yönetimi e-posta bildirimleri. Hepsi arka planda gönderilir; hata
 * işlemi durdurmaz. İşlemi yapan kişiye e-posta gitmez. Tasarım, Talepler
 * bildirimleriyle aynıdır (Outlook uyumlu).
 *
 * - Projeye eklenme → eklenen kişi
 * - Görev atama → atanan kişi
 * - Durum değişikliği → görevi açan ve atanan kişi
 * - Yorum → görevi açan, atanan ve daha önce yorum yazanlar
 * - Son tarih bugün / geçti → atanan kişi (yoksa açan kişi); geçtiyse proje yöneticileri de
 */
export class ProjectNotifier {
  constructor(private readonly repository: ProjectRepository) {}

  private run(task: () => Promise<void>): void {
    void task().catch((error) => {
      console.error("[mail] Proje bildirimi hazırlanamadı:", error);
    });
  }

  memberAdded(projectId: number, userId: number, actorId: number): void {
    this.run(async () => {
      const [project, user, actor] = await this.repository.findMemberNotification(
        projectId,
        userId,
        actorId,
      );
      if (!project || !user) return;

      const link = appUrl(`/projeler/${project.id}`);
      const title = actor
        ? `${fullName(actor)} sizi “${project.name}” projesine ekledi`
        : `“${project.name}” projesine eklendiniz`;
      const message = project.description
        ? shorten(project.description)
        : "Projenin iş paketlerini ve panosunu Akkaş Kokpit'te görebilirsiniz.";

      await sendMail({
        to: [user.email],
        subject: `[${project.key}] Projeye eklendiniz: ${project.name}`,
        text: `${title}\n\n${message}\n\n${link}`,
        html: this.layout({
          preheader: title,
          badge: "YENİ PROJE",
          tone: "sky",
          title,
          message,
          rows: [
            ["Proje", `${project.key} · ${project.name}`],
            ["Ekleyen", actor ? fullName(actor) : "—"],
          ],
          button: "Projeyi aç",
          link,
        }),
      });
    });
  }

  assigned(taskId: number, actorId: number): void {
    this.run(async () => {
      const task = await this.repository.findTaskForNotification(taskId);
      if (!task?.assignee) return;

      await this.send(task, this.recipients(actorId, [task.assignee]), {
        subject: `Size atandı: ${task.title}`,
        badge: "SİZE ATANDI",
        tone: "violet",
        title: "Bir iş paketi size atandı",
        message: task.description ? shorten(task.description) : task.title,
        button: "İş paketini aç",
      });
    });
  }

  statusChanged(taskId: number, actorId: number, status: TaskStatus): void {
    this.run(async () => {
      const task = await this.repository.findTaskForNotification(taskId);
      if (!task) return;

      const info = STATUS_INFO[status];
      const to = this.recipients(actorId, [
        task.reporter,
        ...(task.assignee ? [task.assignee] : []),
      ]);

      await this.send(task, to, {
        subject: `${info.label}: ${task.title}`,
        badge: info.label.toLocaleUpperCase("tr-TR"),
        tone: info.tone,
        title: `İş paketinin durumu: ${info.label}`,
        message: `“${task.title}” iş paketinin durumu “${info.label}” olarak güncellendi.`,
        button: "İş paketini aç",
      });
    });
  }

  commented(taskId: number, actorId: number, body: string): void {
    this.run(async () => {
      const task = await this.repository.findTaskForNotification(taskId);
      if (!task) return;

      const author = task.comments.find((item) => item.author.id === actorId)?.author;
      const to = this.recipients(actorId, [
        task.reporter,
        ...(task.assignee ? [task.assignee] : []),
        ...task.comments.map((item) => item.author),
      ]);

      await this.send(task, to, {
        subject: `Yeni yorum: ${task.title}`,
        badge: "YENİ YORUM",
        tone: "sky",
        title: author ? `${fullName(author)} yorum yazdı` : "İş paketine yorum yazıldı",
        message: shorten(body),
        button: "Yorumu oku",
      });
    });
  }

  /** Son tarih bugün ya da geçti (hatırlatma görevinden çağrılır) */
  async deadline(taskId: number, kind: "today" | "overdue"): Promise<void> {
    const task = await this.repository.findTaskForNotification(taskId);
    if (!task?.dueDate) return;

    const owner = task.assignee ?? task.reporter;
    const managers = kind === "overdue" ? task.project.members.map((item) => item.user) : [];
    const due = formatDay(fromDateOnly(task.dueDate));

    await this.send(task, this.recipients(null, [owner, ...managers]), {
      subject:
        kind === "today" ? `Son tarih bugün: ${task.title}` : `Son tarih geçti: ${task.title}`,
      badge: kind === "today" ? "SON TARİH BUGÜN" : "SON TARİH GEÇTİ",
      tone: kind === "today" ? "amber" : "red",
      title: kind === "today" ? "İş paketinin son tarihi bugün" : "İş paketinin son tarihi geçti",
      message:
        kind === "today"
          ? `Bu iş paketinin bugün (${due}) tamamlanması gerekiyor.`
          : `Bu iş paketinin ${due} olan son tarihi geçti. Lütfen öncelikli ele alın ya da son tarihi güncelleyin.`,
      button: "İş paketini aç",
    });
  }

  /* ---------------- Yardımcılar ---------------- */

  /** Tekrarsız e-posta listesi; işlemi yapan kişi ve pasif kişiler çıkarılır */
  private recipients(actorId: number | null, people: Recipient[]): string[] {
    const seen = new Set<number>();
    const emails: string[] = [];

    for (const person of people) {
      if (person.id === actorId || !person.isActive || seen.has(person.id)) continue;
      seen.add(person.id);
      emails.push(person.email);
    }

    return emails;
  }

  private async send(task: TaskNotificationRow, to: string[], options: MailOptions): Promise<void> {
    if (to.length === 0) return;

    const code = `${task.project.key}-${task.number}`;
    const link = appUrl(`/projeler/${task.project.id}/gorevler/${task.id}`);
    const rows: [string, string][] = [
      ["İş paketi", `${code} · ${task.title}`],
      ["Proje", task.project.name],
      ["Atanan", task.assignee ? fullName(task.assignee) : "Atanmadı"],
      ["Öncelik", PRIORITY_LABELS[task.priority]],
      ["Durum", STATUS_INFO[task.status].label],
      ["Son tarih", task.dueDate ? formatDay(fromDateOnly(task.dueDate)) : "—"],
    ];

    await sendMail({
      to,
      subject: `[${code}] ${options.subject}`,
      text: `${options.title}\n\n${options.message}\n\n${rows
        .map(([label, value]) => `${label}: ${value}`)
        .join("\n")}\n\n${link}`,
      html: this.layout({ ...options, rows, link, preheader: `${code} · ${options.title}` }),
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
        <td align="right" style="${font};font-size:12px;color:#99f6e4">Proje bildirimi</td>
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
      Bu e-posta Akkaş Kokpit tarafından otomatik gönderildi, lütfen yanıtlamayın. Yorumunuzu iş paketi sayfasından yazabilirsiniz.
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
  }
}
