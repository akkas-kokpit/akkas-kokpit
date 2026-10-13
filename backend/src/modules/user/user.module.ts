import { UserController } from "../../controllers/user.controller.js";
import { AuthSessionRepository } from "../../repositories/auth-session.repository.js";
import { UserRepository } from "../../repositories/user.repository.js";
import { UserService } from "../../services/user.service.js";

const userRepository = new UserRepository();
const authSessionRepository = new AuthSessionRepository();

const userService = new UserService(userRepository, authSessionRepository);

export const userController = new UserController(userService);
