/**
 * Personel Rapor Sorgulama: SGK Vizite bağlantısı (DİA "SGK Viz.Uyg.Bağlan").
 *
 * - Elle bağlanma: kullanıcı Vizite kullanıcı kodu, işyeri kodu ve web servis şifresini girer;
 *   SGK'nın verdiği 30 dakikalık wsToken yalnız sunucu belleğinde, kullanıcı + SGK işyeri
 *   başına tutulur. Süre dolunca yeniden sorulur. Bu yolda şifre saklanmaz.
 * - Otomatik çekim (isteğe bağlı, işyeri başına, ekranda ayrıca onay sorulur): şifre utils/crypto ile şifreli saklanır,
 *   ekrana hiç geri verilmez. Sunucu her sabah (08:00 sonrası, günde bir kez) kendisi bağlanıp açık raporları çeker;
 *   kimse "Rapor Sorgula"ya basmadan liste güncel kalır. Otomatik çekim SGK'dan yalnız OKUR:
 *   SGK'ya hiçbir beyan (çalışmadı/çalıştı onayı, okundu/kapat) otomatik gönderilmez, yetkilinin onayını bekler.
 * - Bildirim: yeni rapor geldiğinde ve her sabah son günü yaklaşan/geçen rapor varsa
 *   "SGK rapor bildirimlerini al" (payroll:report-alerts) yetkisi olanlara telefon bildirimi.
 * - Rapor Sorgula (bağlıyken): SGK'daki açık raporlar Kokpit'e alınır ya da günceller.
 * - Onayla: SGK'dan gelen raporda çalışmazlık bildirimi önce SGK'ya gönderilir;
 *   SGK kabul ederse Kokpit'te onaylanır. Elle girilen raporlar yalnız Kokpit'te onaylanır.
 * - Rapor Okundu/Kapat: SGK'dan gelen rapor SGK'da da kapatılır (sonraki sorgularda gelmez).
 */

import { prisma } from "../../config/env.js";
import { decrypt, decryptOptional, encrypt } from "../../utils/crypto.js";
import { todayInIstanbul } from "../../utils/istanbul-date.js";
import { permissionHolderWhere } from "../../utils/effective-permissions.js";
import { sendPushToUser } from "../push.service.js";
import { approveReports, closeReports, reminders } from "./payroll-report.service.js";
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
/** wsLogin; başarılıysa oturumu verilen anahtarla belleğe yazar. SGK hatası ViziteError olarak fırlar. */
async function login(sessionActorId: number, workplaceId: number, kullaniciAdi: string, isyeriKodu: string, sifre: string) {
  const records = await call("wsLogin", { kullaniciAdi, isyeriKodu, wsSifre: sifre });
  checkResult(records);
  const token = records.find((r) => r.WSTOKEN)?.WSTOKEN;
  if (!token) throw new ViziteError("SGK giriş yanıtında oturum anahtarı yok. Bilgileri kontrol edin.");
  sessions.set(keyOf(sessionActorId, workplaceId), { token, kullaniciAdi, isyeriKodu, expiresAt: Date.now() + TOKEN_MS });
}

