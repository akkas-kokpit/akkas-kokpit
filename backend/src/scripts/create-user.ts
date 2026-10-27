  import { prisma } from "../config/env.js";
  import { normalizeEmail } from "../utils/normalize-email.js";
  import { assignDefaultRole } from "../utils/default-role.js";
  import { hashPassword } from "../utils/password.js";
  import { isUserRoleValue } from "../utils/user-role.js";

  async function main() {
    const [firstName, lastName, rawEmail, rawRole = "USER"] =
      process.argv.slice(2);

    if (!firstName || !lastName || !rawEmail) {
      throw new Error(
        "Kullanım: npm run create:user -- <Ad> <Soyad> <e-posta> [ADMIN|VEHICLE_MANAGER|USER]",
      );
    }

    const role = rawRole.toUpperCase();

    if (!isUserRoleValue(role)) {
      throw new Error(`Geçersiz rol: ${rawRole}`);
    }

    const initialPassword = process.env.INITIAL_PASSWORD;

    if (!initialPassword || initialPassword.length < 8) {
      throw new Error("INITIAL_PASSWORD tanımlı değil ya da 8 karakterden kısa.");
    }

    const user = await prisma.user.create({
      data: {
        firstName,
        lastName,
        email: normalizeEmail(rawEmail),
        passwordHash: await hashPassword(initialPassword),
        role,
        mustChangePassword: true,
      },
    });

    await assignDefaultRole(user.id, user.role);

    console.log(
      `Kullanıcı oluşturuldu: #${user.id} ${user.email} (${user.role})`,
    );
  }

  main()
    .catch((error: unknown) => {
      console.error(
        "Kullanıcı oluşturulamadı:",
        error instanceof Error ? error.message : error,
      );
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
