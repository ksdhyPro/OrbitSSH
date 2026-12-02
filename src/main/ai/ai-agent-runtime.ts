import { adminManager } from "../privilege/admin-service.js";
import type { WebContents } from "electron";

import type {
  AiApprovedCommandInput,
  AiCancelInput,
  AiChatInput,
  AiChatResult,
  AiMessage,
  AiRejectedCommandInput,
} from "../../shared/ai.js";
import type { AppSettings } from "../../shared/settings.js";
import { writeAppLog } from "../logger.js";
import {
  cancelPendingApproval,
  createAssistantMessage,
  executeAgentAction,
  reevaluateAgentAction,
  type PendingApprovalState,
} from "./ai-agent-actions.js";
import { createAgentEmitter, type AgentEmitter } from "./ai-agent-events.js";
import {
  AiContextWindowExceededError,
  createLongCommandProgressHandler,
  runAgentLoop,
} from "./ai-agent-runner.js";
import { ExpiringApprovalStore } from "./ai-approval-store.js";
import {
  AiConversationContextManager,
  calculateSummaryMaxTokens,
  getCommandMemoryBudget,
  isHistoryTooShortToSummarize,
} from "./ai-context-budget.js";
import type { ExecutedAiCommandContext } from "./ai-context.js";
import { summarizeAiConversation } from "./ai-provider.js";
import { resolveActiveAiConfig } from "./ai-model-config.js";
import { getConversationRuntimeContext } from "../storage/ai-conversation-store.js";
import {
  beginPersistedAiTurn,
  completePersistedAiTurn,
  persistAiConversationContext,
  restoreAiConversationContext,
  updatePersistedAiCommandCard,
} from "./ai-conversation-state.js";

interface ActiveAiRequest {
  requestId: string;
  conversationId: string;
  controller: AbortController;
}

const approvalTtlMs = 5 * 60 * 1000;
const pendingApprovals = new ExpiringApprovalStore<PendingApprovalState>();
const activeRequests = new Map<string, ActiveAiRequest>();
const activeConversationRequests = new Map<string, ActiveAiRequest>();
// 内存中只保留最近使用的对话状态，淘汰后按需从持久化的运行上下文恢复。
const conversationContexts = new AiConversationContextManager({
  loadSnapshot: getConversationRuntimeContext,
});

function getConversationRequestKey(input: Pick<AiChatInput, "conversationId" | "context">): string {
  return `${input.context.serverId}\u0000${input.conversationId}`;
}

function getActiveContextConfig(
  settings: AppSettings,
): { id: string; contextTokenLimitK: number } | null {
  const config = resolveActiveAiConfig(settings);
  return config ? { id: config.id, contextTokenLimitK: config.contextTokenLimitK } : null;
}

/** budget：本地估算达到压缩阈值；overflow：模型已报告上下文窗口超限。 */
type CompressionTrigger = "budget" | "overflow";

/**
 * 先按预算降级命令记忆，仍超出预算时再把对话历史压缩为摘要。
 * 大量命令输出单靠摘要无法腾出空间，历史太短时摘要也省不出空间，这两种情况都不再锁死对话。
 */
