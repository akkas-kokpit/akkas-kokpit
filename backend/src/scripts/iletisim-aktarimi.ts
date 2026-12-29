/**
 * DİA cari kartlarındaki iletişim bilgilerini firmaların kişi listesine aktarma (bir kerelik, 29 Aralık 2026).
 * Kişiler Kokpit'te firma kaydının "görüşülen kişiler" listesine yazılır: müşteri ziyareti, Check-Up ve
 * teklif formlarında öneri olarak, Cari Borçlar → İletişim'de "Cari kart ve ziyaretler" altında görünür.
 *
 *   1) Analiz (HİÇBİR ŞEY DEĞİŞMEZ): kişi başına bir satırlık analiz dosyası yazar.
 *        npx tsx src/scripts/iletisim-aktarimi.ts <dia.xlsx>
 *        Sunucuda: docker exec akkas-kokpit-prod-backend node dist/scripts/iletisim-aktarimi.js /tmp/iletisim.xlsx
 *        → /tmp/iletisim-analiz.xlsx (yanına). "İşlensin mi" sütunu E/H dolu gelir; isterseniz değiştirin.
 *   2) Uygulama: analiz dosyasındaki "E" satırlarını yazar (tek işlem; hata olursa hiçbir şey yazılmaz).
 *        ... iletisim-aktarimi.js --uygula /tmp/iletisim-analiz.xlsx
 *      İki kez çalıştırmak güvenli: aynı adlı kişi firmada varsa tekrar eklenmez.
 *
 * Kurallar (kullanıcı kararı 29 Aralık):
 * - Firma: Grup Şirket Adı + Cari Kodu (Cari Aktarımı'nın yazdığı CustomerCode ya da Cari Borçlar'ın
 *   bakiye listesindeki eşleşmesi). Kokpit'te yoksa (karar 29 Aralık): aynı ünvanlı tek firma varsa o firmaya
 *   cari kodu bağlanır, yoksa firma kaydı (CARI, yalnız ünvan + grup şirketi + cari kodu) açılır. Sonra Cari
 *   Aktarımı aynı kodla eşleşip vergi no / adres gibi boş bilgileri doldurur.
 * - Kokpit'teki kişiler her zaman öncelikli: aynı adlı kişi ya da aynı numara / e-posta firmada varsa
 *   Excel'deki eklenmez ("H"); var olan kişi değiştirilmez, hiçbir kişi silinmez.
 * - Sütunlar: "… (Adı Soyadı | Görev)" sütunu + hemen sağındaki numara / e-posta sütunu bir kişi.
 *   Firmanın genel E-Posta / Telefon 1 / Telefon 2 / Cep Tel sütunları "Firma (genel)" adlı tek kişi.
 *   Excel'de "Telefon 1" iki kez geçer: ilki firmanın, "(Adı Soyadı | Görev)" sütununun sağındaki kişinin.
 * - Aynı firmada aynı adla birden çok sütun varsa tek kişide birleşir (telefonları ve e-postası).
 * - Kişilerin "son görüşme" tarihi eski (2000) yazılır: ziyaret / Check-Up'ta görüşülen kişiler formlarda
 *   hep önde kalır; kişisi olmayan firmada önce DİA'daki yetkili gelir.
 * - "Contact Notlar" yalnız analizde gösterilir, hiçbir yere yazılmaz.
 */
import path from "node:path";

import ExcelJS from "exceljs";

import { prisma } from "../config/env.js";
import { knownCodeUnits, unitOfCode } from "../services/cari-code-units.js";
import { companyKey, personKey } from "../services/customer-registry.js";
import { codeRefOf } from "../services/receivable-import.service.js";
import { codeIndexKey, codeKeyOf, unitKeyOf } from "../utils/cari-code.js";
import {
  buildCustomerSearchText,
  normalizeSearch,
} from "../utils/customer-search.js";

const APPLY = process.argv.includes("--uygula");
const file = process.argv.slice(2).find((a) => !a.startsWith("--"));

const cellText = (cell: ExcelJS.Cell) =>
  String(cell.text ?? "")
    .replace(/\s+/g, " ")
    .trim();

