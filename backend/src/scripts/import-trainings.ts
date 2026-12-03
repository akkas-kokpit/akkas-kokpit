// Kullanım kılavuzu zip'indeki videoları ve PDF'leri Eğitim Araçları'na yükler.
// Giriş istemez: .env'deki veritabanına ve TRAINING_UPLOAD_DIR klasörüne
// doğrudan yazar (create:user gibi). Backend'in çalışıyor olması gerekmez.
//
//   npm run import:trainings -- --klasor "C:\...\KOKPİT KULLANIM KLAVUZU.zip"
//
// --klasor   Zip dosyasının kendisi ya da ayıklandığı klasör
// --dene     Hiçbir şey yazmaz; ne yapılacağını listeler
// --yenile   Var olan başlıkların videosunu ve kılavuzunu da değiştirir
//            (yoksa yalnızca eksik olanlar yüklenir)
//
// Hangi videonun hangi sayfaya gideceği, açıklama ve video süresi
// scripts/egitim-klavuzu.json listesindedir. Videolar adlarıyla aranır
// ("cari-borclar.mp4"); Windows'un bozabildiği klasör adları önemli değildir.
// Aynı sayfada aynı adlı başlık varsa yenisi açılmaz; komut tekrar çalıştırılabilir.
//
// Sunucuda (canlı) giriş yapmadan çalıştırmak için zip'i konteynere kopyalayıp
// orada çalıştırın; uzaktan API ile yüklemek için: npm run import:trainings:api

import { existsSync, readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import JSZip from "jszip";

import { prisma } from "../config/env.js";
import { isPermission } from "../constants/permissions.js";
import { TrainingRepository } from "../repositories/training.repository.js";
import {
  TRAINING_UPLOAD_DIR,
  newTrainingStoredName,
  removeTrainingFile,
  trainingFilePath,
} from "../utils/training-storage.js";

type ListItem = {
  klasor: string;
  sayfa: string;
  pageHref: string;
  pagePermission: string;
  title: string;
  description: string;
  video: string | null;
  videoDuration: number | null;
  guide: string | null;
};

/* ---------- Seçenekler ---------- */

const args = process.argv.slice(2);
const option = (name: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};
const DRY_RUN = args.includes("--dene");
const REPLACE = args.includes("--yenile");
const ROOT_ARG = option("klasor");
const LIST_PATH =
  option("liste") ??
  fileURLToPath(new URL("../../scripts/egitim-klavuzu.json", import.meta.url));

const nfc = (text: string) => text.normalize("NFC");
const same = (a: string, b: string) =>
  nfc(a).trim().toLocaleLowerCase("tr-TR") === nfc(b).trim().toLocaleLowerCase("tr-TR");

/* ---------- Dosya kaynağı: zip ya da klasör ---------- */

type Source = {
  videos: Map<string, string>;
  guideNextTo(videoRef: string, name: string): string | null;
  read(ref: string): Promise<Buffer>;
};

async function openSource(target: string): Promise<Source> {
  const videos = new Map<string, string>();
  const addVideo = (name: string, ref: string) => {
    const key = nfc(name).toLowerCase();
    if (!videos.has(key)) videos.set(key, ref);
  };

  if (target.toLowerCase().endsWith(".zip")) {
    const zip = await JSZip.loadAsync(await readFile(target));
    const files = Object.values(zip.files).filter((entry) => !entry.dir);
    for (const entry of files) {
      if (entry.name.toLowerCase().endsWith(".mp4")) {
        addVideo(path.posix.basename(entry.name), entry.name);
      }
    }
    return {
      videos,
      guideNextTo(videoRef, name) {
        const folder = path.posix.dirname(videoRef);
        const pdfs = files.filter(
          (entry) =>
            path.posix.dirname(entry.name) === folder &&
            entry.name.toLowerCase().endsWith(".pdf"),
        );
        const exact = pdfs.find((entry) => same(path.posix.basename(entry.name), name));
        return (exact ?? (pdfs.length === 1 ? pdfs[0] : undefined))?.name ?? null;
      },
      read: (ref) => zip.file(ref)!.async("nodebuffer"),
    };
  }

  const scan = (dir: string, depth: number) => {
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
      const pdfs = readdirSync(folder).filter((entry) => entry.toLowerCase().endsWith(".pdf"));
      const exact = pdfs.find((entry) => same(entry, name));
      const pick = exact ?? (pdfs.length === 1 ? pdfs[0] : undefined);
      return pick ? path.join(folder, pick) : null;
    },
    read: (ref) => readFile(ref),
  };
}

/* ---------- Yükleme ---------- */

