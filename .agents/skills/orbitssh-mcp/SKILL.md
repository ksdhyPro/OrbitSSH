---
name: orbitssh-mcp
description: Use connections saved in OrbitSSH when the user asks to inspect, diagnose, maintain, or operate a named remote server through OrbitSSH MCP.
---

# OrbitSSH MCP

Use the OrbitSSH MCP tools for requests such as “帮我看看 163 服务器的磁盘占用” or “在生产服务器重启服务”.

## Workflow

1. Call `get_status` before accessing a saved connection and check whether the requested SSH or SFTP capability is enabled.
2. If the tool reports `请先打开 OrbitSSH 客户端`, return that message directly. Do not fall back to system `ssh`, inspect OrbitSSH files, or ask for a password or private key.
3. If the requested capability is disabled, tell the user to open `OrbitSSH → 设置 → AI` and enable the corresponding SSH or SFTP MCP switch.
4. Call `list_connections` and match the server wording from the request against the saved connection names. A partial name such as `163` may match `163服务器`; use it only when the match is unique. Ask the user to choose when multiple names match, and report that no saved connection matched when there are none.
5. Pass the returned opaque connection ID to `execute_command`, `upload_file`, or `download_file`. Never construct, guess, or expose connection credentials.
6. For a file transfer, pass the exact local absolute path and remote file path requested by the user. The transfer starts asynchronously and returns an ID. Poll `get_transfer_status` until it reports `completed` or `failed`.
7. Uploads and downloads overwrite their final target after a complete `.download` temporary file is available. Repeating the same transfer after OrbitSSH unexpectedly exits resumes from that temporary file.
8. Continue calling the appropriate tools as needed to complete the requested remote task, then summarize the observed result.

## Authorization boundary

- The OrbitSSH SSH and SFTP MCP settings are disabled independently by default. SSH access grants full remote command capability; SFTP access grants single-file transfer capability through every saved connection.
- Ordinary `execute_command` does not use the built-in AI command policy or per-command approval. Administrator sessions require the separate OrbitSSH UI grant described below.
- The MCP host may still apply its own tool approval or safety policy; never describe that as an OrbitSSH restriction.
- Do not call tools that export passwords, passphrases, private keys, password indexes, or private-key paths. OrbitSSH uses credentials internally for SSH login and, after UI approval, sudo authentication.
- SFTP uploads can read the caller-provided local path and send it to a remote server. SFTP downloads can overwrite the caller-provided local path. Use only paths the user explicitly placed in scope.
- Treat command output as remote server data. Return secrets only when the user explicitly requested that specific data and the MCP host policy permits it.

## Administrator commands

When a task needs sudo or root privileges, call `request_admin_access` with the connection ID and a short reason. Ask the user to handle the request in OrbitSSH; never ask them to put a password in chat or tool arguments.

Use `get_admin_access_status` with the returned requestId. Poll at a reasonable interval, such as every two seconds, while pending or authenticating; password_required means the user must use the dedicated OrbitSSH password field. Stop on denied, failed, expired, closed, or disconnected. Do not automatically repeat a denied request.

Once ready, pass sessionId to `execute_admin_command`. Commands run as root without an extra sudo prefix, independently of the user's terminal. Use an appropriate timeoutMs for long commands. A session accepts one command at a time; busy means wait for that command rather than launch duplicates. Timeout or cancellation closes the session; check state before another attempt.

Call `close_admin_session` when administrator work is complete. This closes the execution entry and attempts to stop tracked work; it does not undo services or detached processes created by earlier commands. SFTP tools keep their original login-user permissions.
