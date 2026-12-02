import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateAssistantTurnProtocol,
  parseAdminRequestToolCalls,
  parseAdminCommandToolCalls,
} from "../../dist-electron/main/ai/ai-response-parser.js";

const call = (name, args) => [
  {
    id: "admin-call",
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
  },
];

test("管理员工具不接受密码或认证脚本参数，长命令运行时也不能插入提权请求", () => {
  const valid = call("request_admin_access", { reason: "安装服务" });
  assert.equal(evaluateAssistantTurnProtocol("", valid).outcome, "tool_call");
  assert.equal(parseAdminRequestToolCalls(valid)[0].reason, "安装服务");
  for (const field of ["password", "script", "connectionId", "approve"]) {
    const invalid = call("request_admin_access", { reason: "test", [field]: "not allowed" });
    assert.equal(evaluateAssistantTurnProtocol("", invalid).outcome, "protocol_error");
  }
  assert.equal(
    evaluateAssistantTurnProtocol("", valid, "long_command_running").outcome,
    "protocol_error",
  );
  const command = call("run_admin_shell_command", {
    command: "id -u",
    reason: "确认",
    risk: "low",
  });
  assert.equal(parseAdminCommandToolCalls(command)[0].command, "id -u");
  assert.equal(evaluateAssistantTurnProtocol("", command).outcome, "tool_call");
  assert.equal(
    evaluateAssistantTurnProtocol(
      "",
      call("run_admin_shell_command", {
        command: "id",
        reason: "确认",
        risk: "low",
        password: "forbidden",
      }),
    ).outcome,
    "protocol_error",
  );
});
