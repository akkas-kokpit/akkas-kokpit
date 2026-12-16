/**
 * Cari Borçlar: veri kontrolü (YALNIZ OKUR, hiçbir şey yazmaz).
 *
 *   npx tsx src/scripts/cari-borclar-kontrol.ts
 *   Sunucuda: docker exec akkas-kokpit-prod-backend node dist/scripts/cari-borclar-kontrol.js
 *
 * Gözden kaçabilecek durumları sayar ve her biri için birkaç örnek firma yazar:
 * yükleme toplamları, eski taşınan satırlar, fatura toplamı ≠ bakiye, eşleşmemiş tahsilat,
 * numarasız borçlular, iletişim kişisi, tahsilat atamaları, kimseye atanmamış firmalar,
 * yetkisi olup firma göremeyecek kişiler, eşleşmeyen WhatsApp cevapları, gönderim engelleri.
 */
import { prisma } from "../config/env.js";

const SAMPLE = 8;
const money = (n: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(n) + " TL";
const refOf = (firmKey: string) => firmKey.split("|")[0];
const key = (v: string) => v.trim().replace(/\s+/g, " ").toLocaleUpperCase("tr-TR");

let warnings = 0;
function section(title: string) {
  console.log(`\n=== ${title} ===`);
}
function ok(text: string) {
  console.log(`  ✓ ${text}`);
}
function warn(text: string, samples: string[] = []) {
  warnings++;
  console.log(`  ! ${text}`);
  for (const s of samples.slice(0, SAMPLE)) console.log(`      - ${s}`);
  if (samples.length > SAMPLE) console.log(`      … ve ${samples.length - SAMPLE} tane daha`);
}

type Invoice = { type?: string; amount?: number | null; paid?: number | null; left?: number };
type Dia = { collector?: string | null; yearCollected?: number | null };

async function main() {
  const last = await prisma.receivableImport.findFirst({
    orderBy: { id: "desc" },
    select: { id: true, fileName: true, createdAt: true },
  });
  if (!last) {
    console.log("Henüz bakiye yüklemesi yok.");
    return;
  }

  section("Son yükleme");
  const rows = await prisma.receivableBalance.findMany({
    where: { importId: last.id },
    select: {
      firmKey: true,
      title: true,
      unit: true,
      code: true,
      mobile: true,
      balance: true,
      missing: true,
      confirmedAt: true,
      invoices: true,
      dia: true,
    },
  });
  const fresh = rows.filter((r) => !r.missing);
  const debtors = fresh.filter((r) => Number(r.balance) > 0);
  const total = debtors.reduce((t, r) => t + Number(r.balance), 0);
  console.log(`  Dosya: ${last.fileName} · ${last.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}`);
  console.log(`  Bu dosyadan okunan: ${fresh.length} satır, ${debtors.length} borçlu, toplam ${money(total)}`);
  console.log("  → Bu toplamı DİA raporunun alt toplamıyla karşılaştırın.");
  const units = new Map<string, { firms: number; total: number }>();
  for (const r of debtors) {
    const u = units.get(r.unit ?? "(grup şirketi yok)") ?? { firms: 0, total: 0 };
    u.firms++;
    u.total += Number(r.balance);
    units.set(r.unit ?? "(grup şirketi yok)", u);
  }
  for (const [u, s] of units) console.log(`    ${u}: ${s.firms} borçlu, ${money(s.total)}`);

  section("Eski yüklemeden taşınan satırlar (\"son yüklemede yok\")");
  const carried = rows.filter((r) => r.missing && !r.confirmedAt && Number(r.balance) > 0);
  if (!carried.length) ok("Yok.");
  else {
    const freshRefs = new Set(fresh.map((r) => refOf(r.firmKey)));
    const dup = carried.filter((r) => freshRefs.has(refOf(r.firmKey)));
    warn(
      `${carried.length} satır kontrol bekliyor (toplam ${money(carried.reduce((t, r) => t + Number(r.balance), 0))}).`,
      carried.map((r) => `${r.title} · ${r.unit ?? "grup şirketi yok"} · ${money(Number(r.balance))}`),
    );
    if (dup.length) {
      warn(
        `${dup.length} tanesi aynı firmanın bu dosyada da olan başka bir satırı: büyük ihtimalle Excel bir kez grup şirketi seçilmeden yüklenmiş.`,
        dup.map((r) => `${r.title} · eski satır: ${r.unit ?? "grup şirketi yok"}`),
      );
    }
  }

  section("Fatura toplamı ile bakiye (DİA ayrıntılı liste)");
  const withInvoices = fresh.filter((r) => Array.isArray(r.invoices) && (r.invoices as Invoice[]).length);
  if (!withInvoices.length) ok("Bu yüklemede fatura ayrıntısı yok (özet liste).");
  else {
    const mismatch = withInvoices
      .map((r) => ({
        r,
        sum: (r.invoices as Invoice[]).reduce((t, i) => t + (i.left ?? 0), 0),
      }))
      .filter(({ r, sum }) => Math.abs(sum - Number(r.balance)) > 1);
    if (!mismatch.length) ok(`${withInvoices.length} firmada açık fatura toplamı bakiyeyle tutuyor.`);
    else
      warn(
        `${mismatch.length} firmada açık faturaların toplamı bakiyeyle tutmuyor (avans, yakın vadeli ya da eksik satır olabilir).`,
        mismatch.map(({ r, sum }) => `${r.title} · bakiye ${money(Number(r.balance))} · faturalar ${money(sum)}`),
      );

    const unmatched = withInvoices.filter((r) => {
      const dia = r.dia as Dia | null;
      const inv = r.invoices as Invoice[];
      return (dia?.yearCollected ?? 0) > 0 && inv.every((i) => !i.paid);
    });
    if (!unmatched.length) ok("Yıl içi tahsilatı olan firmalarda tahsilatlar faturalarla eşleşmiş görünüyor.");
    else
      warn(
        `${unmatched.length} firma bu yıl ödeme yapmış ama hiçbir faturada "Tahsil Edilen" yok: DİA'da tahsilat faturalarla eşleştirilmemiş, takvim kırmızı görünür.`,
        unmatched.map((r) => `${r.title} · yıl içi tahsil ${money((r.dia as Dia).yearCollected ?? 0)}`),
      );
  }

  section("Cep numarası ve iletişim kişileri");
  const debtorRefs = new Map<string, (typeof debtors)[number]>();
  for (const r of debtors) if (!debtorRefs.has(refOf(r.firmKey))) debtorRefs.set(refOf(r.firmKey), r);
  const noMobile = [...debtorRefs.values()].filter((r) => !debtors.some((d) => refOf(d.firmKey) === refOf(r.firmKey) && d.mobile));
  if (!noMobile.length) ok("Bütün borçluların cep numarası var.");
  else warn(`${noMobile.length} borçlu firmanın cep numarası yok (mesaj gidemez).`, noMobile.map((r) => `${r.title} · ${r.code ?? ""}`));

  const firms = await prisma.receivableFirm.findMany({
    select: {
      firmRef: true,
      title: true,
      mobileOverride: true,
      assigneeId: true,
      collectorOverride: true,
      contacts: { select: { name: true, isPrimary: true } },
    },
  });
  const noPrimary = firms.filter((f) => f.contacts.length > 0 && !f.contacts.some((c) => c.isPrimary));
  if (noPrimary.length)
    console.log(`  · ${noPrimary.length} firmada iletişim kişisi var ama öncelikli yok (mesaj Excel'deki numaraya gider).`);
  const unnamed = firms.filter((f) => f.contacts.some((c) => !c.name));
  if (unnamed.length)
    warn(`${unnamed.length} firmada adı girilmemiş iletişim kişisi var (eski "numara değiştir" kayıtları).`, unnamed.map((f) => f.title));
  const overrideNoContact = firms.filter((f) => f.mobileOverride && !f.contacts.some((c) => c.isPrimary));
  if (overrideNoContact.length)
    warn(`${overrideNoContact.length} firmada Kokpit numarası var ama öncelikli kişi yok (tutarsız).`, overrideNoContact.map((f) => f.title));
  if (!noPrimary.length && !unnamed.length && !overrideNoContact.length) ok("İletişim kişileri tutarlı.");

  section("Tahsilat atamaları");
  const assignments = await prisma.receivableCollectorAssignment.findMany({
    select: { collector: true, user: { select: { firstName: true, lastName: true, isActive: true } } },
  });
  const assigned = new Map(assignments.map((a) => [key(a.collector), a.user]));
  const byFirm = new Map(firms.map((f) => [f.firmRef, f]));
  const collectors = new Map<string, { name: string; firms: number; total: number }>();
  const nobody: string[] = [];
  for (const [ref, r] of debtorRefs) {
    const firm = byFirm.get(ref);
    const c = (firm?.collectorOverride ?? (r.dia as Dia | null)?.collector ?? "").trim();
    const s = collectors.get(key(c)) ?? { name: c || "(boş)", firms: 0, total: 0 };
    s.firms++;
    s.total += Number(r.balance);
    collectors.set(key(c), s);
    if (!firm?.assigneeId && !(c && assigned.has(key(c)))) nobody.push(`${r.title} · tahsilat: ${c || "boş"}`);
  }
  for (const [k, s] of [...collectors].sort((a, b) => a[1].name.localeCompare(b[1].name, "tr", { numeric: true }))) {
    const u = assigned.get(k);
    console.log(
      `    ${s.name}: ${s.firms} firma, ${money(s.total)} → ${u ? `${u.firstName} ${u.lastName}${u.isActive ? "" : " (PASİF KULLANICI)"}` : "atanmamış"}`,
    );
  }
  const passive = assignments.filter((a) => !a.user.isActive);
  if (passive.length) warn(`${passive.length} tahsilat pasif bir kullanıcıya atanmış.`, passive.map((a) => a.collector));
  if (nobody.length) warn(`${nobody.length} borçlu firma kimseye atanmamış (yalnız "tüm firmaları gör" yetkisi olan görür).`, nobody);
  else ok("Bütün borçlu firmaların bir sorumlusu var.");
  const moved = firms.filter((f) => f.collectorOverride);
  if (moved.length) console.log(`  · ${moved.length} firma Kokpit'te başka tahsilata taşınmış.`);

  section("Yetkiler");
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      extraPermissions: { select: { permission: true } },
      roleAssignments: { select: { role: { select: { permissions: { select: { permission: true } } } } } },
    },
  });
  const perms = (u: (typeof users)[number]) =>
    new Set([
      ...u.extraPermissions.map((p) => p.permission),
      ...u.roleAssignments.flatMap((r) => r.role.permissions.map((p) => p.permission)),
    ]);
  const assigneeIds = new Set([
    ...firms.map((f) => f.assigneeId).filter((id): id is number => id !== null),
    ...(await prisma.receivableCollectorAssignment.findMany({ select: { userId: true } })).map((a) => a.userId),
  ]);
  const lines: string[] = [];
  const empty: string[] = [];
  for (const u of users) {
    const p = perms(u);
    if (!p.has("receivables:view")) continue;
    const name = `${u.firstName} ${u.lastName}`;
    lines.push(
      `${name}: ${p.has("receivables:view-all") ? "tüm firmalar" : "kendine atananlar"}` +
        `${p.has("receivables:send") ? " · WhatsApp" : ""}${p.has("receivables:manage") ? " · ayar" : ""}${p.has("receivables:import") ? " · Excel" : ""}`,
    );
    if (!p.has("receivables:view-all") && !assigneeIds.has(u.id)) empty.push(name);
  }
  console.log("  (Kişiye ya da role verilen yetkiler; ekip rolleri bu listede yok)");
  for (const l of lines) console.log(`    ${l}`);
  if (empty.length) warn(`${empty.length} kişi sayfayı açabilir ama kendisine hiç firma atanmamış (boş liste görür).`, empty);

  section("WhatsApp");
  const [orphan, pending, blocks, failed] = await Promise.all([
    prisma.receivableReply.count({ where: { firmId: null } }),
    prisma.receivableReply.count({ where: { handledAt: null, firmId: { not: null } } }),
    prisma.receivableSendBlock.count({ where: { clearedAt: null, until: { gt: new Date() } } }),
    prisma.receivableMessage.count({ where: { status: "FAILED", sentAt: { gt: new Date(Date.now() - 7 * 86_400_000) } } }),
  ]);
  console.log(`  İşlenmemiş cevap: ${pending}`);
  if (orphan) warn(`${orphan} cevap hiçbir firmaya eşleşmedi (numara listede yok ya da değişmiş).`);
  if (blocks) warn(`${blocks} aktif gönderim engeli var (Meta durdurmuş).`);
  if (failed) warn(`Son 7 günde ${failed} mesaj iletilemedi.`);
  if (!orphan && !blocks && !failed) ok("Sorun görünmüyor.");

  console.log(`\nToplam ${warnings} uyarı. Bu betik hiçbir şeyi değiştirmedi.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
