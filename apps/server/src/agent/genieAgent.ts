import { createMCPClient } from "@ai-sdk/mcp";
import { generateText, stepCountIs, streamText, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import type { CartView, UserProfile } from "@twiggy/shared";
import {
  checkPlaceOrderGate,
  checkPreviewGate,
  extractGateStateFromPreviewResult,
  type TurnGateState,
  type UserTurnSignals
} from "./confirmationGate.js";
import { buildGenieSystemPrompt } from "./prompt.js";
import { resolveLanguageModels, type ResolvedModel } from "./provider.js";

export interface ToolTraceEntry {
  toolName: string;
  input: Record<string, unknown>;
  outputSummary: unknown;
  blockedByGate: boolean;
  durationMs: number;
}

export interface AgentTurnInput {
  mcpUrl: string;
  bearerToken: string;
  user: UserProfile;
  messages: ModelMessage[];
  priorGateState: TurnGateState;
  cart?: CartView | null;
  extraContextBlock?: string;
  signals?: UserTurnSignals;
  maxSteps?: number;
}

export interface AgentTurnOutput {
  text: string;
  toolTrace: ToolTraceEntry[];
  gateState: TurnGateState;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  provider: string;
  modelId: string;
  latencyMs: number;
}

function getLastUserText(messages: ModelMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    if (typeof m.content === "string") return m.content;
    if (Array.isArray(m.content)) {
      return m.content
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join(" ");
    }
  }
  return "";
}

