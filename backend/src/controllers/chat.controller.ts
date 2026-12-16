import type { NextFunction, Request, Response } from "express";

import { AppError } from "../errors/app-error.js";
import { chatMessagesQuerySchema } from "../schemas/chat.schema.js";
import type { ChatService } from "../services/chat.service.js";
import { chatFilePath, isChatInlineMime } from "../utils/chat-storage.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };
type MemberParams = { id: string; userId: string };
type MessageParams = { messageId: string };

/** Sık yenilenen cevaplar önbelleğe alınmasın */
function noStore(res: Response) {
  res.setHeader("Cache-Control", "no-store");
}

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  people = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const people = await this.chatService.people(req.user!.id);
      res.status(HTTP_STATUS.OK).json({ people });
    } catch (error) {
      next(error);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const conversations = await this.chatService.list(req.user!.id);
      noStore(res);
      res.status(HTTP_STATUS.OK).json({ conversations });
    } catch (error) {
      next(error);
    }
  };

  unreadCount = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const count = await this.chatService.unreadTotal(req.user!.id);
      noStore(res);
      res.status(HTTP_STATUS.OK).json({ count });
    } catch (error) {
      next(error);
    }
  };

  detail = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.detail(req.user!.id, Number(req.params.id));
      noStore(res);
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  openDirect = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.openDirect(req.user!.id, req.body.userId);
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  createGroup = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.createGroup(req.user!.id, req.body.name, req.body.memberIds);
      res.status(HTTP_STATUS.CREATED).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  updateGroup = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.updateGroup(req.user!.id, Number(req.params.id), req.body);
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  addMembers = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.addMembers(req.user!.id, Number(req.params.id), req.body.userIds);
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  removeMember = async (req: Request<MemberParams>, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.removeMember(
        req.user!.id,
        Number(req.params.id),
        Number(req.params.userId),
      );
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  setAdmin = async (req: Request<MemberParams>, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.setAdmin(
        req.user!.id,
        Number(req.params.id),
        Number(req.params.userId),
        req.body.isAdmin,
      );
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  messages = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const parsed = chatMessagesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError("Gönderilen bilgiler geçersiz.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "VALIDATION_ERROR",
        });
      }
      const result = await this.chatService.messages(req.user!.id, Number(req.params.id), parsed.data);
      noStore(res);
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  send = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      const replyToId = Number(req.body?.replyToId);
      const duration = Number(req.body?.voiceDuration);
      const message = await this.chatService.send(req.user!.id, Number(req.params.id), req.body?.body, files, {
        replyToId: Number.isInteger(replyToId) && replyToId > 0 ? replyToId : null,
        voice: req.body?.voice === "1",
        voiceDurationSec: Number.isFinite(duration) && duration > 0 ? Math.min(Math.round(duration), 3600) : null,
      });
      res.status(HTTP_STATUS.CREATED).json({ message });
    } catch (error) {
      next(error);
    }
  };

  /** Toplu mesaj (multipart): body, files, userIds (JSON dizi) */
  broadcast = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      let userIds: number[] = [];
      try {
        const parsed: unknown = JSON.parse(String(req.body?.userIds ?? "[]"));
        if (Array.isArray(parsed)) userIds = parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0);
      } catch {
        userIds = [];
      }
      const result = await this.chatService.broadcast(req.user!.id, req.body?.body, files, userIds);
      res.status(HTTP_STATUS.CREATED).json(result);
    } catch (error) {
      next(error);
    }
  };

  markRead = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      await this.chatService.markRead(req.user!.id, Number(req.params.id), req.body.messageId);
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  editMessage = async (req: Request<MessageParams>, res: Response, next: NextFunction) => {
    try {
      const message = await this.chatService.edit(req.user!.id, Number(req.params.messageId), req.body.body);
      res.status(HTTP_STATUS.OK).json({ message });
    } catch (error) {
      next(error);
    }
  };

  deleteMessage = async (req: Request<MessageParams>, res: Response, next: NextFunction) => {
    try {
      const message = await this.chatService.remove(req.user!.id, Number(req.params.messageId));
      res.status(HTTP_STATUS.OK).json({ message });
    } catch (error) {
      next(error);
    }
  };

  react = async (req: Request<MessageParams>, res: Response, next: NextFunction) => {
    try {
      const message = await this.chatService.react(req.user!.id, Number(req.params.messageId), req.body.emoji);
      res.status(HTTP_STATUS.OK).json({ message });
    } catch (error) {
      next(error);
    }
  };

  setPhoto = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new AppError("Fotoğraf seçin.", { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code: "VALIDATION_ERROR" });
      }
      const conversation = await this.chatService.setPhoto(req.user!.id, Number(req.params.id), req.file);
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  removePhoto = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.setPhoto(req.user!.id, Number(req.params.id), null);
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  servePhoto = async (req: Request<{ token: string }>, res: Response, next: NextFunction) => {
    try {
      const storedName = await this.chatService.resolvePhotoToken(req.params.token);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.sendFile(chatFilePath(storedName), (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  };

  updateSettings = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const conversation = await this.chatService.updateSettings(req.user!.id, Number(req.params.id), req.body);
      res.status(HTTP_STATUS.OK).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  search = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const query = typeof req.query.q === "string" ? req.query.q : "";
      const messages = await this.chatService.search(req.user!.id, Number(req.params.id), query);
      res.status(HTTP_STATUS.OK).json({ messages });
    } catch (error) {
      next(error);
    }
  };

  media = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const items = await this.chatService.media(req.user!.id, Number(req.params.id));
      noStore(res);
      res.status(HTTP_STATUS.OK).json({ items });
    } catch (error) {
      next(error);
    }
  };

  typing = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      await this.chatService.typing(req.user!.id, Number(req.params.id), req.body?.active !== false);
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  forward = async (req: Request<MessageParams>, res: Response, next: NextFunction) => {
    try {
      const sent = await this.chatService.forward(req.user!.id, Number(req.params.messageId), req.body.conversationIds);
      res.status(HTTP_STATUS.OK).json({ sent });
    } catch (error) {
      next(error);
    }
  };

  hideMessage = async (req: Request<MessageParams>, res: Response, next: NextFunction) => {
    try {
      await this.chatService.hide(req.user!.id, Number(req.params.messageId));
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  serveFile = async (req: Request<{ token: string }>, res: Response, next: NextFunction) => {
    try {
      const file = await this.chatService.resolveFileToken(req.params.token);

      // ?indir=1: tarayıcı açmak yerine indirir (İndir düğmesi)
      const disposition = isChatInlineMime(file.mimeType) && req.query.indir !== "1" ? "inline" : "attachment";
      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");

      res.sendFile(chatFilePath(file.storedName), (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  };
}
