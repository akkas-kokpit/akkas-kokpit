/**
 * Personel Rapor Sorgulama: SGK Vizite bağlantısı (DİA "SGK Viz.Uyg.Bağlan").
 *
 * - Şifre saklanmaz. Kullanıcı bağlanırken Vizite kullanıcı kodu, işyeri kodu ve
 *   web servis şifresini girer; SGK'nın verdiği 30 dakikalık wsToken yalnız sunucu
 *   belleğinde, kullanıcı + SGK işyeri başına tutulur. Süre dolunca yeniden sorulur.
 * - Rapor Sorgula (bağlıyken): SGK'daki açık raporlar Kokpit'e alınır ya da günceller.
 * - Onayla: SGK'dan gelen raporda çalışmazlık bildirimi önce SGK'ya gönderilir;
 *   SGK kabul ederse Kokpit'te onaylanır. Elle girilen raporlar yalnız Kokpit'te onaylanır.
 * - Rapor Okundu/Kapat: SGK'dan gelen rapor SGK'da da kapatılır (sonraki sorgularda gelmez).
 */

import { prisma } from "../../config/env.js";
import { decryptOptional } from "../../utils/crypto.js";
import { todayInIstanbul } from "../../utils/istanbul-date.js";
import { approveReports, closeReports } from "./payroll-report.service.js";
import { workplaceLabel } from "./payroll-sgk-workplace.service.js";
import { badRequest, notFound } from "./payroll.service.js";
import { canApproveOn } from "./sick-report-rules.js";
import { call, caseFromVaka, checkResult, isoFromSgk, sgkDate, VAKA_KODU, ViziteError, type ViziteCase } from "./vizite-client.js";

type Session = { token: string; kullaniciAdi: string; isyeriKodu: string; expiresAt: number };

/** Kullanıcı + SGK işyeri başına SGK oturumu (yalnız bellekte; sunucu yeniden başlarsa yeniden bağlanılır) */
const sessions = new Map<string, Session>();
const keyOf = (actorId: number, workplaceId: number) => `${actorId}:${workplaceId}`;
/** SGK token'ı 30 dakika geçerli; 1 dakika pay bırakılır */
const TOKEN_MS = 29 * 60_000;

function sgkError(error: unknown): never {
  if (error instanceof ViziteError) badRequest(error.message, "PAYROLL_VIZITE");
  throw error;
}

async function workplaceOf(id: number) {
  const row = await prisma.payrollSgkWorkplace.findUnique({ where: { id }, include: { company: { select: { name: true } } } });
  if (!row) notFound("SGK işyeri bulunamadı.", "PAYROLL_SGK_WORKPLACE_NOT_FOUND");
  return row!;
}

export type ViziteConnectInput = { workplaceId: number; kullaniciAdi: string; isyeriKodu: string; sifre: string };

/** SGK Viz.Uyg.Bağlan: wsLogin; şifre yalnız bu çağrıda kullanılır, hiçbir yere yazılmaz */
export async function connectVizite(input: ViziteConnectInput, actorId: number) {
  const workplace = await workplaceOf(input.workplaceId);
  if (!workplace.isActive) badRequest("Seçilen SGK işyeri pasif.", "PAYROLL_VIZITE");
  let records;
  try {
    records = await call("wsLogin", { kullaniciAdi: input.kullaniciAdi, isyeriKodu: input.isyeriKodu, wsSifre: input.sifre });
  } catch (error) {
    sgkError(error);
  }
  try {
    checkResult(records!);
  } catch (error) {
    sgkError(error);
  }
  const token = records!.find((r) => r.WSTOKEN)?.WSTOKEN;
  if (!token) badRequest("SGK giriş yanıtında oturum anahtarı yok. Bilgileri kontrol edin.", "PAYROLL_VIZITE");
  sessions.set(keyOf(actorId, workplace.id), {
    token: token!,
    kullaniciAdi: input.kullaniciAdi,
    isyeriKodu: input.isyeriKodu,
    expiresAt: Date.now() + TOKEN_MS,
  });
  // İşyeri kodu şifre değil: bir dahaki bağlanmada hazır gelsin
  if (workplace.viziteIsyeriKodu !== input.isyeriKodu) {
    await prisma.payrollSgkWorkplace.update({ where: { id: workplace.id }, data: { viziteIsyeriKodu: input.isyeriKodu } });
  }
  return viziteStatus(actorId);
}

export function disconnectVizite(workplaceId: number, actorId: number) {
  sessions.delete(keyOf(actorId, workplaceId));
  return viziteStatus(actorId);
}

