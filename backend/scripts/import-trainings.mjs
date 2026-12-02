// Kullanım kılavuzu klasöründeki videoları ve PDF'leri Eğitim Araçları'na yükler.
//
// Klasör yapısı: <kök>/<MODÜL>/<SAYFA>/{video.mp4, kılavuz.pdf}
// Hangi videonun hangi sayfaya gideceği, açıklama ve video süresi
// egitim-klavuzu.json listesindedir. Videolar adlarıyla aranır; klasör
// adları (Windows'un bozabildiği Türkçe harfler) önemli değildir.
//
// Giriş istemeyen yerel sürüm: npm run import:trainings (src/scripts/import-trainings.ts).
// Bu sürüm Kokpit'in kendi API'sini kullanır (girişi yapan kişide "Eğitim İçerikleri"
// yetkisi olmalı). Böylece aynı komut yerelde de canlıda da çalışır:
//
//   npm run import:trainings:api -- --klasor "C:\...\KOKPİT KULLANIM KLAVUZU.zip"
//   npm run import:trainings:api -- --klasor "..." --api https://kokpit.akkasgroup.com/api
//
// --klasor zip dosyasının kendisi (ayıklamaya gerek yok) ya da ayıklandığı
// klasör olabilir.
//
// Seçenekler:
//   --api <adres>    Varsayılan http://localhost:4001/api
//   --eposta <adres> Sorulmasın diye; şifre her zaman gizli sorulur
//                    (ya da KOKPIT_SIFRE ortam değişkeni)
//   --dene           Hiçbir şey yüklemez; ne yapılacağını listeler
//   --yenile         Var olan başlıkların videosunu ve kılavuzunu da değiştirir
//                    (yoksa yalnızca eksik olanlar yüklenir)
//
// Aynı sayfada aynı adlı başlık varsa yenisi açılmaz; komut tekrar
// çalıştırılabilir.

import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

/* ---------- Seçenekler ---------- */

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);

const API = (option("api") ?? "http://localhost:4001/api").replace(/\/+$/, "");
const ROOT_ARG = option("klasor");
const DRY_RUN = flag("dene");
const REPLACE = flag("yenile");
const LIST_PATH =
  option("liste") ??
  fileURLToPath(new URL("./egitim-klavuzu.json", import.meta.url));

if (!ROOT_ARG) {
  console.error(
    'Kılavuz zip\'ini ya da klasörünü yazın: npm run import:trainings:api -- --klasor "C:\\...\\KOKPİT KULLANIM KLAVUZU.zip"',
  );
  process.exit(1);
}

/* ---------- Yardımcılar ---------- */

const nfc = (text) => text.normalize("NFC");
const same = (a, b) =>
  nfc(a).trim().toLocaleLowerCase("tr-TR") === nfc(b).trim().toLocaleLowerCase("tr-TR");

/** Klasör adlarını Türkçe harf ve büyük/küçük harf farkı gözetmeden bulur */
function findChild(dir, name) {
  if (!existsSync(dir)) return null;
  const hit = readdirSync(dir).find((entry) => same(entry, name));
  return hit ? path.join(dir, hit) : null;
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (hidden) {
      // Yazılan şifre ekranda görünmesin
      rl._writeToOutput = (text) => {
        if (text.includes(question)) process.stdout.write(text);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

async function api(pathname, { token, ...init } = {}) {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  let response;
  try {
    response = await fetch(`${API}${pathname}`, { ...init, headers });
  } catch (error) {
    throw new Error(`Sunucuya ulaşılamadı (${API}): ${error.cause?.code ?? error.message}`);
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data?.message ??
      (response.status === 413
        ? "Dosya sunucunun kabul ettiği boyuttan büyük (nginx client_max_body_size)."
        : `İstek başarısız (${response.status}).`);
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

/** displayName: Kokpit'te görünecek ad (diskteki ad bozuk olabilir) */
async function upload(token, topicId, kind, fileRef, displayName, duration) {
  const form = new FormData();
  if (duration) form.append("duration", String(duration));
  const bytes = await source.read(fileRef);
  form.append(
    "file",
    new Blob([bytes], { type: kind === "video" ? "video/mp4" : "application/pdf" }),
    displayName || path.basename(fileRef),
  );
  const result = await api(`/trainings/${topicId}/${kind}`, {
    token,
    method: "POST",
    body: form,
  });
  return result.topic;
}

/* ---------- Liste ve dosyalar ---------- */

const list = JSON.parse(await readFile(LIST_PATH, "utf8"));
const root = path.resolve(ROOT_ARG);

if (!existsSync(root)) {
  console.error(`Klasör ya da zip bulunamadı: ${root}`);
  process.exit(1);
}

/**
 * Dosyaların kaynağı: zip dosyasının kendisi ya da ayıklandığı klasör.
 * Videolar adlarıyla bulunur ("cari-borclar.mp4"): adlarında Türkçe harf
 * yok, Windows'un zip'i açarken bozabildiği klasör adlarından etkilenmezler.
 * Her kaynak üç şey verir: video adı → yer, videonun yanındaki PDF, dosyanın baytları.
 */
async function openSource(target) {
  const videos = new Map();
  const addVideo = (name, ref) => {
    const key = nfc(name).toLowerCase();
    if (!videos.has(key)) videos.set(key, ref);
  };

  if (target.toLowerCase().endsWith(".zip")) {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await readFile(target));
    const files = Object.values(zip.files).filter((entry) => !entry.dir);
    for (const entry of files) {
      if (entry.name.toLowerCase().endsWith(".mp4")) addVideo(path.posix.basename(entry.name), entry.name);
    }
    return {
      videos,
      guideNextTo(videoRef, name) {
        const folder = path.posix.dirname(videoRef);
        const pdfs = files.filter(
          (entry) =>
            path.posix.dirname(entry.name) === folder && entry.name.toLowerCase().endsWith(".pdf"),
        );
        const exact = pdfs.find((entry) => same(path.posix.basename(entry.name), name));
        return (exact ?? (pdfs.length === 1 ? pdfs[0] : null))?.name ?? null;
      },
      read: (ref) => zip.file(ref).async("nodebuffer"),
    };
  }

  // Klasör: altındaki her şey taranır (zip'in açıldığı üst klasör de olabilir)
  const scan = (dir, depth) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 6 && entry.name !== "node_modules" && !entry.name.startsWith(".")) {
          scan(full, depth + 1);
        }
      } else if (entry.name.toLowerCase().endsWith(".mp4")) {
        addVideo(entry.name, full);
      }
    }
  };
  scan(target, 0);

  return {
    videos,
    guideNextTo(videoRef, name) {
      const folder = path.dirname(videoRef);
      const exact = findChild(folder, name);
      if (exact) return exact;
      const pdfs = readdirSync(folder).filter((entry) => entry.toLowerCase().endsWith(".pdf"));
      return pdfs.length === 1 ? path.join(folder, pdfs[0]) : null;
    },
    read: (ref) => readFile(ref),
  };
}

