import { isPermission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type { TrainingTopic } from "../generated/prisma/client.js";
import type {
  TrainingGroup,
  TrainingRepository,
} from "../repositories/training.repository.js";
import type {
  CreateTrainingInput,
  UpdateTrainingInput,
} from "../schemas/training.schema.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { cleanFileName } from "../utils/report-storage.js";
import {
  removeTrainingFile,
  signTrainingFileToken,
  trainingFilePath,
  trainingMime,
  verifyTrainingFileToken,
  type TrainingFileKind,
} from "../utils/training-storage.js";

/** Eğitim İçerikleri sayfasının izni: başlık ekleme, dosya yükleme */
export const TRAINING_MANAGE_PERMISSION = "trainings:manage";

type Viewer = { id: number; permissions: readonly string[] };

export type TrainingTopicDto = {
  id: number;
  /** Kokpit sayfası; Kokpit dışı başlıkta boş */
  pageHref: string | null;
  pagePermission: string | null;
  /** Kokpit dışı konu (DİA, Outlook…); sayfa başlığında boş */
  category: string | null;
  title: string;
  description: string | null;
  sortOrder: number;
  showInPage: boolean;
  video: { fileName: string; size: number; duration: number | null } | null;
  guide: { fileName: string; size: number } | null;
  updatedAt: string;
  watched: boolean;
  /** Yalnızca yönetim listesinde: kaç kişi "İzledim" dedi */
  watchCount?: number;
};

const notFound = () =>
  new AppError("Eğitim başlığı bulunamadı.", {
    statusCode: HTTP_STATUS.NOT_FOUND,
    code: "TRAINING_NOT_FOUND",
  });

function toDto(topic: TrainingTopic, watched: boolean): TrainingTopicDto {
  return {
    id: topic.id,
    pageHref: topic.pageHref,
    pagePermission: topic.pagePermission,
    category: topic.category,
    title: topic.title,
    description: topic.description,
    sortOrder: topic.sortOrder,
    showInPage: topic.showInPage,
    video: topic.videoStoredName
      ? {
          fileName: topic.videoFileName ?? "video.mp4",
          size: topic.videoSize ?? 0,
          duration: topic.videoDuration,
        }
      : null,
    guide: topic.guideStoredName
      ? {
          fileName: topic.guideFileName ?? "kilavuz.pdf",
          size: topic.guideSize ?? 0,
        }
      : null,
    updatedAt: topic.updatedAt.toISOString(),
    watched,
  };
}

const canManage = (viewer: Viewer) =>
  viewer.permissions.includes(TRAINING_MANAGE_PERMISSION);

/**
 * Başlığı görebilir mi (Eğitimler yetkisi route'ta kontrol edilir): Kokpit
 * sayfasıysa o sayfanın izni de gerekir; Kokpit dışı konuları Eğitimler
 * yetkisi olan herkes görür. Yöneticiler hepsini görür.
 */
const visibleTo = (viewer: Viewer, topic: TrainingTopic) =>
  !topic.pagePermission || viewer.permissions.includes(topic.pagePermission);

const canSee = (viewer: Viewer, topic: TrainingTopic) =>
  canManage(viewer) || visibleTo(viewer, topic);

export class TrainingService {
  constructor(private readonly repository: TrainingRepository) {}

  private async getOr404(id: number): Promise<TrainingTopic> {
    const topic = await this.repository.findById(id);
    if (!topic) throw notFound();
    return topic;
  }

  /**
   * Eğitimler sayfası ve "Nasıl kullanılır?" paneli: kişinin açabildiği
   * sayfaların, videosu ya da kılavuzu olan başlıkları.
   */
  async listForViewer(viewer: Viewer): Promise<TrainingTopicDto[]> {
    const [topics, watched] = await Promise.all([
      this.repository.findAll(),
      this.repository.watchedTopicIds(viewer.id),
    ]);

    return topics
      .filter((topic) => visibleTo(viewer, topic))
      .filter((topic) => topic.videoStoredName || topic.guideStoredName)
      .map((topic) => toDto(topic, watched.has(topic.id)));
  }

  /** Eğitim İçerikleri: bütün başlıklar, boş olanlar dahil */
  async listAll(viewer: Viewer): Promise<TrainingTopicDto[]> {
    const [topics, watched, counts] = await Promise.all([
      this.repository.findAll(),
      this.repository.watchedTopicIds(viewer.id),
      this.repository.watchCounts(),
    ]);

    return topics.map((topic) => ({
      ...toDto(topic, watched.has(topic.id)),
      watchCount: counts.get(topic.id) ?? 0,
    }));
  }

  async create(
    input: CreateTrainingInput,
    userId: number,
  ): Promise<TrainingTopicDto> {
    const category = input.category?.trim() || null;

    if (!category && !isPermission(input.pagePermission ?? "")) {
      throw new AppError("Bu sayfa menüde bulunamadı.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "INVALID_PAGE",
      });
    }

    const group: TrainingGroup = category
      ? { category }
      : { pageHref: input.pageHref! };

    const topic = await this.repository.create({
      pageHref: category ? null : input.pageHref,
      pagePermission: category ? null : input.pagePermission,
      category,
      title: input.title,
      description: input.description || null,
      showInPage: input.showInPage ?? true,
      sortOrder: await this.repository.nextSortOrder(group),
      createdById: userId,
      updatedById: userId,
    });

    return toDto(topic, false);
  }

  async update(
    id: number,
    input: UpdateTrainingInput,
    userId: number,
  ): Promise<TrainingTopicDto> {
    const current = await this.getOr404(id);

    // Konu değiştirmek yalnızca Kokpit dışı başlıklarda olur; yeni konuda sona eklenir
    const movesCategory =
      input.category !== undefined &&
      !current.pageHref &&
      input.category !== current.category;

    const topic = await this.repository.update(id, {
      ...(movesCategory && {
        category: input.category,
        sortOrder: await this.repository.nextSortOrder({
          category: input.category!,
        }),
      }),
      ...(input.title !== undefined && { title: input.title }),
      ...(input.description !== undefined && {
        description: input.description || null,
      }),
      ...(input.showInPage !== undefined && { showInPage: input.showInPage }),
      updatedById: userId,
    });

    return toDto(topic, false);
  }

  async remove(id: number): Promise<void> {
    const topic = await this.getOr404(id);
    await this.repository.delete(id);
    await removeTrainingFile(topic.videoStoredName);
    await removeTrainingFile(topic.guideStoredName);
  }

  async reorder(group: TrainingGroup, ids: number[]): Promise<void> {
    await this.repository.reorder(group, ids);
  }

  async setWatched(viewer: Viewer, id: number, watched: boolean) {
    const topic = await this.getOr404(id);
    if (!canSee(viewer, topic)) throw notFound();
    await this.repository.setWatched(viewer.id, id, watched);
  }

  /** Yüklenen dosyayı başlığa bağlar; eski dosya silinir */
  async attachFile(
    id: number,
    kind: TrainingFileKind,
    file: Express.Multer.File,
    durationSeconds: number | null,
    userId: number,
  ): Promise<TrainingTopicDto> {
    const topic = await this.repository.findById(id);

    if (!topic) {
      await removeTrainingFile(file.filename);
      throw notFound();
    }

    const fileName = cleanFileName(file.originalname);
    const updated = await this.repository.update(
      id,
      kind === "video"
        ? {
            videoStoredName: file.filename,
            videoFileName: fileName,
            videoSize: file.size,
            videoDuration: durationSeconds,
            updatedById: userId,
          }
        : {
            guideStoredName: file.filename,
            guideFileName: fileName,
            guideSize: file.size,
            updatedById: userId,
          },
    );

    await removeTrainingFile(
      kind === "video" ? topic.videoStoredName : topic.guideStoredName,
    );

    return toDto(updated, false);
  }

  async detachFile(
    id: number,
    kind: TrainingFileKind,
    userId: number,
  ): Promise<TrainingTopicDto> {
    const topic = await this.getOr404(id);

    const updated = await this.repository.update(
      id,
      kind === "video"
        ? {
            videoStoredName: null,
            videoFileName: null,
            videoSize: null,
            videoDuration: null,
            updatedById: userId,
          }
        : {
            guideStoredName: null,
            guideFileName: null,
            guideSize: null,
            updatedById: userId,
          },
    );

    await removeTrainingFile(
      kind === "video" ? topic.videoStoredName : topic.guideStoredName,
    );

    return toDto(updated, false);
  }

  /** Oynatıcının ya da PDF sekmesinin açacağı süreli bağlantının anahtarı */
  async fileToken(
    viewer: Viewer,
    id: number,
    kind: TrainingFileKind,
  ): Promise<string> {
    const topic = await this.getOr404(id);
    if (!canSee(viewer, topic)) throw notFound();

    const storedName =
      kind === "video" ? topic.videoStoredName : topic.guideStoredName;

    if (!storedName) {
      throw new AppError(
        kind === "video" ? "Bu başlığın videosu yok." : "Bu başlığın kılavuzu yok.",
        { statusCode: HTTP_STATUS.NOT_FOUND, code: "TRAINING_FILE_NOT_FOUND" },
      );
    }

    return signTrainingFileToken({ topicId: id, kind, storedName });
  }

  /** Süreli bağlantıyı çözer; geçerliyse dosyanın yerini ve adını döner */
  async resolveFileToken(token: string) {
    const payload = verifyTrainingFileToken(token);

    const notAvailable = new AppError(
      "Bağlantının süresi doldu. Sayfayı yenileyip tekrar deneyin.",
      { statusCode: HTTP_STATUS.NOT_FOUND, code: "TRAINING_LINK_EXPIRED" },
    );

    if (!payload) throw notAvailable;

    const topic = await this.repository.findById(payload.topicId);
    const storedName =
      payload.kind === "video" ? topic?.videoStoredName : topic?.guideStoredName;

    if (!topic || storedName !== payload.storedName) throw notAvailable;

    const fileName =
      (payload.kind === "video" ? topic.videoFileName : topic.guideFileName) ??
      storedName;

    return {
      path: trainingFilePath(storedName),
      fileName,
      mimeType: trainingMime(payload.kind, storedName) ?? "application/octet-stream",
    };
  }
}