/** Kullanıcının açık SGK oturumları (kalan dakika) ve bağlanılabilecek işyerleri */
export async function viziteStatus(actorId: number) {
  const workplaces = await prisma.payrollSgkWorkplace.findMany({
    where: { isActive: true },
    include: { company: { select: { name: true } } },
    orderBy: { name: "asc" },
  });
  const now = Date.now();
  return {
    workplaces: workplaces.map((w) => {
      const session = sessions.get(keyOf(actorId, w.id));
      const alive = session && session.expiresAt > now;
      if (session && !alive) sessions.delete(keyOf(actorId, w.id));
      return {
        id: w.id,
        label: workplaceLabel({ company: w.company?.name ?? null, name: w.name }),
        viziteIsyeriKodu: w.viziteIsyeriKodu,
        connected: Boolean(alive),
        minutesLeft: alive ? Math.max(1, Math.floor((session!.expiresAt - now) / 60_000)) : null,
        kullaniciAdi: alive ? session!.kullaniciAdi : null,
      };
    }),
  };
}

function sessionFor(actorId: number, workplaceId: number, label: string) {
  const session = sessions.get(keyOf(actorId, workplaceId));
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(keyOf(actorId, workplaceId));
    badRequest(`${label} için SGK bağlantısı yok ya da süresi doldu. "SGK Viz.Uyg.Bağlan" ile bağlanın.`, "PAYROLL_VIZITE_LOGIN");
  }
  return session!;
}

/** Token'lı çağrı; SGK "token geçersiz" (106) derse oturum silinir */
async function withSession(actorId: number, workplaceId: number, label: string, method: string, params: Record<string, string | number>) {
  const session = sessionFor(actorId, workplaceId, label);
  try {
    const records = await call(method, { kullaniciAdi: session.kullaniciAdi, isyeriKodu: session.isyeriKodu, wsToken: session.token, ...params });
    return { records, result: checkResult(records) };
  } catch (error) {
    if (error instanceof ViziteError && error.code === "106") sessions.delete(keyOf(actorId, workplaceId));
    throw error;
  }
}

/** Kişilerin TC'sinden kullanıcıya eşleme (TC'ler şifreli tutulur) */
async function usersByTc() {
  const profiles = await prisma.personnelProfile.findMany({ where: { tcNoEnc: { not: null } }, select: { userId: true, tcNoEnc: true } });
  const map = new Map<string, number>();
  for (const p of profiles) {
    const tc = decryptOptional(p.tcNoEnc);
    if (tc) map.set(tc, p.userId);
  }
  return map;
}

const dateOf = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const addDay = (iso: string) => new Date(dateOf(iso).getTime() + 86_400_000).toISOString().slice(0, 10);

export type ViziteFetchInput = { workplaceId: number; mode: "DATE" | "TC"; date?: string; tcNo?: string };

/**
 * Rapor Sorgula (bağlıyken): SGK'daki raporları Kokpit'e alır.
 * Tarihe göre: poliklinik tarihi seçilen günden önce (o gün dahil) olan açık raporlar (SGK en çok 100 döndürür).
 * Kimlik no'ya göre: o sigortalının raporları.
 */
