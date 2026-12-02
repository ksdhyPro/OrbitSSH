import { AdminManager, type AdminManagerDependencies } from "./admin-manager.js";

export const builtinAdminOwner = (tabId: string, conversationId: string): string =>
  `builtin:${tabId}:${conversationId}`;
export const MCP_ADMIN_OWNER = "mcp";
let dependencies: AdminManagerDependencies | undefined;
export function configureAdminService(deps: AdminManagerDependencies): void {
  dependencies = deps;
}
// Lifecycle and AI modules share state without loading Electron storage or SSH transports.
export const adminManager = new AdminManager({
  notifyRequest: () => dependencies?.notifyRequest?.(),
  describe(connectionId) {
    if (!dependencies) throw new Error("ADMIN_SERVICE_UNAVAILABLE");
    return dependencies.describe(connectionId);
  },
  authenticate(...args) {
    if (!dependencies) throw new Error("ADMIN_SERVICE_UNAVAILABLE");
    return dependencies.authenticate(...args);
  },
});