async function compressConversation(
  input: AiChatInput,
  settings: AppSettings,
  additionalMessages: AiMessage[],
  signal: AbortSignal,
  trigger: CompressionTrigger,
): Promise<void> {
  const activeContextConfig = getActiveContextConfig(settings);
  const contextTokenLimitK = activeContextConfig?.contextTokenLimitK ?? 0;
  const compressionInput: AiChatInput = {
    ...input,
    history: [...conversationContexts.getSegmentHistory(input), ...additionalMessages],
  };

  const commandCountBefore = conversationContexts.getMemory(input).commands.length;
  if (
    conversationContexts.compactCommands(
      input,
      getCommandMemoryBudget(contextTokenLimitK, trigger === "overflow"),
    )
  ) {
    persistAiConversationContext(input, conversationContexts);
    writeAppLog({
      scope: "main.ai",
      message: "AI 命令记忆已按上下文预算降级",
      data: {
        tabId: input.tabId,
        trigger,
        commandCountBefore,
        commandCountAfter: conversationContexts.getMemory(input).commands.length,
      },
    });
  }
  // 命令降级后已回到预算内，不需要再请求摘要。
  if (
    trigger === "budget" &&
    !conversationContexts.shouldCompress(
      compressionInput,
      contextTokenLimitK,
      activeContextConfig?.id ?? "",
    )
  ) {
    return;
  }
  // 历史太短时摘要省不出空间，直接用降级后的命令记忆继续；仍超限时由模型报错后的续接重试兜底。
  if (
    compressionInput.history.length === 0 ||
    (contextTokenLimitK > 0 && isHistoryTooShortToSummarize(compressionInput.history))
  ) {
    return;
  }

  const memory = conversationContexts.getMemory(input);
  try {
    const summaryMaxTokens =
      contextTokenLimitK > 0
        ? calculateSummaryMaxTokens(compressionInput, memory, contextTokenLimitK)
        : undefined;
    if (contextTokenLimitK > 0 && !summaryMaxTokens) {
      throw new Error("上下文剩余空间不足，无法生成安全的续接摘要");
    }
    const summary = await summarizeAiConversation(
      compressionInput,
      settings,
      memory.summary,
      summaryMaxTokens,
      signal,
    );
    conversationContexts.completeCompression(compressionInput, summary);
    persistAiConversationContext(input, conversationContexts);
  } catch (error) {
    conversationContexts.failCompression(input);
    writeAppLog({
      scope: "main.ai",
      level: "error",
      message: "AI 上下文压缩失败",
      data: {
        tabId: input.tabId,
        error: error instanceof Error ? error.message : String(error),
      },
    });
    throw new Error("上下文压缩失败，本对话已停止继续请求模型。请新建对话后重试。");
  }
}

interface RunLoopWithContextOptions {
  input: AiChatInput;
  settings: AppSettings;
  signal: AbortSignal;
  emit?: AgentEmitter;
  previousCards?: AiChatResult["commandCards"];
  initialExecutedCommands?: ExecutedAiCommandContext[];
  leadingMessages?: AiMessage[];
}

/** 在 UI 对话不变的前提下管理内部上下文段，并只允许溢出后续接重试一次。 */
async function runLoopWithContext(options: RunLoopWithContextOptions): Promise<AiChatResult> {
  const { input, settings, signal, emit } = options;
  restoreAiConversationContext(input, conversationContexts);
  conversationContexts.assertAvailable(input);
  const activeContextConfig = getActiveContextConfig(settings);
  const contextTokenLimitK = activeContextConfig?.contextTokenLimitK ?? 0;
  const configId = activeContextConfig?.id ?? "";
  let leadingMessages = [...(options.leadingMessages ?? [])];
  let previousCards = options.previousCards;
  let initialExecutedCommands = options.initialExecutedCommands ?? [];
  let retriedAfterCompression = false;
  let compressedDuringRun = false;

  if (conversationContexts.shouldCompress(input, contextTokenLimitK, configId)) {
    await compressConversation(input, settings, leadingMessages, signal, "budget");
    compressedDuringRun = true;
  }

  while (true) {
    try {
      const result = await runAgentLoop({
        input,
        settings,
        signal,
        emit,
        previousCards,
        initialExecutedCommands,
        prepareContext: async (loopMessages, executedCommands) => {
          const additionalMessages = [...leadingMessages, ...loopMessages];
          const budgetInput: AiChatInput = {
            ...input,
            history: [...conversationContexts.getSegmentHistory(input), ...additionalMessages],
          };
          if (
            !compressedDuringRun &&
            conversationContexts.shouldCompress(budgetInput, contextTokenLimitK, configId)
          ) {
            await compressConversation(input, settings, additionalMessages, signal, "budget");
            compressedDuringRun = true;
          }

          const currentCommandIds = new Set(executedCommands.map(command => command.toolCallId));
          const memory = conversationContexts.getMemory(input);
          memory.commands = memory.commands.filter(
            command => !currentCommandIds.has(command.toolCallId),
          );
          return {
            input: {
              ...input,
              history: conversationContexts.getSegmentHistory(input),
            },
            memory,
          };
        },
        onTokenUsage: usage => conversationContexts.recordUsage(input, usage, configId),
        onCommandExecuted: command => {
          conversationContexts.recordCommand(input, command);
          persistAiConversationContext(input, conversationContexts);
        },
        storeApproval: storePendingApproval,
      });
      return {
        messages: [...leadingMessages, ...result.messages],
        commandCards: result.commandCards,
        contextUsage: activeContextConfig
          ? conversationContexts.getContextUsage(input, configId, contextTokenLimitK)
          : undefined,
      };
    } catch (error) {
      if (!(error instanceof AiContextWindowExceededError)) throw error;

      error.executedCommands.forEach(command => conversationContexts.recordCommand(input, command));
      leadingMessages = [...leadingMessages, ...error.messages];
      previousCards = error.commandCards;
      initialExecutedCommands = [];

      if (retriedAfterCompression) {
        conversationContexts.failCompression(input);
        return {
          messages: [
            ...leadingMessages,
            createAssistantMessage(
              "上下文压缩后重试仍超过模型窗口，本对话已停止。请新建对话后继续。",
            ),
          ],
          commandCards: previousCards,
          contextUsage: activeContextConfig
            ? conversationContexts.getContextUsage(input, configId, contextTokenLimitK)
            : undefined,
        };
      }

      await compressConversation(input, settings, leadingMessages, signal, "overflow");
      retriedAfterCompression = true;
      compressedDuringRun = true;
    }
  }
}

