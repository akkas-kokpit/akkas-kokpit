import type { NextFunction, Request, Response } from "express";

import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import type { IsgImportService } from "../services/isg-import.service.js";
import type { IsgPlanService } from "../services/isg-plan.service.js";
import type { IsgActor, IsgService } from "../services/isg.service.js";
import { auditChange, auditDate, auditJoin } from "../utils/audit.js";
import { auditFor, auditSafe } from "../utils/audit-request.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  auditMonth,
  checkNoteSnapshot,
  checkNoteTitle,
  dayNoteSnapshot,
  entrySnapshot,
  entryTitle,
  entryUpdateDetails,
  firmChangesDetails,
  firmName,
  firmNames,
  firmSnapshot,
  firmUpdateDetails,
  matchNames,
  movingNames,
  pairNames,
  personName,
} from "../utils/isg-audit.js";

type Handler = (req: Request, res: Response) => Promise<void>;

/** Hataları Express'e ileten ortak sarmalayıcı */
function handle(handler: Handler) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };
}

function actorOf(req: Request): IsgActor {
  if (!req.user) throw new Error("Authenticated user information is missing.");
  return { id: req.user.id, permissions: req.user.permissions };
}

/** Sorgudaki pozitif tam sayı; yoksa undefined */
function positiveInt(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

const idOf = (req: Request) => Number(req.params.id);

/** Tek firma değiştiyse o firmanın numarası; toplu işlemde boş */
function onlyFirm(changes: { firmId: number }[]): number | undefined {
  const ids = new Set(changes.map((change) => change.firmId));
  return ids.size === 1 ? changes[0].firmId : undefined;
}

/** İşlem kaydı (AuditLog): kayıt yazılamazsa kullanıcının işlemi bozulmaz */
const log = auditFor(AuditModule.ISG);

export class IsgController {
  constructor(
    private readonly service: IsgService,
    private readonly plans: IsgPlanService,
    private readonly importer: IsgImportService,
  ) {}

  experts = handle(async (req, res) => {
    const actor = actorOf(req);
    res.status(HTTP_STATUS.OK).json({
      experts: await this.service.experts(actor, positiveInt(req.query.dahil)),
      canViewAll: this.service.canViewAll(actor),
      canAssign: this.service.canAssign(actor),
      me: actor.id,
    });
  });

  searchPeople = handle(async (req, res) => {
    const people = await this.service.searchPeople(actorOf(req), String(req.query.ara ?? "").slice(0, 80));
    res.status(HTTP_STATUS.OK).json({ people });
  });

  /** ?filtre=mine | unassigned | <uzman no>; yoksa bütün firmalar */
  listFirms = handle(async (req, res) => {
    const raw = String(req.query.filtre ?? "");
    const filter = raw === "mine" || raw === "unassigned" ? raw : positiveInt(raw);
    const [firms, physicians] = await Promise.all([
      this.service.listFirms(actorOf(req), filter),
      this.service.physicianNames(),
    ]);
    res.status(HTTP_STATUS.OK).json({ firms, physicians });
  });

  addToList = handle(async (req, res) => {
    const expertId = positiveInt(req.body?.expertId) ?? actorOf(req).id;
    const result = await this.service.addToList(actorOf(req), idOf(req), positiveInt(req.body?.expertId));
    await log(
      req,
      AuditAction.UPDATE,
      idOf(req),
      async () => `Firma listeye eklendi: ${await firmName(idOf(req))} (${await personName(expertId)} listesi)`,
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  removeFromList = handle(async (req, res) => {
    const expertId = positiveInt(req.query.expertId) ?? actorOf(req).id;
    const before = await auditSafe(() => firmSnapshot(idOf(req)));
    await this.service.removeFromList(actorOf(req), idOf(req), positiveInt(req.query.expertId));
    await log(req, AuditAction.UPDATE, idOf(req), async () => {
      const visitor = before?.visitorId === expertId ? ", giden uzman bilgisi kaldırıldı" : "";
      return `Firma listeden çıkarıldı: ${await firmName(idOf(req))} (${await personName(expertId)} listesi)${visitor}`;
    });
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  setNickname = handle(async (req, res) => {
    const expertId = positiveInt(req.body?.expertId) ?? actorOf(req).id;
    const before = await auditSafe(() =>
      prisma.isgFirmNickname.findUnique({
        where: { expertId_firmId: { expertId, firmId: idOf(req) } },
        select: { shortName: true },
      }),
    );
    const result = await this.service.setNickname(actorOf(req), idOf(req), req.body);
    await log(req, AuditAction.UPDATE, idOf(req), async () => {
      const change = auditChange("Takvimdeki kısa ad", before?.shortName, result.shortName);
      return change && `Firma güncellendi: ${await firmName(idOf(req))} (${await personName(expertId)} takvimi) — ${change}`;
    });
    res.status(HTTP_STATUS.OK).json(result);
  });

  /** ?uzman=<no>; yoksa kendisi */
  listMatches = handle(async (req, res) => {
    const matches = await this.service.listMatches(actorOf(req), positiveInt(req.query.uzman));
    res.status(HTTP_STATUS.OK).json({ matches });
  });

  answerMatch = handle(async (req, res) => {
    const names = await auditSafe(() => matchNames(idOf(req)));
    const result = await this.service.answerMatch(actorOf(req), idOf(req), req.body.same === true);
    await log(
      req,
      AuditAction.UPDATE,
      names?.firmId,
      names &&
        (result.merged
          ? `Firma Kokpit kaydıyla eşleştirildi: ${names.own} ↔ ${names.official}`
          : `Eşleşme önerisi reddedildi: ${names.own} ↔ ${names.official}`),
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  linkFirm = handle(async (req, res) => {
    const officialFirmId = Number(req.body.officialFirmId);
    const names = await auditSafe(() => pairNames(idOf(req), officialFirmId));
    const result = await this.service.linkFirm(actorOf(req), idOf(req), officialFirmId);
    await log(
      req,
      AuditAction.UPDATE,
      idOf(req),
      names && `Firma Kokpit kaydıyla eşleştirildi: ${names.own} ↔ ${names.official}`,
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  releaseFirm = handle(async (req, res) => {
    const before = await auditSafe(() => firmSnapshot(idOf(req)));
    const result = await this.service.releaseFirm(actorOf(req), idOf(req));
    await log(req, AuditAction.UPDATE, idOf(req), () =>
      before?.expertId
        ? firmChangesDetails([{ firmId: idOf(req), field: "expert", from: before.expertId, to: null }])
        : null,
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  searchFirms = handle(async (req, res) => {
    const firms = await this.service.searchFirms(
      actorOf(req),
      String(req.query.q ?? ""),
      positiveInt(req.query.haric),
    );
    res.status(HTTP_STATUS.OK).json({ firms });
  });

  assignFirms = handle(async (req, res) => {
    const result = await this.service.assignFirms(actorOf(req), req.body);
    await log(req, AuditAction.UPDATE, onlyFirm(result.changes), () => firmChangesDetails(result.changes));
    res.status(HTTP_STATUS.OK).json(result);
  });

  setVisitor = handle(async (req, res) => {
    const result = await this.service.setVisitor(actorOf(req), req.body);
    await log(req, AuditAction.UPDATE, onlyFirm(result.changes), () => firmChangesDetails(result.changes));
    res.status(HTTP_STATUS.OK).json(result);
  });

  setPhysician = handle(async (req, res) => {
    const result = await this.service.setPhysician(actorOf(req), req.body);
    await log(req, AuditAction.UPDATE, onlyFirm(result.changes), () => firmChangesDetails(result.changes));
    res.status(HTTP_STATUS.OK).json(result);
  });

  restoreFirms = handle(async (req, res) => {
    const result = await this.service.restoreFirms(actorOf(req), req.body);
    const changes = req.body.changes as Parameters<typeof firmChangesDetails>[0];
    await log(req, AuditAction.UPDATE, onlyFirm(changes), async () => {
      if (!result.updated) return null;
      // Arada başkasının değiştirdiği firmalara dokunulmaz; onlar kayda da yazılmaz
      const firms = await prisma.isgFirm.findMany({
        where: { id: { in: changes.map((change) => change.firmId) } },
        select: { id: true, expertId: true, visitorId: true, physicianName: true },
      });
      const now = new Map(
        firms.map((firm) => [firm.id, { expert: firm.expertId, visitor: firm.visitorId, physician: firm.physicianName }]),
      );
      return firmChangesDetails(
        changes.filter((change) => now.get(change.firmId)?.[change.field] === change.from),
        true,
      );
    });
    res.status(HTTP_STATUS.OK).json(result);
  });

  osgbImportPreview = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.osgbImportPreview(actorOf(req)));
  });

  importOsgbFirms = handle(async (req, res) => {
    const result = await this.service.importOsgbFirms(actorOf(req));
    await log(
      req,
      AuditAction.CREATE,
      null,
      result.created || result.linked || result.suggested
        ? `Kokpit'ten OSGB firmaları alındı: ${result.created} yeni, ${result.linked} eşleşen, ${result.suggested} eşleşme önerisi`
        : null,
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  createFirms = handle(async (req, res) => {
    const result = await this.service.createFirms(actorOf(req), req.body);
    await log(
      req,
      result.created ? AuditAction.CREATE : AuditAction.UPDATE,
      result.firmIds.length === 1 ? result.firmIds[0] : null,
      async () => {
        const names = [...(await firmNames(result.firmIds, true)).values()];
        if (!names.length) return null;
        const owner = positiveInt(req.body.expertId) ?? (this.service.canViewAll(actorOf(req)) ? undefined : req.user!.id);
        const place = owner ? ` (${await personName(owner)})` : "";
        return `${result.created ? "Firma eklendi" : "Kayıtlı firma listeye alındı"}: ${names.join(", ")}${place}`;
      },
    );
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  updateFirm = handle(async (req, res) => {
    const before = await auditSafe(() => firmSnapshot(idOf(req)));
    const firm = await this.service.updateFirm(actorOf(req), idOf(req), req.body);
    await log(req, AuditAction.UPDATE, idOf(req), async () =>
      firmUpdateDetails(before, await firmSnapshot(idOf(req))),
    );
    res.status(HTTP_STATUS.OK).json({ firm });
  });

  deleteFirm = handle(async (req, res) => {
    const before = await auditSafe(() => firmSnapshot(idOf(req)));
    await this.service.deleteFirm(actorOf(req), idOf(req));
    await log(req, AuditAction.DELETE, idOf(req), `Firma silindi: ${before?.name ?? `#${idOf(req)}`}`);
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  calendar = handle(async (req, res) => {
    const result = await this.service.calendar(
      actorOf(req),
      String(req.query.month),
      positiveInt(req.query.expertId),
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  createEntry = handle(async (req, res) => {
    const entry = await this.service.createEntry(actorOf(req), req.body);
    await log(req, AuditAction.CREATE, entry.id, async () => `Takvime eklendi: ${await entryTitle(entry)}`);
    res.status(HTTP_STATUS.CREATED).json({ entry });
  });

  updateEntry = handle(async (req, res) => {
    const before = await auditSafe(() => entrySnapshot(idOf(req)));
    const entry = await this.service.updateEntry(actorOf(req), idOf(req), req.body);
    await log(req, AuditAction.UPDATE, idOf(req), async () =>
      entryUpdateDetails(before, await entrySnapshot(idOf(req))),
    );
    res.status(HTTP_STATUS.OK).json({ entry });
  });

  deleteEntry = handle(async (req, res) => {
    const before = await auditSafe(() => entrySnapshot(idOf(req)));
    await this.service.deleteEntry(actorOf(req), idOf(req));
    await log(
      req,
      AuditAction.DELETE,
      idOf(req),
      async () => before && `Takvimden silindi: ${await entryTitle(before)}`,
    );
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  saveDayNote = handle(async (req, res) => {
    const expertId = positiveInt(req.body.expertId) ?? actorOf(req).id;
    const before = await auditSafe(() => dayNoteSnapshot(expertId, req.body.date));
    const note = await this.service.saveDayNote(actorOf(req), req.body);
    await log(req, AuditAction.UPDATE, null, async () => {
      const changes = auditJoin(
        [
          auditChange("Bölge", before?.text, note.text),
          auditChange("Kiminle", before?.companion, note.companion),
        ],
        ", ",
      );
      return changes && `Gün bilgisi güncellendi: ${await personName(expertId)} takvimi, ${auditDate(note.date)} — ${changes}`;
    });
    res.status(HTTP_STATUS.OK).json({ note });
  });

  moveDay = handle(async (req, res) => {
    const { fromExpertId, fromDate, toExpertId, toDate, entryIds } = req.body;
    const names = await auditSafe(() => movingNames(fromExpertId, fromDate, entryIds));
    const result = await this.service.moveDay(actorOf(req), req.body);
    await log(req, AuditAction.UPDATE, null, async () => {
      const from = `${await personName(fromExpertId)} ${auditDate(fromDate)}`;
      const to = `${fromExpertId === toExpertId ? "" : `${await personName(toExpertId)} `}${auditDate(toDate)}`;
      const merged = result.merged ? `; ${result.merged} kayıt hedef günde zaten vardı` : "";
      return `Gün taşındı: ${from} → ${to}${names?.length ? ` — ${names.join(", ")}` : ""}${merged}`;
    });
    res.status(HTTP_STATUS.OK).json(result);
  });

  copyMonth = handle(async (req, res) => {
    const expertId = positiveInt(req.body.expertId) ?? actorOf(req).id;
    const result = await this.service.copyMonth(actorOf(req), req.body);
    await log(req, AuditAction.CREATE, null, async () => {
      if (!result.copied) return null;
      const source = req.body.from ? `${auditMonth(req.body.from)} → ` : "önceki ay → ";
      return `Ay kopyalandı: ${await personName(expertId)} takvimi, ${source}${auditMonth(req.body.month)}, ${result.copied} kayıt`;
    });
    res.status(HTTP_STATUS.OK).json(result);
  });

  importCalendar = handle(async (req, res) => {
    const input = {
      expertId: positiveInt(req.body.expertId),
      month: String(req.body.month),
      buffer: req.file!.buffer,
    };
    if (!req.body.choices) {
      res.status(HTTP_STATUS.OK).json(await this.importer.preview(actorOf(req), input));
      return;
    }
    const result = await this.importer.run(actorOf(req), {
      ...input,
      choices: req.body.choices,
      list: req.body.list === "1",
      quick: req.body.quick === "1",
    });
    await log(req, AuditAction.CREATE, null, async () => {
      const counts = auditJoin(
        [
          `${result.visits} ziyaret`,
          result.dayWorks > 0 && `${result.dayWorks} gün işi`,
          result.createdFirms > 0 && `${result.createdFirms} yeni firma`,
          result.checks > 0 && `${result.checks} kontrol satırı`,
          result.existing > 0 && `${result.existing} kayıt zaten vardı`,
        ],
        ", ",
      );
      return `Excel'den takvim yüklendi: ${await personName(input.expertId ?? actorOf(req).id)}, ${auditMonth(input.month)} — ${counts}`;
    });
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  undoImport = handle(async (req, res) => {
    const expertId = positiveInt(req.body.expertId) ?? actorOf(req).id;
    const result = await this.importer.undo(actorOf(req), req.body);
    await log(
      req,
      AuditAction.DELETE,
      null,
      async () =>
        `Takvime toplu ekleme geri alındı: ${await personName(expertId)}, ${auditMonth(String(req.body.month))} — ${result.deleted} kayıt silindi`,
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  addCheckNote = handle(async (req, res) => {
    const note = await this.service.addCheckNote(actorOf(req), req.body);
    await log(req, AuditAction.CREATE, note.id, async () => {
      const row = await checkNoteSnapshot(note.id);
      return row && `Kontrol satırı eklendi: ${await checkNoteTitle(row)}`;
    });
    res.status(HTTP_STATUS.CREATED).json({ note });
  });

  updateCheckNote = handle(async (req, res) => {
    const before = await auditSafe(() => checkNoteSnapshot(idOf(req)));
    const note = await this.service.updateCheckNote(actorOf(req), idOf(req), req.body);
    await log(req, AuditAction.UPDATE, idOf(req), async () =>
      before && before.note !== note.note
        ? `Kontrol satırı güncellendi: ${await checkNoteTitle(before)} — Açıklama değişti`
        : null,
    );
    res.status(HTTP_STATUS.OK).json({ note });
  });

  deleteCheckNote = handle(async (req, res) => {
    const before = await auditSafe(() => checkNoteSnapshot(idOf(req)));
    await this.service.deleteCheckNote(actorOf(req), idOf(req));
    await log(
      req,
      AuditAction.DELETE,
      idOf(req),
      async () => before && `Kontrol satırı silindi: ${await checkNoteTitle(before)}`,
    );
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  /* ---------- Plan gönderimi ---------- */

  submitPlan = handle(async (req, res) => {
    const plan = await this.plans.submit(actorOf(req), req.body);
    await log(req, AuditAction.UPDATE, null, async () => {
      const owner = await personName(positiveInt(req.body.expertId) ?? actorOf(req).id);
      return `Aylık plan yöneticiye gönderildi: ${owner}, ${auditMonth(req.body.month)}`;
    });
    res.status(HTTP_STATUS.OK).json({ plan });
  });

  overview = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.plans.overview(actorOf(req), String(req.query.month)));
  });

  firmsOverview = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.plans.firmsOverview(actorOf(req), String(req.query.month)));
  });

  unseenCount = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json({ count: await this.plans.unseenCount(actorOf(req)) });
  });

  markSeen = handle(async (req, res) => {
    await this.plans.markSeen(actorOf(req), idOf(req));
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  exportPdf = handle(async (req, res) => {
    const { buffer, fileName } = await this.plans.pdf(
      actorOf(req),
      String(req.query.month),
      positiveInt(req.query.expertId),
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.status(HTTP_STATUS.OK).send(buffer);
  });

  exportExcel = handle(async (req, res) => {
    const { buffer, fileName } = await this.plans.excel(
      actorOf(req),
      String(req.query.month),
      positiveInt(req.query.expertId),
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.status(HTTP_STATUS.OK).send(buffer);
  });
}
