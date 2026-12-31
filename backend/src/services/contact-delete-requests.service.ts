/**
 * Firma kaydındaki kişiyi (müşteri ziyareti, Check-Up, DİA cari kartı) silme: onaylı.
 *
 * - Cari Borçlar → İletişim'de "Sil" talep açar; kişi hemen silinmez, "Silme onayı bekliyor" görünür.
 * - "receivables:contact-delete-approve" yetkisi olanlara telefon bildirimi ve e-posta gider.
 * - Yetkili onaylarsa kişi firma kaydından silinir (ziyaret, Check-Up, teklif önerilerinden de kalkar);
 *   reddederse kişi kalır. Talep eden kişiye sonuç bildirilir.
 * - Talep kişinin bilgilerini saklar: kişi silinse de kimin ne zaman, neden sildiği görünür.
 *
 * Yalnız firma kaydını siler; Cari Borçlar iletişim kişileri (ReceivableContact) ayrıdır.
 */

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { permissionHolderWhere } from "../utils/effective-permissions.js";
import { appUrl, sendMail } from "../utils/mailer.js";
import type { Db } from "./customer-registry.js";
import { pushConfigured, sendPushToUser } from "./push.service.js";
import { firmCustomerId, getFirmDetail } from "./receivable-collection.service.js";

export const CONTACT_DELETE_APPROVE = "receivables:contact-delete-approve";

const SOURCE_LABEL = { VISIT: "müşteri ziyareti", CHECKUP: "Check-Up", MANUAL: "elle", CARI: "DİA cari kartı" } as const;
/** Onaylayanın açacağı yer: Cari Borçlar'da silme talepleri paneli */
const APPROVAL_PATH = "/cari-borclar?silme-talepleri=1";

const notFound = () => new AppError("Kişi bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
const bad = (message: string, code = "INVALID_INPUT") => new AppError(message, { statusCode: HTTP_STATUS.BAD_REQUEST, code });

const fullName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : null);

/** Silme talebi açar; kişi onaylanana kadar yerinde kalır. Onaylayacak kimse yoksa yine açılır, uyarı döner. */
export async function requestContactDelete(
  db: Db,
  input: { contactId: number; firmRef: string; reason: unknown },
  userId: number,
) {
  const reason = typeof input.reason === "string" ? input.reason.trim().replace(/\s+/g, " ").slice(0, 300) : "";
  if (!reason) throw bad("Silme nedenini yazın (ör. firmadan ayrıldı, numara yanlış).");
  const customerId = await firmCustomerId(db, input.firmRef);
  const contact = await db.customerContact.findUnique({
    where: { id: input.contactId },
    select: { id: true, customerId: true, fullName: true, role: true, phone: true, email: true, sourceType: true },
  });
  // Kişi bu firmanın kaydında değilse (başka firmanın kişisi) talep açılmaz
  if (!contact || !customerId || contact.customerId !== customerId) throw notFound();
  const open = await db.customerContactDeleteRequest.findFirst({ where: { contactId: contact.id, status: "PENDING" }, select: { id: true } });
  if (open) throw bad("Bu kişi için onay bekleyen bir silme talebi zaten var.", "ALREADY_REQUESTED");

  const firm = await db.receivableFirm.findUnique({ where: { firmRef: input.firmRef }, select: { title: true } });
  const request = await db.customerContactDeleteRequest.create({
    data: {
      contactId: contact.id,
      customerId,
      firmRef: input.firmRef,
      firmTitle: firm?.title ?? null,
      contactName: contact.role ? `${contact.fullName} (${contact.role})` : contact.fullName,
      contactPhone: contact.phone,
      contactEmail: contact.email,
      sourceType: contact.sourceType,
      reason,
      requestedById: userId,
    },
    select: { id: true },
  });
  const approvers = await approverIds();
  notifyApprovers(request.id, approvers);
  return {
    firm: await getFirmDetail(db, input.firmRef),
    /** Yetkisi olan kimse yoksa talep bekler; ekranda söylenir */
    approverCount: approvers.length,
  };
}