export async function connectVizite(input: ViziteConnectInput, actorId: number) {
  const workplace = await workplaceOf(input.workplaceId);
  if (!workplace.isActive) badRequest("Seçilen SGK işyeri pasif.", "PAYROLL_VIZITE");
  try {
    await login(actorId, workplace.id, input.kullaniciAdi, input.isyeriKodu, input.sifre);
  } catch (error) {
    sgkError(error);
  }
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
        /** Otomatik çekim durumu; şifre hiçbir zaman gönderilmez */
        auto: {
          enabled: w.viziteOtomatik && Boolean(w.viziteSifreEnc),
          since: w.viziteOtomatikAcilis?.toISOString() ?? null,
          kullaniciAdi: w.viziteKullaniciAdi,
          lastAt: w.viziteSonCekim?.toISOString() ?? null,
          lastResult: w.viziteSonSonuc,
          lastError: w.viziteSonHata,
        },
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
export async function fetchFromVizite(input: ViziteFetchInput, actorId: number, sessionActorId = actorId) {
  const workplace = await workplaceOf(input.workplaceId);
  const label = workplaceLabel({ company: workplace.company?.name ?? null, name: workplace.name });
  let records: Record<string, string>[];
  try {
    if (input.mode === "TC") {
      if (!input.tcNo) badRequest("Kimlik no girin.", "PAYROLL_VIZITE");
      ({ records } = await withSession(sessionActorId, workplace.id, label, "raporAramaKimlikNo", { tcKimlikNo: input.tcNo! }));
    } else {
      // Servis "gönderilen tarihten küçük" poliklinik tarihli raporları döndürür: seçilen gün dahil olsun
      ({ records } = await withSession(sessionActorId, workplace.id, label, "raporAramaTarihile", { tarih: sgkDate(addDay(input.date ?? todayInIstanbul())) }));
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

// ---------------------------------------------------------------------------
// Otomatik çekim

/** Otomatik çekimin SGK oturum anahtarı: hiçbir kullanıcının elle açtığı oturuma karışmaz */
const AUTO_SESSION = 0;

export type ViziteAutoInput = ViziteConnectInput;

/**
 * Otomatik çekimi aç: bilgiler önce SGK'da denenir (yalnız giriş; yanlış şifre saklanmaz), sonra şifre
 * şifreli yazılır. Rapor hemen ÇEKİLMEZ: ilk çekim ertesi sabah 08:00'den sonra (ya da elle "Şimdi çek").
 */
export async function enableViziteAuto(input: ViziteAutoInput, actorId: number) {
  const workplace = await workplaceOf(input.workplaceId);
  if (!workplace.isActive) badRequest("Seçilen SGK işyeri pasif.", "PAYROLL_VIZITE");
  try {
    await login(AUTO_SESSION, workplace.id, input.kullaniciAdi, input.isyeriKodu, input.sifre);
  } catch (error) {
    sgkError(error);
  }
  await prisma.payrollSgkWorkplace.update({
    where: { id: workplace.id },
    data: {
      viziteIsyeriKodu: input.isyeriKodu,
      viziteKullaniciAdi: input.kullaniciAdi,
      viziteSifreEnc: encrypt(input.sifre),
      viziteOtomatik: true,
      viziteOtomatikAcanId: actorId,
      viziteOtomatikAcilis: new Date(),
      viziteSonHata: null,
      updatedById: actorId,
    },
  });
  sessions.delete(keyOf(AUTO_SESSION, workplace.id));
  console.info(`[vizite] İşyeri ${workplace.id} için otomatik çekim açıldı (kullanıcı ${actorId}); ilk çekim yarın sabah.`);
  return viziteStatus(actorId);
}

/** Otomatik çekimi kapat: saklanan şifre silinir */
export async function disableViziteAuto(workplaceId: number, actorId: number) {
  await workplaceOf(workplaceId);
  await prisma.payrollSgkWorkplace.update({
    where: { id: workplaceId },
    data: { viziteSifreEnc: null, viziteOtomatik: false, viziteOtomatikAcanId: null, viziteOtomatikAcilis: null, updatedById: actorId },
  });
  sessions.delete(keyOf(AUTO_SESSION, workplaceId));
  console.info(`[vizite] İşyeri ${workplaceId} için otomatik çekim kapatıldı (kullanıcı ${actorId}).`);
  return viziteStatus(actorId);
}

/** "Şimdi çek": zamanlanmış çekimi beklemeden bir kez çalıştırır */
export async function runViziteAutoNow(workplaceId: number, actorId: number) {
  const workplace = await workplaceOf(workplaceId);
  if (!workplace.viziteOtomatik || !workplace.viziteSifreEnc) badRequest("Bu işyerinde otomatik çekim açık değil.", "PAYROLL_VIZITE");
  await autoFetchWorkplace(workplaceId);
  return viziteStatus(actorId);
}

/**
 * Bir işyerinin açık raporlarını çeker; sonucu ya da hatayı işyerine yazar.
 * SGK şifre hatası (105) verirse otomatik çekim durur (art arda hatalı girişle hesap kilitlenmesin).
 */
async function autoFetchWorkplace(workplaceId: number) {
  const workplace = await workplaceOf(workplaceId);
  if (!workplace.viziteOtomatik || !workplace.viziteSifreEnc || !workplace.viziteKullaniciAdi || !workplace.viziteIsyeriKodu) return;
  const actorId = workplace.viziteOtomatikAcanId ?? workplace.updatedById;
  if (!actorId) return;
  const now = new Date();
  try {
    await login(AUTO_SESSION, workplace.id, workplace.viziteKullaniciAdi, workplace.viziteIsyeriKodu, decrypt(workplace.viziteSifreEnc));
    const r = await fetchFromVizite({ workplaceId: workplace.id, mode: "DATE" }, actorId, AUTO_SESSION);
    let extra = "";
    let createdTotal = r.created;
    if (r.limitReached) {
      // SGK tarih sorgusunda en çok 100 açık rapor döner. Fazlası kaçmasın diye kişi kişi (TC ile) sorulur.
      const byTc = await usersByTc();
      let created = 0;
      let updated = 0;
      for (const tcNo of byTc.keys()) {
        try {
          const one = await fetchFromVizite({ workplaceId: workplace.id, mode: "TC", tcNo }, actorId, AUTO_SESSION);
          created += one.created;
          updated += one.updated;
        } catch {
          // Bu işyerinde raporu olmayan kişi için SGK hata dönebilir; diğer kişilere devam edilir
        }
      }
      extra = `; 100 sınırı aşıldı, kişi kişi sorgulandı: ${created} yeni, ${updated} güncellendi`;
      createdTotal += created;
    }
    const text =
      `SGK'da ${r.found} açık rapor, ${r.created} yeni, ${r.updated} güncellendi` +
      (r.missing.length ? `; Kokpit'te TC'si bulunamayan: ${r.missing.join(", ")}` : "") +
      (r.skipped.length ? `; alınamayan: ${r.skipped.join(", ")}` : "") +
      extra;
    await prisma.payrollSgkWorkplace.update({ where: { id: workplace.id }, data: { viziteSonCekim: now, viziteSonSonuc: text, viziteSonHata: null } });
    if (createdTotal > 0) {
      const label = workplaceLabel({ company: workplace.company?.name ?? null, name: workplace.name });
      await notifyPayrollManagers({
        title: "SGK'dan yeni rapor",
        body: `${label}: SGK Vizite'den ${createdTotal} yeni istirahat raporu geldi. Onay için Rapor Sorgulama'ya bakın.`,
        url: "/bordrolama/rapor-sorgulama",
        tag: `vizite-yeni-${workplace.id}`,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const wrongPassword = error instanceof ViziteError && error.code === "105";
    await prisma.payrollSgkWorkplace.update({
      where: { id: workplace.id },
      data: {
        viziteSonCekim: now,
        viziteSonHata: wrongPassword ? `${message} Otomatik çekim durduruldu; şifreyi yeniden girin.` : message,
        ...(wrongPassword ? { viziteOtomatik: false, viziteSifreEnc: null } : {}),
      },
    });
    console.error(`[vizite] İşyeri ${workplace.id} otomatik çekim hatası:`, message);
  } finally {
    sessions.delete(keyOf(AUTO_SESSION, workplace.id));
  }
}

/** "SGK rapor bildirimlerini al" yetkisi olanlara telefon bildirimi; hata çekimi durdurmaz */
async function notifyPayrollManagers(payload: { title: string; body: string; url: string; tag: string }) {
  try {
    const users = await prisma.user.findMany({ where: { isActive: true, OR: permissionHolderWhere("payroll:report-alerts") }, select: { id: true } });
    await Promise.all(users.map((u) => sendPushToUser(u.id, payload)));
  } catch (error) {
    console.error("[vizite] Bildirim gönderilemedi:", error);
  }
}

/** Her sabah: SGK bildirim son günü geçen ya da yaklaşan (≤ 7 gün) onaylanmamış raporlar */
async function remindDeadlines() {
  const { soon, overdue } = await reminders(todayInIstanbul());
  if (!soon.length && !overdue.length) return;
  const parts = [
    overdue.length ? `${overdue.length} raporun SGK bildirim süresi geçti` : null,
    soon.length ? `${soon.length} raporun son günü yaklaşıyor` : null,
  ].filter(Boolean);
  await notifyPayrollManagers({
    title: overdue.length ? "Rapor bildirim süresi geçti" : "Rapor bildirim süresi yaklaşıyor",
    body: `${parts.join(", ")}: ${[...overdue, ...soon].slice(0, 5).join(", ")}${overdue.length + soon.length > 5 ? "…" : ""}`,
    url: "/bordrolama/rapor-sorgulama",
    tag: "vizite-son-gun",
  });
}

/** Otomatik çekim günde bir kez, bu saatten (İstanbul) sonra; kontrol 15 dakikada bir */
const AUTO_HOUR = 8;
const CHECK_EVERY_MS = 15 * 60_000;
const istanbulDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);

function istanbulHour(date: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", hour12: false }).format(date));
}

/**
 * Sunucu açılışında çağrılır: otomatik çekimi açık işyerlerinde raporları günde bir kez (08:00 sonrası) çeker.
 * O gün zaten çekilmiş işyeri (Şimdi çek dahil) yeniden sorgulanmaz.
 * Ardından (günde bir kez) son günü yaklaşan/geçen raporlar için yetkiliye bildirim gider.
 * .env'de VIZITE_AUTO_FETCH=off yazılırsa SGK'ya gidilmez (ör. test ortamında); son gün bildirimi yine çalışır.
 */
export function startViziteAutoFetch(): void {
  const fetchEnabled = process.env.VIZITE_AUTO_FETCH !== "off";
  if (!fetchEnabled) console.info("[vizite] Otomatik rapor çekimi kapalı (VIZITE_AUTO_FETCH=off).");
  let running = false;
  /** Son gün bildiriminin gönderildiği gün (sunucu belleğinde; yeniden başlarsa aynı etiketle bir kez daha gidebilir) */
  let remindedDay: string | null = null;
  async function check(): Promise<void> {
    const now = new Date();
    if (running || istanbulHour(now) < AUTO_HOUR) return;
    running = true;
    try {
      const rows = await prisma.payrollSgkWorkplace.findMany({
        where: { isActive: true, viziteOtomatik: true, viziteSifreEnc: { not: null } },
        select: { id: true, viziteSonCekim: true, viziteOtomatikAcilis: true },
      });
      const today = istanbulDay(now);
      if (fetchEnabled) {
        for (const row of rows) {
          if (row.viziteSonCekim && istanbulDay(row.viziteSonCekim) === today) continue;
          // Açıldığı gün çekilmez: ilk çekim ertesi sabah
          if (row.viziteOtomatikAcilis && istanbulDay(row.viziteOtomatikAcilis) === today) continue;
          await autoFetchWorkplace(row.id);
        }
      }
      if (remindedDay !== today) {
        remindedDay = today;
        await remindDeadlines();
      }
    } catch (error) {
      console.error("[vizite] Otomatik rapor çekimi yapılamadı:", error);
    } finally {
      running = false;
    }
  }
  setTimeout(() => void check(), 2 * 60_000).unref();
  setInterval(() => void check(), CHECK_EVERY_MS).unref();
}