function notifyExpiredApproval(approvalId: string, approval: PendingApprovalState): void {
  const card = cancelPendingApproval(approvalId, approval, "命令授权已过期");
  updatePersistedAiCommandCard(approval.input, card);
}

function storePendingApproval(approvalId: string, state: PendingApprovalState): void {
  pendingApprovals.set(approvalId, state, approvalTtlMs, notifyExpiredApproval);
}

function clearPendingApprovalsForTab(tabId: string, reason: string, emit?: AgentEmitter): void {
  for (const { id, value } of pendingApprovals.clearForTab(tabId)) {
    const card = cancelPendingApproval(id, value, reason, emit);
    updatePersistedAiCommandCard(value.input, card);
  }
}

async function runTrackedRequest<T>(
  input: Pick<AiChatInput, "tabId" | "requestId" | "conversationId" | "context">,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  activeRequests.get(input.tabId)?.controller.abort();
  const conversationKey = getConversationRequestKey(input);
  activeConversationRequests.get(conversationKey)?.controller.abort();
  const controller = new AbortController();
  const activeRequest: ActiveAiRequest = {
    requestId: input.requestId,
    conversationId: input.conversationId,
    controller,
  };
  activeRequests.set(input.tabId, activeRequest);
  activeConversationRequests.set(conversationKey, activeRequest);
  try {
    return await operation(controller.signal);
  } finally {
    if (activeRequests.get(input.tabId) === activeRequest) {
      activeRequests.delete(input.tabId);
    }
    if (activeConversationRequests.get(conversationKey) === activeRequest) {
      activeConversationRequests.delete(conversationKey);
    }
  }
}

/** 启动新对话请求；同标签页旧请求和待审批动作会被终止。 */
export async function runAiChat(
  input: AiChatInput,
  settings: AppSettings,
  webContents?: WebContents,
): Promise<AiChatResult> {
  const emit = createAgentEmitter(input, webContents);
  clearPendingApprovalsForTab(input.tabId, "已开始新的 AI 请求", emit);
  beginPersistedAiTurn(input);
  return runTrackedRequest(input, async signal => {
    const result = await runLoopWithContext({
      input,
      settings,
      signal,
      emit,
    });
    completePersistedAiTurn(input, result);
    return result;
  });
}

export function cancelAiRequest(input: AiCancelInput): boolean {
  const activeRequest = activeRequests.get(input.tabId);
  if (!activeRequest || activeRequest.requestId !== input.requestId) return false;
  activeRequest.controller.abort();
  writeAppLog({
    scope: "main.ai",
    message: "AI 请求已被用户终止",
    data: { tabId: input.tabId, requestId: input.requestId },
  });
  return true;
}

