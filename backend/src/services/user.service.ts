import type { User } from "../generated/prisma/client.js";

import { env } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import type { AuthSessionRepository } from "../repositories/auth-session.repository.js";
import type { UserRepository } from "../repositories/user.repository.js";
import type {
  CreateUserInput,
  UpdateUserInput,
  UserListItem,
  UserListRow,
} from "../types/user.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { normalizeEmail } from "../utils/normalize-email.js";
import { assignDefaultRole, syncLegacyRoleChange } from "../utils/default-role.js";
import { hashPassword } from "../utils/password.js";
import { photoUrlFor } from "../utils/profile-photo-storage.js";
import { assertPhoneAvailable } from "../utils/phone-owner.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { syncPersonLineToAssets } from "./asset-line-sync.js";

/** Kişi listesinde her kişinin ekipleri (departmanları). isManager: ekibin yöneticisi */
export type UserTeamTag = { id: number; name: string; isManager: boolean };

export type UserListItemWithTeams = UserListRow & { teams: UserTeamTag[] };

/** Boş OSGB kullanıcı adı eşleştirmeyi kaldırır (null) */
function normalizeOsgbUsername(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function normalizePhone(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export class UserService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly authSessionRepository: AuthSessionRepository,
  ) { }

  async list(): Promise<UserListItemWithTeams[]> {
    const users = await this.userRepository.findAllWithTeams();
    return users.map(({ teamMemberships, managedTeams, profile, ...user }) => {
      // Yönetici ekibin üyesi olarak kayıtlı olmayabilir; ikisi birleştirilir
      const teams = new Map<number, UserTeamTag>();
      for (const { team } of teamMemberships) {
        teams.set(team.id, { id: team.id, name: team.name, isManager: false });
      }
      for (const team of managedTeams) {
        teams.set(team.id, { id: team.id, name: team.name, isManager: true });
      }

      return {
        ...this.serialize(user),
        workType: profile?.workType ?? null,
        // Avatar için: yüklenmiş fotoğraf, yoksa erkek / kadın görseli
        gender: profile?.gender ?? null,
        photoUrl: photoUrlFor(user.photoStoredName),
        teams: [...teams.values()].sort((a, b) =>
          a.name.localeCompare(b.name, "tr-TR"),
        ),
      };
    });
  }

  /**
   * Avatar rehberi: zimmet, raporlar, yetkilendirme gibi sayfalarda kişinin
   * fotoğrafını / cinsiyet avatarını göstermek için. Giriş yapan herkese açık,
   * bu yüzden sadece avatar için gereken bilgiyi döner.
   */
  async listAvatars(): Promise<
    { id: number; photoUrl: string | null; gender: string | null }[]
  > {
    const users = await this.userRepository.findAvatars();
    return users.map((user) => ({
      id: user.id,
      photoUrl: photoUrlFor(user.photoStoredName),
      gender: user.profile?.gender ?? null,
    }));
  }

  async create(payload: CreateUserInput): Promise<UserListItem> {
    const email = normalizeEmail(payload.email);

    if (await this.userRepository.findByEmail(email)) {
      throw this.createEmailInUseError();
    }

    // Şirket cebi birden çok kişide olabilir; yalnızca başkasının şahsi cebi olamaz
    await assertPhoneAvailable(payload.phone, {
      field: "phone",
      revealOwner: true,
      allowSharedCompany: true,
    });

    const osgbUsername = normalizeOsgbUsername(payload.osgbUsername);
    await this.assertOsgbUsernameAvailable(osgbUsername);

    // Ekipler kişi oluşturulmadan kontrol edilir: hatalı ekipte yarım kayıt kalmasın
    if (payload.teamIds?.length) {
      await this.assertTeamsExist(payload.teamIds);
    }

    try {
      const user = await this.userRepository.create({
        firstName: payload.firstName.trim(),
        lastName: payload.lastName.trim(),
        email,
        phone: normalizePhone(payload.phone),
        osgbUsername,
        personalVehiclePlate: payload.personalVehiclePlate || null,
        personalVehicleModel: payload.personalVehicleModel || null,
        role: payload.role ?? "USER",
        passwordHash: await hashPassword(this.getInitialPassword()),
        mustChangePassword: true,
      });

      // Yeni kişi, formda seçilen role karşılık gelen rolle başlar
      await assignDefaultRole(user.id, user.role);

      if (payload.teamIds?.length) {
        await this.syncTeams(user.id, payload.teamIds);
      }

      return this.serialize(user);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw this.createEmailInUseError();
      }
      throw error;
    }
  }

  async update(
    actorId: number,
    userId: number,
    payload: UpdateUserInput,
  ): Promise<UserListItem> {
    const user = await this.findOrThrow(userId);

    if (userId === actorId) {
      if (payload.isActive === false) {
        throw new AppError("Kendi hesabınızı pasife alamazsınız.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "CANNOT_DEACTIVATE_SELF",
        });
      }

      if (payload.role && payload.role !== user.role) {
        throw new AppError("Kendi rolünüzü değiştiremezsiniz.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "CANNOT_CHANGE_OWN_ROLE",
        });
      }
    }

    const email = payload.email ? normalizeEmail(payload.email) : undefined;

    if (
      email &&
      email !== user.email &&
      (await this.userRepository.findByEmail(email))
    ) {
      throw this.createEmailInUseError();
    }

    if (payload.phone) {
      // Şirket cebi birden çok kişide olabilir; yalnızca başkasının şahsi cebi olamaz
      await assertPhoneAvailable(payload.phone, {
        exceptUserId: userId,
        field: "phone",
        revealOwner: true,
        allowSharedCompany: true,
      });
    }

    const osgbUsername =
      payload.osgbUsername === undefined
        ? undefined
        : normalizeOsgbUsername(payload.osgbUsername);
    await this.assertOsgbUsernameAvailable(osgbUsername, userId);

    if (payload.teamIds?.length) {
      await this.assertTeamsExist(payload.teamIds);
    }

    try {
      const updated = await this.userRepository.update(userId, {
        firstName: payload.firstName?.trim(),
        lastName: payload.lastName?.trim(),
        email,
        phone:
          payload.phone === undefined
            ? undefined
            : normalizePhone(payload.phone),
        osgbUsername,
        personalVehiclePlate:
          payload.personalVehiclePlate === undefined
            ? undefined
            : payload.personalVehiclePlate || null,
        personalVehicleModel:
          payload.personalVehicleModel === undefined
            ? undefined
            : payload.personalVehicleModel || null,
        role: payload.role,
        isActive: payload.isActive,
      });

      // Şirket cebi değiştiyse kişide zimmetli cep telefonunun numarası da güncellenir
      if (payload.phone !== undefined && updated.phone !== user.phone) {
        await syncPersonLineToAssets(userId, "MOBILE", user.phone, updated.phone);
      }

      // Kişiler ekranında rol değiştiyse yetkilendirme rolleri de güncellenir
      if (payload.role && payload.role !== user.role) {
        await syncLegacyRoleChange(userId, user.role, payload.role);
      }

      // Ekipler (modüller) gönderildiyse üyelikler güncellenir
      if (payload.teamIds !== undefined) {
        await this.syncTeams(userId, payload.teamIds);
      }

      // Pasife alınan kişi o an sistemdeyse anında çıkarılır.
      if (payload.isActive === false) {
        await this.authSessionRepository.revokeAllForUser(userId);
      }

      // Pasife alınan kişi üyesi olduğu ekiplerden çıkar: rapor alıcısı ve
      // ekip rolü kalmasın, ekip de "pasif üye" yüzünden kaydedilemez olmasın.
      // Yöneticisi olduğu ekipler yeni yönetici seçilene kadar kalır.
      if (payload.isActive === false && user.isActive) {
        await this.userRepository.removeFromAllTeams(userId);
      }

      return this.serialize(updated);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw this.createEmailInUseError();
      }
      throw error;
    }
  }

  async resetPassword(actorId: number, userId: number): Promise<UserListItem> {
    if (userId === actorId) {
      throw new AppError(
        "Kendi şifrenizi buradan sıfırlayamazsınız, şifre değiştirme ekranını kullanın.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "CANNOT_RESET_OWN_PASSWORD",
        },
      );
    }

    await this.findOrThrow(userId);

    const updated = await this.userRepository.resetToInitialPassword(
      userId,
      await hashPassword(this.getInitialPassword()),
    );
    await this.authSessionRepository.revokeAllForUser(userId);

    return this.serialize(updated);
  }

  private async findOrThrow(userId: number): Promise<User> {
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new AppError("Kişi bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "USER_NOT_FOUND",
      });
    }

    return user;
  }

  /** Seçilen ekiplerin hepsi var mı */
  private async assertTeamsExist(teamIds: number[]): Promise<void> {
    const wanted = [...new Set(teamIds)];
    const found = await this.userRepository.findExistingTeamIds(wanted);

    if (found.length !== wanted.length) {
      throw new AppError("Seçilen ekiplerden biri bulunamadı.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "TEAM_NOT_FOUND",
        errors: [{ field: "teamIds", message: "Seçilen ekiplerden biri bulunamadı." }],
      });
    }
  }

  /**
   * Ekip üyeliklerini verilen listeyle eşitler. Sadece TeamMember'a dokunur:
   * yöneticilik Team.managerId'de tutulduğu için değişmez. Yöneticisi olduğu
   * ekiplerdeki mevcut üyelik kaydı da olduğu gibi kalır.
   */
  private async syncTeams(userId: number, teamIds: number[]): Promise<void> {
    const managed = await this.userRepository.findManagedTeamIds(userId);
    const memberIds = [...new Set(teamIds)].filter((id) => !managed.includes(id));
    await this.userRepository.replaceTeamMemberships(userId, memberIds, managed);
  }

  private getInitialPassword(): string {
    if (!env.initialPassword || env.initialPassword.length < 8) {
      throw new Error(
        "INITIAL_PASSWORD tanımlı değil ya da 8 karakterden kısa.",
      );
    }
    return env.initialPassword;
  }

  /** Aynı OSGB kullanıcı adı iki kişide olamaz: olay kimin raporuna düşeceğini bilemez */
  private async assertOsgbUsernameAvailable(
    osgbUsername: string | null | undefined,
    exceptUserId?: number,
  ): Promise<void> {
    if (!osgbUsername) return;

    const owner = await this.userRepository.findByOsgbUsername(osgbUsername);

    if (owner && owner.id !== exceptUserId) {
      throw new AppError(
        `Bu OSGB kullanıcı adı ${owner.firstName} ${owner.lastName} kişisine tanımlı.`,
        {
          statusCode: HTTP_STATUS.CONFLICT,
          code: "OSGB_USERNAME_IN_USE",
          errors: [{ field: "osgbUsername", message: "Bu OSGB kullanıcı adı başka bir kişide." }],
        },
      );
    }
  }

  private createEmailInUseError(): AppError {
    return new AppError("Bu e-posta adresiyle kayıtlı bir kişi zaten var.", {
      statusCode: HTTP_STATUS.CONFLICT,
      code: "EMAIL_ALREADY_IN_USE",
      errors: [{ field: "email", message: "Bu e-posta zaten kayıtlı." }],
    });
  }

  private serialize(user: User): UserListItem {
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      osgbUsername: user.osgbUsername,
      personalVehiclePlate: user.personalVehiclePlate,
      personalVehicleModel: user.personalVehicleModel,
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      createdAt: user.createdAt.toISOString(),
    };
  }
}