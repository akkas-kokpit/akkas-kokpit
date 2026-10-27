import ExcelJS from "exceljs";

import { prisma } from "../config/env.js";
import { normalizeEmail } from "../utils/normalize-email.js";
import { assignDefaultRolesToUnassigned } from "../utils/default-role.js";
import { hashPassword } from "../utils/password.js";

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const filePath = args.find((arg) => arg !== "--apply");

  if (!filePath) {
    throw new Error(
      "Kullanım: npx tsx src/scripts/import-users.ts kisiler.xlsx [--apply]",
    );
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);

  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("Excel sayfası bulunamadı.");

  const headers = ["Ad", "Soyad", "E-Posta", "Telefon", "Modüller"];

  headers.forEach((header, index) => {
    if (
      sheet
        .getRow(1)
        .getCell(index + 1)
        .text.trim() !== header
    ) {
      throw new Error(`${index + 1}. sütun başlığı "${header}" olmalı.`);
    }
  });

  const people: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
  }[] = [];

  const seen = new Set<string>();
  const errors: string[] = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const values = headers.map((_, index) =>
      row.getCell(index + 1).text.trim(),
    );

    if (values.every((value) => !value)) return;

    const firstName = values[0] ?? "";
    const lastName = values[1] ?? "";
    const email = normalizeEmail(values[2] ?? "");
    const rawPhone = values[3] ?? "";
    const modules = values[4] ?? "";

    if (
      !firstName ||
      !lastName ||
      firstName.length > 50 ||
      lastName.length > 50
    ) {
      errors.push(`Satır ${rowNumber}: Ad ve soyad 1–50 karakter olmalı.`);
    }

    if (!/^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/.test(email)) {
      errors.push(`Satır ${rowNumber}: Geçersiz veya eksik e-posta.`);
    }

    if (seen.has(email)) {
      errors.push(`Satır ${rowNumber}: Tekrar eden e-posta: ${email}`);
    }
    seen.add(email);

    const phone =
      !rawPhone || rawPhone === "-" ? null : rawPhone.replace(/\s+/g, "");

    if (phone && (phone.length > 20 || !/^[0-9+()-]+$/.test(phone))) {
      errors.push(`Satır ${rowNumber}: Geçersiz telefon.`);
    }

    if (modules) {
      errors.push(
        `Satır ${rowNumber}: Modül aktarımı henüz tanımlı değil; Modüller boş olmalı.`,
      );
    }

    people.push({ firstName, lastName, email, phone });
  });

  if (errors.length) {
    throw new Error(errors.join("\n"));
  }

  if (!people.length) throw new Error("Aktarılacak kişi bulunamadı.");

  const existing = await prisma.user.findMany({
    select: { email: true },
  });

  const existingEmails = new Set(
    existing.map((user) => normalizeEmail(user.email)),
  );

  const newPeople = people.filter(
    (person) => !existingEmails.has(person.email),
  );

  const target = new URL(process.env.DATABASE_URL!);
  console.log(`Hedef: ${target.host}${target.pathname}`);
  console.log(`Excel: ${people.length} kişi`);
  console.log(
    `Mevcut olduğu için atlanacak: ${people.length - newPeople.length}`,
  );
  console.log(`Yeni eklenecek: ${newPeople.length}`);

  if (!apply) {
    console.log("Ön kontrol tamamlandı. Veritabanına kayıt yapılmadı.");
    return;
  }

  if (!newPeople.length) {
    console.log("Yeni kayıt yok.");
    return;
  }

  const initialPassword = process.env.INITIAL_PASSWORD;

  if (!initialPassword || initialPassword.length < 8) {
    throw new Error("INITIAL_PASSWORD tanımlı değil ya da 8 karakterden kısa.");
  }

  const data = await Promise.all(
    newPeople.map(async (person) => ({
      ...person,
      passwordHash: await hashPassword(initialPassword),
      role: "USER" as const,
      isActive: true,
      mustChangePassword: true,
    })),
  );

  const result = await prisma.user.createMany({
    data,
    skipDuplicates: true,
  });

  const assigned = await assignDefaultRolesToUnassigned();

  console.log(
    `Tamamlandı: ${result.count} kişi eklendi, ${assigned} kişiye varsayılan rol verildi.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(
      "Aktarım başarısız:",
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
