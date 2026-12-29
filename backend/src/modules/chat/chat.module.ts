import { ChatController } from "../../controllers/chat.controller.js";
import { ChatRepository } from "../../repositories/chat.repository.js";
import { ChatService } from "../../services/chat.service.js";

const chatRepository = new ChatRepository();
export const chatService = new ChatService(chatRepository);

export const chatController = new ChatController(chatService);