async function main() {
  if (!ROOT_ARG) {
    throw new Error(
      'Kılavuz zip\'ini yazın: npm run import:trainings -- --klasor "C:\\...\\KOKPİT KULLANIM KLAVUZU.zip"',
    );
  }

  const root = path.resolve(ROOT_ARG);
  if (!existsSync(root)) throw new Error(`Zip ya da klasör bulunamadı: ${root}`);

  const list = JSON.parse(await readFile(LIST_PATH, "utf8")) as { basliklar: ListItem[] };
  const source = await openSource(root);

  const plan: (ListItem & { videoRef: string | null; guideRef: string | null })[] = [];
  const missing: string[] = [];

  for (const item of list.basliklar) {
    const videoRef = item.video ? source.videos.get(nfc(item.video).toLowerCase()) ?? null : null;
    if (item.video && !videoRef) {
      missing.push(`${item.sayfa} (${item.video} bulunamadı)`);
      continue;
    }
    const guideRef = item.guide && videoRef ? source.guideNextTo(videoRef, item.guide) : null;
    if (item.guide && !guideRef) {
      missing.push(`${item.sayfa} (kılavuz PDF'i bulunamadı)`);
      continue;
    }
    if (!isPermission(item.pagePermission)) {
      missing.push(`${item.sayfa} (sayfa izni bu sürümde yok: ${item.pagePermission})`);
      continue;
    }
    plan.push({ ...item, videoRef, guideRef });
  }

  console.log(`Kaynak: ${root}`);
  console.log(`Dosyalar şuraya yazılır: ${TRAINING_UPLOAD_DIR}`);
  if (plan.length === 0) {
    throw new Error(
      "Burada kılavuz videoları bulunamadı. Zip dosyasının kendisini ya da ayıklandığı klasörü verin.",
    );
  }
  console.log(`${plan.length} sayfa bulundu${missing.length ? `, ${missing.length} sayfa bulunamadı` : ""}.`);
  for (const line of missing) console.log(`  ! ${line}`);
  console.log(DRY_RUN ? "\nDeneme: hiçbir şey yazılmayacak.\n" : "");

  const repository = new TrainingRepository();
  const existing = await prisma.trainingTopic.findMany();
  const counts = { created: 0, video: 0, guide: 0, skipped: 0, failed: 0 };

  /** Dosyayı yükleme klasörüne yazar; eski dosya silinir */
  async function store(ref: string, displayName: string, old: string | null) {
    const bytes = await source.read(ref);
    const storedName = newTrainingStoredName(displayName);
    await writeFile(trainingFilePath(storedName), bytes);
    await removeTrainingFile(old);
    return { storedName, size: bytes.length };
  }

  for (const item of plan) {
    const label = `${item.sayfa} › ${item.title}`;
    let topic = existing.find(
      (candidate) => candidate.pageHref === item.pageHref && same(candidate.title, item.title),
    );
    const doVideo = Boolean(item.videoRef && (REPLACE || !topic?.videoStoredName));
    const doGuide = Boolean(item.guideRef && (REPLACE || !topic?.guideStoredName));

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
        topic = await repository.create({
          pageHref: item.pageHref,
          pagePermission: item.pagePermission,
          title: item.title,
          description: item.description || null,
          showInPage: true,
          sortOrder: await repository.nextSortOrder({ pageHref: item.pageHref }),
        });
        existing.push(topic);
        counts.created += 1;
      }

      if (doVideo && item.video) {
        const file = await store(item.videoRef!, item.video, topic.videoStoredName);
        topic = await repository.update(topic.id, {
          videoStoredName: file.storedName,
          videoFileName: item.video,
          videoSize: file.size,
          videoDuration: item.videoDuration,
        });
        counts.video += 1;
      }

      if (doGuide && item.guide) {
        const file = await store(item.guideRef!, item.guide, topic.guideStoredName);
        topic = await repository.update(topic.id, {
          guideStoredName: file.storedName,
          guideFileName: item.guide,
          guideSize: file.size,
        });
        counts.guide += 1;
      }

      console.log(`  ✓ ${label}: ${steps.join(", ")}`);
    } catch (error) {
      counts.failed += 1;
      console.log(`  ✗ ${label}: ${error instanceof Error ? error.message : error}`);
    }
  }

  console.log(
    DRY_RUN
      ? "\nDeneme bitti. Yüklemek için --dene olmadan çalıştırın."
      : `\nBitti: ${counts.created} başlık eklendi, ${counts.video} video, ${counts.guide} kılavuz yüklendi, ${counts.skipped} başlık zaten vardı${counts.failed ? `, ${counts.failed} hata` : ""}.`,
  );
  if (counts.failed) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