function parseToolPayload(output: unknown): Record<string, unknown> | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if (obj.structuredContent && typeof obj.structuredContent === "object") {
    return obj.structuredContent as Record<string, unknown>;
  }
  if (Array.isArray(obj.content)) {
    const first = obj.content.find(
      (c): c is { type: string; text: string } =>
        Boolean(c && typeof c === "object" && (c as { type?: string }).type === "text")
    );
    if (first?.text) {
      try {
        return JSON.parse(first.text) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  return obj;
}

function buildFallbackFromTrace(toolTrace: ToolTraceEntry[]): string {
  const placeEntry = [...toolTrace].reverse().find((t) => t.toolName === "place_order");
  if (placeEntry) {
    const payload = parseToolPayload(placeEntry.outputSummary);
    if (payload && typeof payload.id === "string" && payload.status) {
      return `Sent to kitchen! Order **${payload.id}** at **${String(payload.restaurantName ?? "kitchen")}** (₹${String(payload.total ?? "")}) is now **${String(payload.status)}**. Watch the live Order Cycle tracker on your ticket.`;
    }
  }

  const cancelEntry = [...toolTrace].reverse().find((t) => t.toolName === "cancel_order");
  if (cancelEntry) {
    const payload = parseToolPayload(cancelEntry.outputSummary);
    if (payload?.status === "CANCELLED") {
      return `Order **${String(payload.id ?? "")}** has been cancelled.`;
    }
  }

  const menuEntry = [...toolTrace].reverse().find((t) => t.toolName === "get_menu");
  if (menuEntry) {
    const payload = parseToolPayload(menuEntry.outputSummary);
    const rest = payload?.restaurant as { name?: string; etaMinutes?: number; isOpenNow?: boolean } | undefined;
    const dishes = Array.isArray(payload?.dishes)
      ? (payload.dishes as Array<{ name: string; price: number; spiceLevel: number; vegType: string; safeForUser?: boolean }>)
      : [];
    const safe = dishes.filter((d) => d.safeForUser !== false).slice(0, 3);
    if (safe.length > 0) {
      const closedNote = rest?.isOpenNow === false ? " *(closed right now in IST — preview only)*" : "";
      const header = rest?.name
        ? `Top safe picks from **${rest.name}**${rest.etaMinutes ? ` (${rest.etaMinutes} min ETA)` : ""}${closedNote}:`
        : "Top safe picks I found:";
      const lines = safe.map(
        (d) => `- **${d.name}** — ₹${d.price}, spice ${d.spiceLevel}/5, ${d.vegType}`
      );
      return `${header}\n${lines.join("\n")}\n\nClick **+ Add** on any dish box below to put it on your Safety Receipt.`;
    }
  }

  const searchEntry = [...toolTrace].reverse().find((t) => t.toolName === "search_restaurants");
  if (searchEntry) {
    const payload = parseToolPayload(searchEntry.outputSummary);
    const rests = Array.isArray(payload?.restaurants)
      ? (payload.restaurants as Array<{ name: string; cuisine: string; city?: string; rating: number; etaMinutes: number; isOpenNow: boolean }>)
      : [];
    if (rests.length > 0) {
      const lines = rests.slice(0, 3).map(
        (r) => `- **${r.name}** (${r.cuisine}${r.city ? `, ${r.city}` : ""}) — ${r.rating}★, ${r.etaMinutes} min${r.isOpenNow ? "" : " · Closed now"}`
      );
      return `Here are kitchens matching your request:\n${lines.join("\n")}\n\nClick any card below to see its top safe dishes.`;
    }
    const note = typeof payload?.note === "string" ? payload.note : null;
    if (note) return note;
  }

  const previewEntry = [...toolTrace].reverse().find((t) => t.toolName === "preview_order");
  if (previewEntry) {
    const payload = parseToolPayload(previewEntry.outputSummary);
    const cart = payload?.cart as { total?: number; etaMinutes?: number } | undefined;
    if (payload?.allowed === true) {
      return `Your order preview is ready: **₹${cart?.total ?? 0}**${cart?.etaMinutes ? `, ETA ${cart.etaMinutes} min` : ""}. Reply **yes** or click **Confirm & Send** on your Safety Receipt to place it.`;
    }
    const violations = Array.isArray(payload?.violations)
      ? (payload.violations as Array<{ message: string }>)
      : [];
    if (violations.length > 0) {
      return `Before ordering, please check:\n${violations.map((v) => `- ${v.message}`).join("\n")}`;
    }
  }

  const addEntry = [...toolTrace].reverse().find((t) => t.toolName === "add_to_cart" || t.toolName === "update_cart_item" || t.toolName === "remove_from_cart");
  if (addEntry) {
    const payload = parseToolPayload(addEntry.outputSummary);
    const cart = (payload?.cart ?? payload) as { total?: number; restaurantName?: string; items?: unknown[] } | undefined;
    if (addEntry.toolName === "add_to_cart" && payload?.added === true) {
      return `Added to your Safety Receipt${cart?.restaurantName ? ` from **${cart.restaurantName}**` : ""}. Current total: **₹${cart?.total ?? 0}**.`;
    }
    if (addEntry.toolName !== "add_to_cart" && cart && typeof cart.total === "number") {
      return cart.total === 0
        ? "Cleared that item — your cart is now empty."
        : `Updated your cart at **${cart.restaurantName ?? "kitchen"}**. Current total: **₹${cart.total}**.`;
    }
  }

  return "I couldn't reach the language model just now (free-tier rate limit). Try again in a moment, or pick a dish straight from Browse.";
}

async function synthesizeIfEmpty(params: {
  candidates: ResolvedModel[];
  user: UserProfile;
  userText: string;
  toolTrace: ToolTraceEntry[];
  onDelta?: (text: string) => void;
}): Promise<string> {
  if (params.toolTrace.length === 0) {
    const fallback = buildFallbackFromTrace(params.toolTrace);
    params.onDelta?.(fallback);
    return fallback;
  }
  const compactTrace = params.toolTrace.slice(-5).map((t) => ({
    tool: t.toolName,
    blocked: t.blockedByGate,
    result: parseToolPayload(t.outputSummary)
  }));

  for (const candidate of params.candidates) {
    try {
      const synth = await generateText({
        model: candidate.model,
        system: buildGenieSystemPrompt(params.user),
        prompt: `The user asked: "${params.userText}".\nVerified MCP tool results:\n${JSON.stringify(compactTrace)}\n\nReply concisely (no markdown tables) with at most 3 safe picks, exact ₹ prices, spice level, and one clear next step.`
      });
      const text = synth.text.trim();
      if (text.length > 0) {
        params.onDelta?.(text);
        return text;
      }
    } catch {
      // Try next healthy model
    }
  }

  const fallback = buildFallbackFromTrace(params.toolTrace);
  params.onDelta?.(fallback);
  return fallback;
}

function wrapToolsWithGate(
  mcpTools: ToolSet,
  priorGateState: TurnGateState,
  userText: string,
  signals: UserTurnSignals,
  toolTrace: ToolTraceEntry[],
  onGateStateChange: (next: TurnGateState) => void
): ToolSet {
  let latestState: TurnGateState = { ...priorGateState };
  const wrapped: ToolSet = {};

  for (const [toolName, toolDef] of Object.entries(mcpTools)) {
    const originalExecute = (toolDef as { execute?: (args: unknown, opts: unknown) => Promise<unknown> }).execute;
    if (typeof originalExecute !== "function") {
      wrapped[toolName] = toolDef;
      continue;
    }

    wrapped[toolName] = {
      ...toolDef,
      execute: async (rawArgs: unknown, opts: unknown) => {
        const started = Date.now();
        const args = (rawArgs && typeof rawArgs === "object"
          ? rawArgs
          : {}) as Record<string, unknown>;

        if (toolName === "preview_order") {
          const check = checkPreviewGate(args, priorGateState, userText, signals);
          if (!check.allowed) {
            const blocked = { isError: true, error: { code: "GUARDRAIL_BLOCKED", message: check.reason } };
            toolTrace.push({
              toolName,
              input: args,
              outputSummary: blocked,
              blockedByGate: true,
              durationMs: Date.now() - started
            });
            return blocked;
          }
        }

        if (toolName === "place_order") {
          const check = checkPlaceOrderGate(args, priorGateState, userText, signals);
          if (!check.allowed) {
            const blocked = { isError: true, error: { code: "GUARDRAIL_BLOCKED", message: check.reason } };
            toolTrace.push({
              toolName,
              input: args,
              outputSummary: blocked,
              blockedByGate: true,
              durationMs: Date.now() - started
            });
            return blocked;
          }
        }

        try {
          const result = await originalExecute(rawArgs, opts);
          if (toolName === "preview_order") {
            latestState = extractGateStateFromPreviewResult(result, latestState);
            onGateStateChange(latestState);
          } else if (toolName === "place_order") {
            latestState = {
              pendingConfirmationId: null,
              sawOverBudgetWarning: false,
              sawHighValueWarning: false
            };
            onGateStateChange(latestState);
          }

          toolTrace.push({
            toolName,
            input: args,
            outputSummary: result,
            blockedByGate: false,
            durationMs: Date.now() - started
          });
          return result;
        } catch (err) {
          const message = err instanceof Error ? err.message : "Tool call failed.";
          const errPayload = { isError: true, error: { code: "TOOL_ERROR", message } };
          toolTrace.push({
            toolName,
            input: args,
            outputSummary: errPayload,
            blockedByGate: false,
            durationMs: Date.now() - started
          });
          return errPayload;
        }
      }
    } as ToolSet[string];
  }

  return wrapped;
}

export type GenieStreamEvent =
  | { type: "tool-call"; toolName: string; input: Record<string, unknown> }
  | { type: "tool-result"; toolName: string; input: Record<string, unknown>; blockedByGate: boolean; durationMs: number; outputSummary: unknown }
  | { type: "text-delta"; text: string }
  | {
      type: "done";
      text: string;
      toolTrace: ToolTraceEntry[];
      gateState: TurnGateState;
      usage: { inputTokens: number; outputTokens: number; totalTokens: number };
      provider: string;
      modelId: string;
      latencyMs: number;
    };

export async function streamGenieTurn(
  input: AgentTurnInput,
  onEvent: (event: GenieStreamEvent) => void
): Promise<AgentTurnOutput> {
  const started = Date.now();
  const candidates: ResolvedModel[] = resolveLanguageModels();
  const userText = getLastUserText(input.messages);
  const toolTrace: ToolTraceEntry[] = [];
  let nextGateState: TurnGateState = { ...input.priorGateState };
  let activeModel = candidates[0];

  const mcpClient = await createMCPClient({
    transport: {
      type: "http",
      url: input.mcpUrl,
      headers: {
        Authorization: `Bearer ${input.bearerToken}`
      }
    }
  });

  try {
    const rawTools = await mcpClient.tools();
    const baseWrapped = wrapToolsWithGate(
      rawTools as unknown as ToolSet,
      input.priorGateState,
      userText,
      input.signals ?? {},
      toolTrace,
      (s) => {
        nextGateState = s;
      }
    );

    const streamingTools: ToolSet = {};
    for (const [toolName, toolDef] of Object.entries(baseWrapped)) {
      const exec = (toolDef as { execute?: (args: unknown, opts: unknown) => Promise<unknown> }).execute;
      if (typeof exec !== "function") {
        streamingTools[toolName] = toolDef;
        continue;
      }
      streamingTools[toolName] = {
        ...toolDef,
        execute: async (rawArgs: unknown, opts: unknown) => {
          const args = (rawArgs && typeof rawArgs === "object"
            ? rawArgs
            : {}) as Record<string, unknown>;
          onEvent({ type: "tool-call", toolName, input: args });
          const traceBefore = toolTrace.length;
          const result = await exec(rawArgs, opts);
          const entry = toolTrace[traceBefore];
          if (entry) {
            onEvent({
              type: "tool-result",
              toolName,
              input: entry.input,
              blockedByGate: entry.blockedByGate,
              durationMs: entry.durationMs,
              outputSummary: entry.outputSummary
            });
          }
          return result;
        }
      } as ToolSet[string];
    }

    let fullText = "";
    let inputTokens = 0;
    let outputTokens = 0;

    const baseSystem = buildGenieSystemPrompt(input.user, {
      cart: input.cart,
      gateState: input.priorGateState
    });
    const systemPrompt = input.extraContextBlock
      ? `${baseSystem}\n\n${input.extraContextBlock}`
      : baseSystem;

    for (const candidate of candidates) {
      activeModel = candidate;
      let hitRateLimit = false;
      try {
        const result = streamText({
          model: candidate.model,
          system: systemPrompt,
          messages: input.messages,
          tools: streamingTools,
          stopWhen: stepCountIs(input.maxSteps ?? 10)
        });

        for await (const part of result.fullStream) {
          if (part.type === "text-delta") {
            fullText += part.text;
            onEvent({ type: "text-delta", text: part.text });
          } else if (part.type === "error") {
            const msg = String(part.error ?? "");
            if (/429|rate.?limit|quota/i.test(msg)) {
              hitRateLimit = true;
              console.warn(`[failover] ${candidate.modelId} hit 429, trying next model...`);
              break;
            }
          }
        }

        if (hitRateLimit && fullText.trim().length === 0) {
          continue;
        }

        try {
          const usageRaw = await result.usage;
          inputTokens = usageRaw?.inputTokens ?? 0;
          outputTokens = usageRaw?.outputTokens ?? 0;
        } catch {
          // Ignore AI_NoOutputGeneratedError on usage read
        }

        if (fullText.trim().length > 0 || toolTrace.length > 0) {
          break;
        }
      } catch (streamErr) {
        const msg = streamErr instanceof Error ? streamErr.message : String(streamErr);
        console.warn(`[failover] ${candidate.modelId} error: ${msg}`);
        if (fullText.trim().length > 0) break;
      }
    }

    if (fullText.trim().length === 0) {
      fullText = await synthesizeIfEmpty({
        candidates,
        user: input.user,
        userText,
        toolTrace,
        onDelta: (t) => onEvent({ type: "text-delta", text: t })
      });
    }

    const output: AgentTurnOutput = {
      text: fullText,
      toolTrace,
      gateState: nextGateState,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens
      },
      provider: activeModel.provider,
      modelId: activeModel.modelId,
      latencyMs: Date.now() - started
    };
    onEvent({ type: "done", ...output });
    return output;
  } finally {
    await mcpClient.close();
  }
}

export async function runGenieTurn(input: AgentTurnInput): Promise<AgentTurnOutput> {
  const started = Date.now();
  const candidates: ResolvedModel[] = resolveLanguageModels();
  const userText = getLastUserText(input.messages);
  const toolTrace: ToolTraceEntry[] = [];
  let nextGateState: TurnGateState = { ...input.priorGateState };
  let activeModel = candidates[0];

  const mcpClient = await createMCPClient({
    transport: {
      type: "http",
      url: input.mcpUrl,
      headers: {
        Authorization: `Bearer ${input.bearerToken}`
      }
    }
  });

  try {
    const rawTools = await mcpClient.tools();
    const tools = wrapToolsWithGate(
      rawTools as unknown as ToolSet,
      input.priorGateState,
      userText,
      input.signals ?? {},
      toolTrace,
      (s) => {
        nextGateState = s;
      }
    );

    let text = "";
    let inputTokens = 0;
    let outputTokens = 0;

    const baseSystem = buildGenieSystemPrompt(input.user, {
      cart: input.cart,
      gateState: input.priorGateState
    });
    const systemPrompt = input.extraContextBlock
      ? `${baseSystem}\n\n${input.extraContextBlock}`
      : baseSystem;

    for (const candidate of candidates) {
      activeModel = candidate;
      try {
        const result = await generateText({
          model: candidate.model,
          system: systemPrompt,
          messages: input.messages,
          tools,
          stopWhen: stepCountIs(input.maxSteps ?? 10)
        });
        text = result.text.trim();
        inputTokens = result.usage?.inputTokens ?? 0;
        outputTokens = result.usage?.outputTokens ?? 0;
        if (text.length > 0 || toolTrace.length > 0) break;
      } catch (genErr) {
        const msg = genErr instanceof Error ? genErr.message : String(genErr);
        console.warn(`[failover] ${candidate.modelId} error: ${msg}`);
      }
    }

    if (text.length === 0) {
      text = await synthesizeIfEmpty({
        candidates,
        user: input.user,
        userText,
        toolTrace
      });
    }

    return {
      text,
      toolTrace,
      gateState: nextGateState,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens
      },
      provider: activeModel.provider,
      modelId: activeModel.modelId,
      latencyMs: Date.now() - started
    };
  } finally {
    await mcpClient.close();
  }
}
