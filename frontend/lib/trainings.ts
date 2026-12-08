import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/auth-storage";

/* ---------- Tipler ---------- */

export type TrainingFileKind = "video" | "guide";

/** Bir sayfanın bir alt başlığı (sekme) ve onun videosu / kılavuzu */
export type TrainingTopic = {
  id: number;
  /** Menüdeki adres: "/cari-borclar". Kokpit dışı başlıkta boş */
  pageHref: string | null;
  pagePermission: string | null;
  /** Kokpit dışı konu: "DİA", "Outlook". Sayfa başlığında boş */
  category: string | null;
  title: string;
  description: string | null;
  sortOrder: number;
  /** Sayfadaki "Nasıl kullanılır?" panelinde görünsün mü */
  showInPage: boolean;
  video: { fileName: string; size: number; duration: number | null } | null;
  guide: { fileName: string; size: number } | null;
  updatedAt: string;
  /** Bu kişi "İzledim" dedi mi */
  watched: boolean;
  /** Yalnızca Eğitim İçerikleri'nde: kaç kişi izledi */
  watchCount?: number;
};

export type TrainingTopicInput = {
  title: string;
  description: string | null;
  showInPage: boolean;
};

/** Video en fazla 300 MB, kılavuz en fazla 30 MB (backend ile aynı) */
export const TRAINING_MAX_BYTES: Record<TrainingFileKind, number> = {
  video: 300 * 1024 * 1024,
  guide: 30 * 1024 * 1024,
};

export const TRAINING_ACCEPT: Record<TrainingFileKind, string> = {
  video: "video/mp4,video/webm,.mp4,.m4v,.webm",
  guide: "application/pdf,.pdf",
};

/* ---------- İstekler ---------- */

/** Kişinin açabildiği sayfaların, içeriği olan başlıkları */
export async function fetchTrainings(): Promise<TrainingTopic[]> {
  const result = await apiFetch<{ topics: TrainingTopic[] }>("/trainings");
  return result.topics;
}

/** Eğitim İçerikleri: bütün başlıklar, boş olanlar dahil */
export async function fetchAllTrainings(): Promise<TrainingTopic[]> {
  const result = await apiFetch<{ topics: TrainingTopic[] }>("/trainings/manage");
  return result.topics;
}

/** Başlık ya bir Kokpit sayfasına ya da Kokpit dışı bir konuya eklenir */
export type TrainingPlace =
  | { pageHref: string; pagePermission: string }
  | { category: string };

