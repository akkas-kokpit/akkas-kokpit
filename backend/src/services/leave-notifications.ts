import type { DailyReportRepository } from "../repositories/daily-report.repository.js";
import { appUrl, sendMail } from "../utils/mailer.js";
import { EMPLOYEE_SEES_LEAVE_DAYS, leaveTypeLabel } from "../constants/leave-codes.js";

type Person = { firstName: string; lastName: string };

const PERIOD_LABELS: Record<string, string> = {
  FULL_DAY: "",
  MORNING: "öğleden önce",
  AFTERNOON: "öğleden sonra",
};

function fullName(person: Person): string {
  return `${person.firstName} ${person.lastName}`;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type Tone = "amber" | "sky" | "green" | "red" | "gray";

const TONES: Record<Tone, { bg: string; fg: string; border: string }> = {
  amber: { bg: "#fef3c7", fg: "#92400e", border: "#f59e0b" },
  sky: { bg: "#e0f2fe", fg: "#075985", border: "#0ea5e9" },
  green: { bg: "#dcfce7", fg: "#166534", border: "#22c55e" },
  red: { bg: "#fee2e2", fg: "#991b1b", border: "#ef4444" },
  gray: { bg: "#f1f5f9", fg: "#475569", border: "#94a3b8" },
};

type LeaveForMail = {
  type: string | null;
  period: string;
  startDate: Date;
  endDate: Date;
  startTime: string | null;
  endTime: string | null;
  workDays: number;
  note: string | null;
  deductAnnual: boolean;
  status: string;
  user: Person;
  managerApprovedBy: Person | null;
  decidedBy: Person | null;
};

/**
 * İzin e-posta bildirimleri:
 * - talep gelince → kişinin yöneticilerine (yöneticisi yoksa Admin'lere)
 * - onaylanınca → çalışana; ayrıca Erkan Bey ve bilgilendirme yetkisi
 *   olanlara bilgi amaçlı (onay beklenmez)
 * - red / iptal → çalışana
 * Hepsi arka planda gönderilir; hata işlemi durdurmaz.
 * Tasarım Outlook uyumludur (tablo düzeni, satır içi stiller).
 */
/**
 * İzin e-postaları gönderilsin mi? Kapalı (10 Aralık 2026): talep, onay, ret,
 * "X izinli" bilgisi, PDKS uyarısı ve yıllık izin bildirimleri yalnızca uygulama
 * içinde (zil ve Bildirimler) görünür. Diğer modüllerin e-postaları etkilenmez.
 * true yapılırsa bütün izin e-postaları eskisi gibi gönderilir.
 */
const LEAVE_EMAILS_ENABLED = false;

export class LeaveNotifier {
  constructor(private readonly repository: DailyReportRepository) {}

  /** Arka planda çalıştırır; hata olursa yalnızca kaydeder */
  private run(task: () => Promise<void>): void {
    // İzin e-postaları kapalı: bildirimler uygulama içinden (zil) gidiyor
    if (!LEAVE_EMAILS_ENABLED) return;
    void task().catch((error) => {
      console.error("[mail] İzin bildirimi hazırlanamadı:", error);
    });
  }

  /** Talep oluşturuldu ya da yönetici onayladı: sıradaki onaycılara */
  notifyApprovers(leaveId: number, reminder = false): void {
    this.run(async () => {
      const leave = await this.repository.findLeaveForNotification(leaveId);
      if (!leave) return;

      const isFinal = leave.status === "MANAGER_APPROVED";
      if (!isFinal && leave.status !== "PENDING") return;

      const recipients = isFinal
        ? await this.repository.findFinalApprovers()
        : await this.repository.findTeamManagersOf(leave.userId);

      const to = recipients
        .filter((person) => person.id !== leave.userId)
        .map((person) => person.email);

      const name = fullName(leave.user);
      const dates = this.dates(leave);
      const message = isFinal
        ? leave.managerApprovedBy
          ? `${fullName(leave.managerApprovedBy)} bu talebi onayladı. İzin, onayınızla kesinleşecek.`
          : "Bu kişinin yöneticisi tanımlı olmadığı için talep onayınıza geldi."
        : "Ekibinizden bir izin talebi geldi. Onayladığınızda izin kesinleşir.";

      const html = this.layout({
        preheader: `${name} · ${dates} · onayınızı bekliyor`,
        badge: reminder ? "HATIRLATMA · ONAYINIZI BEKLİYOR" : "ONAYINIZI BEKLİYOR",
        tone: isFinal ? "sky" : "amber",
        title: reminder
          ? `${name} izin talebi 2 gündür onayınızı bekliyor`
          : `${name} izin talep etti`,
        message,
        leave,
        button: "Talebi incele ve onayla",
        link: appUrl("/izin-talepleri"),
      });

      await sendMail({
        to,
        subject: `${reminder ? "Hatırlatma: " : ""}İzin talebi: ${name} · ${dates}`,
        text: `${name} izin talep etti.\n${this.textSummary(leave)}\n${message}\n\n${appUrl("/izin-talepleri")}`,
        html,
      });
    });
  }

  /** İzin sonuçlandı (onay, red ya da yöneticinin iptali): çalışana */
  notifyEmployee(leaveId: number): void {
    this.run(async () => {
      const leave = await this.repository.findLeaveForNotification(leaveId);
      if (!leave) return;

      const outcome =
        leave.status === "APPROVED"
          ? { word: "onaylandı", badge: "ONAYLANDI", tone: "green" as Tone }
          : leave.status === "REJECTED"
            ? { word: "reddedildi", badge: "REDDEDİLDİ", tone: "red" as Tone }
            : leave.status === "CANCELLED"
              ? { word: "iptal edildi", badge: "İPTAL EDİLDİ", tone: "gray" as Tone }
              : null;
      if (!outcome) return;

      const dates = this.dates(leave);
      const by = leave.decidedBy ? fullName(leave.decidedBy) : null;
      const message =
        leave.status === "APPROVED"
          ? "İznin kesinleşti. İyi dinlenmeler!"
          : leave.status === "REJECTED"
            ? leave.decisionNote
              ? `Red nedeni: ${leave.decisionNote}`
              : "Ayrıntı için yöneticinle görüşebilirsin."
            : "İznin iptal edildi. Kayıt İzinlerim sayfasında “İptal edildi” olarak duruyor.";

      const html = this.layout({
        preheader: `${dates} izin talebin ${outcome.word}`,
        badge: outcome.badge,
        tone: outcome.tone,
        title: `İzin talebin ${outcome.word}`,
        message,
        leave,
        rows: this.rows(leave, true),
        footnote: by ? `Sonuçlandıran: ${by}` : undefined,
        button: "İzinlerimi aç",
        link: appUrl("/izinler"),
      });

      await sendMail({
        to: [leave.user.email],
        subject: `İzin talebin ${outcome.word}: ${dates}`,
        text: `İzin talebin ${outcome.word}${by ? ` (${by})` : ""}.\n${this.textSummary(leave, true)}\n${message}\n\n${appUrl("/izinler")}`,
        html,
      });
    });
  }

  /**
   * İzin onaylandı: Erkan Bey ve bilgilendirme yetkisi olanlara bilgi amaçlı.
   * Onaylayan kişiye ve izni alan kişiye gönderilmez.
   */
  notifyInfo(leaveId: number): void {
    this.run(async () => {
      const leave = await this.repository.findLeaveForNotification(leaveId);
      if (!leave || leave.status !== "APPROVED") return;

      const recipients = await this.repository.findFinalApprovers();
      const to = recipients
        .filter(
          (person) =>
            person.id !== leave.userId && person.id !== leave.decidedById,
        )
        .map((person) => person.email);

      const name = fullName(leave.user);
      const dates = this.dates(leave);
      const by = leave.decidedBy ? fullName(leave.decidedBy) : null;
      const message = `${by ? `${by} onayladı. ` : ""}Bu e-posta bilgi amaçlıdır, sizden bir işlem beklenmiyor.`;

      const html = this.layout({
        preheader: `${name} · ${dates} · izinli`,
        badge: "BİLGİ",
        tone: "sky",
        title: `${name} izinli`,
        message,
        leave,
        button: "İzinleri görüntüle",
        link: appUrl("/izin-talepleri"),
      });

      await sendMail({
        to,
        subject: `Bilgi: ${name} izinli · ${dates}`,
        text: `${name} izinli.\n${this.textSummary(leave)}\n${message}\n\n${appUrl("/izin-talepleri")}`,
        html,
      });
    });
  }

  /** İzin günleri geçti, yıllık izinden düşüldü: çalışana */
  notifyRealized(leaveId: number, balanceSummary: string): void {
    this.run(async () => {
      const leave = await this.repository.findLeaveForNotification(leaveId);
      if (!leave || leave.status !== "APPROVED") return;

      const dates = this.dates(leave);
      const amount = `${leave.workDays.toLocaleString("tr-TR")} iş günü`;
      const message = `İzniniz doğrultusunda ${amount} yıllık izninizden düşüldü. ${balanceSummary}`.trim();

      const html = this.layout({
        preheader: `${dates} · ${amount} yıllık izninizden düşüldü`,
        badge: "YILLIK İZİNDEN DÜŞÜLDÜ",
        tone: "sky",
        title: "Yıllık izniniz kullanıldı",
        message,
        leave,
        button: "İzinlerimi aç",
        link: appUrl("/izinler"),
      });

      await sendMail({
        to: [leave.user.email],
        subject: `Yıllık izninizden düşüldü: ${dates}`,
        text: `${message}\n${this.textSummary(leave)}\n\n${appUrl("/izinler")}`,
        html,
      });
    });
  }

  /** İzinli günde PDKS kaydı var: yöneticilere ve İK'ya (son onaycılar) */
  notifyAttendanceConflict(leaveId: number): void {
    this.run(async () => {
      const leave = await this.repository.findLeaveForNotification(leaveId);
      if (!leave) return;

      const [managers, approvers] = await Promise.all([
        this.repository.findTeamManagersOf(leave.userId),
        this.repository.findFinalApprovers(),
      ]);
      const to = [
        ...new Set(
          [...managers, ...approvers]
            .filter((person) => person.id !== leave.userId)
            .map((person) => person.email),
        ),
      ];

      const name = fullName(leave.user);
      const dates = this.dates(leave);
      const message =
        `${leave.attendanceDetail ?? "İzinli görünen günde PDKS kaydı bulundu."} ` +
        "Karar verilene kadar izin yıllık izinden düşülmez. İzin talepleri sayfasından " +
        "“İzin geçerli” ya da “Çalıştı, izni iptal et” seçin.";

      const html = this.layout({
        preheader: `${name} · ${dates} · izinliyken PDKS kaydı var`,
        badge: "KONTROL GEREKİYOR",
        tone: "amber",
        title: `${name}: izinli görünen günde giriş kaydı var`,
        message,
        leave,
        button: "İzin taleplerini aç",
        link: appUrl("/izin-talepleri"),
      });

      await sendMail({
        to,
        subject: `Kontrol: ${name} izinliyken PDKS kaydı · ${dates}`,
        text: `${name}: ${message}\n${this.textSummary(leave)}\n\n${appUrl("/izin-talepleri")}`,
        html,
      });
    });
  }

  /** İşe giriş yıldönümünde kanuni hak eklendi: çalışana */
  notifyGrant(
    user: { email: string; firstName: string; lastName: string },
    info: { date: string; days: number; detail: string; remaining: number | null },
  ): void {
    this.run(async () => {
      const [year, month, day] = info.date.split("-");
      const when = `${day}.${month}.${year}`;
      const days = `${info.days.toLocaleString("tr-TR")} gün`;
      const remaining =
        info.remaining !== null ? `${info.remaining.toLocaleString("tr-TR")} gün` : null;
      const message =
        `Merhaba ${user.firstName}, işe giriş yıldönümünüz nedeniyle ${when} itibarıyla ${days} yıllık izin hakkınız eklendi.` +
        (remaining ? ` Güncel kalan yıllık izniniz: ${remaining}.` : "");

      const rows: [string, string][] = [
        ["Tarih", when],
        ["Eklenen hak", days],
        ["Nasıl hesaplandı", info.detail],
      ];
      if (remaining) rows.push(["Kalan yıllık izin", remaining]);

      const html = this.layout({
        preheader: `+${days} yıllık izin hakkı eklendi`,
        badge: "YILLIK İZİN HAKKI EKLENDİ",
        tone: "green",
        title: `Yıllık izin hakkınız eklendi: +${days}`,
        message,
        rows,
        button: "İzinlerimi aç",
        link: appUrl("/izinler"),
      });

      await sendMail({
        to: [user.email],
        subject: `Yıllık izin hakkınız eklendi: +${days}`,
        text: `${message}\n${info.detail}\n\n${appUrl("/izinler")}`,
        html,
      });
    });
  }

  private dates(leave: LeaveForMail): string {
    const sameDay = leave.startDate.getTime() === leave.endDate.getTime();
    return sameDay
      ? formatDate(leave.startDate)
      : `${formatDate(leave.startDate)} – ${formatDate(leave.endDate)}`;
  }

  /**
   * Ayrıntı tablosu. forEmployee: çalışana giden mailde gün sayısı yazılmaz
   * (çalışan izin gün bilgilerini görmez; EMPLOYEE_SEES_LEAVE_DAYS).
   */
  private rows(leave: LeaveForMail, forEmployee = false): [string, string][] {
    const hideDays = forEmployee && !EMPLOYEE_SEES_LEAVE_DAYS;
    const duration =
      leave.period === "HOURS"
        ? `Saatlik (${leave.startTime}–${leave.endTime})`
        : leave.period === "FULL_DAY"
          ? hideDays
            ? "Tam gün"
            : `${leave.workDays.toLocaleString("tr-TR")} iş günü`
          : `Yarım gün (${PERIOD_LABELS[leave.period]})`;
    // Çalışana giden mailde kod yazılmaz ("Senelik İzin"); yöneticilere kodlu
    const type = leave.type ? leaveTypeLabel(leave.type, !forEmployee) : "Belirtilmedi";

    const rows: [string, string][] = [
      ["Çalışan", fullName(leave.user)],
      ["Tarih", this.dates(leave)],
      ["Süre", duration],
      ["Tür", type],
    ];
    if (!hideDays) {
      rows.push([
        "Yıllık izin",
        leave.deductAnnual ? "Yıllık izinden düşülecek" : "Düşülmeyecek",
      ]);
    }
    if (leave.note) rows.push(["Açıklama", leave.note]);
    return rows;
  }

  private textSummary(leave: LeaveForMail, forEmployee = false): string {
    return this.rows(leave, forEmployee)
      .map(([label, value]) => `${label}: ${value}`)
      .join("\n");
  }

  /** Talep → Onay adımları */
  private steps(leave: LeaveForMail): string {
    const done = (label: string, who?: string) => ({ label, who, state: "done" as const });
    const wait = (label: string) => ({ label, who: undefined, state: "wait" as const });
    const fail = (label: string, who?: string) => ({ label, who, state: "fail" as const });
    const skip = (label: string) => ({ label, who: undefined, state: "skip" as const });

    const approver = leave.decidedBy
      ? fullName(leave.decidedBy)
      : leave.managerApprovedBy
        ? fullName(leave.managerApprovedBy)
        : undefined;
    const approval =
      leave.status === "APPROVED"
        ? done("Onay", approver)
        : leave.status === "PENDING" || leave.status === "MANAGER_APPROVED"
          ? wait("Onay")
          : leave.status === "REJECTED"
            ? fail("Onay", approver)
            : skip("Onay");

    const items = [done("Talep", fullName(leave.user)), approval];
    const icon = { done: "✓", wait: "…", fail: "✕", skip: "–" };
    const color = {
      done: "#16a34a",
      wait: "#d97706",
      fail: "#dc2626",
      skip: "#94a3b8",
    };

    const cells = items
      .map(
        (item, index) => `
          ${index > 0 ? `<td style="padding:0 6px;color:#cbd5e1;font-size:16px" valign="top">&#8594;</td>` : ""}
          <td valign="top" style="padding:0">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td width="22" height="22" align="center" valign="middle" bgcolor="${color[item.state]}" style="width:22px;height:22px;border-radius:11px;color:#ffffff;font-size:12px;font-weight:700;font-family:Segoe UI,Arial,sans-serif">${icon[item.state]}</td>
              <td style="padding-left:6px;font-family:Segoe UI,Arial,sans-serif;font-size:12px;line-height:15px;color:#0f172a">
                <b>${escapeHtml(item.label)}</b>${
                  item.who
                    ? `<br><span style="color:#64748b">${escapeHtml(item.who)}</span>`
                    : ""
                }
              </td>
            </tr></table>
          </td>`,
      )
      .join("");

    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table>`;
  }

  private layout(options: {
    preheader: string;
    badge: string;
    tone: Tone;
    title: string;
    message: string;
    /** İzinle ilgili maillerde ayrıntı tablosu ve onay adımları için */
    leave?: LeaveForMail;
    /** İzin dışı maillerde (ör. hak eklendi) ayrıntı tablosu */
    rows?: [string, string][];
    footnote?: string;
    button: string;
    link: string;
  }): string {
    const tone = TONES[options.tone];
    const font = "font-family:Segoe UI,Arial,Helvetica,sans-serif";
    const rows = (options.rows ?? (options.leave ? this.rows(options.leave) : []))
      .map(
        ([label, value]) => `
        <tr>
          <td width="110" valign="top" style="${font};font-size:13px;color:#64748b;padding:6px 0">${escapeHtml(label)}</td>
          <td valign="top" style="${font};font-size:14px;color:#0f172a;font-weight:600;padding:6px 0">${escapeHtml(value)}</td>
        </tr>`,
      )
      .join("");

    return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${escapeHtml(options.title)}</title></head>
<body style="margin:0;padding:0;background:#eef2f6">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(options.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f6" style="background:#eef2f6">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
    <!-- Üst bant -->
    <tr><td bgcolor="#0b3b47" style="background:#0b3b47;padding:18px 28px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="${font};font-size:15px;font-weight:800;letter-spacing:3px;color:#ffffff">AKKAŞ <span style="color:#5eead4">KOKPİT</span></td>
        <td align="right" style="${font};font-size:12px;color:#99f6e4">İzin bildirimi</td>
      </tr></table>
    </td></tr>
    <!-- Renkli şerit -->
    <tr><td height="4" bgcolor="${tone.border}" style="height:4px;line-height:4px;font-size:0;background:${tone.border}">&nbsp;</td></tr>
    <!-- İçerik -->
    <tr><td style="padding:26px 28px 8px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td bgcolor="${tone.bg}" style="background:${tone.bg};border-radius:999px;padding:4px 12px;${font};font-size:11px;font-weight:700;letter-spacing:1px;color:${tone.fg}">${escapeHtml(options.badge)}</td>
      </tr></table>
      <h1 style="margin:14px 0 6px;${font};font-size:22px;line-height:28px;color:#0f172a">${escapeHtml(options.title)}</h1>
      <p style="margin:0;${font};font-size:14px;line-height:21px;color:#334155">${escapeHtml(options.message)}</p>
    </td></tr>
    <!-- Bilgi kutusu -->
    ${
      rows
        ? `<tr><td style="padding:18px 28px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px">
        <tr><td style="padding:10px 18px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
        </td></tr>
      </table>
    </td></tr>`
        : ""
    }
    <!-- Onay adımları -->
    ${options.leave ? `<tr><td style="padding:18px 28px 0">${this.steps(options.leave)}</td></tr>` : ""}
    ${
      options.footnote
        ? `<tr><td style="padding:12px 28px 0;${font};font-size:12px;color:#64748b">${escapeHtml(options.footnote)}</td></tr>`
        : ""
    }
    <!-- Düğme -->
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
      Bu e-posta Akkaş Kokpit tarafından otomatik gönderildi, lütfen yanıtlamayın.
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
  }
}
