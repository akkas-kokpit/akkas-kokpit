
import { AppError } from "../errors/app-error.js";
import { PdksRepository } from "../repositories/pdks.repository.js";

type PdksEvent = {
  id: number;
  type: "CLOCK_IN" | "BREAK_START" | "BREAK_END" | "CLOCK_OUT";
  occurredAt: Date;
};

type PdksSession = {
  id: number;
  userId: number;
  startedAt: Date;
  endedAt: Date | null;
  status: "ACTIVE" | "COMPLETED";
  events: PdksEvent[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;

function getIstanbulDate(date: Date): string {
  return new Date(date.getTime() + ISTANBUL_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
}

function getDayRange(date: string) {
  const start = new Date(`${date}T00:00:00+03:00`);

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(start.getTime()) ||
    getIstanbulDate(start) !== date
  ) {
    throw new AppError("Geçersiz tarih.", {
      statusCode: 400,
      code: "INVALID_DATE",
    });
  }

  return {
    start,
    end: new Date(start.getTime() + DAY_MS),
  };
}

function secondsBetween(start: Date, end: Date): number {
  return Math.max(
    0,
    Math.floor((end.getTime() - start.getTime()) / 1000),
  );
}

function overlapSeconds(
  start: Date,
  end: Date,
  rangeStart: Date,
  rangeEnd: Date,
): number {
  return Math.max(
    0,
    Math.floor(
      (
        Math.min(end.getTime(), rangeEnd.getTime()) -
        Math.max(start.getTime(), rangeStart.getTime())
      ) / 1000,
    ),
  );
}

function getLastEvent(session: PdksSession) {
  return [...session.events].sort(
    (a, b) =>
      a.occurredAt.getTime() - b.occurredAt.getTime() ||
      a.id - b.id,
  ).at(-1);
}

function calculateSession(
  session: PdksSession,
  now: Date,
  rangeStart?: Date,
  rangeEnd?: Date,
) {
  const end = session.endedAt ?? now;

  const grossSeconds =
    rangeStart && rangeEnd
      ? overlapSeconds(
          session.startedAt,
          end,
          rangeStart,
          rangeEnd,
        )
      : secondsBetween(session.startedAt, end);

  let breakSeconds = 0;
  let breakStart: Date | null = null;

  const events = [...session.events].sort(
    (a, b) =>
      a.occurredAt.getTime() - b.occurredAt.getTime() ||
      a.id - b.id,
  );

  for (const event of events) {
    if (event.type === "BREAK_START") {
      if (!breakStart) {
        breakStart = event.occurredAt;
      }
    }

    if (event.type === "BREAK_END" && breakStart) {
      breakSeconds +=
        rangeStart && rangeEnd
          ? overlapSeconds(
              breakStart,
              event.occurredAt,
              rangeStart,
              rangeEnd,
            )
          : secondsBetween(breakStart, event.occurredAt);

      breakStart = null;
    }
  }

  if (breakStart) {
    breakSeconds +=
      rangeStart && rangeEnd
        ? overlapSeconds(breakStart, end, rangeStart, rangeEnd)
        : secondsBetween(breakStart, end);
  }

  breakSeconds = Math.min(breakSeconds, grossSeconds);

  return {
    grossSeconds,
    breakSeconds,
    netSeconds: Math.max(0, grossSeconds - breakSeconds),
  };
}

const PRESENCE_WINDOW_MS = 60 * 1000;

function getPresence(
  session: { presenceRequestedAt: Date | null; presenceConfirmedAt: Date | null },
  now: Date,
) {
  const { presenceRequestedAt: requestedAt, presenceConfirmedAt: confirmedAt } = session;
  if (!requestedAt) return null;

  const expiresAt = new Date(requestedAt.getTime() + PRESENCE_WINDOW_MS);
  const status = confirmedAt && confirmedAt >= requestedAt
    ? "CONFIRMED"
    : now >= expiresAt
      ? "MISSED"
      : "PENDING";

  return { requestedAt, expiresAt, confirmedAt, status };
}

export class PdksService {
  constructor(
    private readonly repository: PdksRepository,
  ) {}

  async scanQr(userId: number, body: unknown) {
    const input = body as Record<string, unknown> | undefined;
    const qrCode = input?.qrCode;
    const expectedSessionId = input?.expectedSessionId;
    const latitude = input?.latitude;
    const longitude = input?.longitude;

    const validCoordinate = (value: unknown, max: number): value is number =>
      typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max;

    const hasCoordinates =
      validCoordinate(latitude, 90) && validCoordinate(longitude, 180);

    if (
      typeof qrCode !== "string" ||
      qrCode.length === 0 ||
      (expectedSessionId !== null &&
        (typeof expectedSessionId !== "number" ||
          !Number.isSafeInteger(expectedSessionId) ||
          expectedSessionId < 1)) ||
      (!hasCoordinates && (latitude !== undefined || longitude !== undefined))
    ) {
      throw new AppError("QR okutma bilgileri geçersiz.", {
        statusCode: 400,
        code: "PDKS_INVALID_QR_INPUT",
      });
    }

    const companyCode = process.env.PDKS_QR_CODE?.trim();
    const exitCode = process.env.PDKS_QR_OUT_CODE?.trim();
    const officeLatitude = Number(process.env.PDKS_OFFICE_LATITUDE?.trim() || NaN);
    const officeLongitude = Number(process.env.PDKS_OFFICE_LONGITUDE?.trim() || NaN);
    const radius = Number(process.env.PDKS_OFFICE_RADIUS_METERS);

    if (
      !companyCode ||
      !exitCode ||
companyCode === exitCode ||
      !validCoordinate(officeLatitude, 90) ||
      !validCoordinate(officeLongitude, 180) ||
      !Number.isFinite(radius) ||
      radius <= 0
    ) {
      throw new AppError("PDKS QR ayarları eksik veya geçersiz.", {
        statusCode: 503,
        code: "PDKS_QR_NOT_CONFIGURED",
      });
    }

const action =
  qrCode === companyCode
    ? "CLOCK_IN"
    : qrCode === exitCode
      ? "CLOCK_OUT"
      : null;

if (!action) {
  throw new AppError("Geçersiz PDKS QR kodu.", {
    statusCode: 400,
    code: "PDKS_INVALID_QR_CODE",
  });
}

    console.info("[PDKS QR]", {
  koordinatGeldi: hasCoordinates,
  dogrulukMetre: input?.accuracy,
});


    if (!hasCoordinates) {
      throw new AppError("Konum alınamadı. Konum iznini açıp tekrar deneyin.", {
        statusCode: 400,
        code: "PDKS_LOCATION_REQUIRED",
      });
    }

    const radians = (degrees: number) => (degrees * Math.PI) / 180;
    const latitudeDifference = radians(latitude - officeLatitude);
    const longitudeDifference = radians(longitude - officeLongitude);
    const a =
      Math.sin(latitudeDifference / 2) ** 2 +
      Math.cos(radians(officeLatitude)) *
        Math.cos(radians(latitude)) *
        Math.sin(longitudeDifference / 2) ** 2;
    const distance = 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, a)));

    const locationStatus = distance <= radius ? "INSIDE" : "OUTSIDE";

    return this.repository.withUserLock(userId, async (tx) => {
      const active = await this.repository.findActiveSession(userId, tx);

      if ((active?.id ?? null) !== expectedSessionId) {
        throw new AppError("Mesai durumu değişti. Ekranı yenileyip tekrar okutun.", {
          statusCode: 409,
          code: "PDKS_QR_SESSION_CHANGED",
        });
      }

      if (action === "CLOCK_IN" && active) {
  throw new AppError("Zaten aktif bir mesainiz var.", {
    statusCode: 409,
    code: "PDKS_ALREADY_ACTIVE",
  });
}

if (action === "CLOCK_OUT" && !active) {
  throw new AppError("Çıkış için aktif mesai bulunamadı.", {
    statusCode: 409,
    code: "PDKS_NO_ACTIVE_SESSION",
  });
}

      if (active?.isRemote) {
        throw new AppError("Uzaktan mesaiyi ekrandaki Mesaiyi Bitir düğmesiyle kapatın.", {
          statusCode: 409,
          code: "PDKS_REMOTE_QR_NOT_ALLOWED",
        });
      }

      if (active && getLastEvent(active)?.type === "BREAK_START") {
        throw new AppError("Mesaiyi bitirmeden önce moladan dönmelisiniz.", {
          statusCode: 409,
          code: "PDKS_BREAK_ACTIVE",
        });
      }

      const now = new Date();
      const session = active
        ? await this.repository.completeSession(active.id, now, tx, locationStatus)
        : await this.repository.createSession(userId, now, tx, locationStatus);

      const warning =
        locationStatus === "OUTSIDE"
          ? "QR kod şirket konumu dışında okutuldu."
          : null;

      return { action, locationStatus, warning, session };
    });
  }


  // Mesai başlat
  async clockIn(userId: number) {
    return this.repository.withUserLock(userId, async (tx) => {
      const active = await this.repository.findActiveSession(
        userId,
        tx,
      );

      if (active) {
        throw new AppError("Zaten aktif bir mesainiz var.", {
          statusCode: 409,
          code: "PDKS_ALREADY_ACTIVE",
        });
      }

      const now = new Date();
      return this.repository.createSession(userId, now, tx, undefined, true);
    });
  }

  async recordPresence(userId: number, body: unknown) {
    const input = body as Record<string, unknown> | undefined;
    const sessionId = input?.sessionId;
    const requestedAt = input?.requestedAt;

    if (
      typeof sessionId !== "number" || !Number.isSafeInteger(sessionId) || sessionId < 1 ||
      (requestedAt !== undefined && typeof requestedAt !== "string")
    ) {
      throw new AppError("Teyit bilgileri geçersiz.", {
        statusCode: 400,
        code: "PDKS_INVALID_PRESENCE_INPUT",
      });
    }

    return this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(userId, tx);
      if (!session || session.id !== sessionId || !session.isRemote ||
          getLastEvent(session)?.type === "BREAK_START") {
        throw new AppError("Teyit için aktif uzaktan mesai bulunamadı.", {
          statusCode: 409,
          code: "PDKS_PRESENCE_SESSION_CHANGED",
        });
      }

      const now = new Date();
      const currentRequest = session.presenceRequestedAt;
      const presence = getPresence(session, now);

      if (requestedAt === undefined) {
        if (currentRequest && now.getTime() - currentRequest.getTime() < PRESENCE_WINDOW_MS) {
          return presence;
        }
        const updated = await this.repository.updatePresence(session.id, {
          presenceRequestedAt: now,
          ...(currentRequest && presence?.status === "MISSED"
            ? { missedPresenceRequests: { push: currentRequest } }
            : {}),
        }, tx);
        return getPresence(updated, now);
      }

      if (currentRequest?.toISOString() !== requestedAt || presence?.status === "MISSED") {
        throw new AppError("Teyit süresi doldu veya teyit değişti.", {
          statusCode: 409,
          code: "PDKS_PRESENCE_EXPIRED",
        });
      }

      if (presence?.status === "CONFIRMED") return presence;
      const updated = await this.repository.updatePresence(session.id, {
        presenceConfirmedAt: now,
      }, tx);
      return getPresence(updated, now);
    });
  }

  // Molaya çık
  async startBreak(userId: number) {
    return this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(
        userId,
        tx,
      );

      if (!session) {
        throw new AppError("Aktif mesai bulunamadı.", {
          statusCode: 409,
          code: "PDKS_NO_ACTIVE_SESSION",
        });
      }

      const lastEvent = getLastEvent(session);

      if (
        lastEvent?.type !== "CLOCK_IN" &&
        lastEvent?.type !== "BREAK_END"
      ) {
        throw new AppError(
          "Zaten moladasınız veya işlem sırası geçersiz.",
          {
            statusCode: 409,
            code: "PDKS_INVALID_BREAK_START",
          },
        );
      }

      return this.repository.createEvent(
        session.id,
        "BREAK_START",
        new Date(),
        tx,
      );
    });
  }

  // Moladan dön
  async endBreak(userId: number) {
    return this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(
        userId,
        tx,
      );

      if (!session) {
        throw new AppError("Aktif mesai bulunamadı.", {
          statusCode: 409,
          code: "PDKS_NO_ACTIVE_SESSION",
        });
      }

      const lastEvent = getLastEvent(session);

      if (lastEvent?.type !== "BREAK_START") {
        throw new AppError("Aktif mola bulunamadı.", {
          statusCode: 409,
          code: "PDKS_NO_ACTIVE_BREAK",
        });
      }

      return this.repository.createEvent(
        session.id,
        "BREAK_END",
        new Date(),
        tx,
      );
    });
  }

  // Mesai bitir
  async clockOut(userId: number) {
    return this.repository.withUserLock(userId, async (tx) => {
      const session = await this.repository.findActiveSession(
        userId,
        tx,
      );

      if (!session) {
        throw new AppError("Aktif mesai bulunamadı.", {
          statusCode: 409,
          code: "PDKS_NO_ACTIVE_SESSION",
        });
      }

      const lastEvent = getLastEvent(session);

      if (lastEvent?.type === "BREAK_START") {
        throw new AppError(
          "Mesaiyi bitirmeden önce moladan dönmelisiniz.",
          {
            statusCode: 409,
            code: "PDKS_BREAK_ACTIVE",
          },
        );
      }

      return this.repository.completeSession(
        session.id,
        new Date(),
        tx,
      );
    });
  }

  // Günlük çalışma özeti
  async getToday(userId: number, requestedDate?: string) {
    const now = new Date();
    const date = requestedDate ?? getIstanbulDate(now);
    const { start, end } = getDayRange(date);

    const [sessions, targetMinutes, activeSession] =
      await Promise.all([
        this.repository.findSessionsByDateRange(
          userId,
          start,
          end,
        ),
        this.repository.getDailyTargetMinutes(userId),
        this.repository.findActiveSession(userId),
      ]);

    const calculationEnd =
      now.getTime() < end.getTime() ? now : end;

    let grossSeconds = 0;
    let breakSeconds = 0;
    let netSeconds = 0;

    for (const session of sessions) {
      const result = calculateSession(
        session,
        calculationEnd,
        start,
        end,
      );

      grossSeconds += result.grossSeconds;
      breakSeconds += result.breakSeconds;
      netSeconds += result.netSeconds;
    }

    const targetSeconds = targetMinutes * 60;
    const remainingSeconds = Math.max(
      0,
      targetSeconds - netSeconds,
    );
    const overtimeSeconds = Math.max(
      0,
      netSeconds - targetSeconds,
    );

    const events = sessions
      .flatMap((session) =>
        session.events
          .filter(
            (event) =>
              event.occurredAt >= start &&
              event.occurredAt < end,
          )
          .map((event) => ({
            ...event,
            sessionId: session.id,
          })),
      )
      .sort(
        (a, b) =>
          a.occurredAt.getTime() - b.occurredAt.getTime() ||
          a.id - b.id,
      );

    const currentStatus = activeSession
      ? getLastEvent(activeSession)?.type === "BREAK_START"
        ? "ON_BREAK"
        : "WORKING"
      : "NOT_WORKING";

    return {
      date,
      serverTime: now,
      status: currentStatus,
      activeSessionId: activeSession?.id ?? null,
      activeSessionIsRemote: activeSession?.isRemote ?? false,
      presence: activeSession?.isRemote ? getPresence(activeSession, now) : null,
      dailyTargetMinutes: targetMinutes,
      grossSeconds,
      breakSeconds,
      netSeconds,
      remainingSeconds,
      overtimeSeconds,
      events,
    };
  }

  // Geçmiş mesai kayıtları
  async getHistory(userId: number, page = 1, limit = 30) {
    const safePage = Number.isInteger(page)
      ? Math.max(1, page)
      : 1;

    const safeLimit = Number.isInteger(limit)
      ? Math.min(100, Math.max(1, limit))
      : 30;

    const skip = (safePage - 1) * safeLimit;

    const [sessions, total] = await Promise.all([
      this.repository.findHistory(userId, safeLimit, skip),
      this.repository.countHistory(userId),
    ]);

    const now = new Date();

    return {
      items: sessions.map((session) => ({
        ...session,
        ...calculateSession(session, now),
      })),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    };
  }

  // Admin: Personellerin günlük mesai durumları
  async getAdminEmployees(requestedDate?: string) {
    const now = new Date();
    const date = requestedDate ?? getIstanbulDate(now);
    const { start, end } = getDayRange(date);

    const [employees, sessions] = await Promise.all([
      this.repository.findAdminEmployees(),
      this.repository.findAdminSessionsByDateRange(
        start,
        end,
      ),
    ]);

    const calculationEnd =
      now.getTime() < end.getTime() ? now : end;

    const sessionsByUser = new Map<
      number,
      typeof sessions
    >();

    for (const session of sessions) {
      const userSessions =
        sessionsByUser.get(session.userId) ?? [];

      userSessions.push(session);
      sessionsByUser.set(session.userId, userSessions);
    }

    const items = employees.map((employee) => {
      const userSessions =
        sessionsByUser.get(employee.id) ?? [];

      let grossSeconds = 0;
      let breakSeconds = 0;
      let netSeconds = 0;

      for (const session of userSessions) {
        const result = calculateSession(
          session,
          calculationEnd,
          start,
          end,
        );

        grossSeconds += result.grossSeconds;
        breakSeconds += result.breakSeconds;
        netSeconds += result.netSeconds;
      }

      const activeSession = userSessions.find(
        (session) =>
          session.status === "ACTIVE" &&
          session.endedAt === null,
      );

      const status = activeSession
        ? getLastEvent(activeSession)?.type === "BREAK_START"
          ? "ON_BREAK"
          : "WORKING"
        : userSessions.length > 0
          ? "COMPLETED"
          : "NOT_STARTED";

      const firstSession = userSessions[0];
      const lastSession =
        userSessions[userSessions.length - 1];

      const presenceSession = activeSession ?? lastSession;
      const presence = presenceSession?.isRemote
        ? getPresence(presenceSession, presenceSession.endedAt ?? calculationEnd)
        : null;

      const missedPresences = userSessions.flatMap((session) => {
        const currentPresence = getPresence(session, session.endedAt ?? now);
        const archived = session.missedPresenceRequests.map((requestedAt) => ({
          requestedAt,
          expiresAt: new Date(requestedAt.getTime() + PRESENCE_WINDOW_MS),
          confirmedAt: null,
          status: "MISSED" as const,
        }));

        if (currentPresence?.status === "MISSED") archived.push({
          requestedAt: currentPresence.requestedAt,
          expiresAt: currentPresence.expiresAt,
          confirmedAt: null,
          status: "MISSED",
        });

        return archived.filter(({ expiresAt }) => expiresAt >= start && expiresAt < end);
      });

      return {
        presence,
        missedPresences,
        userId: employee.id,
        firstName: employee.firstName,
        lastName: employee.lastName,
        status,
        firstClockIn: firstSession?.startedAt ?? null,
        lastClockOut: activeSession
          ? null
          : lastSession?.endedAt ?? null,
        grossSeconds,
        breakSeconds,
        netSeconds,
      };
    });

    return {
      date,
      serverTime: now,
      total: items.length,
      items,
    };
  }
}
