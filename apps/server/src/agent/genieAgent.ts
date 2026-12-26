import { createMCPClient } from "@ai-sdk/mcp";
import { generateText, stepCountIs, streamText, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import type { UserProfile } from "@twiggy/shared";
import {
  checkPlaceOrderGate,
  checkPreviewGate,
  extractGateStateFromPreviewResult,
  type TurnGateState,
  type UserTurnSignals
} from "./confirmationGate.js";
import { buildGenieSystemPrompt } from "./prompt.js";
import { resolveLanguageModel } from "./provider.js";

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

/**
 * Deterministic fallback text builder from real MCP tool results.
 * Guarantees the user NEVER sees a blank or generic "Done." message
 * even if the model hits its step limit or returns empty final text.
 */
function buildFallbackFromTrace(toolTrace: ToolTraceEntry[]): string {
  const menuEntry = [...toolTrace].reverse().find((t) => t.toolName === "get_menu");
  if (menuEntry) {
    const payload = parseToolPayload(menuEntry.outputSummary);
    const rest = payload?.restaurant as { name?: string; etaMinutes?: number; isOpenNow?: boolean } | undefined;
    const dishes = Array.isArray(payload?.dishes)
      ? (payload.dishes as Array<{ name: string; price: number; spiceLevel: number; vegType: string; safeForUser?: boolean }>)
      : [];
    const safe = dishes.filter((d) => d.safeForUser !== false).slice(0, 3);
    if (safe.length > 0) {
      const closedNote = rest?.isOpenNow === false ? " *(currently closed in IST — preview only)*" : "";
      const header = rest?.name
        ? `Here are top safe picks from **${rest.name}**${rest.etaMinutes ? ` (${rest.etaMinutes} min ETA)` : ""}${closedNote}:`
        : "Here are top safe picks I found:";
      const lines = safe.map(
        (d) => `- **${d.name}** — ₹${d.price}, spice ${d.spiceLevel}/5, ${d.vegType}`
      );
      return `${header}\n${lines.join("\n")}\n\nClick **+ Add** on any dish box below or tell me which one you want on your ticket.`;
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
        (r) => `- **${r.name}** (${r.cuisine}${r.city ? `, ${r.city}` : ""}) — ${r.rating}★, ${r.etaMinutes} min${r.isOpenNow ? "" : " · Closed now (IST)"}`
      );
      return `Here are kitchens matching your request:\n${lines.join("\n")}\n\nClick any restaurant card below to browse its top safe dishes.`;
    }
    const note = typeof payload?.note === "string" ? payload.note : null;
    if (note) {
      return note;
    }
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

  const addEntry = [...toolTrace].reverse().find((t) => t.toolName === "add_to_cart");
  if (addEntry) {
    const payload = parseToolPayload(addEntry.outputSummary);
    if (payload?.added === true) {
      const cart = payload.cart as { total?: number; restaurantName?: string } | undefined;
      return `Added to your Safety Receipt${cart?.restaurantName ? ` from **${cart.restaurantName}**` : ""}. Current total: **₹${cart?.total ?? 0}**. Want to preview the order or add something else?`;
    }
    const violations = Array.isArray(payload?.violations)
      ? (payload.violations as Array<{ message: string }>)
      : [];
    if (violations.length > 0) {
      return `I couldn't add that dish for safety:\n${violations.map((v) => `- ${v.message}`).join("\n")}`;
    }
  }

  return "Tell me what you're in the mood for — or try a city with overnight kitchens open right now (**Mumbai**, **Hyderabad**, or **Chennai**).";
}

/**
 * When a multi-step tool loop finishes with empty text, run one quick tool-less
 * synthesis call so the model gives a natural, accurate answer over the real tool data.
 */
async function synthesizeIfEmpty(params: {
  model: LanguageModel;
  user: UserProfile;
  userText: string;
  toolTrace: ToolTraceEntry[];
  onDelta?: (text: string) => void;
}): Promise<string> {
  if (params.toolTrace.length === 0) {
    return buildFallbackFromTrace(params.toolTrace);
  }
  const compactTrace = params.toolTrace.slice(-5).map((t) => ({
    tool: t.toolName,
    blocked: t.blockedByGate,
    result: parseToolPayload(t.outputSummary)
  }));

  try {
    const synth = await generateText({
      model: params.model,
      system: buildGenieSystemPrompt(params.user),
      prompt: `The user asked: "${params.userText}".\nHere are the verified MCP tool results you just retrieved:\n${JSON.stringify(compactTrace)}\n\nWrite a crisp, helpful reply to the user presenting at most 3 safe choices with dish names, exact ₹ prices, spice level, veg/nonveg info, and ETA. Ask one clear next question. Do not call any tools.`
    });
    const text = synth.text.trim();
    if (text.length > 0) {
      params.onDelta?.(text);
      return text;
    }
  } catch {
    // Fall through to deterministic summary
  }
  const fallback = buildFallbackFromTrace(params.toolTrace);
  params.onDelta?.(fallback);
  return fallback;
}

/**
 * Wraps the discovered MCP tools with the server-enforced confirmation gate
 * and records a readable tool trace for the UI and eval harness.
 */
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

/**
 * Streams one conversational turn of Genie (G1: live text deltas + tool-call trace)
 * using ONLY the authenticated MCP tools.
 */
export async function streamGenieTurn(
  input: AgentTurnInput,
  onEvent: (event: GenieStreamEvent) => void
): Promise<AgentTurnOutput> {
  const started = Date.now();
  const { model, provider, modelId } = resolveLanguageModel();
  const userText = getLastUserText(input.messages);
  const toolTrace: ToolTraceEntry[] = [];
  let nextGateState: TurnGateState = { ...input.priorGateState };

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

    try {
      const result = streamText({
        model,
        system: buildGenieSystemPrompt(input.user),
        messages: input.messages,
        tools: streamingTools,
        stopWhen: stepCountIs(input.maxSteps ?? 10)
      });

      for await (const delta of result.textStream) {
        fullText += delta;
        onEvent({ type: "text-delta", text: delta });
      }

      // result.usage throws AI_NoOutputGeneratedError in AI SDK v7 when stream was empty!
      try {
        const usageRaw = await result.usage;
        inputTokens = usageRaw?.inputTokens ?? 0;
        outputTokens = usageRaw?.outputTokens ?? 0;
      } catch {
        // Safe to ignore — fallback synthesis below guarantees a helpful reply
      }
    } catch (streamErr) {
      console.warn("streamText terminated early, falling back to synthesis:", streamErr instanceof Error ? streamErr.message : streamErr);
    }

    // Never leave the user with an empty / "No output generated" reply!
    if (fullText.trim().length === 0) {
      fullText = await synthesizeIfEmpty({
        model,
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
      provider,
      modelId,
      latencyMs: Date.now() - started
    };
    onEvent({ type: "done", ...output });
    return output;
  } finally {
    await mcpClient.close();
  }
}

/**
 * Runs one conversational turn of Genie using ONLY the authenticated MCP tools.
 */
export async function runGenieTurn(input: AgentTurnInput): Promise<AgentTurnOutput> {
  const started = Date.now();
  const { model, provider, modelId } = resolveLanguageModel();
  const userText = getLastUserText(input.messages);
  const toolTrace: ToolTraceEntry[] = [];
  let nextGateState: TurnGateState = { ...input.priorGateState };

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
    try {
      const result = await generateText({
        model,
        system: buildGenieSystemPrompt(input.user),
        messages: input.messages,
        tools,
        stopWhen: stepCountIs(input.maxSteps ?? 10)
      });
      text = result.text.trim();
      inputTokens = result.usage?.inputTokens ?? 0;
      outputTokens = result.usage?.outputTokens ?? 0;
    } catch (genErr) {
      console.warn("generateText terminated early, falling back to synthesis:", genErr instanceof Error ? genErr.message : genErr);
    }

    if (text.length === 0) {
      text = await synthesizeIfEmpty({
        model,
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
      provider,
      modelId,
      latencyMs: Date.now() - started
    };
  } finally {
    await mcpClient.close();
  }
}
