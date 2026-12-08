import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";

// İzinlerin kaynağı frontend:
// - navigation.ts: menüdeki her sayfanın izni (yeni sayfa = yeni izin)
// - permission-catalog.ts: sayfası olmayan izinler (ACTION_PERMISSIONS)
// Bu betik backend/src/constants/permissions.ts dosyasını bunlardan üretir.
// "npm run dev" ve "npm run build" öncesinde kendiliğinden çalışır.

const libDir = "../../frontend/app/(dashboard)/_lib/";
const navigationPath = fileURLToPath(
  new URL(libDir + "navigation.ts", import.meta.url),
);
const catalogPath = fileURLToPath(
  new URL(libDir + "permission-catalog.ts", import.meta.url),
);
const outputPath = fileURLToPath(
  new URL("../src/constants/permissions.ts", import.meta.url),
);

// Backend Docker imajında frontend kaynakları bulunmaz.
// Bu durumda Git'e kaydedilmiş izin dosyası kullanılır.
if (!existsSync(navigationPath) || !existsSync(catalogPath)) {
  if (!existsSync(outputPath)) {
    throw new Error("Üretilmiş izin dosyası bulunamadı.");
  }

  console.log("Frontend dosyaları yok; kayıtlı backend izinleri kullanılıyor.");
  process.exit(0);
}

/** Dosyada adı verilen değişkenin değerini bulur (satisfies / as sarmalını açar) */
function findVariable(path, name) {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  let found;

  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name
    ) {
      found = node.initializer;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  while (
    found &&
    (ts.isSatisfiesExpression(found) ||
      ts.isAsExpression(found) ||
      ts.isParenthesizedExpression(found))
  ) {
    found = found.expression;
  }

  if (!found) throw new Error(`${name} bulunamadı: ${path}`);
  return found;
}

function propertyName(property) {
  if (!ts.isPropertyAssignment(property)) return null;
  if (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) {
    return property.name.text;
  }
  return null;
}

function field(object, name) {
  return object.properties.find((property) => propertyName(property) === name);
}

// 1) Menüdeki sayfaların izinleri
const items = findVariable(navigationPath, "navigationItems");
if (!ts.isArrayLiteralExpression(items)) {
  throw new Error("navigationItems bir dizi olmalı.");
}

const pagePermissions = [];
const employeeOnly = [];

for (const item of items.elements) {
  if (!ts.isObjectLiteralExpression(item)) continue;

  const permission = field(item, "permission");
  if (!permission || !ts.isStringLiteral(permission.initializer)) {
    throw new Error("Her menü öğesinin permission alanı metin olmalı.");
  }

  const key = permission.initializer.text;
  if (!/^[a-z0-9-]+:[a-z0-9-]+$/.test(key)) {
    throw new Error(`İzin adı "kaynak:işlem" biçiminde olmalı: ${key}`);
  }
  if (!pagePermissions.includes(key)) pagePermissions.push(key);

  const personal = field(item, "personal");
  if (
    personal &&
    personal.initializer.kind === ts.SyntaxKind.TrueKeyword &&
    !employeeOnly.includes(key)
  ) {
    employeeOnly.push(key);
  }
}

// 2) Sayfası olmayan izinler (butonlar)
const actions = findVariable(catalogPath, "ACTION_PERMISSIONS");
if (!ts.isObjectLiteralExpression(actions)) {
  throw new Error("ACTION_PERMISSIONS bir nesne olmalı.");
}

const actionPermissions = actions.properties.map((property) => {
  const name = propertyName(property);
  if (!name) throw new Error("ACTION_PERMISSIONS anahtarları metin olmalı.");
  return name;
});

for (const key of actionPermissions) {
  if (pagePermissions.includes(key)) {
    throw new Error(
      `"${key}" hem menüde hem ACTION_PERMISSIONS'ta var; birinden silin.`,
    );
  }
}

const permissions = [...pagePermissions, ...actionPermissions];
// Herkeste kapatılamaz şekilde açık olanlar: Ana sayfa, Günlük Raporum.
// ÇSYS (Mesai Takibim) otomatik açılmaz; Yetkilendirme'den seçilir.
// Frontend'deki BASE_PERMISSIONS (_lib/permissions.ts) ile aynı olmalı.
const basePermissions = ["home:view", "my-report:write", "my-performance:view"];

for (const permission of basePermissions) {
  if (!permissions.includes(permission)) {
    throw new Error(`Temel izin eksik: ${permission}`);
  }
}

const output = `// Otomatik üretilir, elle düzenlemeyin.
// Kaynak: frontend navigation.ts (sayfalar) ve permission-catalog.ts (butonlar)
export const PERMISSIONS = ${JSON.stringify(permissions, null, 2)} as const;

export type Permission = (typeof PERMISSIONS)[number];

export const BASE_PERMISSIONS: readonly Permission[] = ${JSON.stringify(basePermissions, null, 2)};

/** Çalışanın kendi sayfaları (menüde personal: true). Admin'de kapalı başlar. */
export const EMPLOYEE_ONLY_PERMISSIONS: readonly Permission[] = ${JSON.stringify(employeeOnly, null, 2)};

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
`;

// Satır sonu farkı (Windows CRLF / Linux LF) değişiklik sayılmaz; aksi halde
// Windows'ta her build'de dosya değişmiş görünür.
const normalize = (text) => text.replace(/\r\n/g, "\n");

if (
  !existsSync(outputPath) ||
  normalize(readFileSync(outputPath, "utf8")) !== output
) {
  writeFileSync(outputPath, output, "utf8");
}

console.log(
  `Backend izinleri güncel: ${permissions.length} izin (${pagePermissions.length} sayfa, ${actionPermissions.length} buton).`,
);
