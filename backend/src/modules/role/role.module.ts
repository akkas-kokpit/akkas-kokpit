import { RoleController } from "../../controllers/role.controller.js";
import { RoleRepository } from "../../repositories/role.repository.js";
import { RoleService } from "../../services/role.service.js";

const roleRepository = new RoleRepository();
const roleService = new RoleService(roleRepository);

export const roleController = new RoleController(roleService);