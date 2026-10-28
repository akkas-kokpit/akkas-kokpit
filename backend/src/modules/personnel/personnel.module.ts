import { PersonnelController } from "../../controllers/personnel.controller.js";
import { PersonnelRepository } from "../../repositories/personnel.repository.js";
import { UserRepository } from "../../repositories/user.repository.js";
import { PersonnelService } from "../../services/personnel.service.js";

const personnelRepository = new PersonnelRepository();
const userRepository = new UserRepository();

const personnelService = new PersonnelService(
    personnelRepository,
    userRepository,
);

export const personnelController = new PersonnelController(personnelService);