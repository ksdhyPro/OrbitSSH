import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { AdminManager } from "../../dist-electron/main/privilege/admin-manager.js";
import { openAdminChannel } from "../../dist-electron/main/privilege/admin-channel.js";

const secret = "unique-sudo-password-with-$-and-'";
const tick = () => new Promise(resolve => setImmediate(resolve));

function transport() {
  const stream = new EventEmitter();
  stream.stderr = new EventEmitter();
  stream.writes = [];
  stream.write = text => stream.writes.push(text);
  stream.signal = () => {};
  stream.close = () => stream.emit("close");
  const client = new EventEmitter();
  client.end = () => {
    client.ended = true;
  };
  client.exec = (command, callback) => {
    client.command = command;
    client.nonce = command.match(/ORBIT_AUTH_([a-f0-9]+)/)[1];
    callback(undefined, stream);
  };
  const send = (kind, text) =>
    (kind === "stdout" ? stream : stream.stderr).emit("data", Buffer.from(text));
  const ready = () => {
    send("stderr", `ORBIT_AUTH_DONE_${client.nonce}\n`);
    send("stdout", `ORBIT_READY_${client.nonce}\n`);
  };
  return { client, stream, send, ready };
}

test("密码只发送到认证 stdin，等待双流认证屏障后才接受命令", async () => {
  const t = transport();
  const opening = openAdminChannel(t.client, secret, () => {});
  assert.equal(t.client.command.includes(secret), false);
  // A generic password prompt is not enough to trigger secret input.
  t.send("stderr", "Password:");
  assert.deepEqual(t.stream.writes, []);
  t.send("stderr", `ORBIT_AUTH_${t.client.nonce.slice(0, 12)}`);
  t.send("stderr", t.client.nonce.slice(12));
  assert.deepEqual(t.stream.writes, [`${secret}\n`]);
  t.send("stdout", `ORBIT_READY_${t.client.nonce}\n`);
  let resolved = false;
  void opening.then(() => {
    resolved = true;
  });
  await tick();
  assert.equal(resolved, false);
  t.send(
    "stderr",
    `private authentication diagnostic ${secret}\nORBIT_AUTH_DONE_${t.client.nonce}\n`,
  );
  const channel = await opening;
  const command = channel.execute("printf '你好'; printf err >&2; exit 7", "/srv/a'b", 1000);
  const [task, encoded] = t.stream.writes.at(-1).trim().split(" ");
  assert.match(Buffer.from(encoded, "base64").toString(), /cd --/);
  await assert.rejects(channel.execute("other", undefined, 1000), /SESSION_BUSY/);
  const output = Buffer.from(`你好${task}:OUT:7\n`);
  t.stream.emit("data", output.subarray(0, 2));
  t.stream.emit("data", output.subarray(2));
  t.send("stderr", `err${task}:ERR\n`);
  const result = await command;
  assert.equal(result.stdout, "你好");
  assert.equal(result.stderr, "err");
  assert.equal(result.exitCode, 7);
  assert.equal(JSON.stringify(result).includes(secret), false);
  channel.close();
});

test("免密分支从不发送保存的密码", async () => {
  const t = transport();
  const opening = openAdminChannel(t.client, secret, () => {});
  t.ready();
  const channel = await opening;
  assert.equal(t.stream.writes.join("").includes(secret), false);
  assert.match(t.stream.writes[0], /^ORBIT_GO_/);
  channel.close();
});

test("错误密码仅尝试一次，认证输出不会作为错误返回", async () => {
  const t = transport();
  const opening = openAdminChannel(t.client, secret, () => {});
  t.send("stderr", `ORBIT_AUTH_${t.client.nonce}`);
  t.send("stderr", `${secret}\nORBIT_AUTH_${t.client.nonce}`);
  await assert.rejects(opening, error => error.message === "AUTH_FAILED");
  assert.equal(t.stream.writes.filter(text => text.includes(secret)).length, 1);
  assert.equal(t.client.ended, true);
});

