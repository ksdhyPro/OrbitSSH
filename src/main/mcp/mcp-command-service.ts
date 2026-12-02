import { adminManager, MCP_ADMIN_OWNER } from "../privilege/admin-service.js";
import { getSettings } from "../storage/settings-store.js";
import { getServerAuthConfig, listServers } from "../storage/server-store.js";
import { createSshClient } from "../sftp/sftp-transfer-common.js";
import { executeSshTerminalCommand } from "../ssh/terminal-command.js";
import type { OrbitSshMcpCommandResult, OrbitSshMcpConnectionSummary } from "../../shared/mcp.js";

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 60 * 60 * 1_000;
const MAX_COMMAND_LENGTH = 100_000;

export class OrbitSshMcpError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "OrbitSshMcpError";
  }
}

function assertMcpSshAccessEnabled(): void {
  if (!getSettings().ai.allowMcpAccess) {
    throw new OrbitSshMcpError(
      "MCP_ACCESS_DISABLED",
      "请先在 OrbitSSH 客户端的“设置 → AI”中开启“允许第三方 AI 通过 MCP 使用 SSH”",
    );
  }
}

function assertAnyMcpAccessEnabled(): void {
  const settings = getSettings().ai;
  if (!settings.allowMcpAccess && !settings.allowMcpSftpAccess) {
    throw new OrbitSshMcpError(
      "MCP_ACCESS_DISABLED",
      "请先在 OrbitSSH 客户端的“设置 → AI”中开启 SSH 或 SFTP MCP 访问",
    );
  }
}

function normalizeRequiredString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new OrbitSshMcpError("INVALID_ARGUMENT", `${fieldName}不能为空`);
  }

  return value.trim();
}

function normalizeTimeoutMs(value: unknown): number {
  if (value === undefined) return DEFAULT_TIMEOUT_MS;

  const timeoutMs = Number(value);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new OrbitSshMcpError(
      "INVALID_ARGUMENT",
      `timeoutMs 必须是 1000 到 ${MAX_TIMEOUT_MS} 之间的整数`,
    );
  }

  return timeoutMs;
}

export function getMcpAccessStatus(): {
  available: boolean;
  sshAvailable: boolean;
  sftpAvailable: boolean;
  message: string;
} {
  const settings = getSettings().ai;
  const sshAvailable = settings.allowMcpAccess;
  const sftpAvailable = settings.allowMcpSftpAccess;
  const available = sshAvailable || sftpAvailable;

  return {
    available,
    sshAvailable,
    sftpAvailable,
    message: available
      ? `OrbitSSH 客户端已连接，SSH MCP ${sshAvailable ? "已开启" : "未开启"}，SFTP MCP ${sftpAvailable ? "已开启" : "未开启"}`
      : "请先在 OrbitSSH 客户端的“设置 → AI”中开启 SSH 或 SFTP MCP 访问",
  };
}

export function listMcpConnections(): OrbitSshMcpConnectionSummary[] {
  assertAnyMcpAccessEnabled();

  // MCP 只暴露连接标识和显示名称，不序列化密码索引、私钥路径或认证信息。
  return listServers().map(server => ({
    id: server.id,
    name: server.name,
  }));
}

/**
 * 使用已保存凭据执行第三方 MCP 命令。
 * 此入口按产品约定不套用内置 AI 命令策略或逐条审批，开关本身即为完整授权边界。
 */
export async function executeMcpCommand(
  params: Record<string, unknown>,
): Promise<OrbitSshMcpCommandResult> {
  assertMcpSshAccessEnabled();

  const connectionId = normalizeRequiredString(params.connectionId, "connectionId");
  const command = normalizeRequiredString(params.command, "command");
  const workingDirectory =
    typeof params.workingDirectory === "string" && params.workingDirectory.trim()
      ? params.workingDirectory.trim()
      : undefined;
  const timeoutMs = normalizeTimeoutMs(params.timeoutMs);

  // 仅保留传输层输入边界，不分析或限制命令内容。
  if (command.includes("\0") || command.length > MAX_COMMAND_LENGTH) {
    throw new OrbitSshMcpError(
      "INVALID_ARGUMENT",
      `命令不能包含空字符且长度不能超过 ${MAX_COMMAND_LENGTH} 个字符`,
    );
  }

  const server = getServerAuthConfig(connectionId);
  const client = await createSshClient(server);

  try {
    const result = await executeSshTerminalCommand(
      client,
      command,
      timeoutMs,
      undefined,
      workingDirectory,
    );

    return {
      connectionId,
      connectionName: server.name,
      ...result,
    };
  } finally {
    client.end();
  }
}

/** Admin calls have their own mandatory UI grant, independent of ordinary MCP execution. */
export async function executeMcpAdminMethod(
  method: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  assertMcpSshAccessEnabled();
  const fields: Record<string, string[]> = {
    request_admin_access: ["connectionId", "reason"],
    get_admin_access_status: ["requestId"],
    execute_admin_command: ["sessionId", "command", "workingDirectory", "timeoutMs"],
    close_admin_session: ["sessionId"],
  };
  if (!fields[method] || Object.keys(params).some(key => !fields[method]!.includes(key))) {
    throw new OrbitSshMcpError("INVALID_ARGUMENT", "不支持的管理员请求参数");
  }
  try {
    if (method === "request_admin_access") {
      return adminManager.request(
        normalizeRequiredString(params.connectionId, "connectionId"),
        MCP_ADMIN_OWNER,
        "mcp",
        normalizeRequiredString(params.reason, "reason"),
      );
    }
    if (method === "get_admin_access_status") {
      return adminManager.get(
        normalizeRequiredString(params.requestId, "requestId"),
        MCP_ADMIN_OWNER,
      );
    }
    const id = normalizeRequiredString(params.sessionId, "sessionId");
    if (method === "close_admin_session") {
      adminManager.close(id, MCP_ADMIN_OWNER);
      return { status: "closed" };
    }
    if (params.workingDirectory !== undefined && typeof params.workingDirectory !== "string") {
      throw new Error("INVALID_ADMIN_COMMAND");
    }
    return await adminManager.execute(
      id,
      MCP_ADMIN_OWNER,
      normalizeRequiredString(params.command, "command"),
      params.workingDirectory as string | undefined,
      normalizeTimeoutMs(params.timeoutMs),
    );
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const publicCodes = [
      "ADMIN_SESSION_NOT_FOUND",
      "ADMIN_SESSION_BUSY",
      "ADMIN_ACCESS_REQUIRED",
      "INVALID_ADMIN_COMMAND",
      "ADMIN_COMMAND_INTERRUPTED",
      "ADMIN_CONNECTION_NOT_FOUND",
      "ADMIN_REQUEST_LIMIT",
    ];
    throw new OrbitSshMcpError(
      publicCodes.includes(code) ? code : "ADMIN_REQUEST_FAILED",
      publicCodes.includes(code) ? code : "管理员请求失败",
    );
  }
}
