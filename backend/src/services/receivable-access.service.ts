import { AppError } from "../errors/app-error.js";
import { foreignPhone, isForeignNumber } from "../utils/foreign-phone.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import type { Db } from "./customer-registry.js";
import { applyMobileOverride, firmRefOf, getFirmDetail } from "./receivable-collection.service.js";
import { isFirmRef, collectorKey } from "../utils/cari-code.js";

/**
 * Cari Borçlar: kim hangi firmaları görür, iletişim kişileri.
 *
 * - "receivables:view-all" yetkisi olan bütün firmaları görür ve atama yapar.
 * - Olmayan yalnız kendisine atanmış firmaları görür:
 *     firmaya özel sorumlu (ReceivableFirm.assigneeId) doluysa o geçerlidir,
 *     boşsa DİA'daki "Tahsilat Takibi" değerinin sorumlusu (ReceivableCollectorAssignment).
 * - İletişim kişileri: firmada birden çok kişi olabilir; "öncelikli" olanın numarasına
 *   mesaj gider (firmada en fazla bir tane). Öncelikli kişi yoksa Excel'deki numara kullanılır.
 */

export const VIEW_ALL = "receivables:view-all";

type AccessUser = { id: number; permissions: readonly string[] };

export type ReceivableAccess = { all: true } | { all: false; userId: number; collectors: Set<string> };

/** "Tahsilat-6", "Tahsilat 6", "TAHSİLAT6" aynı sayılsın (utils/cari-code) */
export { collectorKey };

const forbidden = () =>
  new AppError("Bu firma size atanmamış.", { statusCode: HTTP_STATUS.FORBIDDEN, code: "RECEIVABLE_NOT_ASSIGNED" });