/** 消费一次性审批并继续原 Agent 循环。 */
export async function runApprovedAiCommand(
  input: AiApprovedCommandInput,
  settings: AppSettings,
  webContents?: WebContents,
): Promise<AiChatResult> {
  const approval = pendingApprovals.get(input.approvalId);
  if (!approval) throw new Error("命令授权不存在或已过期");
  if (
    approval.input.tabId !== input.tabId ||
    approval.input.conversationId !== input.conversationId ||
    approval.displayCommand !== input.command.trim()
  ) {
    throw new Error("命令授权与当前命令不匹配");
  }
  if (!pendingApprovals.take(input.approvalId)) {
    throw new Error("命令授权不存在或已过期");
  }

  const resumedInput: AiChatInput = {
    ...approval.input,
    requestId: input.requestId,
    conversationId: input.conversationId,
  };
  const emit = createAgentEmitter(resumedInput, webContents);
  restoreAiConversationContext(resumedInput, conversationContexts);

  return runTrackedRequest(resumedInput, async signal => {
    const action = reevaluateAgentAction(approval.action);
    const messages: AiMessage[] = [];
    const previousCard = approval.previousCards.find(card => card.id === approval.cardId);
    const execution = await executeAgentAction({
      input: resumedInput,
      // 审批恢复使用当前设置，关闭总开关后不能继续执行旧审批。
      allowCrossServerOperations: settings.ai.allowCrossServerOperations,
      signal,
      emit,
      action,
      commandCards: approval.previousCards,
      executedCommands: [...approval.executedCommands],
      messages,
      storeApproval: storePendingApproval,
      onCommandExecuted: command => {
        conversationContexts.recordCommand(resumedInput, command);
        persistAiConversationContext(resumedInput, conversationContexts);
      },
      onLongCommandProgress: createLongCommandProgressHandler({
        input: {
          ...resumedInput,
          history: conversationContexts.getSegmentHistory(resumedInput),
        },
        settings,
        messages,
        executedCommands: approval.executedCommands,
        emit,
        memory: conversationContexts.getMemory(resumedInput),
        onTokenUsage: usage => {
          const config = getActiveContextConfig(settings);
          if (config) {
            conversationContexts.recordUsage(resumedInput, usage, config.id);
          }
        },
      }),
      approval: {
        id: input.approvalId,
        cardId: approval.cardId,
        cardCreatedAt: previousCard?.createdAt ?? Date.now(),
      },
    });
    if (execution.status === "return") {
      completePersistedAiTurn(resumedInput, execution.result);
      return execution.result;
    }

    const loopResult = await runLoopWithContext({
      input: resumedInput,
      settings,
      signal,
      emit,
      previousCards: execution.commandCards,
      initialExecutedCommands: execution.executedCommands,
      leadingMessages: messages,
    });
    completePersistedAiTurn(resumedInput, loopResult);
    return loopResult;
  });
}

export function rejectAiCommandApproval(input: AiRejectedCommandInput): boolean {
  const approval = pendingApprovals.get(input.approvalId);
  if (
    !approval ||
    approval.input.tabId !== input.tabId ||
    approval.input.conversationId !== input.conversationId
  ) {
    return false;
  }
  if (!pendingApprovals.take(input.approvalId)) return false;
  const previousCard = approval.previousCards.find(card => card.id === approval.cardId);
  if (previousCard) {
    const rejectedCard = {
      ...previousCard,
      status: "rejected" as const,
      error: "用户已拒绝本次命令授权",
    };
    approval.emit?.sendCommandCard(rejectedCard);
    updatePersistedAiCommandCard(approval.input, rejectedCard);
  }
  writeAppLog({
    scope: "main.ai",
    message: "AI 命令授权已拒绝",
    data: { tabId: input.tabId, commandLength: approval.displayCommand.length },
  });
  return true;
}

export function disposeAiTabState(tabId: string): void {
  activeRequests.get(tabId)?.controller.abort();
  activeRequests.delete(tabId);
  clearPendingApprovalsForTab(tabId, "终端标签页已关闭");
}

export function disposeAiConversationState(serverId: string, conversationId: string): void {
  adminManager.closeWhere(
    (owner, info) => info.connectionId === serverId && owner.endsWith(`:${conversationId}`),
  );
  conversationContexts.clearConversation(serverId, conversationId);
}

/** 删除服务器时清理其全部 AI 对话的内存状态。 */
export function disposeAiServerState(serverId: string): void {
  adminManager.closeWhere((_owner, info) => info.connectionId === serverId);
  conversationContexts.clearServer(serverId);
}
