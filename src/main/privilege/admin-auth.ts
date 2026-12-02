import { BrowserWindow } from "electron";
import { getServerAuthConfig, listServers } from "../storage/server-store.js";
import { createSshClient } from "../sftp/sftp-transfer-common.js";
import { openAdminChannel } from "./admin-channel.js";
import { configureAdminService } from "./admin-service.js";

export function initializeAdminAuth(): void {
  configureAdminService({
    notifyRequest() {
      const window = BrowserWindow.getAllWindows().find(item => !item.isDestroyed());
      if (!window) return;
      if (!window.isVisible()) window.show();
      if (window.isMinimized()) window.restore();
      window.focus();
    },
    describe(connectionId) {
      const server = listServers().find(item => item.id === connectionId);
      if (!server) throw new Error("ADMIN_CONNECTION_NOT_FOUND");
      return server;
    },
    async authenticate(connectionId, password, onClosed, isCurrent, signal) {
      const config = getServerAuthConfig(connectionId);
      const client = await createSshClient(config, signal);
      if (!isCurrent()) {
        client.end();
        throw new Error("SESSION_CLOSED");
      }
      return openAdminChannel(
        client,
        password ?? (config.authType === "password" ? config.password : undefined),
        onClosed,
        signal,
      );
    },
  });
}
