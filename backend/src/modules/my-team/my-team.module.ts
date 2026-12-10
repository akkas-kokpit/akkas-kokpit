import { MyTeamController } from "../../controllers/my-team.controller.js";
import { MyTeamRepository } from "../../repositories/my-team.repository.js";
import { PdksRepository } from "../../repositories/pdks.repository.js";
import { MyTeamService } from "../../services/my-team.service.js";
import { PdksService } from "../../services/pdks.service.js";

const myTeamService = new MyTeamService(
  new MyTeamRepository(),
  new PdksService(new PdksRepository()),
);

export const myTeamController = new MyTeamController(myTeamService);