/** Onay bekleyen (ya da son kararlaştırılan) talepler: onay paneli */
export async function listContactDeleteRequests(db: Db, status: "PENDING" | "DONE") {
  const rows = await db.customerContactDeleteRequest.findMany({
    where: status === "PENDING" ? { status: "PENDING" } : { status: { not: "PENDING" } },
    orderBy: status === "PENDING" ? { createdAt: "asc" } : { decidedAt: "desc" },
    take: status === "PENDING" ? 200 : 50,
    select: {
      id: true,
      firmRef: true,
      firmTitle: true,
      contactName: true,
      contactPhone: true,
      contactEmail: true,
      sourceType: true,
      reason: true,
      status: true,
      createdAt: true,
      decidedAt: true,
      decisionNote: true,
      requestedBy: { select: { firstName: true, lastName: true } },
      decidedBy: { select: { firstName: true, lastName: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    firmRef: r.firmRef,
    firmTitle: r.firmTitle,
    contactName: r.contactName,
    contactPhone: r.contactPhone,
    contactEmail: r.contactEmail,
    source: r.sourceType,
    reason: r.reason,
    status: r.status as "PENDING" | "APPROVED" | "REJECTED",
    requestedAt: r.createdAt.toISOString(),
    requestedBy: fullName(r.requestedBy),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    decidedBy: fullName(r.decidedBy),
    decisionNote: r.decisionNote,
  }));
}

export async function countPendingContactDeletes(db: Db) {
  return db.customerContactDeleteRequest.count({ where: { status: "PENDING" } });
}

/** Onay: kişi firma kaydından silinir. Ret: kişi kalır. İkisinde de talep eden bilgilendirilir. */
export async function decideContactDelete(db: typeof prisma, id: number, approve: boolean, note: unknown, userId: number) {
  const decisionNote = typeof note === "string" && note.trim() ? note.trim().slice(0, 300) : null;
  const request = await db.customerContactDeleteRequest.findUnique({
    where: { id },
    select: { id: true, status: true, contactId: true, contactName: true, firmTitle: true, firmRef: true, requestedById: true },
  });
  if (!request) throw new AppError("Silme talebi bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
  if (request.status !== "PENDING") throw bad("Bu talep zaten sonuçlanmış.", "ALREADY_DECIDED");

  await db.$transaction(async (tx) => {
    // Aynı anda iki onay gelirse yalnız biri işler
    const updated = await tx.customerContactDeleteRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: approve ? "APPROVED" : "REJECTED", decidedById: userId, decidedAt: new Date(), decisionNote },
    });
    if (updated.count === 0) throw bad("Bu talep zaten sonuçlanmış.", "ALREADY_DECIDED");
    if (approve && request.contactId) {
      // Kişi bu arada başka yoldan silindiyse sorun değil
      await tx.customerContact.deleteMany({ where: { id: request.contactId } });
    }
  });

  notifyRequester(request, approve, decisionNote);
  return { status: approve ? "APPROVED" : "REJECTED", firmRef: request.firmRef, contactName: request.contactName, firmTitle: request.firmTitle };
}

async function approverIds() {
  const users = await prisma.user.findMany({
    where: { isActive: true, OR: permissionHolderWhere(CONTACT_DELETE_APPROVE) },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

/** Onaylayanlara telefon bildirimi ve e-posta; arka planda, hata talebi etkilemez */
function notifyApprovers(requestId: number, approverIdList: number[]) {
  void (async () => {
    if (!approverIdList.length) return;
    const r = await prisma.customerContactDeleteRequest.findUnique({
      where: { id: requestId },
      select: {
        firmTitle: true,
        contactName: true,
        contactPhone: true,
        contactEmail: true,
        sourceType: true,
        reason: true,
        requestedBy: { select: { firstName: true, lastName: true } },
      },
    });
    if (!r) return;
    const who = fullName(r.requestedBy) ?? "Bir kullanıcı";
    const firm = r.firmTitle ?? "firma";
    const title = `Kişi silme onayı: ${r.contactName}`;
    const body = `${who}, ${firm} kaydındaki ${r.contactName} kişisinin silinmesini istiyor. Neden: ${r.reason ?? "-"}`;
    const users = await prisma.user.findMany({ where: { id: { in: approverIdList } }, select: { id: true, email: true } });
    await Promise.all(
      users.map(async (u) => {
        if (pushConfigured()) await sendPushToUser(u.id, { title, body: body.slice(0, 180), url: APPROVAL_PATH, tag: `kisi-silme-${requestId}` });
        if (u.email) {
          const lines = [
            `${who}, Cari Borçlar'da bir firma kişisinin silinmesini istiyor. Kişi siz onaylayana kadar silinmez.`,
            "",
            `Firma: ${firm}`,
            `Kişi: ${r.contactName}`,
            r.contactPhone ? `Telefon: ${r.contactPhone}` : null,
            r.contactEmail ? `E-posta: ${r.contactEmail}` : null,
            `Kaynak: ${SOURCE_LABEL[r.sourceType]}`,
            `Neden: ${r.reason ?? "-"}`,
            "",
            `Onaylamak ya da reddetmek için: ${appUrl(APPROVAL_PATH)}`,
          ].filter((l): l is string => l !== null);
          const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          const html = lines
            .map((l) => (l.startsWith("Onaylamak") ? `<p><a href="${appUrl(APPROVAL_PATH)}">Silme taleplerini aç</a></p>` : l ? `<p>${esc(l)}</p>` : ""))
            .join("");
          await sendMail({ to: [u.email], subject: title, text: lines.join("\n"), html });
        }
      }),
    );
  })().catch((error) => console.error("[kişi silme] Onaylayana bildirim gönderilemedi:", error));
}

/** Talep edene sonuç: telefon bildirimi */
function notifyRequester(
  request: { id: number; requestedById: number | null; contactName: string; firmTitle: string | null },
  approved: boolean,
  note: string | null,
) {
  if (!request.requestedById || !pushConfigured()) return;
  void sendPushToUser(request.requestedById, {
    title: approved ? `Kişi silindi: ${request.contactName}` : `Silme talebi reddedildi: ${request.contactName}`,
    body: `${request.firmTitle ?? "Firma"}${note ? ` · ${note}` : ""}`.slice(0, 180),
    url: "/cari-borclar",
    tag: `kisi-silme-sonuc-${request.id}`,
  }).catch((error) => console.error("[kişi silme] Sonuç bildirimi gönderilemedi:", error));
}