/* ---------------- Numara / e-posta ---------------- */

/** "0532 123 45 67 / 0212…" → ["05321234567", "02121234567"]; okunamayan parçalar ayrı döner */
function phonesOf(text: string): { ok: string[]; bad: string[] } {
  const ok: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/[\n;,/|]+|\s-\s|\s{2,}/)) {
    const piece = raw.trim();
    if (!piece) continue;
    let digits = piece.replace(/\D/g, "");
    if (!digits) continue;
    if (digits.startsWith("0090")) digits = digits.slice(4);
    else if (digits.length === 12 && digits.startsWith("90"))
      digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith("0"))
      digits = digits.slice(1);
    if (digits.length === 10 && /^[2-5]/.test(digits)) ok.push(`0${digits}`);
    else bad.push(piece);
  }
  return { ok: [...new Set(ok)], bad };
}

/** "05321234567" → "0532 123 45 67" */
const showPhone = (p: string) =>
  `${p.slice(0, 4)} ${p.slice(4, 7)} ${p.slice(7, 9)} ${p.slice(9)}`;

function emailsOf(text: string): { ok: string[]; bad: string[] } {
  const ok: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/[\s;,]+/)) {
    const piece = raw.trim().replace(/^mailto:/i, "");
    if (!piece) continue;
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(piece))
      ok.push(piece.toLocaleLowerCase("en-US"));
    else bad.push(piece);
  }
  return { ok: [...new Set(ok)], bad };
}

/** Kayıttaki telefon yazısından bütün numaralar (karşılaştırma için) */
const phoneKeys = (text: string | null) => (text ? phonesOf(text).ok : []);

/* ---------------- Excel başlıkları ---------------- */

type Kind = "yetkili" | "cep" | "telefon" | "eposta";
type PairColumn = { label: number; value: number; kind: Kind; header: string };
type Layout = {
  code: number;
  title: number | null;
  unit: number;
  note: number | null;
  general: { col: number; type: "phone" | "email"; header: string }[];
  pairs: PairColumn[];
};