export async function fetchFromVizite(input: ViziteFetchInput, actorId: number) {
  const workplace = await workplaceOf(input.workplaceId);
  const label = workplaceLabel({ company: workplace.company?.name ?? null, name: workplace.name });
  let records: Record<string, string>[];
  try {
    if (input.mode === "TC") {
      if (!input.tcNo) badRequest("Kimlik no girin.", "PAYROLL_VIZITE");
      ({ records } = await withSession(actorId, workplace.id, label, "raporAramaKimlikNo", { tcKimlikNo: input.tcNo! }));
    } else {
      // Servis "gönderilen tarihten küçük" poliklinik tarihli raporları döndürür: seçilen gün dahil olsun
      ({ records } = await withSession(actorId, workplace.id, label, "raporAramaTarihile", { tarih: sgkDate(addDay(input.date ?? todayInIstanbul())) }));
    }
  } catch (error) {
    sgkError(error);
  }
  const reports = records!.filter((r) => r.MEDULARAPORID);
  const byTc = await usersByTc();
  const missing: string[] = [];
  const skipped: string[] = [];
  let created = 0;
  let updated = 0;
  for (const r of reports) {
    const name = r.SIGORTALIADSOYAD ?? [r.AD, r.SOYAD].filter(Boolean).join(" ");
    const userId = byTc.get(r.TCKIMLIKNO ?? "");
    if (!userId) {
      missing.push(name || "Adı yok");
      continue;
    }
    const start = isoFromSgk(r.ABASTAR) ?? isoFromSgk(r.YATRAPBASTAR) ?? isoFromSgk(r.POLIKLINIKTAR);
    const end = isoFromSgk(r.ABITTAR) ?? isoFromSgk(r.RAPORBITTAR) ?? isoFromSgk(r.YATRAPBITTAR);
    if (!start || !end) {
      skipped.push(`${name} (tarih yok)`);
      continue;
    }
    const caseType: ViziteCase = caseFromVaka(r.VAKA);
    const data = {
      caseType,
      trackingNo: r.RAPORTAKIPNO || null,
      reportNo: r.RAPORSIRANO || null,
      facility: r.TESISADI || null,
      treatment: r.YATRAPBASTAR ? "YATARAK" : "AYAKTA",
      startDate: dateOf(start),
      endDate: dateOf(end),
      returnDate: isoFromSgk(r.ISBASKONTTAR) ? dateOf(isoFromSgk(r.ISBASKONTTAR)!) : null,
      sgkWorkplaceId: workplace.id,
      sgkSyncedAt: new Date(),
    };
    // Aynı rapor: SGK kimliğiyle, yoksa elle girilmiş aynı takip no'lu ya da tarihi çakışan rapor
    const existing =
      (await prisma.payrollSickReport.findUnique({ where: { medulaRaporId: r.MEDULARAPORID } })) ??
      (await prisma.payrollSickReport.findFirst({
        where: {
          userId,
          medulaRaporId: null,
          OR: [
            ...(data.trackingNo ? [{ trackingNo: data.trackingNo }] : []),
            { startDate: { lte: data.endDate }, endDate: { gte: data.startDate } },
          ],
        },
      }));
    if (existing) {
      // Onaylanmış / kapatılmış rapor değiştirilmez, yalnız SGK kimliği bağlanır
      await prisma.payrollSickReport.update({
        where: { id: existing.id },
        data: existing.status === "PENDING" ? { ...data, medulaRaporId: r.MEDULARAPORID } : { medulaRaporId: r.MEDULARAPORID, sgkWorkplaceId: workplace.id, sgkSyncedAt: new Date() },
      });
      updated += 1;
    } else {
      await prisma.payrollSickReport.create({ data: { ...data, userId, medulaRaporId: r.MEDULARAPORID, status: "PENDING", createdById: actorId } });
      created += 1;
    }
  }
  return { found: reports.length, created, updated, missing, skipped, limitReached: input.mode === "DATE" && reports.length >= 100 };
}

type SgkReport = Awaited<ReturnType<typeof linkedReports>>[number];
async function linkedReports(ids: number[]) {
  return prisma.payrollSickReport.findMany({
    where: { id: { in: ids } },
    include: {
      user: { select: { firstName: true, lastName: true, profile: { select: { tcNoEnc: true } } } },
      sgkWorkplace: { include: { company: { select: { name: true } } } },
    },
  });
}
const nameOf = (row: SgkReport) => `${row.user.firstName} ${row.user.lastName}`;
const labelOf = (row: SgkReport) =>
  row.sgkWorkplace ? workplaceLabel({ company: row.sgkWorkplace.company?.name ?? null, name: row.sgkWorkplace.name }) : "SGK işyeri";

/**
 * SGK'ya bir şey göndermeden önce: SGK'dan gelen raporların bütün işyerlerine bağlı mı?
 * Biri eksikse hiçbir rapor gönderilmez (yoksa SGK'da onaylanan rapor Kokpit'te onaysız kalırdı).
 */
function requireSessions(rows: SgkReport[], actorId: number) {
  const seen = new Set<number>();
  for (const row of rows) {
    if (!row.medulaRaporId || !row.sgkWorkplaceId || seen.has(row.sgkWorkplaceId)) continue;
    seen.add(row.sgkWorkplaceId);
    sessionFor(actorId, row.sgkWorkplaceId, labelOf(row));
  }
}

async function saveResult(id: number, text: string) {
  await prisma.payrollSickReport.update({ where: { id }, data: { sgkResult: text, sgkResultAt: new Date() } });
}

/**
 * Onayla: SGK'dan gelen raporlarda önce SGK'ya çalışmazlık bildirimi (RaporOnay),
 * SGK kabul edenler ve elle girilenler Kokpit'te onaylanır. Reddedilen Kokpit'te onaylanmaz.
 */
