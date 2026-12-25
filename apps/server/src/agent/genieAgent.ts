import { createMCPClient } from "@ai-sdk/mcp";
import { generateText, stepCountIs, type ModelMessage, type ToolSet } from "ai";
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

    const result = await generateText({
      model,
      system: buildGenieSystemPrompt(input.user),
      messages: input.messages,
      tools,
      stopWhen: stepCountIs(input.maxSteps ?? 8)
    });

    const inputTokens = result.usage?.inputTokens ?? 0;
    const outputTokens = result.usage?.outputTokens ?? 0;

    return {
      text: result.text,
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
