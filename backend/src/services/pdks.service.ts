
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

export class PdksService {
  constructor(
    private readonly repository: PdksRepository,
  ) {}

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

      return this.repository.createSession(userId, now, tx);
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

      return {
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
