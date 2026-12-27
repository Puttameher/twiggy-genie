import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { ZodError, z } from "zod";
import {
  addToCartInputSchema,
  evalTokenInputSchema,
  loginInputSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  signupInputSchema,
  updateProfileInputSchema,
  type UserProfile
} from "@twiggy/shared";
import { CommerceError } from "./lib/errors.js";
import { createUserMcpServer } from "./mcp/server.js";
import { runGenieTurn, streamGenieTurn } from "./agent/genieAgent.js";
import {
  ContextEngineStore,
  extractMemoriesFromChat,
  formatContextPromptBlock,
  partitionContextWindow
} from "./agent/contextEngine.js";
import type { TurnGateState } from "./agent/confirmationGate.js";
import type { CommerceService } from "./services/commerceService.js";

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
    }
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function createApp(
  service: CommerceService,
  options: {
    appOrigin?: string;
    authRateLimitMax?: number;
    evalRateLimitMax?: number;
    contextStore?: ContextEngineStore;
  } = {}
) {
  const contextStore = options.contextStore;
  const app = express();
  app.set("trust proxy", 1);

  const allowedOrigins = (options.appOrigin ?? process.env.APP_ORIGIN ?? "http://localhost:3000")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      exposedHeaders: ["Mcp-Session-Id"]
    })
  );

  app.use(express.json({ limit: "1mb" }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options.authRateLimitMax ?? 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many auth requests. Try again later." } }
  });

  const evalLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: options.evalRateLimitMax ?? 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many eval token requests." } }
  });

  const agentLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many Genie chat requests. Wait a moment and retry." } }
  });

  // Track server-side confirmation gate state (backed in Postgres when contextStore is active).
  const agentGateStates = new Map<string, TurnGateState>();
  const clearGate = (userId: string) => {
    agentGateStates.delete(userId);
    if (contextStore) {
      void contextStore.clearActiveGateState(userId).catch(() => undefined);
    }
  };

  const requireAuth = async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = extractBearer(req);
      if (!token) {
        throw new CommerceError("UNAUTHORISED", "Missing Authorization Bearer token.", 401);
      }
      req.user = await service.authenticateToken(token);
      next();
    } catch (err) {
      next(err);
    }
  };

  // Health check
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "twiggy-genie-server", time: new Date().toISOString() });
  });

  // ---- Auth ----
  app.post("/api/auth/signup", authLimiter, async (req, res, next) => {
    try {
      const parsed = signupInputSchema.parse(req.body);
      const result = await service.signup(parsed);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/auth/login", authLimiter, async (req, res, next) => {
    try {
      const parsed = loginInputSchema.parse(req.body);
      const result = await service.login(parsed);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/auth/logout", requireAuth, async (req, res, next) => {
    try {
      const tokens = await service.listTokens(req.user!.id);
      const webToken = tokens.find((t) => !t.revokedAt && t.label === "web-session");
      if (webToken) {
        await service.revokeToken(req.user!.id, webToken.id);
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Exact automated eval test contract:
  // POST /api/eval/token { diet, allergens, city, budget } -> { token }
  app.post("/api/eval/token", evalLimiter, async (req, res, next) => {
    try {
      const parsed = evalTokenInputSchema.parse(req.body);
      const { token } = await service.createEvalUserAndToken(parsed);
      res.status(201).json({ token });
    } catch (err) {
      next(err);
    }
  });

  // ---- Profile & Tokens ----
  app.get("/api/profile", requireAuth, async (req, res, next) => {
    try {
      res.json(await service.getProfile(req.user!.id));
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/profile", requireAuth, async (req, res, next) => {
    try {
      const parsed = updateProfileInputSchema.parse(req.body);
      res.json(await service.updateProfile(req.user!.id, parsed));
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/tokens", requireAuth, async (req, res, next) => {
    try {
      res.json({ tokens: await service.listTokens(req.user!.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/tokens", requireAuth, async (req, res, next) => {
    try {
      const label = z.object({ label: z.string().min(1).max(60).default("mcp-client") }).parse(req.body ?? {}).label;
      const token = await service.issueToken(req.user!.id, label);
      res.status(201).json({ token, label });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/tokens/:id", requireAuth, async (req, res, next) => {
    try {
      const ok = await service.revokeToken(req.user!.id, String(req.params.id));
      if (!ok) {
        throw new CommerceError("NOT_FOUND", "Token not found.", 404);
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---- Catalog ----
  app.get("/api/restaurants", requireAuth, async (req, res, next) => {
    try {
      const parsed = searchRestaurantsInputSchema.parse({
        city: typeof req.query.city === "string" ? req.query.city : undefined,
        cuisine: typeof req.query.cuisine === "string" ? req.query.cuisine : undefined,
        query: typeof req.query.query === "string" ? req.query.query : undefined,
        vegOnly: req.query.vegOnly === "true" ? true : undefined,
        jainOnly: req.query.jainOnly === "true" ? true : undefined,
        openOnly: req.query.openOnly === "true" ? true : undefined,
        maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
        minRating: req.query.minRating ? Number(req.query.minRating) : undefined,
        maxEtaMinutes: req.query.maxEtaMinutes ? Number(req.query.maxEtaMinutes) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined
      });
      const restaurants = await service.searchRestaurants(req.user!.id, parsed);
      res.json({ count: restaurants.length, restaurants });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/restaurants/:id/menu", requireAuth, async (req, res, next) => {
    try {
      const result = await service.getMenu(req.user!.id, String(req.params.id), {
        query: typeof req.query.query === "string" ? req.query.query : undefined,
        maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
        spicyMin: req.query.spicyMin ? Number(req.query.spicyMin) : undefined
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // ---- Cart ----
  app.get("/api/cart", requireAuth, async (req, res, next) => {
    try {
      res.json(await service.viewCart(req.user!.id));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/cart/items", requireAuth, async (req, res, next) => {
    try {
      const parsed = addToCartInputSchema.parse(req.body);
      const result = await service.addToCart(req.user!.id, parsed);
      if (result.added) clearGate(req.user!.id);
      res.status(result.added ? 200 : 409).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/cart/items/:dishId", requireAuth, async (req, res, next) => {
    try {
      const { quantity } = z.object({ quantity: z.number().int().min(0).max(50) }).parse(req.body);
      clearGate(req.user!.id);
      res.json(await service.updateCartItemQuantity(req.user!.id, String(req.params.dishId), quantity));
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/cart", requireAuth, async (req, res, next) => {
    try {
      clearGate(req.user!.id);
      res.json(await service.clearCart(req.user!.id));
    } catch (err) {
      next(err);
    }
  });

  // ---- Suggestions (G2: "Your usual" + Bonus: Time-of-day IST) ----
  app.get("/api/suggestions/usual", requireAuth, async (req, res, next) => {
    try {
      res.json(await service.getUsualSuggestions(req.user!.id, 3));
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/suggestions/time", requireAuth, async (req, res, next) => {
    try {
      res.json(await service.getTimeOfDaySuggestions(req.user!.id, 3));
    } catch (err) {
      next(err);
    }
  });

  // ---- Orders ----
  app.post("/api/orders/preview", requireAuth, async (req, res, next) => {
    try {
      const parsed = previewOrderInputSchema.parse(req.body ?? {});
      const result = await service.previewOrder(req.user!.id, parsed);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders", requireAuth, async (req, res, next) => {
    try {
      const parsed = placeOrderInputSchema.parse(req.body);
      const order = await service.placeOrder(req.user!.id, parsed);
      clearGate(req.user!.id);

      // Tier 3 (Hybrid RAG): record verified order habits in pgvector + tsvector
      if (contextStore) {
        const userId = req.user!.id;
        void (async () => {
          try {
            await contextStore.upsertMemory({
              userId,
              factText: `Frequently orders from ${order.restaurantName}`,
              category: "order_habit",
              source: "order",
              confidence: 0.9
            });
            for (const item of order.items.slice(0, 3)) {
              await contextStore.upsertMemory({
                userId,
                factText: `Has ordered ${item.dishName} from ${order.restaurantName}`,
                category: "order_habit",
                source: "order",
                confidence: 0.85
              });
            }
          } catch (memErr) {
            console.warn("[contextEngine] order memory upsert skipped:", memErr);
          }
        })();
      }

      res.status(201).json(order);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/orders", requireAuth, async (req, res, next) => {
    try {
      res.json({ orders: await service.listOrders(req.user!.id) });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/orders/:id", requireAuth, async (req, res, next) => {
    try {
      res.json(await service.trackOrder(req.user!.id, String(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  // Live order status stream over SSE (Extra #1)
  app.get("/api/orders/:id/stream", requireAuth, async (req, res, next) => {
    try {
      const orderId = String(req.params.id);
      const userId = req.user!.id;
      const initial = await service.trackOrder(userId, orderId);

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();

      const send = (payload: unknown) => {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };

      send(initial);
      if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
        res.end();
        return;
      }

      const timer = setInterval(async () => {
        try {
          const current = await service.trackOrder(userId, orderId);
          send(current);
          if (current.status === "DELIVERED" || current.status === "CANCELLED") {
            clearInterval(timer);
            res.end();
          }
        } catch {
          clearInterval(timer);
          res.end();
        }
      }, 2000);

      req.on("close", () => {
        clearInterval(timer);
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders/:id/cancel", requireAuth, async (req, res, next) => {
    try {
      res.json(await service.cancelOrder(req.user!.id, String(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  // ---- 3-Tier Context + Hybrid RAG (pgvector + tsvector + RRF) ----
  app.get("/api/chat/session", requireAuth, async (req, res, next) => {
    try {
      if (!contextStore) {
        res.json({ id: null, title: "Genie Chat", summary: { olderTurnsCount: 0 }, messages: [], memories: [] });
        return;
      }
      const userId = req.user!.id;
      const [session, memories] = await Promise.all([
        contextStore.getOrCreateActiveSession(userId),
        contextStore.listMemories(userId)
      ]);
      // Warm in-memory gate cache from durable session state after server restarts
      if (session.gateState.pendingConfirmationId && !agentGateStates.has(userId)) {
        agentGateStates.set(userId, session.gateState);
      }
      res.json({ id: session.id, title: session.title, summary: session.summary, messages: session.messages, memories });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/chat/reset", requireAuth, async (req, res, next) => {
    try {
      const userId = req.user!.id;
      clearGate(userId);
      if (!contextStore) {
        res.json({ id: null, title: "Genie Chat", summary: { olderTurnsCount: 0 } });
        return;
      }
      const fresh = await contextStore.createFreshSession(userId);
      res.status(201).json({ id: fresh.id, title: fresh.title, summary: fresh.summary });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/memories", requireAuth, async (req, res, next) => {
    try {
      if (!contextStore) {
        res.json({ memories: [] });
        return;
      }
      const memories = await contextStore.listMemories(req.user!.id);
      res.json({ memories });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/memories/:id", requireAuth, async (req, res, next) => {
    try {
      if (!contextStore) {
        throw new CommerceError("NOT_FOUND", "Memory store unavailable.", 404);
      }
      const ok = await contextStore.deleteMemory(req.user!.id, String(req.params.id));
      if (!ok) {
        throw new CommerceError("NOT_FOUND", "Memory not found.", 404);
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---- Genie Agent ----
  const chatRequestSchema = z.object({
    messages: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().min(1).max(4000)
        })
      )
      .min(1)
      .max(40),
    signals: z
      .object({
        confirmOrderClick: z.boolean().optional(),
        ackOverBudgetClick: z.boolean().optional(),
        ackHighValueClick: z.boolean().optional()
      })
      .optional(),
    resetGate: z.boolean().optional()
  });

  async function prepareContextForTurn(
    userId: string,
    incomingMessages: Array<{ role: "user" | "assistant"; content: string }>,
    resetGate = false
  ) {
    const emptyGate: TurnGateState = {
      pendingConfirmationId: null,
      sawOverBudgetWarning: false,
      sawHighValueWarning: false
    };
    const lastUserText =
      [...incomingMessages].reverse().find((m) => m.role === "user")?.content ?? "";

    if (!contextStore) {
      return {
        session: null,
        lastUserText,
        hotWindow: incomingMessages.map((m) => ({ role: m.role, content: m.content })),
        summary: { olderTurnsCount: 0 },
        relevantMemories: [],
        priorGateState: resetGate ? emptyGate : (agentGateStates.get(userId) ?? emptyGate),
        extraContextBlock: undefined as string | undefined
      };
    }

    const session = await contextStore.getOrCreateActiveSession(userId);
    const priorGateState = resetGate
      ? emptyGate
      : (agentGateStates.get(userId) ?? session.gateState ?? emptyGate);

    if (lastUserText.trim()) {
      const extracted = extractMemoriesFromChat(lastUserText);
      await Promise.all(
        extracted.map((m) =>
          contextStore
            .upsertMemory({
              userId,
              factText: m.factText,
              category: m.category,
              source: "chat",
              confidence: 0.78
            })
            .catch((err) => console.warn("[contextEngine] memory upsert skipped:", err))
        )
      );
      await contextStore.saveMessage({
        sessionId: session.id,
        userId,
        role: "user",
        content: lastUserText
      });
    }

    const combinedHistory = [
      ...session.messages.map((m) => ({
        role: m.role,
        content: m.content,
        toolTrace: m.toolTrace
      })),
      ...(lastUserText.trim()
        ? [{ role: "user" as const, content: lastUserText, toolTrace: [] }]
        : [])
    ];

    const { hotWindow, summary } = partitionContextWindow(combinedHistory, session.summary);
    const relevantMemories = lastUserText.trim()
      ? await contextStore.searchRelevantMemories(userId, lastUserText, 3).catch(() => [])
      : [];
    const block = formatContextPromptBlock(summary, relevantMemories);

    return {
      session,
      lastUserText,
      hotWindow,
      summary,
      relevantMemories,
      priorGateState,
      extraContextBlock: block || undefined
    };
  }

  async function finalizeContextAfterTurn(
    userId: string,
    prepared: Awaited<ReturnType<typeof prepareContextForTurn>>,
    result: { text: string; toolTrace: unknown[]; gateState: TurnGateState; modelId: string; latencyMs: number }
  ) {
    agentGateStates.set(userId, result.gateState);
    if (!contextStore || !prepared.session) {
      return {
        sessionId: null,
        summary: prepared.summary,
        memoriesUsed: 0,
        ragMode: "hybrid_pgvector_tsvector_rrf" as const
      };
    }

    await contextStore.saveMessage({
      sessionId: prepared.session.id,
      userId,
      role: "assistant",
      content: result.text,
      toolTrace: result.toolTrace as never,
      modelId: result.modelId,
      latencyMs: result.latencyMs
    });

    const allAfterTurn = [
      ...prepared.session.messages.map((m) => ({
        role: m.role,
        content: m.content,
        toolTrace: m.toolTrace
      })),
      ...(prepared.lastUserText.trim()
        ? [{ role: "user" as const, content: prepared.lastUserText, toolTrace: [] }]
        : []),
      {
        role: "assistant" as const,
        content: result.text,
        toolTrace: result.toolTrace as never
      }
    ];
    const { summary: updatedSummary } = partitionContextWindow(
      allAfterTurn,
      prepared.session.summary
    );
    await contextStore.updateSessionState(prepared.session.id, updatedSummary, result.gateState);

    return {
      sessionId: prepared.session.id,
      summary: updatedSummary,
      memoriesUsed: prepared.relevantMemories.length,
      ragMode: "hybrid_pgvector_tsvector_rrf" as const
    };
  }

  app.post("/api/agent/chat", requireAuth, agentLimiter, async (req, res, next) => {
    try {
      const parsed = chatRequestSchema.parse(req.body);
      const token = extractBearer(req)!;
      const userId = req.user!.id;

      const mcpUrl =
        process.env.MCP_SERVER_URL?.trim() ||
        `http://127.0.0.1:${process.env.PORT ?? "4000"}/mcp`;

      const [currentCart, prepared] = await Promise.all([
        service.viewCart(userId),
        prepareContextForTurn(userId, parsed.messages, Boolean(parsed.resetGate))
      ]);

      const result = await runGenieTurn({
        mcpUrl,
        bearerToken: token,
        user: req.user!,
        messages: prepared.hotWindow,
        priorGateState: prepared.priorGateState,
        cart: currentCart,
        extraContextBlock: prepared.extraContextBlock,
        signals: parsed.signals
      });

      const contextMeta = await finalizeContextAfterTurn(userId, prepared, result);
      const cart = await service.viewCart(userId);
      res.json({
        text: result.text,
        toolTrace: result.toolTrace,
        gateState: result.gateState,
        usage: result.usage,
        provider: result.provider,
        modelId: result.modelId,
        latencyMs: result.latencyMs,
        cart,
        contextMeta
      });
    } catch (err) {
      next(err);
    }
  });

  // G1: True SSE streaming Genie chat (live tool calls + text deltas + final cart + contextMeta)
  app.post("/api/agent/stream", requireAuth, agentLimiter, async (req, res) => {
    let parsed: z.infer<typeof chatRequestSchema>;
    try {
      const rawBody = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
      const cleanedMessages = Array.isArray(rawBody.messages)
        ? rawBody.messages.filter(
            (m): m is { role: string; content: string } =>
              Boolean(m && typeof m === "object" && typeof (m as { content?: unknown }).content === "string" && (m as { content: string }).content.trim().length > 0)
          )
        : rawBody.messages;
      parsed = chatRequestSchema.parse({ ...rawBody, messages: cleanedMessages });
    } catch (err) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Invalid chat payload.", issues: err instanceof ZodError ? err.issues : undefined }
      });
      return;
    }

    const token = extractBearer(req)!;
    const userId = req.user!.id;

    const mcpUrl =
      process.env.MCP_SERVER_URL?.trim() ||
      `http://127.0.0.1:${process.env.PORT ?? "4000"}/mcp`;

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const [currentCart, prepared] = await Promise.all([
        service.viewCart(userId),
        prepareContextForTurn(userId, parsed.messages, Boolean(parsed.resetGate))
      ]);

      const result = await streamGenieTurn(
        {
          mcpUrl,
          bearerToken: token,
          user: req.user!,
          messages: prepared.hotWindow,
          priorGateState: prepared.priorGateState,
          cart: currentCart,
          extraContextBlock: prepared.extraContextBlock,
          signals: parsed.signals
        },
        (evt) => {
          if (evt.type !== "done") {
            writeEvent(evt.type, evt);
          }
        }
      );

      const contextMeta = await finalizeContextAfterTurn(userId, prepared, result);
      const cart = await service.viewCart(userId);
      writeEvent("done", { ...result, cart, contextMeta });
    } catch (err) {
      const code = err instanceof CommerceError ? err.code : "AGENT_ERROR";
      const message =
        err instanceof Error
          ? err.message
          : "Genie could not complete this request. Please retry.";
      writeEvent("error", { code, message });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  // ---- Streamable HTTP MCP Endpoint (/mcp) ----
  // Stateless per-request transport bound strictly to the authenticated bearer user.
  app.post("/mcp", requireAuth, async (req, res) => {
    const server = createUserMcpServer(service, req.user!.id);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("MCP transport error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal MCP server error." },
          id: null
        });
      }
    }
  });

  app.get("/mcp", (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed. Use POST /mcp with a Bearer token." },
      id: null
    });
  });

  app.delete("/mcp", (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Stateless MCP server: sessions are not persisted." },
      id: null
    });
  });

  // Central error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload.",
          issues: err.issues
        }
      });
      return;
    }
    if (err instanceof CommerceError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {})
        }
      });
      return;
    }
    console.error("Unhandled server error:", err);
    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "Unexpected server error." }
    });
  });

  return app;
}
