import { initializeAdminAuth } from "../privilege/admin-auth.js";
import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";
import { adminManager } from "../privilege/admin-service.js";

function assertAppWindow(event: IpcMainInvokeEvent): void {
  // Reject subframes and web contents not owned by an OrbitSSH window.
  if (
    !BrowserWindow.fromWebContents(event.sender) ||
    event.senderFrame !== event.sender.mainFrame
  ) {
    throw new Error("ADMIN_UI_ACCESS_DENIED");
  }
}

export function registerAdminIpc(): void {
  initializeAdminAuth();
  ipcMain.handle("admin:list", event => {
    assertAppWindow(event);
    return adminManager.list();
  });
  ipcMain.handle("admin:approve", async (event, id: unknown, password?: unknown) => {
    assertAppWindow(event);
    if (
      typeof id !== "string" ||
      (password !== undefined &&
        (typeof password !== "string" || password.length > 4096 || /[\r\n\0]/.test(password)))
    ) {
      throw new Error("INVALID_ADMIN_INPUT");
    }
    await adminManager.approve(id, password as string | undefined);
  });
  ipcMain.handle("admin:close", (event, id: unknown) => {
    assertAppWindow(event);
    if (typeof id !== "string") throw new Error("INVALID_ADMIN_INPUT");
    adminManager.close(id);
  });
}