const badRequest = (message: string) =>
  new AppError(message, { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_INPUT" });

export async function accessFor(db: Db, user: AccessUser): Promise<ReceivableAccess> {
  if (user.permissions.includes(VIEW_ALL)) return { all: true };
  const rows = await db.receivableCollectorAssignment.findMany({
    where: { userId: user.id },
    select: { collector: true },
  });
  return { all: false, userId: user.id, collectors: new Set(rows.map((r) => collectorKey(r.collector))) };
}

const collectorOf = (dia: unknown): string | null => {
  const value = (dia as { collector?: unknown } | null)?.collector;
  return typeof value === "string" && value.trim() ? value : null;
};

/** Kokpit'te taşınmış Tahsilat Takibi değerleri: firmRef → yeni değer */
export async function movedCollectors(db: Db) {
  const rows = await db.receivableFirm.findMany({
    where: { collectorOverride: { not: null } },
    select: { firmRef: true, collectorOverride: true },
  });
  return new Map(rows.map((r) => [r.firmRef, r.collectorOverride!]));
}

/**
 * Son yüklemedeki her firmanın sorumlusu: firmaya özel atama, yoksa Tahsilat Takibi ataması.
 * Tahsilat Takibi Kokpit'te taşındıysa yeni değer geçerlidir. Firmanın birimlerinde farklı
 * değerler varsa ilk atanmış olan geçerlidir.
 */
export async function assigneesOfFirms(db: Db) {
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  const [balances, firms, collectors, moved] = await Promise.all([
    last
      ? db.receivableBalance.findMany({ where: { importId: last.id }, select: { firmKey: true, dia: true } })
      : Promise.resolve([]),
    db.receivableFirm.findMany({
      where: { assigneeId: { not: null } },
      select: { firmRef: true, assignee: { select: { id: true, firstName: true, lastName: true } } },
    }),
    db.receivableCollectorAssignment.findMany({
      select: { collector: true, user: { select: { id: true, firstName: true, lastName: true } } },
    }),
    movedCollectors(db),
  ]);
  const byCollector = new Map(collectors.map((c) => [collectorKey(c.collector), c.user]));
  const result = new Map<string, { id: number; name: string; via: "firm" | "collector" }>();
  const name = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
  for (const f of firms) {
    if (f.assignee) result.set(f.firmRef, { id: f.assignee.id, name: name(f.assignee), via: "firm" });
  }
  for (const b of balances) {
    const ref = firmRefOf(b.firmKey);
    if (result.has(ref)) continue;
    const collector = moved.get(ref) ?? collectorOf(b.dia);
    const user = collector ? byCollector.get(collectorKey(collector)) : undefined;
    if (user) result.set(ref, { id: user.id, name: name(user), via: "collector" });
  }
  return result;
}

/** Kısıtlı kullanıcının görebildiği firmalar; herkesi görebiliyorsa null */
export async function allowedFirmRefs(db: Db, access: ReceivableAccess): Promise<Set<string> | null> {
  if (access.all) return null;
  const assignees = await assigneesOfFirms(db);
  return new Set([...assignees].filter(([, a]) => a.id === access.userId).map(([ref]) => ref));
}

export async function assertFirmAccess(db: Db, access: ReceivableAccess, firmRef: string) {
  if (access.all) return;
  const allowed = await allowedFirmRefs(db, access);
  if (!allowed?.has(firmRef)) throw forbidden();
}

/** Kısıtlı kullanıcı için listeyi süz (yetkisiz olanlar sessizce düşer) */
export async function filterFirmRefs(db: Db, access: ReceivableAccess, refs: string[]) {
  const allowed = await allowedFirmRefs(db, access);
  return allowed ? refs.filter((r) => allowed.has(r)) : refs;
}

/* ---------- Atamalar ---------- */

/** Atanabilecek kişiler: aktif kullanıcılar */
export async function assignableUsers(db: Db) {
  const users = await db.user.findMany({
    where: { isActive: true },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    select: { id: true, firstName: true, lastName: true },
  });
  return users.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`.trim() }));
}

/**
 * Tahsilat Takibi'nin ekrandaki tek yazımı: yazımı farklı aynı tahsilat ("Tahsilat-6" / "Tahsilat 6")
 * filtrede ve atamada tek satır olsun. Atamadaki yazım, yoksa listede en çok geçen (eşitse uzun, kodlu) yazım.
 */
export function collectorLabeler(values: (string | null | undefined)[], preferred: string[]) {
  const counts = new Map<string, Map<string, number>>();
  for (const v of values) {
    const t = (v ?? "").trim();
    if (!t) continue;
    const k = collectorKey(t);
    const m = counts.get(k) ?? new Map<string, number>();
    m.set(t, (m.get(t) ?? 0) + 1);
    counts.set(k, m);
  }
  const labels = new Map<string, string>();
  for (const [k, m] of counts) {
    labels.set(k, [...m].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0], "tr"))[0][0]);
  }
  for (const p of preferred) if (p.trim()) labels.set(collectorKey(p), p.trim());
  return (v: string | null | undefined) => {
    const t = (v ?? "").trim();
    return t ? (labels.get(collectorKey(t)) ?? t) : (v ?? null);
  };
}

export async function listCollectorAssignments(db: Db) {
  const rows = await db.receivableCollectorAssignment.findMany({
    orderBy: { collector: "asc" },
    select: { collector: true, userId: true },
  });
  return rows;
}

async function activeUser(db: Db, userId: number) {
  const user = await db.user.findFirst({ where: { id: userId, isActive: true }, select: { id: true, firstName: true, lastName: true } });
  if (!user) throw badRequest("Kişi bulunamadı.");
  return user;
}

/** Tahsilat Takibi değerini bir kişiye ver (userId null = atamayı kaldır) */
export async function setCollectorAssignment(db: Db, collector: string, userId: number | null) {
  const value = collector.trim().replace(/\s+/g, " ");
  if (!value || value.length > 100) throw badRequest("Tahsilat Takibi değeri geçersiz.");
  // Aynı değerin yazımı farklı eski kaydı varsa onu da kaldır
  const existing = await db.receivableCollectorAssignment.findMany({ select: { collector: true } });
  const same = existing.filter((e) => collectorKey(e.collector) === collectorKey(value)).map((e) => e.collector);
  if (same.length) await db.receivableCollectorAssignment.deleteMany({ where: { collector: { in: same } } });
  if (userId === null) return null;
  const user = await activeUser(db, userId);
  await db.receivableCollectorAssignment.create({ data: { collector: value, userId } });
  return `${user.firstName} ${user.lastName}`.trim();
}

/** Firmaya özel sorumlu (userId null = Tahsilat Takibi atamasına dön) */
export async function setFirmAssignee(db: Db, firmRef: string, userId: number | null, actorId: number) {
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  const row = last
    ? await db.receivableBalance.findFirst({
        where: { importId: last.id, firmKey: { startsWith: `${firmRef}|` } },
        select: { title: true },
      })
    : null;
  const existing = await db.receivableFirm.findUnique({ where: { firmRef }, select: { id: true, title: true } });
  const title = row?.title ?? existing?.title;
  if (!title) throw badRequest("Firma bulunamadı.");
  const user = userId === null ? null : await activeUser(db, userId);
  const firm = await db.receivableFirm.upsert({
    where: { firmRef },
    create: { firmRef, title, assigneeId: userId },
    update: { assigneeId: userId },
    select: { id: true },
  });
  await db.receivableFirmLog.create({
    data: {
      firmId: firm.id,
      text: user
        ? `Sorumlu: ${user.firstName} ${user.lastName}`.trim()
        : "Firmaya özel sorumlu kaldırıldı (Tahsilat Takibi ataması geçerli)",
      userId: actorId,
    },
  });
  return { title, name: user ? `${user.firstName} ${user.lastName}`.trim() : null };
}

/* ---------- İletişim kişileri ---------- */

async function firmIdOf(db: Db, firmRef: string) {
  const firm = await db.receivableFirm.findUnique({ where: { firmRef }, select: { id: true } });
  if (firm) return firm.id;
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  const row = last
    ? await db.receivableBalance.findFirst({
        where: { importId: last.id, firmKey: { startsWith: `${firmRef}|` } },
        select: { title: true },
      })
    : null;
  if (!row) throw badRequest("Firma son yüklemede yok.");
  const created = await db.receivableFirm.create({ data: { firmRef, title: row.title }, select: { id: true } });
  return created.id;
}

const cleanName = (value: unknown) => {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!name) throw badRequest("İletişim kişisinin adını yazın.");
  if (name.length > 120) throw badRequest("Ad en fazla 120 karakter olabilir.");
  return name;
};
/**
 * Elle girilen numara: tek bir Türkiye cep numarası olmalı (WhatsApp'ın beklediği 90 5XX XXX XX XX).
 * Boşluk, tire, parantez ve +90 / 0090 / 90 / 0 başı kabul edilir; harf, ikinci numara, sabit hat,
 * eksik ya da fazla rakam reddedilir. Kayıt 905XXXXXXXXX olarak tutulur.
 */
export function strictMobile(value: unknown): string | null {
  const phone = strictPhone(value);
  return phone?.mobile ? phone.number : null;
}

/**
 * İletişim kişisinin numarası: tek bir Türkiye numarası. Cep (5XX) ya da sabit hat (2XX/3XX/4XX,
 * 850) olabilir; ikisi de 90XXXXXXXXXX tutulur. Sabit hat kayıtlı kalır ama ona WhatsApp gitmez.
 */
export function strictPhone(value: unknown): { number: string; mobile: boolean } | null {
  if (typeof value !== "string") return null;
  // Yabancı numara (+49…, 0044…): ülke koduyla tutulur, WhatsApp gider (sabit hat ayırt edilemez)
  const foreign = foreignPhone(value);
  if (foreign) return { number: foreign, mobile: true };
  const text = value.trim();
  if (!text || /[^\d\s()+\-.]/.test(text) || (text.match(/\+/g)?.length ?? 0) > 1) return null;
  if (text.includes("+") && !text.startsWith("+")) return null;
  let d = text.replace(/\D/g, "");
  if (text.startsWith("+") || d.startsWith("00")) {
    d = d.startsWith("00") ? d.slice(2) : d;
    if (!d.startsWith("90")) return null;
    d = d.slice(2);
  } else if (d.length === 12 && d.startsWith("90")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (/^5\d{9}$/.test(d)) return { number: `90${d}`, mobile: true };
  if (/^[234]\d{9}$/.test(d) || /^850\d{7}$/.test(d)) return { number: `90${d}`, mobile: false };
  return null;
}

/** 90XXXXXXXXXX cep mi (WhatsApp gider) */
const isMobileNumber = (n: string) => /^905\d{9}$/.test(n) || isForeignNumber(n);

const cleanMobile = (value: unknown) => {
  const mobile = strictMobile(value);
  if (!mobile) {
    throw badRequest(
      "Cep numarası 0 5xx xxx xx xx biçiminde tek bir Türkiye cep numarası olmalı. Yabancı numarayı ülke koduyla yazın (ör. +49 176 1234 5678).",
    );
  }
  return mobile;
};
const cleanPhone = (value: unknown) => {
  const phone = strictPhone(value);
  if (!phone) {
    throw badRequest(
      "Numara 0 5xx xxx xx xx (cep) ya da 0 212 xxx xx xx (sabit hat) biçiminde olmalı. Yabancı numarayı ülke koduyla yazın (ör. +49 176 1234 5678).",
    );
  }
  return phone;
};
/** E-posta: isteğe bağlı; boş = yok. Basit biçim kontrolü, küçük harfe çevrilir. */
const cleanEmail = (value: unknown) => {
  if (value === undefined) return undefined;
  const email = typeof value === "string" ? value.trim().toLocaleLowerCase("en-US") : "";
  if (!email) return null;
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw badRequest("E-posta adresi geçersiz (ör. ad@firma.com).");
  }
  return email;
};
const cleanNote = (value: unknown) => {
  if (value === undefined) return undefined;
  const note = typeof value === "string" ? value.trim() : "";
  return note ? note.slice(0, 300) : null;
};

/** Öncelikli kişinin numarasını firmaya uygula (yoksa Excel'deki numara) */
async function syncPrimary(db: Db, firmRef: string, firmId: number, userId: number) {
  const primary = await db.receivableContact.findFirst({
    where: { firmId, isPrimary: true },
    select: { name: true, mobile: true },
  });
  await applyMobileOverride(db, firmRef, primary?.mobile ?? null, userId, primary?.name || undefined);
}

export async function addContact(
  db: Db,
  input: { firmRef: string; name: unknown; mobile: unknown; email?: unknown; note?: unknown; isPrimary?: unknown },
  userId: number,
) {
  const name = cleanName(input.name);
  const phone = cleanPhone(input.mobile);
  const mobile = phone.number;
  const firmId = await firmIdOf(db, input.firmRef);
  const others = await db.receivableContact.findMany({ where: { firmId }, select: { id: true, mobile: true, isPrimary: true } });
  if (others.some((o) => o.mobile === mobile)) throw badRequest("Bu numara bu firmada zaten kayıtlı.");
  let isPrimary = false;
  if (!phone.mobile) {
    // Sabit hat: kayıt olur, WhatsApp gitmez (öncelikli olamaz)
    if (input.isPrimary === true) throw badRequest("Sabit hatta WhatsApp gitmez; öncelikli kişi cep numarası olmalı.");
  } else {
    // İlk cep numarası kendiliğinden öncelikli; başka cep varsa seçim zorunlu (ekranda sorulur)
    const otherMobiles = others.filter((o) => isMobileNumber(o.mobile));
    if (typeof input.isPrimary === "boolean") isPrimary = input.isPrimary;
    else if (otherMobiles.length === 0) isPrimary = true;
    else throw badRequest("Mesaj hangi kişiye gitsin? Öncelikli kişiyi seçin.");
  }
  if (isPrimary) await db.receivableContact.updateMany({ where: { firmId }, data: { isPrimary: false } });
  await db.receivableContact.create({
    data: {
      firmId,
      name,
      mobile,
      email: cleanEmail(input.email) ?? null,
      note: cleanNote(input.note) ?? null,
      isPrimary,
      createdById: userId,
    },
  });
  await db.receivableFirmLog.create({
    data: {
      firmId,
      text: `İletişim kişisi eklendi: ${name}${isPrimary ? " (mesaj buna gidecek)" : phone.mobile ? "" : " (sabit hat)"}`,
      userId,
    },
  });
  await syncPrimary(db, input.firmRef, firmId, userId);
  return getFirmDetail(db, input.firmRef);
}

async function contactWithFirm(db: Db, id: number) {
  const contact = await db.receivableContact.findUnique({
    where: { id },
    select: { id: true, firmId: true, name: true, mobile: true, isPrimary: true, firm: { select: { firmRef: true } } },
  });
  if (!contact) throw new AppError("İletişim kişisi bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
  return contact;
}

export async function contactFirmRef(db: Db, id: number) {
  return (await contactWithFirm(db, id)).firm.firmRef;
}

export async function updateContact(
  db: Db,
  id: number,
  input: { name?: unknown; mobile?: unknown; email?: unknown; note?: unknown; isPrimary?: unknown },
  userId: number,
) {
  const contact = await contactWithFirm(db, id);
  const data: { name?: string; mobile?: string; email?: string | null; note?: string | null } = {};
  const email = cleanEmail(input.email);
  if (email !== undefined) data.email = email;
  if (input.name !== undefined) data.name = cleanName(input.name);
  if (input.mobile !== undefined) {
    const phone = cleanPhone(input.mobile);
    if (!phone.mobile && (contact.isPrimary || input.isPrimary === true)) {
      throw badRequest("Mesajın gittiği kişinin numarası sabit hat olamaz. Önce başka bir kişiyi öncelikli yapın.");
    }
    data.mobile = phone.number;
    const clash = await db.receivableContact.findFirst({
      where: { firmId: contact.firmId, mobile: data.mobile, id: { not: id } },
      select: { id: true },
    });
    if (clash) throw badRequest("Bu numara bu firmada zaten kayıtlı.");
  }
  const note = cleanNote(input.note);
  if (note !== undefined) data.note = note;
  if (input.isPrimary === true && !isMobileNumber(data.mobile ?? contact.mobile)) {
    throw badRequest("Sabit hatta WhatsApp gitmez; öncelikli kişi cep numarası olmalı.");
  }
  if (input.isPrimary === true && !contact.isPrimary) {
    await db.receivableContact.updateMany({ where: { firmId: contact.firmId }, data: { isPrimary: false } });
    await db.receivableContact.update({ where: { id }, data: { ...data, isPrimary: true } });
    await db.receivableFirmLog.create({
      data: { firmId: contact.firmId, text: `Mesaj artık ${data.name ?? contact.name} kişisine gidecek`, userId },
    });
  } else {
    await db.receivableContact.update({ where: { id }, data });
  }
  await syncPrimary(db, contact.firm.firmRef, contact.firmId, userId);
  return getFirmDetail(db, contact.firm.firmRef);
}

export async function deleteContact(db: Db, id: number, userId: number) {
  const contact = await contactWithFirm(db, id);
  const others = (
    await db.receivableContact.findMany({ where: { firmId: contact.firmId, id: { not: id } }, select: { mobile: true } })
  ).filter((o) => isMobileNumber(o.mobile)).length;
  if (contact.isPrimary && others > 0) {
    throw badRequest("Mesajın gideceği kişi bu. Silmeden önce başka bir kişiyi öncelikli yapın.");
  }
  await db.receivableContact.delete({ where: { id } });
  await db.receivableFirmLog.create({
    data: { firmId: contact.firmId, text: `İletişim kişisi silindi: ${contact.name || "isimsiz"}`, userId },
  });
  await syncPrimary(db, contact.firm.firmRef, contact.firmId, userId);
  return getFirmDetail(db, contact.firm.firmRef);
}

/** Hiçbir kişi öncelikli olmasın: mesaj Excel'deki numaraya gider */
export async function useExcelNumber(db: Db, firmRef: string, userId: number) {
  const firm = await db.receivableFirm.findUnique({ where: { firmRef }, select: { id: true } });
  if (firm) {
    await db.receivableContact.updateMany({ where: { firmId: firm.id }, data: { isPrimary: false } });
    await syncPrimary(db, firmRef, firm.id, userId);
  }
  return getFirmDetail(db, firmRef);
}

/** Eski "numara değiştir" isteği: numara kişi olarak eklenir ve öncelikli yapılır */
export async function setPrimaryMobile(db: Db, firmRef: string, rawMobile: string | null, userId: number) {
  if (rawMobile === null) return useExcelNumber(db, firmRef, userId);
  const mobile = cleanMobile(rawMobile);
  const firmId = await firmIdOf(db, firmRef);
  const same = await db.receivableContact.findFirst({ where: { firmId, mobile }, select: { id: true } });
  await db.receivableContact.updateMany({ where: { firmId }, data: { isPrimary: false } });
  if (same) await db.receivableContact.update({ where: { id: same.id }, data: { isPrimary: true } });
  else await db.receivableContact.create({ data: { firmId, name: "", mobile, isPrimary: true, createdById: userId } });
  await syncPrimary(db, firmRef, firmId, userId);
  return getFirmDetail(db, firmRef);
}

/** Excel'e aktarım ve listede gösterim: firma → kişiler (öncelikli önce) */
export async function contactsOfFirms(db: Db) {
  const rows = await db.receivableContact.findMany({
    orderBy: [{ isPrimary: "desc" }, { id: "asc" }],
    select: { name: true, mobile: true, email: true, isPrimary: true, firm: { select: { firmRef: true } } },
  });
  const map = new Map<string, { name: string; mobile: string; email: string | null; isPrimary: boolean }[]>();
  for (const r of rows) {
    const list = map.get(r.firm.firmRef) ?? [];
    list.push({ name: r.name, mobile: r.mobile, email: r.email, isPrimary: r.isPrimary });
    map.set(r.firm.firmRef, list);
  }
  return map;
}

/**
 * Firmaları başka bir Tahsilat Takibi'ne taşı (collector null = DİA'daki değere dön).
 * DİA değişmez; Kokpit'te sonraki Excel yüklemelerinde de yeni değer geçerli olur.
 */
export async function moveFirmsCollector(db: Db, firmRefs: string[], collector: string | null, userId: number) {
  const value = collector === null ? null : collector.trim().replace(/\s+/g, " ");
  if (value !== null && (!value || value.length > 100)) throw badRequest("Tahsilat Takibi değeri geçersiz.");
  const refs = [...new Set(firmRefs)].filter((r) => isFirmRef(r)).slice(0, 5000);
  if (!refs.length) throw badRequest("Taşınacak firma seçin.");
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  const balances = last
    ? await db.receivableBalance.findMany({
        where: { importId: last.id, OR: refs.map((ref) => ({ firmKey: { startsWith: `${ref}|` } })) },
        select: { firmKey: true, title: true, dia: true },
      })
    : [];
  const info = new Map<string, { title: string; dia: string | null }>();
  for (const b of balances) {
    const ref = firmRefOf(b.firmKey);
    if (!info.has(ref)) info.set(ref, { title: b.title, dia: collectorOf(b.dia) });
  }
  let moved = 0;
  for (const ref of refs) {
    const firm = info.get(ref);
    if (!firm) continue;
    // DİA'daki değerle aynıysa taşıma kaydı tutulmaz
    const override = value !== null && firm.dia && collectorKey(firm.dia) === collectorKey(value) ? null : value;
    const row = await db.receivableFirm.upsert({
      where: { firmRef: ref },
      create: { firmRef: ref, title: firm.title, collectorOverride: override },
      update: { collectorOverride: override },
      select: { id: true },
    });
    await db.receivableFirmLog.create({
      data: {
        firmId: row.id,
        text: value
          ? `Tahsilat takibi taşındı: ${firm.dia ?? "boş"} → ${value}`
          : `Tahsilat takibi DİA'daki değere döndü: ${firm.dia ?? "boş"}`,
        userId,
      },
    });
    moved++;
  }
  return moved;
}

