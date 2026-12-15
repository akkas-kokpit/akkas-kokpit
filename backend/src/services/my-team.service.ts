import type {
  MyTeamPerson,
  MyTeamRepository,
} from "../repositories/my-team.repository.js";
import type {
  MyTeamAttendance,
  MyTeamLeave,
  MyTeamMember,
  MyTeamOverview,
} from "../types/my-team.js";
import { fromDateOnly, toDateOnly, todayInIstanbul } from "../utils/istanbul-date.js";
import type { PdksService } from "./pdks.service.js";

/**
 * Ekibim: yöneticinin ekipleri, kalıcı iş bilgileri ve bugünkü mesai durumu.
 * - Yönetici yalnız yönettiği ekipleri görür; kendisi listede yer almaz.
 * - Admin bütün ekipleri ve "Ekipsiz" grubunu görür.
 * Mesai durumu Tüm Personel Takibi'nin hesabından gelir (geç kalma, vardiya,
 * izin aynı); ÇSYS'ye tabi olmayan kişide boş kalır, "gelmedi" sayılmaz.
 */
export class MyTeamService {
  constructor(
    private readonly repository: MyTeamRepository,
    private readonly pdksService: PdksService,
  ) { }

  async getOverview(viewerId: number, role: string): Promise<MyTeamOverview> {
    const today = todayInIstanbul();
    const isAdmin = role === "ADMIN";

    const teams: {
      id: number;
      name: string;
      manager: { id: number; fullName: string } | null;
      people: MyTeamPerson[];
    }[] = (await this.repository.findTeams(isAdmin ? null : viewerId)).map(
      (team) => {
        const members = team.members.map((member) => member.user);
        const { isActive: managerIsActive, ...manager } = team.manager;
        // Amir her zaman listenin başında (üye olarak kayıtlıysa da)
        const people = managerIsActive
          ? [manager, ...members.filter((person) => person.id !== manager.id)]
          : members;
        return {
          id: team.id,
          name: team.name,
          manager: {
            id: team.manager.id,
            fullName: `${team.manager.firstName} ${team.manager.lastName}`,
          },
          // Kişi kendini yalnız yönettiği ekipte, amir olarak görür
          people: people.filter(
            (person) => person.id !== viewerId || person.id === manager.id,
          ),
        };
      },
    );

    if (isAdmin) {
      const withoutTeam = await this.repository.findPeopleWithoutTeam();
      if (withoutTeam.length > 0) {
        teams.push({
          id: -2,
          name: "Ekipsiz",
          manager: null,
          people: withoutTeam.filter((person) => person.id !== viewerId),
        });
      }
    }

    const ids = [...new Set(teams.flatMap((team) => team.people.map((p) => p.id)))];
    const [leaves, attendance] = await Promise.all([
      this.repository.findLeavesForDay(ids, toDateOnly(today)),
      this.findAttendance(today, ids),
    ]);

    const leaveByUser = new Map<number, MyTeamLeave>();
    for (const leave of leaves) {
      // Aynı gün birden fazla izin varsa tam gün olan öncelikli
      if (leaveByUser.has(leave.userId) && leave.period !== "FULL_DAY") continue;
      leaveByUser.set(leave.userId, {
        type: leave.type,
        period: leave.period,
        startDate: fromDateOnly(leave.startDate),
        endDate: fromDateOnly(leave.endDate),
        startTime: leave.startTime,
        endTime: leave.endTime,
      });
    }

    const toMember = (person: MyTeamPerson): MyTeamMember => {
      const att = attendance.get(person.id) ?? null;
      const profile = person.profile;
      return {
        id: person.id,
        firstName: person.firstName,
        lastName: person.lastName,
        phone: person.phone,
        email: person.email,
        jobTitle: profile?.jobTitle?.nameTr ?? null,
        workType: profile?.workType ?? null,
        workLocation: profile?.workLocation ?? null,
        // Kişi kartında mesai yoksa ÇSYS'nin uyguladığı (varsayılan) mesai
        shiftStart: profile?.shiftStartTime ?? att?.shiftStart ?? null,
        shiftEnd: profile?.shiftEndTime ?? att?.shiftEnd ?? null,
        attendance: att,
        leave: leaveByUser.get(person.id) ?? null,
      };
    };

    return {
      today,
      teams: teams.map((team) => ({
        id: team.id,
        name: team.name,
        manager: team.manager,
        members: team.people.map(toMember),
      })),
    };
  }

  /** Bugünün ÇSYS özeti; yalnız ÇSYS'ye tabi kişiler döner */
  private async findAttendance(
    day: string,
    userIds: number[],
  ): Promise<Map<number, MyTeamAttendance>> {
    if (userIds.length === 0) return new Map();
    const { items } = await this.pdksService.getAdminEmployees(day, new Set(userIds));
    return new Map(
      items.map((item): [number, MyTeamAttendance] => [
        item.userId,
        {
          status: item.status as MyTeamAttendance["status"],
          firstClockIn: item.firstClockIn?.toISOString() ?? null,
          lastClockOut: item.lastClockOut?.toISOString() ?? null,
          lateMinutes: item.lateMinutes,
          isRemote: item.activities.some((activity) => activity.kind === "REMOTE_IN"),
          shiftStart: item.shift.startTime ?? null,
          shiftEnd: item.shift.endTime ?? null,
        },
      ]),
    );
  }
}
