import type { Request, Response } from "express";
import { z } from "zod";
import { runTickoraGuide } from "../services/tickora-guide-service.js";
import { asyncHandler } from "../shared/async-handler.js";

const chatSchema = z.object({
  sessionId: z.string().min(4).max(100).default("default-session"),
  message: z.string().min(1).max(400),
  cityHint: z.string().max(100).optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  preferredProvider: z.enum(["auto", "groq", "gemini", "openrouter"]).default("auto"),
  stream: z.boolean().default(true),
});

export const guideChat = asyncHandler(async (request: Request, response: Response) => {
  const input = chatSchema.parse(request.body ?? {});

  if (!input.stream) {
    const result = await runTickoraGuide(input);
    response.json({ data: result });
    return;
  }

  response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  response.setHeader("Cache-Control", "no-cache, no-transform");
  response.setHeader("Connection", "keep-alive");
  response.flushHeaders?.();

  await runTickoraGuide({
    ...input,
    onEvent: (event) => {
      response.write(`data: ${JSON.stringify(event)}\n\n`);
    },
  });

  response.end();
});
