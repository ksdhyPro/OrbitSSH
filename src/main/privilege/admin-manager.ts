import { randomUUID } from "node:crypto";
import type { AdminSessionInfo } from "../../shared/privilege.js";
import type { AiCommandResult } from "../../shared/ai.js";
import type { AdminChannel } from "./admin-channel.js";

interface AdminRecord {
  info: AdminSessionInfo;
  owner: string;
  generation: number;
  channel?: AdminChannel;
  controller?: AbortController;
}

export interface AdminManagerDependencies {
  notifyRequest?: () => void;
  describe(connectionId: string): { name: string; host: string; username: string; port?: number };
  authenticate(
    connectionId: string,
    password: string | undefined,
    onClosed: () => void,
    isCurrent: () => boolean,
    signal: AbortSignal,
  ): Promise<AdminChannel>;
}

const terminalStates = new Set(["denied", "expired", "failed", "closed", "disconnected"]);

/** Credential-free state machine. Public results are explicit projections. */
export class AdminManager {
  private records = new Map<string, AdminRecord>();
  constructor(private readonly deps: AdminManagerDependencies) {}

  private record(id: string): AdminRecord {
    const record = this.records.get(id);
    if (!record) throw new Error("ADMIN_SESSION_NOT_FOUND");
    if (record.info.status === "pending" && Date.now() - record.info.createdAt > 300_000) {
      record.info.status = "expired";
      record.generation++;
    }
    return record;
  }

  request(
    connectionId: string,
    owner: string,
    source: "builtin" | "mcp",
    reason: string,
  ): AdminSessionInfo {
    for (const [id, record] of this.records) {
      this.record(id);
      if (
        record.owner === owner &&
        record.info.connectionId === connectionId &&
        !terminalStates.has(record.info.status)
      )
        return { ...record.info };
      if (
        terminalStates.has(record.info.status) &&
        Date.now() - record.info.createdAt > 3_600_000
      ) {
        this.records.delete(id);
      }
    }
    if (this.records.size >= 200) throw new Error("ADMIN_REQUEST_LIMIT");
    const server = this.deps.describe(connectionId);
    const id = randomUUID();
    const info: AdminSessionInfo = {
      requestId: id,
      sessionId: id,
      connectionId,
      serverName: server.name,
      host: server.host,
      port: server.port ?? 22,
      username: server.username,
      source,
      reason: reason.slice(0, 500),
      status: "pending",
      createdAt: Date.now(),
    };
    this.records.set(id, { info, owner, generation: 0 });
    this.deps.notifyRequest?.();
    return { ...info };
  }

  get(id: string, owner: string): AdminSessionInfo {
    const record = this.record(id);
    if (record.owner !== owner) throw new Error("ADMIN_SESSION_NOT_FOUND");
    return { ...record.info };
  }

  find(connectionId: string, owner: string): AdminSessionInfo | undefined {
    return this.list().find(
      info =>
        info.connectionId === connectionId &&
        this.records.get(info.sessionId)?.owner === owner &&
        !terminalStates.has(info.status),
    );
  }

  list(): AdminSessionInfo[] {
    return [...this.records.keys()].map(id => ({ ...this.record(id).info }));
  }

  /** Called only by the trusted UI IPC, never by an AI or MCP tool. */
  async approve(id: string, password?: string): Promise<void> {
    const record = this.record(id);
    if (record.info.status !== "pending" && record.info.status !== "password_required") {
      throw new Error("ADMIN_REQUEST_NOT_PENDING");
    }
    const generation = ++record.generation;
    record.controller = new AbortController();
    record.info.status = "authenticating";
    record.info.error = undefined;
    const isCurrent = (): boolean => record.generation === generation;
    try {
      const target = this.deps.describe(record.info.connectionId);
      if (
        target.host !== record.info.host ||
        target.username !== record.info.username ||
        (target.port ?? 22) !== record.info.port
      )
        throw new Error("ADMIN_TARGET_CHANGED");
      const channel = await this.deps.authenticate(
        record.info.connectionId,
        password,
        () => {
          if (isCurrent() && (record.info.status === "ready" || record.info.status === "busy")) {
            record.info.status = "disconnected";
            record.channel = undefined;
          }
        },
        isCurrent,
        record.controller.signal,
      );
      if (!isCurrent()) {
        channel.close();
        return;
      }
      record.channel = channel;
      record.info.status = "ready";
    } catch (error) {
      if (!isCurrent()) return;
      // Whitelist codes, never copy raw errors into UI or AI-facing state.
      const code = error instanceof Error ? error.message : "";
      const needsPassword = ["PASSWORD_REQUIRED", "AUTH_FAILED", "INVALID_PASSWORD"].includes(code);
      record.info.status = needsPassword ? "password_required" : "failed";
      record.info.error = needsPassword
        ? "需要输入 sudo 密码或重新输入正确密码"
        : code === "ADMIN_TARGET_CHANGED"
          ? "连接目标已变更，请重新申请授权"
          : "管理员认证失败，请检查连接及服务器 sudo 支持情况";
    } finally {
      password = undefined;
    }
  }

  close(id: string, owner?: string): void {
    const record = this.record(id);
    if (owner !== undefined && record.owner !== owner) throw new Error("ADMIN_SESSION_NOT_FOUND");
    record.generation++;
    record.controller?.abort();
    record.info.status = record.info.status === "pending" ? "denied" : "closed";
    record.channel?.close();
    record.channel = undefined;
  }

  closeWhere(predicate: (owner: string, info: AdminSessionInfo) => boolean): void {
    for (const [id, record] of this.records) {
      if (!terminalStates.has(record.info.status) && predicate(record.owner, record.info))
        this.close(id);
    }
  }

  async execute(
    id: string,
    owner: string,
    command: string,
    cwd?: string,
    timeoutMs = 60_000,
    signal?: AbortSignal,
  ): Promise<AiCommandResult> {
    this.get(id, owner);
    const record = this.record(id);
    if (record.info.status !== "ready" || !record.channel) {
      throw new Error(
        record.info.status === "busy" ? "ADMIN_SESSION_BUSY" : "ADMIN_ACCESS_REQUIRED",
      );
    }
    if (
      !command.trim() ||
      command.length > 100_000 ||
      command.includes("\0") ||
      (cwd !== undefined && (!cwd.startsWith("/") || cwd.includes("\0"))) ||
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1000 ||
      timeoutMs > 3_600_000
    ) {
      throw new Error("INVALID_ADMIN_COMMAND");
    }
    record.info.status = "busy";
    try {
      return await record.channel.execute(command, cwd, timeoutMs, signal);
    } catch {
      throw new Error("ADMIN_COMMAND_INTERRUPTED");
    } finally {
      if (record.info.status === "busy") record.info.status = "ready";
    }
  }
}