/* ---------- Firma notları ---------- */

const cleanNoteText = (value: unknown) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw badRequest("Notu yazın.");
  if (text.length > 4000) throw badRequest("Not en fazla 4.000 karakter olabilir.");
  return text;
};

export async function addNote(db: Db, firmRef: string, text: unknown, userId: number) {
  const firmId = await firmIdOf(db, firmRef);
  await db.receivableNote.create({ data: { firmId, text: cleanNoteText(text), userId } });
  return getFirmDetail(db, firmRef);
}

async function noteWithFirm(db: Db, id: number) {
  const note = await db.receivableNote.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, userId: true, firm: { select: { firmRef: true } } },
  });
  if (!note) throw new AppError("Not bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
  return note;
}

export async function noteFirmRef(db: Db, id: number) {
  return (await noteWithFirm(db, id)).firm.firmRef;
}

/** Notu yalnız yazan düzeltir; "Tüm tahsilatları gör" yetkisi olan silebilir */
export async function updateNote(db: Db, id: number, text: unknown, userId: number) {
  const note = await noteWithFirm(db, id);
  if (note.userId !== userId) {
    throw new AppError("Yalnız kendi notunuzu düzeltebilirsiniz.", { statusCode: HTTP_STATUS.FORBIDDEN, code: "FORBIDDEN" });
  }
  await db.receivableNote.update({ where: { id }, data: { text: cleanNoteText(text) } });
  return getFirmDetail(db, note.firm.firmRef);
}