const source = await openSource(root);

const plan = [];
const missing = [];

for (const item of list.basliklar) {
  const video = item.video ? source.videos.get(nfc(item.video).toLowerCase()) : null;
  if (!video) {
    missing.push(`${item.sayfa} (${item.video} bulunamadı)`);
    continue;
  }
  const guide = item.guide ? source.guideNextTo(video, item.guide) : null;
  if (item.guide && !guide) {
    missing.push(`${item.sayfa} (kılavuz PDF'i bulunamadı)`);
    continue;
  }
  plan.push({ ...item, videoPath: video, guidePath: guide });
}

console.log(`Kaynak: ${root}`);
console.log(`Sunucu: ${API}`);
if (plan.length === 0) {
  console.error(
    "Burada kılavuz videoları bulunamadı. Zip dosyasının kendisini ya da ayıklandığı klasörü verin.",
  );
  process.exit(1);
}
console.log(`${plan.length} sayfa bulundu${missing.length ? `, ${missing.length} sayfa bulunamadı` : ""}.`);
for (const item of missing) console.log(`  ! ${item}`);

/* ---------- Giriş ---------- */

const email = option("eposta") ?? (await ask("E-posta: "));
const password = process.env.KOKPIT_SIFRE ?? (await ask("Şifre: ", { hidden: true }));

let token;
try {
  const login = await api("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  token = login.accessToken;
} catch (error) {
  console.error(`Giriş yapılamadı: ${error.message}`);
  process.exit(1);
}

let existing;
try {
  existing = (await api("/trainings/manage", { token })).topics;
} catch (error) {
  console.error(
    error.status === 403
      ? 'Bu hesapta "Eğitim videolarını ve kılavuzlarını yükle, düzenle" yetkisi yok.'
      : `Eğitim listesi alınamadı: ${error.message}`,
  );
  process.exit(1);
}

/* ---------- Yükleme ---------- */

const counts = { created: 0, video: 0, guide: 0, skipped: 0, failed: 0 };
console.log(DRY_RUN ? "\nDeneme: hiçbir şey yüklenmeyecek.\n" : "");

for (const item of plan) {
  const label = `${item.sayfa} › ${item.title}`;
  let topic = existing.find(
    (candidate) => candidate.pageHref === item.pageHref && same(candidate.title, item.title),
  );
  const doVideo = Boolean(item.videoPath && (REPLACE || !topic?.video));
  const doGuide = Boolean(item.guidePath && (REPLACE || !topic?.guide));

  if (topic && !doVideo && !doGuide) {
    counts.skipped += 1;
    console.log(`  = ${label}: zaten var, atlandı`);
    continue;
  }

  const steps = [!topic && "başlık", doVideo && "video", doGuide && "kılavuz"].filter(Boolean);
  if (DRY_RUN) {
    console.log(`  + ${label}: ${steps.join(", ")}`);
    continue;
  }

  try {
    if (!topic) {
      topic = (
        await api("/trainings", {
          token,
          method: "POST",
          body: JSON.stringify({
            pageHref: item.pageHref,
            pagePermission: item.pagePermission,
            title: item.title,
            description: item.description || null,
            showInPage: true,
          }),
        })
      ).topic;
      existing.push(topic);
      counts.created += 1;
    }
    if (doVideo) {
      await upload(token, topic.id, "video", item.videoPath, item.video, item.videoDuration);
      counts.video += 1;
    }
    if (doGuide) {
      await upload(token, topic.id, "guide", item.guidePath, item.guide);
      counts.guide += 1;
    }
    console.log(`  ✓ ${label}: ${steps.join(", ")}`);
  } catch (error) {
    counts.failed += 1;
    console.log(`  ✗ ${label}: ${error.message}`);
  }
}

console.log(
  DRY_RUN
    ? "\nDeneme bitti. Yüklemek için --dene olmadan çalıştırın."
    : `\nBitti: ${counts.created} başlık eklendi, ${counts.video} video, ${counts.guide} kılavuz yüklendi, ${counts.skipped} başlık zaten vardı${counts.failed ? `, ${counts.failed} hata` : ""}.`,
);
process.exit(counts.failed ? 1 : 0);