test("没有密码时请求专用 UI 输入，认证中取消后不再发送凭据", async () => {
  const t = transport();
  const opening = openAdminChannel(t.client, undefined, () => {});
  t.send("stderr", `ORBIT_AUTH_${t.client.nonce}`);
  await assert.rejects(opening, /PASSWORD_REQUIRED/);
  const other = transport();
  const controller = new AbortController();
  const cancelled = openAdminChannel(other.client, secret, () => {}, controller.signal);
  controller.abort();
  other.send("stderr", `ORBIT_AUTH_${other.client.nonce}`);
  await assert.rejects(cancelled, /SESSION_CLOSED/);
  assert.equal(other.stream.writes.length, 0);
});

test("命令取消关闭通道，超时不会将半完成的会话重新投入使用", async () => {
  const t = transport();
  const opening = openAdminChannel(t.client, undefined, () => {});
  t.ready();
  const channel = await opening;
  const controller = new AbortController();
  const running = channel.execute("tail -f /var/log/test", undefined, 1000, controller.signal);
  controller.abort();
  await assert.rejects(running, /COMMAND_CANCELLED/);
  await assert.rejects(channel.execute("id", undefined, 1000), /SESSION_CLOSED/);
});

test("命令超时保留已有输出并关闭会话", async testContext => {
  const t = transport();
  const opening = openAdminChannel(t.client, undefined, () => {});
  t.ready();
  const channel = await opening;
  testContext.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const running = channel.execute("tail -f log", undefined, 1000);
  t.send("stdout", "partial output");
  testContext.mock.timers.tick(1000);
  const result = await running;
  assert.equal(result.timedOut, true);
  assert.equal(result.stdout, "partial output");
  assert.equal(t.client.ended, true);
  await assert.rejects(channel.execute("id", undefined, 1000), /SESSION_CLOSED/);
});

function managerFixture(authenticate) {
  return new AdminManager({
    describe: () => ({ name: "demo", host: "test.local", username: "user" }),
    authenticate,
  });
}

test("批准前禁止执行；授权绑定所有者；公开状态从不保留密码", async () => {
  let executions = 0;
  const manager = managerFixture(async (_id, password) => {
    assert.equal(password, secret);
    return {
      close() {},
      execute: async () => {
        executions++;
        return { stdout: "0" };
      },
    };
  });
  const request = manager.request("server", "owner", "builtin", "检查身份");
  assert.equal(manager.request("server", "owner", "builtin", "重复").requestId, request.requestId);
  await assert.rejects(manager.execute(request.sessionId, "owner", "id"), /ADMIN_ACCESS_REQUIRED/);
  await manager.approve(request.requestId, secret);
  assert.equal(manager.get(request.requestId, "owner").status, "ready");
  await assert.rejects(
    manager.execute(request.sessionId, "other", "id"),
    /ADMIN_SESSION_NOT_FOUND/,
  );
  await manager.execute(request.sessionId, "owner", "id");
  assert.equal(executions, 1);
  assert.equal(JSON.stringify(manager.list()).includes(secret), false);
  manager.close(request.sessionId, "owner");
  await assert.rejects(manager.execute(request.sessionId, "owner", "id"), /ADMIN_ACCESS_REQUIRED/);
});

test("认证期间撤销中止认证且不允许迟到结果恢复授权", async () => {
  let finish;
  let signal;
  let closed = false;
  const manager = managerFixture((_id, _password, _onClosed, _isCurrent, abortSignal) => {
    signal = abortSignal;
    return new Promise(resolve => {
      finish = resolve;
    });
  });
  const request = manager.request("server", "mcp", "mcp", "安装");
  const approving = manager.approve(request.requestId, secret);
  manager.close(request.sessionId);
  assert.equal(signal.aborted, true);
  finish({
    close: () => {
      closed = true;
    },
  });
  await approving;
  assert.equal(manager.get(request.requestId, "mcp").status, "closed");
  assert.equal(closed, true);
});