export async function deleteNote(db: Db, id: number, user: AccessUser) {
  const note = await noteWithFirm(db, id);
  if (note.userId !== user.id && !user.permissions.includes(VIEW_ALL)) {
    throw new AppError("Yalnız kendi notunuzu silebilirsiniz.", { statusCode: HTTP_STATUS.FORBIDDEN, code: "FORBIDDEN" });
  }
  await db.receivableNote.update({ where: { id }, data: { deletedAt: new Date() } });
  return getFirmDetail(db, note.firm.firmRef);
}

/** Listede ve Excel'de: firmanın son notu */
export async function lastNotesOfFirms(db: Db) {
  const rows = await db.receivableNote.findMany({
    where: { deletedAt: null },
    // En yeni not önce: tarihe göre (Excel'den aktarılan eski notların id'si büyük olabilir)
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      text: true,
      createdAt: true,
      firm: { select: { firmRef: true } },
      user: { select: { firstName: true, lastName: true } },
    },
  });
  const map = new Map<string, { text: string; at: string; user: string | null; count: number }>();
  for (const r of rows) {
    const existing = map.get(r.firm.firmRef);
    if (existing) {
      existing.count++;
      continue;
    }
    map.set(r.firm.firmRef, {
      text: r.text.length > 500 ? `${r.text.slice(0, 500)}…` : r.text,
      at: r.createdAt.toISOString(),
      user: r.user ? `${r.user.firstName} ${r.user.lastName}`.trim() : "Kokpit (otomatik)",
      count: 1,
    });
  }
  return map;
}