export async function approveWithVizite(ids: number[], didNotWork: boolean, actorId: number) {
  const rows = await linkedReports(ids);
  const today = todayInIstanbul();
  // Kurallar SGK'ya gönderilmeden önce: onaylanmayan ve bitmiş rapor
  if (rows.some((row) => row.status !== "PENDING")) badRequest("Yalnız onaylanmayan raporlar onaylanabilir.", "PAYROLL_REPORT_STATUS");
  const running = rows.filter((row) => !canApproveOn(row.endDate.toISOString().slice(0, 10), today));
  if (running.length) {
    badRequest(`Rapor bitmeden çalışmazlık bildirimi verilemez: ${running.map(nameOf).join(", ")}. Bitişten sonraki gün onaylayın.`, "PAYROLL_REPORT_NOT_ENDED");
  }
  requireSessions(rows, actorId);
  const accepted: number[] = [];
  const rejected: string[] = [];
  for (const row of rows) {
    if (!row.medulaRaporId || !row.sgkWorkplaceId) {
      accepted.push(row.id);
      continue;
    }
    const tc = decryptOptional(row.user.profile?.tcNoEnc ?? null);
    if (!tc) {
      rejected.push(`${nameOf(row)}: TC kimlik no yok`);
      continue;
    }
    const end = row.endDate.toISOString().slice(0, 10);
    // TC kimlik no SGK'ya gönderiliyor: E-Bildirge dosyasındaki gibi kayda geçer (KVKK)
    await prisma.sensitiveAccessLog.create({ data: { viewerId: actorId, targetUserId: row.userId, field: "TC_NO", action: "EXPORT" } });
    try {
      const { result } = await withSession(actorId, row.sgkWorkplaceId, labelOf(row), "raporOnay", {
        tcKimlikNo: tc,
        vaka: VAKA_KODU[(row.caseType as ViziteCase) in VAKA_KODU ? (row.caseType as ViziteCase) : "HASTALIK"],
        medulaRaporId: row.medulaRaporId,
        // Bildirim tarihi: gelecek olamaz, rapor bitişinden sonra olamaz
        tarih: sgkDate(end < today ? end : today),
        nitelikDurumu: didNotWork ? "0" : "1",
      });
      await saveResult(row.id, `Onay SGK'ya gönderildi${result.text ? `: ${result.text}` : ""}`);
      accepted.push(row.id);
    } catch (error) {
      if (!(error instanceof ViziteError)) throw error;
      await saveResult(row.id, `SGK onayı reddetti: ${error.message}`);
      rejected.push(`${nameOf(row)}: ${error.message}`);
    }
  }
  const local = accepted.length ? await approveReports(accepted, didNotWork, actorId) : { updated: 0 };
  return {
    updated: local.updated,
    sentToSgk: rows.filter((row) => row.medulaRaporId && accepted.includes(row.id)).length,
    manualOnly: rows.filter((row) => !row.medulaRaporId).length,
    rejected,
  };
}

/** Rapor Okundu/Kapat: SGK'dan gelen rapor SGK'da da kapatılır (RaporOkunduKapat) */
export async function closeWithVizite(ids: number[], actorId: number) {
  const rows = await linkedReports(ids);
  requireSessions(rows.filter((row) => row.status !== "CLOSED"), actorId);
  const ok: number[] = [];
  const rejected: string[] = [];
  for (const row of rows) {
    if (row.status === "CLOSED") continue;
    if (!row.medulaRaporId || !row.sgkWorkplaceId) {
      ok.push(row.id);
      continue;
    }
    try {
      await withSession(actorId, row.sgkWorkplaceId, labelOf(row), "raporOkunduKapat", { medulaRaporId: row.medulaRaporId });
      await saveResult(row.id, "SGK'da okundu/kapatıldı");
      ok.push(row.id);
    } catch (error) {
      if (!(error instanceof ViziteError)) throw error;
      rejected.push(`${nameOf(row)}: ${error.message}`);
    }
  }
  const local = ok.length ? await closeReports(ok, actorId) : { updated: 0 };
  return { updated: local.updated, rejected };
}

/** İşveren iletişim bilgileri SGK'da (IsverenIletisimBilgileriGoruntu / IsverenIletisimBilgileri) */
export async function viziteContact(workplaceId: number, actorId: number) {
  const workplace = await workplaceOf(workplaceId);
  const label = workplaceLabel({ company: workplace.company?.name ?? null, name: workplace.name });
  try {
    const { records } = await withSession(actorId, workplace.id, label, "isverenIletisimBilgileriGoruntu", {});
    const head = records.find((r) => r.EPOSTA || r.TEL) ?? {};
    return { email: head.EPOSTA ?? null, phone: head.TEL ?? null };
  } catch (error) {
    sgkError(error);
  }
}

export async function saveViziteContact(workplaceId: number, input: { email: string; phone: string }, actorId: number) {
  const workplace = await workplaceOf(workplaceId);
  const label = workplaceLabel({ company: workplace.company?.name ?? null, name: workplace.name });
  try {
    await withSession(actorId, workplace.id, label, "isverenIletisimBilgileri", { ePosta: input.email, cepTelefonu: input.phone });
  } catch (error) {
    sgkError(error);
  }
  return viziteContact(workplaceId, actorId);
}
