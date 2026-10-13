import { z } from "zod";

export const requestEnvelopeSchema = <T extends z.ZodTypeAny>(bodySchema: T) =>
  z.object({
    body: bodySchema,
  });
