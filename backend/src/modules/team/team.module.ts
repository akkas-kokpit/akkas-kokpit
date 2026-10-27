import { TeamController } from "../../controllers/team.controller.js";
import { TeamRepository } from "../../repositories/team.repository.js";
import { TeamService } from "../../services/team.service.js";

const teamRepository = new TeamRepository();
const teamService = new TeamService(teamRepository);

export const teamController = new TeamController(teamService);
