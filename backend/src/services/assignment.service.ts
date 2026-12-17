import type {
  AssignmentEndReason,
  VehicleLocation,
} from "../generated/prisma/client.js";

import { AppError } from "../errors/app-error.js";
import {
  AssignmentConflictError,
  AssignmentRuleError,
  type AssignmentRepository,
  type AssignmentWithRelations,
  type DayPassengersInput,
} from "../repositories/assignment.repository.js";
import { teamsCreate } from "../repositories/assignment.repository.js";
import { passengersCreate } from "../repositories/assignment.repository.js";
import type { UserRepository } from "../repositories/user.repository.js";
import type { VehicleRepository } from "../repositories/vehicle.repository.js";
import type {
  AssignmentItem,
  AssignmentStatus,
  CreateAssignmentInput,
  EndAssignmentMode,
  UpdateAssignmentInput,
  UpdateReturnHoldInput,
  CreateServiceHoldInput,
  ServiceHoldItem,
} from "../types/assignment.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  formatIstanbulDateTime,
  istanbulDayStart,
  todayInIstanbul,
} from "../utils/istanbul-date.js";
import { isOverlapConstraintError } from "../utils/prisma-errors.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** "Geçici geri al" sonrası aracın sahibine döndüğü saat */
const RETURN_HOUR = 8;
/**
 * Geçici geri almada dönüş günü en fazla bu kadar gün sonrası olabilir.
 * Atama ekranı 60 gün ileriye baktığı için daha uzak dönüş kartta görünmezdi.
 */
const MAX_RETURN_DAYS = 60;

function normalizeText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
function resolveAssignmentLocation(
  currentLocation: VehicleLocation | null,
  currentCity: string | null,
  locationInput: VehicleLocation | null | undefined,
  cityInput: string | null | undefined,
) {
  const location =
    locationInput === undefined ? currentLocation : locationInput;

  const city =
    location !== "OTHER"
      ? null
      : cityInput !== undefined
        ? normalizeText(cityInput)
        : locationInput !== undefined && locationInput !== currentLocation
          ? null
          : currentCity;

  if (location === "OTHER" && !city) {
    throw unprocessable(
      "Diğer konumu için şehir seçilmelidir.",
      "ASSIGNMENT_CITY_REQUIRED",
    );
  }

  return { location, city };
}

function statusOf(
  assignment: { startedAt: Date; endedAt: Date | null },
  now: Date,
): AssignmentStatus {
  if (assignment.startedAt > now) return "UPCOMING";
  if (assignment.endedAt && assignment.endedAt <= now) return "ENDED";
  return "ACTIVE";
}

function unprocessable(message: string, code: string): AppError {
  return new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code,
  });
}

/** Verilen günün sabahı 08:00 (İstanbul) */
function returnMorning(date: string): Date {
  return new Date(
    istanbulDayStart(date).getTime() + RETURN_HOUR * 60 * 60 * 1000,
  );
}

/**
 * Geçici geri almada dönüş günü: boşsa yarın. Yarından önce ya da
 * bir yıldan sonra olamaz.
 */
function resolveReturnDate(returnDate: string | undefined): string {
  const todayStart = istanbulDayStart(todayInIstanbul());
  const tomorrow = new Date(todayStart.getTime() + DAY_MS);

  if (returnDate === undefined) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(tomorrow.getTime() + 12 * 60 * 60 * 1000));
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(returnDate)) {
    throw unprocessable("Dönüş günü geçersiz.", "INVALID_RETURN_DATE");
  }

  const start = istanbulDayStart(returnDate);
  if (!Number.isFinite(start.getTime())) {
    throw unprocessable("Dönüş günü geçersiz.", "INVALID_RETURN_DATE");
  }
  if (start < tomorrow) {
    throw unprocessable(
      "Dönüş günü yarın ya da daha sonrası olmalı.",
      "RETURN_DATE_TOO_EARLY",
    );
  }
  if (start.getTime() > todayStart.getTime() + MAX_RETURN_DAYS * DAY_MS) {
    throw unprocessable(
      "Dönüş günü en fazla 60 gün sonrası olabilir. Daha uzun süre için aracı tamamen geri alın, ya da yaklaşınca dönüşü erteleyin.",
      "RETURN_DATE_TOO_LATE",
    );
  }

  return returnDate;
}

export class AssignmentService {
  constructor(
    private readonly assignmentRepository: AssignmentRepository,
    private readonly vehicleRepository: VehicleRepository,
    private readonly userRepository: UserRepository,
  ) { }

