import { SwitchboardCallController } from "../../controllers/switchboard-call.controller.js";
import { SwitchboardCallRepository } from "../../repositories/switchboard-call.repository.js";
import { SwitchboardCallService } from "../../services/switchboard-call.service.js";

const switchboardCallService = new SwitchboardCallService(new SwitchboardCallRepository());

export const switchboardCallController = new SwitchboardCallController(switchboardCallService);