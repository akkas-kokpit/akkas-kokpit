import { createWriteStream } from "node:fs";
import { rename } from "node:fs/promises";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "./http-status.js";
import {
  ATTACHMENT_MAX_SIZE,
  newStoredName,
  removeStoredFile,
  storedFilePath,
} from "./report-storage.js";

/**
 * Rapora yapıştırılan resim linkini sunucu indirir ve dosya olarak saklar.
 *
 * Güvenlik:
 * - Yalnız http / https, 80 / 443 portu; kullanıcı adı / şifreli adres yok.
 * - İç ağ adresleri (localhost, 10.x, 192.168.x, 169.254.x, sunucunun kendisi
 *   vb.) engellenir. Kontrol bağlantının kurulduğu IP'de yapılır; DNS sonradan
 *   değişse de iç ağa gidilemez. Her yönlendirme yeniden denetlenir.
 * - En fazla 10 MB, 15 saniye, 3 yönlendirme.
 * - Yalnız JPEG, PNG, WebP, GIF; tür dosyanın ilk baytlarından da doğrulanır.
 */

const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export class NotAnImageError extends AppError {
  constructor(message = "Bu link bir resim değil.") {
    super(message, {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "NOT_AN_IMAGE",
    });
  }
}

function fail(message: string): AppError {
  return new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code: "IMAGE_LINK_FAILED",
  });
}

/** İç ağ, sunucunun kendisi ya da özel amaçlı adres mi? */
export function isBlockedAddress(address: string): boolean {
  let ip = address.toLowerCase();
  // IPv4'ün IPv6 içinde yazılışı: ::ffff:10.0.0.1
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) ip = mapped[1];

  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }

  if (isIP(ip) === 6) {
    return (
      ip === "::" ||
      ip === "::1" ||
      ip.startsWith("fc") ||
      ip.startsWith("fd") ||
      ip.startsWith("fe8") ||
      ip.startsWith("fe9") ||
      ip.startsWith("fea") ||
      ip.startsWith("feb") ||
      ip.startsWith("ff") ||
      ip.startsWith("::ffff:") ||
      ip.startsWith("64:ff9b:") ||
      ip.startsWith("2001:db8:")
    );
  }

  return true;
}

/** Bağlantı kurulmadan önce çözülen IP'yi denetleyen DNS sorgusu */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, "", 4);
      return;
    }
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some((item) => isBlockedAddress(item.address))) {
      callback(
        Object.assign(new Error("Bu adrese erişilemez."), { code: "BLOCKED_ADDRESS" }),
        "",
        4,
      );
      return;
    }
    if (options.all) callback(null, list);
    else callback(null, list[0].address, list[0].family);
  });
};

function checkUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new NotAnImageError("Link geçersiz.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new NotAnImageError("Yalnız http / https linkleri eklenebilir.");
  }
  if (url.username || url.password) throw new NotAnImageError("Link geçersiz.");
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new NotAnImageError("Bu adrese erişilemez.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new NotAnImageError("Bu adrese erişilemez.");
  }
  if (isIP(host) && isBlockedAddress(host)) {
    throw new NotAnImageError("Bu adrese erişilemez.");
  }
  return url;
}

function request(url: URL, signal: AbortSignal): Promise<http.IncomingMessage> {
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.get(
      url,
      {
        lookup: safeLookup,
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; KoqpitBot/1.0)",
          Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5",
        },
      },
      resolve,
    );
    req.on("error", reject);
  });
}

/** İlk baytlara göre gerçek resim türü */
function sniffImage(head: Buffer): string | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (head.length >= 6 && /^GIF8[79]a$/.test(head.subarray(0, 6).toString("latin1"))) return "gif";
  if (head.length >= 12 && head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Linkten okunaklı dosya adı: "logo.png" ya da "resim-2026-12-11-17-45.png" */
function fileNameFor(url: URL, ext: string): string {
  let base = "";
  try {
    base = decodeURIComponent(path.posix.basename(url.pathname));
  } catch {
    base = "";
  }
  base = base.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[^\p{L}\p{N}._ -]+/gu, "-").slice(0, 80).trim();
  if (!base || base === "-") {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    base = `resim-${stamp}`;
  }
  return `${base}.${ext}`;
}

export type DownloadedImage = {
  /** Kullanıcının göreceği ad */
  originalname: string;
  /** Diskteki ad (report-storage klasöründe) */
  filename: string;
  size: number;
};

/**
 * Linkteki resmi indirip rapor ekleri klasörüne yazar.
 * Resim değilse NotAnImageError, indirilemezse açıklamalı hata atar.
 */
export async function downloadImageFromUrl(raw: string): Promise<DownloadedImage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    let url = checkUrl(raw.trim());
    let response: http.IncomingMessage | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      try {
        response = await request(url, controller.signal);
      } catch (error) {
        if ((error as { code?: string }).code === "BLOCKED_ADDRESS") {
          throw new NotAnImageError("Bu adrese erişilemez.");
        }
        throw fail("Resim indirilemedi: siteye ulaşılamadı.");
      }
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        if (hop === MAX_REDIRECTS) throw fail("Resim indirilemedi: çok fazla yönlendirme.");
        url = checkUrl(new URL(response.headers.location, url).toString());
        response = null;
        continue;
      }
      break;
    }

    if (!response) throw fail("Resim indirilemedi.");
    const status = response.statusCode ?? 0;
    if (status < 200 || status >= 300) {
      response.resume();
      throw fail(`Resim indirilemedi (site ${status} yanıtı verdi).`);
    }

    const contentType = String(response.headers["content-type"] ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (!IMAGE_TYPES[contentType]) {
      response.resume();
      throw new NotAnImageError();
    }

    const declared = Number(response.headers["content-length"] ?? 0);
    if (declared > ATTACHMENT_MAX_SIZE) {
      response.resume();
      throw fail("Resim 10 MB'tan büyük, eklenemedi.");
    }

    // Önce geçici adla yazılır; tür ilk baytlardan anlaşılınca adı belli olur
    const storedName = newStoredName("indirilen.bin");
    let size = 0;
    let head = Buffer.alloc(0);
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        if (size > ATTACHMENT_MAX_SIZE) {
          callback(fail("Resim 10 MB'tan büyük, eklenemedi."));
          return;
        }
        if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16)]);
        callback(null, chunk);
      },
    });

    try {
      await pipeline(response, limiter, createWriteStream(storedFilePath(storedName)));
    } catch (error) {
      await removeStoredFile(storedName);
      if (error instanceof AppError) throw error;
      throw fail("Resim indirilemedi.");
    }

    const ext = sniffImage(head);
    if (!ext || size === 0) {
      await removeStoredFile(storedName);
      throw new NotAnImageError();
    }

    // Diskteki adı gerçek uzantıyla değiştir (tarayıcıda doğru türle açılsın)
    const finalName = newStoredName(`x.${ext}`);
    await rename(storedFilePath(storedName), storedFilePath(finalName));

    return { originalname: fileNameFor(url, ext), filename: finalName, size };
  } finally {
    clearTimeout(timer);
  }
}