  async list(from: string, to: string): Promise<AssignmentItem[]> {
    const now = new Date();
    const fromDate = new Date(from);
    const toDate = new Date(to);

    const assignments = await this.assignmentRepository.findInRange(
      fromDate,
      toDate,
    );

    const items = assignments.map((item) => this.serialize(item, now));

    // Yalnızca İstanbul saatine göre tek günlük sorgularda
    // seçili günün yönetici notunu göster.
    const dayLabel = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(fromDate);

    const dayStart = istanbulDayStart(dayLabel);

    // Çok günlük sorguların davranışını değiştirme.
    if (
      fromDate.getTime() !== dayStart.getTime() ||
      toDate.getTime() !== dayStart.getTime() + DAY_MS ||
      items.length === 0
    ) {
      return items;
    }

    const ids = items.map((item) => item.id);
    const [dailyNotes, dayPassengers, removedPassengers] = await Promise.all([
      this.assignmentRepository.findDailyManagerNotes(ids, dayLabel),
      // Sabit araçta sadece o güne ait ilave kişiler (gün içinde çıkarılanlar dahil)
      this.assignmentRepository.findDayPassengers(ids, dayLabel),
      // Atamadan çıkarılmış ilave kişiler
      this.assignmentRepository.findRemovedPassengers(ids),
    ]);

    const person = (p: { id: number; firstName: string; lastName: string }) => ({
      id: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
    });

    return items.map((item) => {
      const dayRows = dayPassengers.get(item.id) ?? [];
      const dayActive = dayRows.filter((p) => !p.removedAt);
      const known = new Set(item.passengers.map((p) => p.id));

      // Seçili günde araçta bulunmuş ama sonra çıkarılmış kişiler, çıkış saatiyle
      const past = [
        ...(removedPassengers.get(item.id) ?? []).filter(
          (p) => p.removedAt!.getTime() > dayStart.getTime(),
        ),
        ...dayRows.filter((p) => p.removedAt),
      ];

      return {
        ...item,
        // Sabit ve değişken araçta not güne bağlı: sadece o günün notu
        note: dailyNotes.get(item.id) ?? null,
        // Şu an araçta olanlar: atamanın ilave kişileri + o güne ait ilave kişiler
        passengers: [
          ...item.passengers,
          ...dayActive.filter((p) => !known.has(p.id)).map(person),
        ],
        dayPassengerIds: dayActive.map((p) => p.id),
        pastPassengers: past.map((p) => ({
          ...person(p),
          until: p.removedAt!.toISOString(),
        })),
      };
    });
  }

  /** Seçilen güne ait yönetici notunu getirir. */
  async getManagerNote(
    assignmentId: number,
    date: string,
  ): Promise<{
    assignmentId: number;
    date: string;
    note: string | null;
  }> {
    const assignment = await this.findOrThrow(assignmentId);

    const dayStart = istanbulDayStart(date);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);

    if (
      assignment.startedAt >= dayEnd ||
      (assignment.endedAt && assignment.endedAt <= dayStart)
    ) {
      throw unprocessable(
        "Seçilen tarihte geçerli bir atama bulunamadı.",
        "MANAGER_NOTE_INVALID_DATE",
      );
    }

    const dailyNote =
      await this.assignmentRepository.findDailyManagerNote(
        assignmentId,
        date,
      );

