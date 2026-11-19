import { AssetController } from "../../controllers/asset.controller.js";
import { AssetRepository } from "../../repositories/asset.repository.js";
import { AssetService } from "../../services/asset.service.js";

const assetRepository = new AssetRepository();
const assetService = new AssetService(assetRepository);

export const assetController = new AssetController(assetService);