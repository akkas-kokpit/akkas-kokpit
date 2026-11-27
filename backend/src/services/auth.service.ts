import type { User } from "../generated/prisma/client.js";

import { env } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import type { AuthSessionRepository } from "../repositories/auth-session.repository.js";
import type { UserRepository } from "../repositories/user.repository.js";
import type {
  AuthProfileResponse,
  AuthResponse,
  AuthUser,
  ChangePasswordInput,
  LoginInput,
} from "../types/auth.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { signAccessToken } from "../utils/jwt.js";
import { normalizeEmail } from "../utils/normalize-email.js";
import { comparePassword, hashPassword } from "../utils/password.js";
import {
  isRealImageFile,
  photoUrlFor,
  removePhotoFile,
} from "../utils/profile-photo-storage.js";
import { serializeAuthUser } from "../utils/serialize-auth-user.js";

export class AuthService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly authSessionRepository: AuthSessionRepository,
  ) { }

  async login(payload: LoginInput): Promise<AuthResponse> {
    const user = await this.userRepository.findByEmail(
      normalizeEmail(payload.email),
    );

    if (!user) {
      throw this.createInvalidCredentialsError();
    }

    const isPasswordValid = await comparePassword(
      payload.password,
      user.passwordHash,
    );

    if (!isPasswordValid) {
      throw this.createInvalidCredentialsError();
    }

    if (!user.isActive) {
      throw new AppError("Kullanıcı hesabı pasif durumda.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "USER_INACTIVE",
      });
    }

    return this.createAuthResponse(user);
  }

  async getProfile(userId: number): Promise<AuthProfileResponse> {
    const user = await this.findUserOrThrow(userId);

    return {
      user: await this.toAuthUser(user),
    };
  }

  async changePassword(
    userId: number,
    sessionId: string,
    payload: ChangePasswordInput,
  ): Promise<AuthProfileResponse> {
    const user = await this.findUserOrThrow(userId);

    const isCurrentPasswordValid = await comparePassword(
      payload.currentPassword,
      user.passwordHash,
    );

    if (!isCurrentPasswordValid) {
      throw new AppError("Mevcut şifre hatalı.", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: "INVALID_CURRENT_PASSWORD",
        errors: [
          {
            field: "currentPassword",
            message: "Mevcut şifre hatalı.",
          },
        ],
      });
    }

    if (env.initialPassword && payload.newPassword === env.initialPassword) {
      throw new AppError("Yeni şifre başlangıç şifresiyle aynı olamaz.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "PASSWORD_NOT_ALLOWED",
        errors: [
          {
            field: "newPassword",
            message: "Yeni şifre başlangıç şifresiyle aynı olamaz.",
          },
        ],
      });
    }

    const passwordHash = await hashPassword(payload.newPassword);
    const updatedUser = await this.userRepository.updatePassword(
      user.id,
      passwordHash,
    );

    await this.authSessionRepository.revokeOthersForUser(user.id, sessionId);

    return {
      user: await this.toAuthUser(updatedUser),
    };
  }

  /**
   * Yüklenen fotoğrafı kişinin profil fotoğrafı yapar, eskisini siler.
   * Hata olursa yeni dosyayı silmek controller'ın işidir.
   */
  async updatePhoto(
    userId: number,
    storedName: string,
    filePath: string,
  ): Promise<AuthProfileResponse> {
    if (!(await isRealImageFile(filePath))) {
      throw new AppError("Dosya geçerli bir fotoğraf değil.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "INVALID_FILE_TYPE",
      });
    }

    const user = await this.findUserOrThrow(userId);
    const updated = await this.userRepository.updatePhoto(userId, storedName);

    if (user.photoStoredName && user.photoStoredName !== storedName) {
      await removePhotoFile(user.photoStoredName);
    }

    return { user: await this.toAuthUser(updated) };
  }

  /** Profil fotoğrafını kaldırır; kişi tekrar avatarına döner */
  async removePhoto(userId: number): Promise<AuthProfileResponse> {
    const user = await this.findUserOrThrow(userId);
    const updated = await this.userRepository.updatePhoto(userId, null);
    await removePhotoFile(user.photoStoredName);

    return { user: await this.toAuthUser(updated) };
  }

  async recordActivity(sessionId: string): Promise<void> {
    const result = await this.authSessionRepository.touch(sessionId);

    if (result.count === 0) {
      throw new AppError("Oturum süresi doldu. Lütfen tekrar giriş yapın.", {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        code: "SESSION_EXPIRED",
      });
    }
  }

  async logout(sessionId: string): Promise<void> {
    await this.authSessionRepository.revoke(sessionId);
  }

  private async findUserOrThrow(userId: number): Promise<User> {
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new AppError("Kullanıcı bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "USER_NOT_FOUND",
      });
    }

    return user;
  }

  private async createAuthResponse(user: User): Promise<AuthResponse> {
    const session = await this.authSessionRepository.create(user.id);

    return {
      user: await this.toAuthUser(user),
      accessToken: signAccessToken({
        sub: user.id,
        role: user.role,
        sessionId: session.id,
      }),
    };
  }

  /** Girişte ve profilde dönen kullanıcı bilgisi: modüller, izinler, ekipler ve cinsiyet (avatar için) */
  private async toAuthUser(user: User): Promise<AuthUser> {
    const [modules, permissions, teams, gender] = await Promise.all([
      this.userRepository.findModuleCodes(user.id),
      this.userRepository.findPermissions(user.id),
      this.userRepository.findTeamNames(user.id),
      this.userRepository.findGender(user.id),
    ]);

    return {
      ...serializeAuthUser(user, modules, permissions),
      teams,
      gender,
      photoUrl: photoUrlFor(user.photoStoredName),
    };
  }

  private createInvalidCredentialsError(): AppError {
    return new AppError("E-posta veya şifre hatalı.", {
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: "INVALID_CREDENTIALS",
    });
  }
}