    return {
      assignmentId,
      date,
      note: dailyNote,
    };
  }
  async create(
    actorId: number,
    payload: CreateAssignmentInput,
  ): Promise<{ assignment: AssignmentItem; released: AssignmentItem[] }> {
    const vehicle = await this.vehicleRepository.findById(payload.vehicleId);

    if (!vehicle) {
      throw new AppError("Araç bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "VEHICLE_NOT_FOUND",
      });
    }

    if (!vehicle.isActive) {
      throw unprocessable("Pasif bir araç atanamaz.", "VEHICLE_INACTIVE");
    }

    await this.assertActiveUser(payload.userId);

    const kind = payload.kind ?? "REGULAR";
    const startedAt = new Date(payload.startedAt);
    const endedAt = payload.endedAt ? new Date(payload.endedAt) : null;

    if (vehicle.usageType === null) {
      throw unprocessable(
        "Bu aracın türü (Değişken / Sabit) henüz belirlenmemiş. Atama yapmadan önce Araçlar ekranından türünü seçin.",
        "VEHICLE_USAGE_NOT_SET",
      );
    }

    if (vehicle.usageType === "POOL") {
      if (kind === "TEMPORARY") {
        throw unprocessable(
          "Geçici atama sadece sabit araçlarda yapılır.",
          "TEMPORARY_ONLY_FIXED",
        );
      }
      if (!endedAt) {
        throw unprocessable(
          "Değişken araçlarda iade zamanı zorunludur.",
          "END_REQUIRED",
        );
      }
    } else if (kind === "REGULAR" && endedAt) {
      throw unprocessable(
        "Sabit araç kalıcı atanır, iade zamanı girilmez. Belli saatler için geçici atama yapın.",
        "FIXED_IS_OPEN_ENDED",
      );
    } else if (kind === "TEMPORARY" && !endedAt) {
      throw unprocessable(
        "Geçici atamada iade zamanı zorunludur.",
        "END_REQUIRED",
      );
    }

    this.validateWindow(startedAt, endedAt, true);

    const teamIds = [...new Set(payload.teamIds ?? [])];
    await this.assertTeams(teamIds);

    const passengerIds = [...new Set(payload.passengerIds ?? [])];
    await this.assertPassengers(passengerIds, payload.userId);

    const locationData = resolveAssignmentLocation(
      vehicle.location,
      vehicle.city,
      payload.location,
      payload.city,
    );

    // Sabit araca kalıcı atamada ilave kişi atamaya değil teslim gününe yazılır
    const isFixedRegular = vehicle.usageType === "FIXED" && kind === "REGULAR";

    const data = {
      vehicleId: vehicle.id,
      userId: payload.userId,
      assignedById: actorId,
      startedAt,
      endedAt,
      note: normalizeText(payload.note),
      ...locationData,
      teams: teamsCreate(teamIds),
      passengers: passengersCreate(isFixedRegular ? [] : passengerIds),
    };

    try {
      const { assignment, released } =
        kind === "TEMPORARY" && endedAt
          ? await this.assignmentRepository.createTemporary(
            {
              ...data,
              endedAt,
            },
            { vehicleRequestId: payload.vehicleRequestId },
          )
          : await this.assignmentRepository.createRegular(data, {
            // Sabit araca kalıcı atama = "aracı bu kişiye devret"
            handOver: vehicle.usageType === "FIXED",
            dayPassengerIds: isFixedRegular ? passengerIds : undefined,
            vehicleRequestId: payload.vehicleRequestId,
          });

      const now = new Date();

      return {
        assignment: this.serialize(assignment, now),
        released: released.map((item) => this.serialize(item, now)),
      };
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async update(
    actorId: number,
    assignmentId: number,
    payload: UpdateAssignmentInput,
  ): Promise<AssignmentItem> {
    const existing = await this.findOrThrow(assignmentId);
    const now = new Date();
    const status = statusOf(existing, now);

    if (status === "ENDED") {
      throw unprocessable(
        "Bitmiş bir atama değiştirilemez.",
        "ASSIGNMENT_ENDED",
      );
    }

    /** Sabit aracın asıl sahibi: not ve ilave kişi güne bağlı */
    const isFixedOwner =
      existing.vehicle.usageType === "FIXED" && existing.kind === "REGULAR";
    /** Bugünden önce başlamış atama: sabit araçta sadece güne ait alanlar değişir */
    const startedBeforeToday =
      existing.startedAt < istanbulDayStart(todayInIstanbul());

    const changesUser =
      payload.userId !== undefined && payload.userId !== existing.userId;

    const changesStart =
      payload.startedAt !== undefined &&
      new Date(payload.startedAt).getTime() !== existing.startedAt.getTime();

    // Araç teslim edildikten sonra ana kişi değiştirilemez.
    if (status === "ACTIVE" && changesUser) {
      throw unprocessable(
        "Araç teslim edildikten sonra ana kişi değiştirilemez.",
        "ASSIGNMENT_USER_LOCKED",
      );
    }

    // Atama başladıktan sonra teslim tarihi ve saati değiştirilemez.
    if (status === "ACTIVE" && changesStart) {
      throw unprocessable(
        "Atama başladıktan sonra teslim tarihi ve saati değiştirilemez.",
        "ASSIGNMENT_START_LOCKED",
      );
    }

    const note =
      payload.note === undefined ? existing.note : normalizeText(payload.note);

    // Yönetici notu için seçilen tarihin kontrolü
    if (payload.noteDate !== undefined) {
      if (payload.note === undefined) {
        throw unprocessable(
          "Not tarihi gönderildiğinde not bilgisi de gönderilmelidir.",
          "MANAGER_NOTE_REQUIRED",
        );
      }

      if (payload.noteDate < todayInIstanbul()) {
        throw unprocessable(
          "Geçmiş günlere ait yönetici notları düzenlenemez.",
          "MANAGER_NOTE_DATE_LOCKED",
        );
      }

      const dayStart = istanbulDayStart(payload.noteDate);
      const dayEnd = new Date(dayStart.getTime() + DAY_MS);

      if (
        existing.cancelledAt ||
        existing.startedAt >= dayEnd ||
        (existing.endedAt && existing.endedAt <= dayStart)
      ) {
        throw unprocessable(
          "Seçilen tarihte bu araca ait geçerli bir atama bulunamadı.",
          "MANAGER_NOTE_INVALID_DATE",
        );
      }
    }

    if (payload.dayPassengers !== undefined) {
      await this.assertDayPassengers(
        existing,
        isFixedOwner,
        payload.dayPassengers,
      );
    }

    // Geçmişte başlamış atama değiştirilemez. Tek istisna: süren sabit atamada
    // seçilen güne ait not ve ilave kişiler (3 Kasım'dan beri süren atamaya 18'i notu gibi).
    if (startedBeforeToday) {
      const onlyDayFields =
        isFixedOwner &&
        !changesUser &&
        !changesStart &&
        payload.endedAt === undefined &&
        payload.location === undefined &&
        payload.city === undefined &&
        payload.teamIds === undefined &&
        payload.passengerIds === undefined &&
        (payload.noteDate !== undefined ||
          payload.dayPassengers !== undefined);

      if (!onlyDayFields) {
        throw unprocessable(
          "Geçmiş günlere ait atamalar değiştirilemez.",
          "ASSIGNMENT_PAST_LOCKED",
        );
      }

      try {
        const updated = await this.assignmentRepository.updateDayFields(
          existing,
          {
            note,
            noteDate: payload.noteDate,
            dayPassengers: payload.dayPassengers,
          },
          actorId,
        );
        return this.serialize(updated, new Date());
      } catch (error) {
        throw this.mapError(error);
      }
    }

    const locationData = resolveAssignmentLocation(
      existing.location,
      existing.city,
      payload.location,
      payload.city,
    );

    // Ekipler gönderilmediyse olduğu gibi kalır; gönderilirse liste değişir
    const teamIds =
      payload.teamIds === undefined ? undefined : [...new Set(payload.teamIds)];
    if (teamIds) {
      await this.assertTeams(teamIds);
    }

    // İlave kişiler gönderilmediyse olduğu gibi kalır (çakışma kontrolü mevcut listeyle yapılır)
    const passengerIds =
      payload.passengerIds === undefined
        ? existing.passengers.map((p) => p.user.id)
        : [...new Set(payload.passengerIds)];
    await this.assertPassengers(
      passengerIds,
      payload.userId ?? existing.userId,
      payload.passengerIds !== undefined,
    );

    try {
      // Geçici atamada sadece iade zamanı ve not değişir
      if (existing.kind === "TEMPORARY") {
        if (changesStart) {
          throw unprocessable(
            "Geçici atamanın teslim saatini değiştirmek için araç sahibinin kayıtları da güncellenmelidir.",
            "TEMPORARY_START_LOCKED",
          );
        }

        if (changesUser && payload.userId !== undefined) {
          await this.assertActiveUser(payload.userId);
        }

        const endedAt = payload.endedAt
          ? new Date(payload.endedAt)
          : existing.endedAt;
        if (!endedAt) {
          throw unprocessable(
            "Geçici atamada iade zamanı zorunludur.",
            "END_REQUIRED",
          );
        }

        this.validateWindow(existing.startedAt, endedAt, true, true);

        const updated = await this.assignmentRepository.updateTemporary(
          existing,
          {
            userId: payload.userId ?? existing.userId,
            endedAt,
            note,
            ...locationData,
            teamIds,
            passengerIds,
          },
          actorId,
          payload.noteDate,
        );
        return this.serialize(updated, new Date());
      }

      if (existing.resumedFromId && (changesUser || changesStart)) {
        throw unprocessable(
          "Bu kayıt, aracın sahibine geri dönüşü. Saatini değiştirmek için geçici atamanın iade zamanını değiştirin.",
          "RESUME_LOCKED",
        );
      }

      if (changesUser && payload.userId) {
        await this.assertActiveUser(payload.userId);
      }

      let endedAt =
        payload.endedAt === undefined
          ? existing.endedAt
          : payload.endedAt
            ? new Date(payload.endedAt)
            : null;

      if (existing.vehicle.usageType === "FIXED") {
        if (payload.endedAt) {
          throw unprocessable(
            "Sabit araçta iade zamanı girilmez. Belli saatler için geçici atama yapın.",
            "FIXED_IS_OPEN_ENDED",
          );
        }
        // Sistem tarafından kapatılmış dönem (geçici verildi vb.) aynen kalır,
        // eskiden elle süre girilmiş kayıtlar süresize çevrilir.
        endedAt = existing.endReason ? existing.endedAt : null;
      } else if (!endedAt) {
        throw unprocessable(
          "Değişken araçlarda iade zamanı zorunludur.",
          "END_REQUIRED",
        );
      }

      const next = {
        vehicleId: existing.vehicleId,
        userId: payload.userId ?? existing.userId,
        startedAt: payload.startedAt
          ? new Date(payload.startedAt)
          : existing.startedAt,
        endedAt,
        note,
        ...locationData,
        teamIds,
        passengerIds,
      };

      this.validateWindow(
        next.startedAt,
        next.endedAt,
        true,
        true,
      );

      const updated = await this.assignmentRepository.update(
        existing,
        next,
        actorId,
        payload.noteDate,
        payload.dayPassengers,
      );
      return this.serialize(updated, new Date());
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /** Başlamamış atamayı iptal eder. Kayıt silinmez. */
  async cancel(
    actorId: number,
    assignmentId: number,
    reason?: string | null,
  ): Promise<AssignmentItem> {
    const existing = await this.findOrThrow(assignmentId);

    if (statusOf(existing, new Date()) !== "UPCOMING") {
      throw unprocessable(
        "Sadece henüz başlamamış atamalar iptal edilebilir. Devam eden atamayı bitirin.",
        "ASSIGNMENT_NOT_UPCOMING",
      );
    }

    try {
      const cancelled = await this.assignmentRepository.cancel(
        existing,
        actorId,
        normalizeText(reason),
      );
      return this.serialize(cancelled, new Date());
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /**
   * Devam eden atamayı şimdi bitirir. Kullanılan süre kayıtlı kalır.
   * Sabit aracın sahibinde mode zorunlu: "for-day" ya da "permanent".
   * "for-day" (ekranda "Geçici geri al"): araç returnDate günü 08:00'de
   * sahibine döner; returnDate boşsa yarın. reason dönüş kaydının notuna yazılır.
   */
  async end(
    actorId: number,
    assignmentId: number,
    mode?: EndAssignmentMode,
    options: {
      returnDate?: string;
      reason?: string | null;
      /** Araç dönüşe kadar kullanılamaz (tamir, bakım, muayene) */
      vehicleUnavailable?: boolean;
    } = {},
  ): Promise<AssignmentItem> {
    const existing = await this.findOrThrow(assignmentId);
    const now = new Date();

    if (statusOf(existing, now) !== "ACTIVE") {
      throw unprocessable(
        "Sadece devam eden atamalar bitirilebilir.",
        "ASSIGNMENT_NOT_ACTIVE",
      );
    }

    const isFixedOwner =
      existing.vehicle.usageType === "FIXED" && existing.kind === "REGULAR";

    let reason: AssignmentEndReason = "ENDED_EARLY";
    let resumeAt: Date | undefined;
    let cancelFutureOfOwner = false;

    if (isFixedOwner) {
      if (mode !== "for-day" && mode !== "permanent") {
        throw unprocessable(
          "Sabit araç için geçici mi, tamamen mi geri alınacağını seçin.",
          "END_MODE_REQUIRED",
        );
      }

      if (mode === "for-day") {
        reason = "TAKEN_FOR_DAY";
        resumeAt = returnMorning(resolveReturnDate(options.returnDate));
      } else {
        reason = "TAKEN_BACK";
        cancelFutureOfOwner = true;
      }
    }

    try {
      const ended = await this.assignmentRepository.end(existing, {
        at: now,
        reason,
        actorId,
        resumeAt,
        cancelFutureOfOwner,
        // "Tamirde" gibi açıklama dönüş kaydının notu olur
        resumeNote: resumeAt ? normalizeText(options.reason) : null,
        vehicleUnavailable: !!resumeAt && options.vehicleUnavailable === true,
      });

      return this.serialize(ended, new Date());
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /**
   * "Şimdi sahibine döndür": geçici geri alınan sabit aracın, henüz başlamamış
   * sahibine dönüş kaydını şimdi başlatır (tamir erken biterse, kişi erken dönerse).
   */
  async startNow(
    actorId: number,
    assignmentId: number,
  ): Promise<AssignmentItem> {
    const existing = await this.findOrThrow(assignmentId);
    const now = new Date();

    const isPendingReturn =
      statusOf(existing, now) === "UPCOMING" &&
      !!existing.resumedFromId &&
      existing.vehicle.usageType === "FIXED" &&
      existing.kind === "REGULAR";

    if (!isPendingReturn) {
      throw unprocessable(
        "Sadece henüz başlamamış sahibine dönüş kaydı şimdi başlatılabilir.",
        "NOT_PENDING_RETURN",
      );
    }

    // Dakikaya yuvarlanır: ekranda "08:00" gibi saatler düzgün görünsün
    const startedAt = new Date(Math.floor(now.getTime() / 60_000) * 60_000);

    try {
      const updated = await this.assignmentRepository.update(
        existing,
        {
          vehicleId: existing.vehicleId,
          userId: existing.userId,
          startedAt,
          endedAt: existing.endedAt,
          note: existing.note,
          location: existing.location,
          city: existing.city,
          teamIds: undefined,
          passengerIds: existing.passengers.map((p) => p.user.id),
        },
        actorId,
        undefined,
        undefined,
      );
      return this.serialize(updated, new Date());
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /**
   * Bekleyen dönüş kaydını değiştirir: dönüş günü, açıklama, "araç kullanılamaz".
   * Gönderilmeyen alan olduğu gibi kalır. Kutu işaretlenmeden geri alınmış aracı
   * sonradan "Tamirde" yapmak ya da tamir uzayınca dönüşü ertelemek için.
   */
  async updateReturnHold(
    actorId: number,
    assignmentId: number,
    payload: UpdateReturnHoldInput,
  ): Promise<AssignmentItem> {
    const existing = await this.findOrThrow(assignmentId);
    const now = new Date();

    const isPendingReturn =
      statusOf(existing, now) === "UPCOMING" &&
      !!existing.resumedFromId &&
      existing.vehicle.usageType === "FIXED" &&
      existing.kind === "REGULAR";

    if (!isPendingReturn) {
      throw unprocessable(
        "Sadece henüz başlamamış sahibine dönüş kaydı değiştirilebilir.",
        "NOT_PENDING_RETURN",
      );
    }

    const startedAt =
      payload.returnDate !== undefined
        ? returnMorning(resolveReturnDate(payload.returnDate))
        : existing.startedAt;

    try {
      const updated = await this.assignmentRepository.updateReturnHold(
        existing,
        {
          startedAt,
          note:
            payload.reason !== undefined
              ? normalizeText(payload.reason)
              : existing.note,
          vehicleUnavailable:
            payload.vehicleUnavailable ?? existing.vehicleUnavailable,
        },
        actorId,
      );
      return this.serialize(updated, new Date());
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /* ---------- Servis kayıtları (tamir, bakım, muayene) ---------- */

  async listServiceHolds(from: string, to: string): Promise<ServiceHoldItem[]> {
    const rows = await this.assignmentRepository.findServiceHolds(
      new Date(from),
      new Date(to),
    );
    return rows.map((h) => this.serializeServiceHold(h));
  }

  /** Aracı şimdiden itibaren servise alır. Dönüş günü boşsa "belli değil". */
  async createServiceHold(
    actorId: number,
    payload: CreateServiceHoldInput,
  ): Promise<ServiceHoldItem> {
    const vehicle = await this.vehicleRepository.findById(payload.vehicleId);
    if (!vehicle) {
      throw new AppError("Araç bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "VEHICLE_NOT_FOUND",
      });
    }

    const startedAt = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    let expectedEndAt: Date | null = null;

    if (payload.expectedReturnDate) {
      const date = payload.expectedReturnDate;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw unprocessable("Dönüş günü geçersiz.", "INVALID_RETURN_DATE");
      }
      const todayStart = istanbulDayStart(todayInIstanbul());
      if (istanbulDayStart(date) < new Date(todayStart.getTime() + DAY_MS)) {
        throw unprocessable(
          "Servisten dönüş günü yarın ya da daha sonrası olmalı.",
          "RETURN_DATE_TOO_EARLY",
        );
      }
      if (istanbulDayStart(date).getTime() > todayStart.getTime() + 365 * DAY_MS) {
        throw unprocessable(
          "Servisten dönüş günü en fazla bir yıl sonrası olabilir.",
          "RETURN_DATE_TOO_LATE",
        );
      }
      expectedEndAt = returnMorning(date);
    }

    try {
      const hold = await this.assignmentRepository.createServiceHold(
        {
          vehicleId: vehicle.id,
          startedAt,
          expectedEndAt,
          reason: normalizeText(payload.reason),
        },
        actorId,
      );
      return this.serializeServiceHold(hold);
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /** "Servisten döndü": servis kaydını şimdi bitirir. Kayıt silinmez. */
  async endServiceHold(actorId: number, id: number): Promise<ServiceHoldItem> {
    const hold = await this.assignmentRepository.findServiceHoldById(id);
    if (!hold) {
      throw new AppError("Servis kaydı bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "SERVICE_HOLD_NOT_FOUND",
      });
    }
    if (hold.endedAt) {
      throw unprocessable("Araç zaten servisten dönmüş.", "SERVICE_HOLD_ENDED");
    }

    const updated = await this.assignmentRepository.endServiceHold(
      id,
      new Date(),
      actorId,
    );
    return this.serializeServiceHold(updated);
  }

  private serializeServiceHold(h: {
    id: number;
    vehicleId: number;
    startedAt: Date;
    expectedEndAt: Date | null;
    endedAt: Date | null;
    reason: string | null;
    createdAt: Date;
  }): ServiceHoldItem {
    return {
      id: h.id,
      vehicleId: h.vehicleId,
      startedAt: h.startedAt.toISOString(),
      expectedEndAt: h.expectedEndAt?.toISOString() ?? null,
      endedAt: h.endedAt?.toISOString() ?? null,
      reason: h.reason,
      createdAt: h.createdAt.toISOString(),
    };
  }

  /**
   * Eski DELETE ucu (ekran güncellenene kadar):
   * başlamamışsa iptal eder, devam ediyorsa bitirir. Hiçbir kayıt silinmez.
   */
  async remove(
    actorId: number,
    assignmentId: number,
  ): Promise<{ result: "deleted" | "ended"; assignment: AssignmentItem }> {
    const existing = await this.findOrThrow(assignmentId);
    const status = statusOf(existing, new Date());

    if (status === "ENDED") {
      throw unprocessable(
        "Bitmiş atamalar değiştirilemez, geçmiş kayıt olarak saklanır.",
        "ASSIGNMENT_ENDED",
      );
    }

    if (status === "UPCOMING") {
      return {
        result: "deleted",
        assignment: await this.cancel(actorId, assignmentId),
      };
    }

    const isFixedOwner =
      existing.vehicle.usageType === "FIXED" && existing.kind === "REGULAR";

    return {
      result: "ended",
      assignment: await this.end(
        actorId,
        assignmentId,
        isFixedOwner ? "permanent" : "now",
      ),
    };
  }

  private validateWindow(
    startedAt: Date,
    endedAt: Date | null,
    checkStart: boolean,
    allowTodayPastEnd = false,
  ): void {
    const now = new Date();
    const todayStart = istanbulDayStart(todayInIstanbul());

    if (
      !Number.isFinite(startedAt.getTime()) ||
      (endedAt && !Number.isFinite(endedAt.getTime()))
    ) {
      throw unprocessable("Geçersiz tarih veya saat.", "INVALID_DATE");
    }

    if (endedAt && endedAt <= startedAt) {
      throw unprocessable(
        "İade zamanı teslim zamanından sonra olmalıdır.",
        "INVALID_RANGE",
      );
    }

    if (endedAt && endedAt <= now) {
      if (!allowTodayPastEnd || endedAt < todayStart) {
        throw unprocessable(
          "İade zamanı geçmiş günlere ait olamaz.",
          "END_IN_PAST",
        );
      }
    }

    if (checkStart && startedAt < todayStart) {
      throw unprocessable(
        "Teslim zamanı bugünden önce olamaz.",
        "START_IN_PAST",
      );
    }
  }

  /** Günlük ilave kişi: sadece sabit araçta, bugün ya da sonrası, atamanın sürdüğü gün */
  private async assertDayPassengers(
    existing: AssignmentWithRelations,
    isFixedOwner: boolean,
    dayPassengers: DayPassengersInput,
  ): Promise<void> {
    if (!isFixedOwner) {
      throw unprocessable(
        "Güne ait ilave kişi sadece sabit araçta eklenir.",
        "DAY_PASSENGERS_ONLY_FIXED",
      );
    }

    if (dayPassengers.date < todayInIstanbul()) {
      throw unprocessable(
        "Geçmiş günlerin ilave kişileri değiştirilemez.",
        "DAY_PASSENGERS_DATE_LOCKED",
      );
    }

    const dayStart = istanbulDayStart(dayPassengers.date);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    if (
      existing.startedAt >= dayEnd ||
      (existing.endedAt && existing.endedAt <= dayStart)
    ) {
      throw unprocessable(
        "Seçilen tarihte bu atama geçerli değil.",
        "DAY_PASSENGERS_INVALID_DATE",
      );
    }

    await this.assertPassengers(
      [...new Set(dayPassengers.userIds)],
      existing.userId,
    );
  }

  /** Seçilen ekiplerin hepsi gerçekten var mı? (boş liste = ekip seçilmedi) */
  private async assertTeams(teamIds: number[]): Promise<void> {
    if (!(await this.assignmentRepository.teamsExist(teamIds))) {
      throw new AppError("Seçilen ekiplerden biri bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "TEAM_NOT_FOUND",
      });
    }
  }

  /** İlave kişiler: aracı alan kişi olamaz, seçilenler aktif olmalı */
  private async assertPassengers(
    passengerIds: number[],
    userId: number,
    checkActive = true,
  ): Promise<void> {
    if (passengerIds.includes(userId)) {
      throw unprocessable(
        "Aracı alan kişi ilave kişi olarak seçilemez.",
        "PASSENGER_IS_DRIVER",
      );
    }

    if (!checkActive) return;

    for (const passengerId of passengerIds) {
      const user = await this.userRepository.findById(passengerId);

      if (!user) {
        throw new AppError("İlave kişilerden biri bulunamadı.", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          code: "PASSENGER_NOT_FOUND",
        });
      }

      if (!user.isActive) {
        throw unprocessable(
          "Pasif bir kişi ilave kişi olarak seçilemez.",
          "PASSENGER_INACTIVE",
        );
      }
    }
  }

  private async assertActiveUser(userId: number): Promise<void> {
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new AppError("Kişi bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "USER_NOT_FOUND",
      });
    }

    if (!user.isActive) {
      throw unprocessable("Pasif bir kişiye araç atanamaz.", "USER_INACTIVE");
    }
  }

  private async findOrThrow(id: number): Promise<AssignmentWithRelations> {
    const assignment = await this.assignmentRepository.findById(id);

    if (!assignment || assignment.cancelledAt) {
      throw new AppError("Atama bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ASSIGNMENT_NOT_FOUND",
      });
    }

    return assignment;
  }

  private mapError(error: unknown): unknown {
    if (error instanceof AppError) {
      return error;
    }

    if (error instanceof AssignmentRuleError) {
      return unprocessable(error.message, error.code);
    }

    if (error instanceof AssignmentConflictError) {
      const other = error.assignment;
      const person = `${other.user.firstName} ${other.user.lastName}`;
      const range = `${formatIstanbulDateTime(other.startedAt)} – ${other.endedAt ? formatIstanbulDateTime(other.endedAt) : "süresiz"
        }`;

      // Kişi o gün başka bir sabit araçta günlük ilave kişi
      if (error.daySeat) {
        const [y, m, d] = error.daySeat.date.split("-");
        return new AppError(
          `${error.daySeat.personName} ${d}.${m}.${y} günü ${other.vehicle.plate} plakalı araçta ilave kişi.`,
          {
            statusCode: HTTP_STATUS.CONFLICT,
            code: "PASSENGER_TIME_CONFLICT",
          },
        );
      }

      // İlave kişi çakışması: kişi o saatte başka bir araçta
      if (error.kind === "passenger") {
        const busy = [other.user, ...other.passengers.map((p) => p.user)].find(
          (u) => u.id === error.personId,
        );
        const name = busy
          ? `${busy.firstName} ${busy.lastName}`
          : "Seçilen kişilerden biri";

        return new AppError(
          `${name} bu zaman aralığında ${other.vehicle.plate} plakalı araçta (${range}).`,
          {
            statusCode: HTTP_STATUS.CONFLICT,
            code: "PASSENGER_TIME_CONFLICT",
          },
        );
      }

      const message =
        error.kind === "vehicle"
          ? `${other.vehicle.plate} bu zaman aralığında ${person} adına atanmış (${range}).`
          : `${person} bu zaman aralığında ${other.vehicle.plate} plakalı aracı kullanıyor (${range}).`;

      return new AppError(message, {
        statusCode: HTTP_STATUS.CONFLICT,
        code:
          error.kind === "vehicle"
            ? "VEHICLE_TIME_CONFLICT"
            : "USER_TIME_CONFLICT",
      });
    }

    if (isOverlapConstraintError(error)) {
      return new AppError(
        "Bu araç ya da kişi için aynı anda başka bir atama yapıldı. Listeyi yenileyip tekrar deneyin.",
        { statusCode: HTTP_STATUS.CONFLICT, code: "ASSIGNMENT_CONFLICT" },
      );
    }

    return error;
  }

  private serialize(item: AssignmentWithRelations, now: Date): AssignmentItem {
    return {
      id: item.id,
      kind: item.kind,
      location: item.location,
      city: item.city,
      startedAt: item.startedAt.toISOString(),
      endedAt: item.endedAt?.toISOString() ?? null,
      note: item.note,
      status: statusOf(item, now),
      endReason: item.endReason,
      vehicle: item.vehicle,
      user: item.user,
      assignedBy: item.assignedBy,
      endedBy: item.endedBy,
      owner: item.lentFrom?.user ?? null,
      teams: item.teams.map((t) => t.team),
      passengers: item.passengers.map((p) => p.user),
      // Tek günlük listede doldurulur (sabit araçta o güne ait ilave kişiler)
      dayPassengerIds: [],
      pastPassengers: [],
      vehicleRequestId: item.vehicleRequest?.id ?? null,
      // Sahibine dönüş kaydında: geri alınan önceki atama
      resumedFromId: item.resumedFromId ?? null,
      // Dönüş kaydında: araç dönüşe kadar kullanılamaz (tamir, bakım, muayene)
      vehicleUnavailable: item.vehicleUnavailable,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }
}