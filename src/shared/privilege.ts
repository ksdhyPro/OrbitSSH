export type AdminStatus =
  | "pending"
  | "authenticating"
  | "password_required"
  | "ready"
  | "busy"
  | "denied"
  | "expired"
  | "failed"
  | "closed"
  | "disconnected";

/** Only this public projection may cross into Renderer, AI context or MCP. */
export interface AdminSessionInfo {
  requestId: string;
  sessionId: string;
  connectionId: string;
  serverName: string;
  host: string;
  port: number;
  username: string;
  source: "builtin" | "mcp";
  reason: string;
  status: AdminStatus;
  createdAt: number;
  error?: string;
}
