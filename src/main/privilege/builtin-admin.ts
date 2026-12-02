import type { ExecuteAgentActionInput, AgentActionResult } from "../ai/ai-agent-actions.js";
import type { ExecutedAiCommandContext } from "../ai/ai-context.js";
import { getTerminalContextSnapshot } from "../ssh/session-manager.js";
import { adminManager, builtinAdminOwner } from "./admin-service.js";

/** Built-in Agent waits locally for UI, rather than repeatedly asking the model to poll. */
export async function requestBuiltinAdminAccess(
  request: ExecuteAgentActionInput,
): Promise<AgentActionResult> {
  const { input, action, signal } = request;
  const owner = builtinAdminOwner(input.tabId, input.conversationId);
  let id: string | undefined;
  let result: string;
  let granted = false;
  try {
    const terminal = getTerminalContextSnapshot(input.tabId);
    if (
      !terminal ||
      terminal.serverId !== input.context.serverId ||
      terminal.status !== "connected"
    ) {
      throw new Error("ADMIN_SSH_SESSION_REQUIRED");
    }
    const info = adminManager.request(input.context.serverId, owner, "builtin", action.reason);
    id = info.sessionId;
    const deadline = Date.now() + 300_000;
    while (true) {
      if (signal.aborted || Date.now() >= deadline) {
        adminManager.close(id, owner);
        result = "ADMIN_REQUEST_CANCELLED";
        break;
      }
      const status = adminManager.get(id, owner);
      if (!["pending", "authenticating", "password_required"].includes(status.status)) {
        granted = status.status === "ready";
        result = JSON.stringify(status);
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  } catch {
    if (id) adminManager.close(id, owner);
    result = "ADMIN_REQUEST_FAILED";
  }
  const executed: ExecutedAiCommandContext = {
    toolCallId: action.toolCallId,
    toolName: "request_admin_access",
    command: "申请管理员权限",
    reason: action.reason,
    risk: "high",
    executedAt: Date.now(),
    result: {
      stdout: result,
      stderr: "",
      exitCode: granted ? 0 : 1,
      timedOut: false,
      durationMs: 0,
    },
  };
  request.onCommandExecuted?.(executed);
  return {
    status: "continue",
    commandCards: request.commandCards,
    executedCommands: [...request.executedCommands, executed],
  };
}