function readLayout(row: ExcelJS.Row): Layout {
  const headers: { col: number; raw: string; key: string }[] = [];
  row.eachCell({ includeEmpty: false }, (cell, col) => {
    const raw = cellText(cell);
    headers.push({ col, raw, key: normalizeSearch(raw) });
  });
  const used = new Set<number>();
  const pairs: PairColumn[] = [];
  for (const h of headers) {
    if (!h.key.includes("adi soyadi")) continue;
    const kind: Kind = h.key.startsWith("yetkili")
      ? "yetkili"
      : h.key.includes("e posta") ||
          h.key.includes("eposta") ||
          h.key.includes("mail")
        ? "eposta"
        : h.key.includes("cep")
          ? "cep"
          : "telefon";
    pairs.push({
      label: h.col,
      value: h.col + 1,
      kind,
      header: h.raw.replace(/\s*\(.*$/, ""),
    });
    used.add(h.col);
    used.add(h.col + 1);
  }
  const find = (...keys: string[]) =>
    headers.find((h) => !used.has(h.col) && keys.includes(h.key))?.col ?? null;
  const code = find("cari kodu", "cari kart kodu", "cari kod");
  const unit = find(
    "grup sirket adi",
    "grup sirketi",
    "grup sirket",
    "firma adi",
  );
  if (!code || !unit) {
    throw new Error(
      `"Cari Kodu" ve "Grup Şirket Adı" sütunları bulunamadı. Başlıklar: ${headers.map((h) => h.raw).join(" · ")}`,
    );
  }
  const general: Layout["general"] = [];
  for (const h of headers) {
    if (used.has(h.col)) continue;
    if (["e posta", "eposta", "e mail"].includes(h.key))
      general.push({ col: h.col, type: "email", header: h.raw });
    else if (
      [
        "telefon 1",
        "telefon 2",
        "telefon",
        "cep tel",
        "cep telefonu",
        "cep",
      ].includes(h.key)
    )
      general.push({ col: h.col, type: "phone", header: h.raw });
  }
  return {
    code,
    unit,
    title: find("unvan", "cari unvan", "cari unvani"),
    note: find("contact notlar", "notlar", "not"),
    general,
    pairs,
  };
}

/* ---------------- Analiz ---------------- */

type Person = {
  name: string;
  role: string | null;
  phones: string[];
  emails: string[];
  bad: string[];
  columns: string[];
  /** Formlarda sıra: küçük önce */
  order: number;
};

const KIND_ORDER: Record<Kind, number> = {
  yetkili: 0,
  cep: 1,
  telefon: 2,
  eposta: 3,
};
const GENERAL_NAME = "Firma (genel)";

async function analyse(input: string) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(input);
  const sheet = book.worksheets[0];
  const layout = readLayout(sheet.getRow(1));
  console.log(
    `Sütunlar: ${layout.pairs.length} kişi sütunu, ${layout.general.length} genel numara/e-posta sütunu` +
      `${layout.note ? ", Contact Notlar" : ""}.`,
  );

  // Firma bulma: 1) Cari Aktarımı'nın kaydettiği kod (CustomerCode), 2) Cari Borçlar'ın bakiye
  // listelerinde cari koduyla bağladığı Kokpit firması (ReceivableBalance.customerId; en yeni yükleme)
  const [codes, balances, known] = await Promise.all([
    prisma.customerCode.findMany({
      select: { unitKey: true, code: true, customerId: true },
    }),
    prisma.receivableBalance.findMany({
      where: { customerId: { not: null }, firmKey: { startsWith: "k:" } },
      orderBy: { id: "desc" },
      select: { firmKey: true, customerId: true },
    }),
    knownCodeUnits(prisma),
  ]);
  const byCode = new Map(
    codes.map((c) => [`${c.unitKey}|${c.code}`, c.customerId]),
  );
  const byRef = new Map<string, number>();
  for (const b of balances) {
    const ref = b.firmKey.split("|")[0];
    if (!byRef.has(ref)) byRef.set(ref, b.customerId!);
  }
  // Birleştirilmiş firma → asıl firma
  const merged = new Map(
    (
      await prisma.customer.findMany({
        where: { mergedIntoId: { not: null } },
        select: { id: true, mergedIntoId: true },
      })
    ).map((c) => [c.id, c.mergedIntoId!]),
  );
  const findCustomer = (unit: string, code: string) => {
    const id =
      byCode.get(codeIndexKey(unit, code)) ??
      byRef.get(codeRefOf(unit, code)) ??
      null;
    return id ? (merged.get(id) ?? id) : null;
  };
  let byBalance = 0;

  // Firma (customer) → kişiler (Excel'de aynı firma birden çok satırda olabilir: birleşir)
  type FirmBlock = {
    customerId: number | null;
    /** Kokpit'te yoksa: aynı ünvanlı firma (koda bağlanır) ya da yeni firma */
    action: "" | "link" | "create";
    unit: string;
    code: string;
    title: string;
    notes: string[];
    persons: Map<string, Person>;
  };
  const blocks = new Map<string, FirmBlock>();
  let rows = 0;
  sheet.eachRow((row, n) => {
    if (n === 1) return;
    const code = cellText(row.getCell(layout.code));
    if (!code) return;
    rows++;
    // Grup şirketi: kayıtlı koddan (boş / farklı yazılsa da), yoksa Excel'deki
    const unit =
      unitOfCode(known, code)?.unit ?? cellText(row.getCell(layout.unit));
    const customerId = findCustomer(unit, code);
    if (customerId && !byCode.has(codeIndexKey(unit, code))) byBalance++;
    const key = customerId ? `c${customerId}` : `x${codeIndexKey(unit, code)}`;
    const block: FirmBlock = blocks.get(key) ?? {
      customerId,
      action: "",
      unit,
      code,
      title: layout.title ? cellText(row.getCell(layout.title)) : "",
      notes: [],
      persons: new Map(),
    };
    blocks.set(key, block);
    const note = layout.note ? cellText(row.getCell(layout.note)) : "";
    if (note && !block.notes.includes(note)) block.notes.push(note);

    const add = (
      name: string,
      role: string | null,
      value: string,
      type: "phone" | "email",
      column: string,
      order: number,
    ) => {
      const parsed = type === "phone" ? phonesOf(value) : emailsOf(value);
      if (!parsed.ok.length && !parsed.bad.length) return;
      const k = personKey(name) || name;
      const p = block.persons.get(k) ?? {
        name,
        role,
        phones: [],
        emails: [],
        bad: [],
        columns: [],
        order,
      };
      if (!p.role && role) p.role = role;
      p.order = Math.min(p.order, order);
      const list: string[] = type === "phone" ? p.phones : p.emails;
      for (const v of parsed.ok) if (!list.includes(v)) list.push(v);
      p.bad.push(...parsed.bad);
      if (!p.columns.includes(column)) p.columns.push(column);
      block.persons.set(k, p);
    };

    layout.pairs.forEach((pair, i) => {
      const value = cellText(row.getCell(pair.value));
      if (!value) return;
      const label = cellText(row.getCell(pair.label));
      const [rawName, ...rest] = label.split("|");
      let name = (rawName ?? "").trim();
      const role =
        rest.join("|").trim() || (pair.kind === "yetkili" ? "Yetkili" : null);
      if (!name) {
        // İsimsiz numara: görevi varsa onunla, yoksa numarasıyla ayrı kişi
        const first =
          pair.kind === "eposta"
            ? emailsOf(value).ok[0]
            : phonesOf(value).ok[0];
        name =
          role && role !== "Yetkili"
            ? `${role} (isimsiz)`
            : `İsimsiz · ${first ? (pair.kind === "eposta" ? first : showPhone(first)) : value}`;
      }
      add(
        name,
        role,
        value,
        pair.kind === "eposta" ? "email" : "phone",
        pair.header,
        KIND_ORDER[pair.kind] * 100 + i,
      );
    });
    for (const g of layout.general) {
      const value = cellText(row.getCell(g.col));
      if (value) add(GENERAL_NAME, "Genel", value, g.type, g.header, 1000);
    }
  });

  // Kokpit'te olmayan firma: aynı ünvanlı tek firma (birleştirilmemiş) → koda bağlanır, yoksa yeni firma
  const missing = [...blocks.values()].filter((b) => !b.customerId);
  if (missing.length) {
    const all = await prisma.customer.findMany({
      where: { mergedIntoId: null },
      select: { id: true, name: true },
    });
    const byName = new Map<string, number[]>();
    for (const c of all) {
      const k = companyKey(c.name);
      if (k) byName.set(k, [...(byName.get(k) ?? []), c.id]);
    }
    for (const b of missing) {
      const same = b.title ? (byName.get(companyKey(b.title)) ?? []) : [];
      if (same.length === 1) {
        b.customerId = same[0];
        b.action = "link";
      } else {
        b.action = b.title ? "create" : "";
      }
    }
  }

  // Kokpit'teki kişiler
  const ids = [...blocks.values()].flatMap((b) =>
    b.customerId ? [b.customerId] : [],
  );
  const [existing, customers] = await Promise.all([
    prisma.customerContact.findMany({
      where: { customerId: { in: ids } },
      select: {
        customerId: true,
        fullName: true,
        matchKey: true,
        phone: true,
        email: true,
      },
    }),
    prisma.customer.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    }),
  ]);
  const titleOf = new Map(customers.map((c) => [c.id, c.name]));
  const existingOf = new Map<number, typeof existing>();
  for (const c of existing)
    existingOf.set(c.customerId, [...(existingOf.get(c.customerId) ?? []), c]);

  // Analiz dosyası
  const out = new ExcelJS.Workbook();
  const ws = out.addWorksheet("Analiz", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  ws.columns = [
    { header: "Firma no", key: "customerId", width: 9 },
    { header: "Grup şirketi", key: "unit", width: 12 },
    { header: "Cari kodu", key: "code", width: 15 },
    { header: "Firma", key: "title", width: 40 },
    { header: "Firma işlemi", key: "action", width: 16 },
    { header: "Kişi", key: "name", width: 28 },
    { header: "Görev", key: "role", width: 18 },
    { header: "Telefon", key: "phone", width: 34 },
    { header: "E-posta", key: "email", width: 32 },
    { header: "Excel sütunu", key: "columns", width: 28 },
    { header: "Karar", key: "decision", width: 44 },
    { header: "İşlensin mi (E/H)", key: "apply", width: 10 },
    { header: "Kokpit'teki kişiler", key: "current", width: 40 },
    { header: "Contact Notlar (yazılmaz)", key: "notes", width: 40 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: "A1", to: "N1" };

  const count = {
    firms: 0,
    notFound: 0,
    link: 0,
    create: 0,
    add: 0,
    sameName: 0,
    samePhone: 0,
    unreadable: 0,
    firmsAdded: new Set<number>(),
  };
  for (const block of [...blocks.values()].sort((a, b) =>
    a.title.localeCompare(b.title, "tr"),
  )) {
    count.firms++;
    const current = block.customerId
      ? (existingOf.get(block.customerId) ?? [])
      : [];
    const currentText = current
      .map((c) => [c.fullName, c.phone, c.email].filter(Boolean).join(" · "))
      .join("\n");
    const names = new Set(current.map((c) => c.matchKey));
    const phones = new Map(
      current.flatMap((c) =>
        phoneKeys(c.phone).map((p) => [p, c.fullName] as const),
      ),
    );
    const emails = new Map(
      current.flatMap((c) =>
        c.email
          ? emailsOf(c.email).ok.map((e) => [e, c.fullName] as const)
          : [],
      ),
    );
    const persons = [...block.persons.values()].sort(
      (a, b) => a.order - b.order,
    );
    if (block.action === "link") count.link++;
    else if (block.action === "create") count.create++;
    else if (!block.customerId) count.notFound++;
    if (!persons.length) continue;
    persons.forEach((p, i) => {
      let decision: string;
      let apply: "E" | "H" = "H";
      const dupPhone = p.phones.find((x) => phones.has(x));
      const dupEmail = p.emails.find((x) => emails.has(x));
      const firmNote =
        block.action === "link"
          ? " · firma aynı ünvanla bulundu, cari kodu bağlanacak"
          : block.action === "create"
            ? " · firma Kokpit'te yok, firma kaydı açılacak"
            : "";
      if (!block.customerId && block.action !== "create") {
        decision = "Firma bulunamadı (cari kodu Kokpit'te yok, ünvan da yok)";
      } else if (names.has(personKey(p.name))) {
        decision = "Kokpit'te aynı adlı kişi var, Kokpit'teki kalır";
        count.sameName++;
      } else if (dupPhone || dupEmail) {
        decision = `Bu ${dupPhone ? "numara" : "e-posta"} Kokpit'te var (${dupPhone ? phones.get(dupPhone) : emails.get(dupEmail!)})`;
        count.samePhone++;
      } else if (!p.phones.length && !p.emails.length) {
        decision = `Numara okunamadı: ${p.bad.join(", ")}`;
        count.unreadable++;
      } else {
        decision =
          (p.bad.length
            ? `Eklenecek (okunamayan kısım atlanır: ${p.bad.join(", ")})`
            : "Eklenecek") + firmNote;
        apply = "E";
        count.add++;
        count.firmsAdded.add(block.customerId ?? -count.firms);
      }
      ws.addRow({
        customerId: block.customerId ?? "",
        unit: block.unit,
        code: block.code,
        title:
          (block.customerId && titleOf.get(block.customerId)) || block.title,
        action:
          block.action === "link"
            ? "Koda bağla"
            : block.action === "create"
              ? "Yeni firma"
              : "",
        name: p.name,
        role: p.role ?? "",
        phone: p.phones.map(showPhone).join(" / "),
        email: p.emails.join(", "),
        columns: p.columns.join(", "),
        decision,
        apply,
        current: i === 0 ? currentText : "",
        notes: i === 0 ? block.notes.join("\n") : "",
      });
    });
  }
  ws.getColumn("current").alignment = { wrapText: true, vertical: "top" };
  ws.getColumn("notes").alignment = { wrapText: true, vertical: "top" };

  const summary = out.addWorksheet("Özet");
  summary.columns = [{ width: 52 }, { width: 12 }];
  summary.addRows([
    ["Excel satırı", rows],
    ["Firma (birleşmiş)", count.firms],
    ["Kokpit'te yok, aynı ünvanla bulunup cari kodu bağlanacak", count.link],
    ["Kokpit'te yok, firma kaydı açılacak", count.create],
    ["Bulunamayan (ünvanı da yok)", count.notFound],
    ["Eklenecek kişi (E)", count.add],
    ["Kişi eklenecek firma", count.firmsAdded.size],
    ["Atlanacak: Kokpit'te aynı adlı kişi var", count.sameName],
    ["Atlanacak: numara / e-posta Kokpit'te var", count.samePhone],
    ["Atlanacak: numara okunamadı", count.unreadable],
  ]);

  const target = path.join(
    path.dirname(input),
    `${path.basename(input, path.extname(input))}-analiz.xlsx`,
  );
  await out.xlsx.writeFile(target);
  console.log(
    [
      `Excel satırı: ${rows} · firma: ${count.firms}`,
      `Firma bulma: Cari Aktarımı kodu ${count.firms - byBalance - count.link - count.create - count.notFound} · Cari Borçlar eşleşmesi ${byBalance}`,
      `Kokpit'te olmayan: aynı ünvanla bulunup koda bağlanacak ${count.link} · yeni firma açılacak ${count.create} · ünvanı olmayan ${count.notFound}`,
      `Eklenecek kişi: ${count.add} (${count.firmsAdded.size} firma)`,
      `Atlanacak: aynı ad ${count.sameName} · aynı numara/e-posta ${count.samePhone} · okunamayan ${count.unreadable}`,
      `Analiz dosyası: ${target}`,
      `Hiçbir şey yazılmadı. Kontrol edip "--uygula ${target}" ile çalıştırın.`,
    ].join("\n"),
  );
}

/* ---------------- Uygulama ---------------- */

/** Formlarda ziyaret / Check-Up kişileri önde kalsın: DİA kişileri eski tarihli */
const BASE = Date.UTC(2000, 0, 1);

async function apply(input: string) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(input);
  const ws = book.getWorksheet("Analiz") ?? book.worksheets[0];
  const head = new Map<string, number>();
  ws.getRow(1).eachCell((cell, col) =>
    head.set(normalizeSearch(cellText(cell)), col),
  );
  const col = (k: string) => {
    const c = head.get(k);
    if (!c)
      throw new Error(
        `Analiz dosyasında "${k}" sütunu yok. Betiğin yazdığı analiz dosyasını verin.`,
      );
    return c;
  };
  const C = {
    id: col("firma no"),
    unit: col("grup sirketi"),
    code: col("cari kodu"),
    title: col("firma"),
    action: col("firma islemi"),
    name: col("kisi"),
    role: col("gorev"),
    phone: col("telefon"),
    email: col("e posta"),
    apply: col("islensin mi e h"),
  };

  type Item = {
    customerId: number;
    firm: { unit: string; code: string; title: string; action: string };
    fullName: string;
    role: string | null;
    phone: string | null;
    email: string | null;
    order: number;
  };
  const items: Item[] = [];
  let order = 0;
  ws.eachRow((row, n) => {
    if (n === 1) return;
    if (normalizeSearch(cellText(row.getCell(C.apply))) !== "e") return;
    const customerId = Number(cellText(row.getCell(C.id)) || 0);
    const fullName = cellText(row.getCell(C.name));
    const firm = {
      unit: cellText(row.getCell(C.unit)),
      code: cellText(row.getCell(C.code)),
      title: cellText(row.getCell(C.title)),
      action: normalizeSearch(cellText(row.getCell(C.action))),
    };
    if (!fullName || !Number.isInteger(customerId) || customerId < 0) return;
    if (
      !customerId &&
      (firm.action !== "yeni firma" || !firm.code || !firm.title)
    )
      return;
    items.push({
      customerId,
      firm,
      fullName: fullName.slice(0, 120),
      role: cellText(row.getCell(C.role)).slice(0, 120) || null,
      phone: cellText(row.getCell(C.phone)).slice(0, 200) || null,
      email: cellText(row.getCell(C.email)).slice(0, 200) || null,
      order: order++,
    });
  });
  console.log(`"E" satırı: ${items.length}`);

  const result = await prisma.$transaction(
    async (tx) => {
      // 1) Firmalar: "Koda bağla" → cari kodu o firmaya; "Yeni firma" → firma kaydı + cari kodu
      const firmOf = new Map<string, number>();
      let created = 0;
      let linked = 0;
      for (const i of items) {
        if (
          !i.firm.code ||
          (i.firm.action !== "yeni firma" && i.firm.action !== "koda bagla")
        )
          continue;
        const unitKey = unitKeyOf(i.firm.unit);
        const code = codeKeyOf(i.firm.code);
        const key = `${unitKey}|${code}`;
        if (firmOf.has(key)) {
          i.customerId = firmOf.get(key)!;
          continue;
        }
        const existing = await tx.customerCode.findUnique({
          where: { unitKey_code: { unitKey, code } },
          select: { customerId: true },
        });
        if (existing) {
          i.customerId = existing.customerId;
        } else if (i.firm.action === "koda bagla" && i.customerId) {
          await tx.customerCode.create({
            data: {
              customerId: i.customerId,
              unit: i.firm.unit,
              unitKey,
              code,
            },
          });
          const c = await tx.customer.findUnique({
            where: { id: i.customerId },
            select: { units: true },
          });
          if (c && i.firm.unit && !c.units.includes(i.firm.unit)) {
            await tx.customer.update({
              where: { id: i.customerId },
              data: { units: [...c.units, i.firm.unit] },
            });
          }
          linked++;
        } else if (i.firm.action === "yeni firma") {
          const firm = await tx.customer.create({
            data: {
              source: "CARI",
              name: i.firm.title,
              units: i.firm.unit ? [i.firm.unit] : [],
              searchText: buildCustomerSearchText([i.firm.title]),
              codes: { create: { unit: i.firm.unit, unitKey, code } },
            },
            select: { id: true },
          });
          i.customerId = firm.id;
          created++;
        }
        firmOf.set(key, i.customerId);
      }

      // 2) Kişiler
      const ids = [
        ...new Set(items.map((i) => i.customerId).filter((id) => id > 0)),
      ];
      const valid = new Set(
        (
          await tx.customer.findMany({
            where: { id: { in: ids } },
            select: { id: true },
          })
        ).map((c) => c.id),
      );
      const data = items
        .filter((i) => valid.has(i.customerId))
        .map((i) => ({
          customerId: i.customerId,
          fullName: i.fullName,
          matchKey: personKey(i.fullName),
          role: i.role,
          phone: i.phone,
          email: i.email,
          sourceType: "CARI" as const,
          sourceId: null,
          createdById: null,
          // Sıra korunur (ilk satır en yeni), hepsi 2000 yılında
          lastSeenAt: new Date(BASE - i.order * 60_000),
        }))
        .filter((d) => d.matchKey);
      const written = await tx.customerContact.createMany({
        data,
        skipDuplicates: true,
      });
      return {
        created,
        linked,
        contacts: written.count,
        tried: data.length,
        skipped: items.length - data.length,
      };
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  console.log(
    [
      `Açılan firma: ${result.created} · cari kodu bağlanan firma: ${result.linked}`,
      `Yazılan kişi: ${result.contacts} · firmada zaten aynı adla olduğu için atlanan: ${result.tried - result.contacts}` +
        ` · firması bulunamayan satır: ${result.skipped}`,
    ].join("\n"),
  );
}

async function main() {
  if (!file) {
    console.log(
      "Kullanım: iletisim-aktarimi <dia.xlsx>   |   iletisim-aktarimi --uygula <analiz.xlsx>",
    );
    process.exitCode = 1;
    return;
  }
  if (APPLY) await apply(file);
  else await analyse(file);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
