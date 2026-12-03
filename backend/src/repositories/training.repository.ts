import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

/** Başlıkların bağlı olduğu yer: bir Kokpit sayfası ya da Kokpit dışı bir konu */
export type TrainingGroup = { pageHref: string } | { category: string };

const groupWhere = (group: TrainingGroup) =>
  "pageHref" in group
    ? { pageHref: group.pageHref }
    : { pageHref: null, category: group.category };

export class TrainingRepository {
  findAll() {
    return prisma.trainingTopic.findMany({
      orderBy: [
        { pageHref: "asc" },
        { category: "asc" },
        { sortOrder: "asc" },
        { id: "asc" },
      ],
    });
  }

  findById(id: number) {
    return prisma.trainingTopic.findUnique({ where: { id } });
  }

  /** Sayfa ya da konu: başlıkların birlikte sıralandığı grup */
  async nextSortOrder(group: TrainingGroup): Promise<number> {
    const result = await prisma.trainingTopic.aggregate({
      where: groupWhere(group),
      _max: { sortOrder: true },
    });
    return (result._max.sortOrder ?? -1) + 1;
  }

  create(data: Prisma.TrainingTopicUncheckedCreateInput) {
    return prisma.trainingTopic.create({ data });
  }

  update(id: number, data: Prisma.TrainingTopicUncheckedUpdateInput) {
    return prisma.trainingTopic.update({ where: { id }, data });
  }

  delete(id: number) {
    return prisma.trainingTopic.delete({ where: { id } });
  }

  /** Verilen sırayla 0, 1, 2… yazar; yalnızca o sayfanın / konunun başlıkları değişir */
  async reorder(group: TrainingGroup, ids: number[]): Promise<void> {
    await prisma.$transaction(
      ids.map((id, index) =>
        prisma.trainingTopic.updateMany({
          where: { id, ...groupWhere(group) },
          data: { sortOrder: index },
        }),
      ),
    );
  }

  async watchedTopicIds(userId: number): Promise<Set<number>> {
    const rows = await prisma.trainingView.findMany({
      where: { userId },
      select: { topicId: true },
    });
    return new Set(rows.map((row) => row.topicId));
  }

  async setWatched(userId: number, topicId: number, watched: boolean) {
    if (watched) {
      await prisma.trainingView.upsert({
        where: { userId_topicId: { userId, topicId } },
        create: { userId, topicId },
        update: {},
      });
      return;
    }
    await prisma.trainingView.deleteMany({ where: { userId, topicId } });
  }

  /** Başlık başına "İzledim" diyen kişi sayısı */
  async watchCounts(): Promise<Map<number, number>> {
    const rows = await prisma.trainingView.groupBy({
      by: ["topicId"],
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.topicId, row._count._all]));
  }
}