test("审批后连接目标发生变化时，不向新目标发送凭据", async () => {
  let host = "original.local";
  let authenticated = false;
  const manager = new AdminManager({
    describe: () => ({ name: "server", host, port: 22, username: "user" }),
    authenticate: async () => {
      authenticated = true;
      throw new Error("must not execute");
    },
  });
  const request = manager.request("server", "owner", "builtin", "检查");
  host = "changed.local";
  await manager.approve(request.requestId, secret);
  assert.equal(authenticated, false);
  assert.equal(manager.get(request.requestId, "owner").status, "failed");
  assert.match(manager.get(request.requestId, "owner").error, /连接目标已变更/);
});

test("原始认证异常不进入公开状态；申请过期不能再批准", async t => {
  const manager = managerFixture(async () => {
    throw new Error(`diagnostic ${secret}`);
  });
  const request = manager.request("server", "owner", "builtin", "检查");
  await manager.approve(request.requestId);
  assert.equal(manager.get(request.requestId, "owner").status, "failed");
  assert.equal(JSON.stringify(manager.list()).includes(secret), false);
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const expired = manager.request("server", "owner", "builtin", "检查");
  t.mock.timers.tick(300_001);
  await assert.rejects(manager.approve(expired.requestId), /ADMIN_REQUEST_NOT_PENDING/);
  assert.equal(manager.get(expired.requestId, "owner").status, "expired");
});

test("实际 Shell 协议在密码认证、免密和迟到密码分支均可连续执行且不泄露认证输出", async () => {
  // Run the actual bootstrap without root or real sudo. Only identity and setsid are fixtures.
  const directory = await mkdtemp(path.join(os.tmpdir(), "orbit-admin-protocol-"));
  try {
    await writeFile(path.join(directory, "setsid"), '#!/bin/sh\nexec "$@"\n', { mode: 0o700 });
    const sudo = path.join(directory, "sudo-fixture.sh");
    await writeFile(
      sudo,
      `#!/bin/sh
while [ "$#" -gt 0 ]; do
  case "$1" in -p) prompt=$2; shift 2;; --) shift; break;; *) shift;; esac
done
if [ "$TEST_AUTH_MODE" != nopass ]; then printf '%s' "$prompt" >&2; fi
if [ "$TEST_AUTH_MODE" = password ]; then
  IFS= read -r credential
  printf 'fixture-private-input:%s\\n' "$credential" >&2
fi
exec "$@"
`,
    );
    for (const mode of ["password", "nopass", "late"]) {
      const client = new EventEmitter();
      let process;
      let stream;
      client.exec = (command, callback) => {
        const effective = command
          .replace("/usr/bin/sudo", `/bin/sh '${sudo}'`)
          .replace("/usr/bin/id -u", "printf 0");
        process = spawn("/bin/sh", ["-c", effective], {
          env: {
            ...globalThis.process.env,
            PATH: `${directory}:${globalThis.process.env.PATH}`,
            TEST_AUTH_MODE: mode,
          },
          stdio: ["pipe", "pipe", "pipe"],
        });
        stream = new EventEmitter();
        stream.stderr = new EventEmitter();
        stream.write = text => process.stdin.write(text);
        stream.signal = signal => process.kill(signal === "TERM" ? "SIGTERM" : "SIGINT");
        stream.close = () => process.stdin.end();
        process.stdout.on("data", data => stream.emit("data", data));
        process.stderr.on("data", data => stream.stderr.emit("data", data));
        process.once("close", () => stream.emit("close"));
        process.stdin.on("error", () => {});
        callback(undefined, stream);
      };
      client.end = () => process?.kill("SIGTERM");
      const channel = await openAdminChannel(client, secret, () => {});
      try {
        const first = await channel.execute(
          "printf first; printf err >&2; exit 7",
          directory,
          5000,
        );
        assert.equal(first.stdout, "first");
        assert.equal(first.stderr, "err");
        assert.equal(first.exitCode, 7);
        const second = await channel.execute("printf second; pwd", directory, 5000);
        assert.equal(second.stdout, `second${directory}\n`);
        assert.equal(second.exitCode, 0);
        assert.equal(JSON.stringify([first, second]).includes(secret), false);
      } finally {
        channel.close();
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
