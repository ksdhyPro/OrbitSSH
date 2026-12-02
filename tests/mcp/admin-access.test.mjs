import assert from "node:assert/strict";
import { mock, test } from "node:test";

const url = file => new URL(`../../dist-electron/main/${file}`, import.meta.url).href;
let enabled = true;
mock.module(url("storage/settings-store.js"), {
  namedExports: { getSettings: () => ({ ai: { allowMcpAccess: enabled } }) },
});
mock.module(url("storage/server-store.js"), {
  namedExports: {
    getServerAuthConfig: () => {
      throw new Error("not used");
    },
    listServers: () => [],
  },
});
mock.module(url("sftp/sftp-transfer-common.js"), {
  namedExports: {
    createSshClient: () => {
      throw new Error("not used");
    },
  },
});
const { executeMcpAdminMethod } = await import(url("mcp/mcp-command-service.js"));
const { adminManager, configureAdminService } = await import(url("privilege/admin-service.js"));
configureAdminService({
  describe: () => ({ name: "demo", host: "test.local", username: "user" }),
  authenticate: async () => ({
    close() {},
    execute: async () => ({ stdout: "0", stderr: "", exitCode: 0 }),
  }),
});

test("MCP 只能申请或查询，无法提交密码或批准；必须等待 UI 授权", async () => {
  await assert.rejects(
    executeMcpAdminMethod("request_admin_access", {
      connectionId: "server",
      reason: "test",
      password: "must-not-be-accepted",
    }),
    /不支持/,
  );
  await assert.rejects(executeMcpAdminMethod("approve", {}), /不支持/);
  const request = await executeMcpAdminMethod("request_admin_access", {
    connectionId: "server",
    reason: "test",
  });
  assert.equal(request.status, "pending");
  await assert.rejects(
    executeMcpAdminMethod("execute_admin_command", {
      sessionId: request.sessionId,
      command: "id -u",
    }),
    /ADMIN_ACCESS_REQUIRED/,
  );
  const status = await executeMcpAdminMethod("get_admin_access_status", {
    requestId: request.requestId,
  });
  assert.equal(status.status, "pending");
  // Simulate the trusted Electron UI; this operation has no MCP method.
  await adminManager.approve(request.requestId);
  const result = await executeMcpAdminMethod("execute_admin_command", {
    sessionId: request.sessionId,
    command: "id -u",
  });
  assert.equal(result.stdout, "0");
  enabled = false;
  await assert.rejects(
    executeMcpAdminMethod("execute_admin_command", { sessionId: request.sessionId, command: "id" }),
    /开启/,
  );
  enabled = true;
  await executeMcpAdminMethod("close_admin_session", { sessionId: request.sessionId });
  await assert.rejects(
    executeMcpAdminMethod("execute_admin_command", { sessionId: request.sessionId, command: "id" }),
    /ADMIN_ACCESS_REQUIRED/,
  );
});
