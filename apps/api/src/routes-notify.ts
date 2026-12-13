/**
 * 站内通知路由（M3）：
 *   GET  /v1/me/notifications?limit=&before=
 *   POST /v1/me/notifications/read  { ids?: number[]; all?: boolean }
 *
 * 身份与会话贯通：cookie 优先，其次 x-user-id，最后 anonymous。
 * 匿名也能读到种子通知，不要求登录（登录只解锁跨设备同步）。
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  MarkReadResponseSchema,
  NOTIFICATION_PAGE_LIMIT,
  NotificationListSchema,
} from "@gitatlas/shared";
import { AuthService } from "./auth-service.js";
import { listNotifications, markNotificationsRead } from "./notify-service.js";
import type { PluginOptions } from "./types.js";

const ReadBodySchema = z.object({
  ids: z.array(z.number().int().positive()).max(500).optional(),
  all: z.boolean().optional(),
});

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function notifyRoute(app: FastifyInstance, opts: PluginOptions) {
  const { db } = opts;
  const auth = opts.authService ?? new AuthService({ db });

  app.get("/me/notifications", async (req, reply) => {
    const query = req.query as { limit?: string | string[]; before?: string | string[] };

    let limit = NOTIFICATION_PAGE_LIMIT;
    const rawLimit = one(query.limit);
    if (rawLimit !== undefined) {
      limit = Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1) {
        return reply.code(400).send({ error: "invalid limit" });
      }
      limit = Math.min(limit, NOTIFICATION_PAGE_LIMIT);
    }

    let before: Date | null = null;
    const rawBefore = one(query.before);
    if (rawBefore !== undefined && rawBefore.trim() !== "") {
      before = new Date(rawBefore);
      if (Number.isNaN(before.getTime())) {
        return reply.code(400).send({ error: "invalid before (expect ISO date)" });
      }
    }

    const userId = await auth.resolveUserId(req);
    const list = await listNotifications(db, { userId, limit, before });
    return NotificationListSchema.parse(list);
  });

  app.post("/me/notifications/read", async (req, reply) => {
    const body = ReadBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      return reply.code(400).send({ error: "invalid body", detail: body.error.flatten() });
    }
    const ids = body.data.ids ?? [];
    if (body.data.all !== true && ids.length === 0) {
      return reply.code(400).send({ error: "ids or all required" });
    }

    const userId = await auth.resolveUserId(req);
    const result = await markNotificationsRead(db, {
      userId,
      ids,
      all: body.data.all === true,
    });
    return MarkReadResponseSchema.parse(result);
  });
}