export async function createTraining(
  input: TrainingTopicInput & TrainingPlace,
): Promise<TrainingTopic> {
  const result = await apiFetch<{ topic: TrainingTopic }>("/trainings", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.topic;
}

export async function updateTraining(
  id: number,
  input: Partial<TrainingTopicInput> & { category?: string },
): Promise<TrainingTopic> {
  const result = await apiFetch<{ topic: TrainingTopic }>(`/trainings/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.topic;
}

export async function deleteTraining(id: number): Promise<void> {
  await apiFetch<null>(`/trainings/${id}`, { method: "DELETE" });
}

export async function reorderTrainings(
  group: { pageHref: string } | { category: string },
  ids: number[],
): Promise<void> {
  await apiFetch<null>("/trainings/order", {
    method: "PUT",
    body: JSON.stringify({ ...group, ids }),
  });
}

export async function setTrainingWatched(
  id: number,
  watched: boolean,
): Promise<void> {
  await apiFetch<null>(`/trainings/${id}/watched`, {
    method: "POST",
    body: JSON.stringify({ watched }),
  });
}

/**
 * Videonun ya da kılavuzun açılacağı adres. Oynatıcı oturum bilgisini
 * gönderemediği için backend birkaç saat geçerli bir bağlantı üretir.
 */
export async function fetchTrainingFileUrl(
  id: number,
  kind: TrainingFileKind,
): Promise<string> {
  const result = await apiFetch<{ path: string }>(
    `/trainings/${id}/${kind}/link`,
  );
  return `${API_URL}${result.path}`;
}

/* ---------- Bağlantı önbelleği ---------- */

/**
 * Süreli dosya bağlantıları (sunucuda 6 saat geçerli) 5 saat hatırlanır.
 * "Nasıl kullanılır?" sayfa açılınca bağlantıyı önceden alır; panel açılınca
 * video beklemeden başlar.
 */
const LINK_CACHE_MS = 5 * 60 * 60 * 1000;
const linkCache = new Map<string, { url?: string; promise: Promise<string>; at: number }>();

/** Dosya değişince (updatedAt) anahtar da değişir */
export function trainingFileKey(
  topic: Pick<TrainingTopic, "id" | "updatedAt">,
  kind: TrainingFileKind,
): string {
  return `${topic.id}-${kind}-${topic.updatedAt}`;
}

/** Hazır bağlantı varsa hemen döner (beklemeden göstermek için) */
export function peekTrainingFileUrl(key: string): string | undefined {
  const entry = linkCache.get(key);
  return entry && Date.now() - entry.at < LINK_CACHE_MS ? entry.url : undefined;
}

/** Bağlantıyı alır; aynı dosya için tek istek yapılır, sonra önbellekten gelir */
export function loadTrainingFileUrl(
  topic: Pick<TrainingTopic, "id" | "updatedAt">,
  kind: TrainingFileKind,
): Promise<string> {
  const key = trainingFileKey(topic, kind);
  const cached = linkCache.get(key);
  if (cached && Date.now() - cached.at < LINK_CACHE_MS) return cached.promise;

  const entry: { url?: string; promise: Promise<string>; at: number } = {
    at: Date.now(),
    promise: fetchTrainingFileUrl(topic.id, kind).then((url) => {
      entry.url = url;
      return url;
    }),
  };
  entry.promise.catch(() => linkCache.delete(key));
  linkCache.set(key, entry);
  return entry.promise;
}

export async function deleteTrainingFile(
  id: number,
  kind: TrainingFileKind,
): Promise<TrainingTopic> {
  const result = await apiFetch<{ topic: TrainingTopic }>(
    `/trainings/${id}/${kind}`,
    { method: "DELETE" },
  );
  return result.topic;
}

/**
 * Dosya yükler; büyük videolarda ilerleme göstermek için fetch yerine
 * XMLHttpRequest kullanılır. onProgress 0–100 arası değer alır.
 */
export function uploadTrainingFile(
  id: number,
  kind: TrainingFileKind,
  file: File,
  options: {
    duration?: number | null;
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<TrainingTopic> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    if (options.duration) form.append("duration", String(options.duration));
    form.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/trainings/${id}/${kind}`);

    const token = getAccessToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        options.onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      let data: { topic?: TrainingTopic; message?: string; code?: string } | null =
        null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // Gövde JSON değil (ör. sunucu önündeki sınır aşıldı)
      }

      if (xhr.status >= 200 && xhr.status < 300 && data?.topic) {
        resolve(data.topic);
        return;
      }

      const message =
        data?.message ??
        (xhr.status === 413
          ? "Dosya sunucunun kabul ettiği boyuttan büyük."
          : "Dosya yüklenemedi.");
      reject(new ApiError(message, xhr.status, data?.code));
    };

    xhr.onerror = () =>
      reject(
        new ApiError(
          "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.",
          0,
          "NETWORK_ERROR",
        ),
      );
    xhr.onabort = () => reject(new ApiError("Yükleme iptal edildi.", 0, "ABORTED"));

    options.signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

/* ---------- Yardımcılar ---------- */

/** 83 → "1:23" */
export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds) return "";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 5242880 → "5,0 MB" */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / 1024 / 1024).toLocaleString("tr-TR", {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  })} MB`;
}

/** Seçilen video dosyasının süresini tarayıcıda ölçer (saniye) */
export function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    video.onloadedmetadata = () =>
      done(Number.isFinite(video.duration) ? Math.round(video.duration) : null);
    video.onerror = () => done(null);
    video.src = url;
  });
}

/** Başlık ile sekme adını karşılaştırmak için: büyük/küçük harf ve boşluk farkı yok */
export function sameTitle(a: string, b: string): boolean {
  const clean = (text: string) =>
    text.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
  return clean(a) === clean(b);
}
