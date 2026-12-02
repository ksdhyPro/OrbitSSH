import { randomBytes } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import type { Client, ClientChannel } from "ssh2";
import type { AiCommandResult } from "../../shared/ai.js";
import {
  quotePosixShellArgument,
  buildSshCommandInWorkingDirectory,
} from "../ssh/terminal-command.js";

export class AdminChannelError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

export interface AdminChannel {
  execute(
    command: string,
    cwd: string | undefined,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<AiCommandResult>;
  close(): void;
}

/** No PTY: password input can never be echoed into terminal/session buffers. */
export function openAdminChannel(
  client: Client,
  password: string | undefined,
  onClosed: () => void,
  signal?: AbortSignal,
): Promise<AdminChannel> {
  return new Promise((resolve, reject) => {
    const nonce = randomBytes(24).toString("hex");
    const prompt = `ORBIT_AUTH_${nonce}`;
    const ready = `ORBIT_READY_${nonce}`;
    const go = `ORBIT_GO_${nonce}`;
    const authDone = `ORBIT_AUTH_DONE_${nonce}`;
    // Before GO, discard every input line. Even a late password can never become shell code.
    // Each task runs in its own process group, with no access to the control input stream.
    const bootstrap = `
[ "$(/usr/bin/id -u)" = 0 ] || exit 71
command -v setsid >/dev/null && command -v base64 >/dev/null || exit 72
child=
trap '[ -z "$child" ] || /bin/kill -TERM -- "-$child" 2>/dev/null; exit' HUP INT TERM EXIT
printf '%s\\n' '${authDone}' >&2
printf '%s\\n' '${ready}'
while IFS= read -r line; do [ "$line" != '${go}' ] || break; done
[ "$line" = '${go}' ] || exit 73
while IFS=' ' read -r task encoded; do
  script=$(printf '%s' "$encoded" | base64 -d) || exit 74
  setsid /bin/sh -c "$script" </dev/null &
  child=$!
  wait "$child"; result=$?; child=
  printf '%s:OUT:%s\\n' "$task" "$result"
  printf '%s:ERR\\n' "$task" >&2
done
`;
    const command = `/usr/bin/sudo -S -k -p ${quotePosixShellArgument(prompt)} -- /bin/sh -c ${quotePosixShellArgument(bootstrap)}`;
    let stream: ClientChannel | undefined;
    let authenticated = false;
    let finished = false;
    let sentPassword = false;
    let authOut = "";
    let authErr = "";
    let pending:
      | {
          nonce: string;
          stdout: string;
          stderr: string;
          exitCode?: number;
          errDone: boolean;
          startedAt: number;
          resolve: (result: AiCommandResult) => void;
          reject: (error: Error) => void;
          cleanup: () => void;
        }
      | undefined;
    const outDecoder = new StringDecoder("utf8");
    const errDecoder = new StringDecoder("utf8");
    const fail = (code: string): void => {
      if (finished) return;
      finished = true;
      clearTimeout(authTimer);
      signal?.removeEventListener("abort", abortAuthentication);
      password = undefined;
      if (!authenticated) reject(new AdminChannelError(code));
      if (pending) {
        pending.cleanup();
        if (code === "COMMAND_TIMEOUT")
          pending.resolve({
            stdout: pending.stdout.slice(-20_000),
            stderr: pending.stderr.slice(-10_000),
            exitCode: null,
            timedOut: true,
            durationMs: Date.now() - pending.startedAt,
          });
        else pending.reject(new AdminChannelError(code));
        pending = undefined;
      }
      // Never propagate SSH/sudo errors: they may contain authentication output.
      try {
        stream?.signal("TERM");
      } catch {
        /* Server may not support signals. */
      }
      stream?.close();
      client.end();
      onClosed();
    };
    const abortAuthentication = (): void => fail("SESSION_CLOSED");
    const authTimer = setTimeout(() => fail("AUTH_TIMEOUT"), 30_000);
    const complete = (): void => {
      if (!pending || pending.exitCode === undefined || !pending.errDone) return;
      const task = pending;
      pending = undefined;
      task.cleanup();
      task.resolve({
        stdout: task.stdout,
        stderr: task.stderr,
        exitCode: task.exitCode ?? null,
        timedOut: false,
        durationMs: Date.now() - task.startedAt,
      });
    };
    const receive = (kind: "stdout" | "stderr", chunk: Buffer): void => {
      if (finished) return;
      const text = (kind === "stdout" ? outDecoder : errDecoder).write(chunk);
      if (!authenticated) {
        if (kind === "stdout") authOut = (authOut + text).slice(-4096);
        else authErr = (authErr + text).slice(-4096);
        if (authOut.includes(`${ready}\n`) && authErr.includes(`${authDone}\n`)) {
          authenticated = true;
          clearTimeout(authTimer);
          signal?.removeEventListener("abort", abortAuthentication);
          password = undefined;
          authOut = "";
          authErr = "";
          stream!.write(`${go}\n`);
          resolve(channel);
        } else if (
          authErr.includes(prompt) &&
          !authOut.includes(`${ready}\n`) &&
          !authErr.includes(authDone)
        ) {
          authErr = "";
          if (sentPassword) return fail("AUTH_FAILED");
          if (password === undefined) return fail("PASSWORD_REQUIRED");
          // Passwords are single lines; reject rather than send multiple protocol lines.
          if (/[\r\n\0]/.test(password)) return fail("INVALID_PASSWORD");
          sentPassword = true;
          stream!.write(`${password}\n`);
          password = undefined;
        }
        return;
      }
      if (!pending) return;
      const key = kind;
      pending[key] = (pending[key] + text).slice(-32_000);
      if (kind === "stdout") {
        const match = new RegExp(`${pending.nonce}:OUT:(\\d+)\\n`).exec(pending.stdout);
        if (match) {
          pending.exitCode = Number(match[1]);
          pending.stdout = pending.stdout.slice(0, match.index).slice(-20_000);
        }
      } else {
        const index = pending.stderr.indexOf(`${pending.nonce}:ERR\n`);
        if (index !== -1) {
          pending.errDone = true;
          pending.stderr = pending.stderr.slice(0, index).slice(-10_000);
        }
      }
      complete();
    };
    const channel: AdminChannel = {
      close: () => fail("SESSION_CLOSED"),
      execute(commandText, cwd, timeoutMs, signal) {
        if (finished) return Promise.reject(new AdminChannelError("SESSION_CLOSED"));
        if (pending) return Promise.reject(new AdminChannelError("SESSION_BUSY"));
        if (signal?.aborted) return Promise.reject(new AdminChannelError("COMMAND_CANCELLED"));
        return new Promise((taskResolve, taskReject) => {
          const startedAt = Date.now();
          const cancel = (): void => fail("COMMAND_CANCELLED");
          const timer = setTimeout(() => fail("COMMAND_TIMEOUT"), timeoutMs);
          signal?.addEventListener("abort", cancel, { once: true });
          const taskNonce = randomBytes(24).toString("hex");
          pending = {
            nonce: taskNonce,
            stdout: "",
            stderr: "",
            errDone: false,
            startedAt,
            resolve: taskResolve,
            reject: taskReject,
            cleanup: () => {
              clearTimeout(timer);
              signal?.removeEventListener("abort", cancel);
            },
          };
          const payload = Buffer.from(buildSshCommandInWorkingDirectory(commandText, cwd)).toString(
            "base64",
          );
          stream!.write(`${taskNonce} ${payload}\n`);
        });
      },
    };
    client.once("error", () => fail("CONNECTION_FAILED"));
    client.once("close", () => fail("DISCONNECTED"));
    if (signal?.aborted) {
      fail("SESSION_CLOSED");
      return;
    }
    signal?.addEventListener("abort", abortAuthentication, { once: true });
    try {
      client.exec(command, (error, opened) => {
        if (error) return fail("AUTH_UNSUPPORTED");
        stream = opened;
        if (finished) {
          stream.close();
          return;
        }
        stream.on("data", (chunk: Buffer) => receive("stdout", chunk));
        stream.stderr.on("data", (chunk: Buffer) => receive("stderr", chunk));
        stream.once("error", () => fail("CHANNEL_FAILED"));
        stream.once("close", () =>
          fail(authenticated ? "DISCONNECTED" : sentPassword ? "AUTH_FAILED" : "AUTH_UNSUPPORTED"),
        );
      });
    } catch {
      fail("AUTH_UNSUPPORTED");
    }
  });
}
