# Changelog

## v1.10.18

1. The dual-pane transfer window can send remote files and folders together to the directory open in the local pane.
2. Fixed downloads and relays of remote folders incorrectly reporting that unchanged files had been modified.

## v1.10.17

1. Added an AI administrator access center. Built-in AI and third-party MCP clients can request an independent background root session; sudo authentication is handled by the app after UI approval, leaving the user's terminal available.
2. Sudo passwords stay in the client authentication flow. The app can try the saved SSH login password or accept input in a dedicated password field, isolated from chat, model context, MCP responses, and terminal output. Manually entered sudo passwords are not saved.
3. Added administrator access status, rejection, and revocation. Disconnection, command timeout, and cancellation close the corresponding execution entry. Built-in command risk approvals remain in effect. This first version supports Linux sudo; mandatory TTY, multi-factor authentication, and administrator SFTP are not supported.
4. Restored the AI sidebar in normal mode and added switching between the sidebar and main AI workspace, with the layout preference saved independently.

## v1.10.16

1. Fixed AI conversations returning HTTP 400 when forced tool selection conflicted with DeepSeek thinking mode. Tool selection now uses automatic mode while retaining thinking capabilities and local command safety checks.
2. Updated DeepSeek protocol selection to prefer the supported Responses API, falling back to Chat Completions when the endpoint is confirmed unsupported and remembering the result.
3. Improved AI parameter compatibility fallback with broader unsupported-parameter detection and safeguards against falling back on unrelated parameter, authentication, rate-limit, or server errors. Failure logs now include redacted provider error details for troubleshooting.

## v1.10.15

1. Fixed long AI conversations becoming unable to continue when accumulated command output filled the context window. Historical commands now count toward the context budget: recent results are retained, older results are reduced to redacted output tails, and the oldest records are removed when the budget is exhausted.
2. Improved AI context compression. Unnecessary summary requests are skipped when trimming command history brings the context back within budget or the conversation history is too short. When the model reports a context limit error, command history is reduced further to avoid blocking the conversation because too little room remains for a summary.
3. Refined token estimation to distinguish English and code, CJK characters, and other characters, reducing premature compression caused by overestimating English command output. Historical and current command results now follow the same truncation rules to keep context prefixes stable.
4. Added development collaboration, domain documentation, diagram authoring guidelines, and a Windows installer directory guide, and updated the AI architecture and workflow documentation.

## v1.10.14

1. Added SSH host key verification. On the first connection to a server, the host fingerprint is shown and credentials are sent only after confirmation. If the key later changes, the old and new fingerprints are shown and the connection is closed by default; the new key is trusted only on explicit choice. This applies to terminals, SFTP, file transfers, port forwarding, custom commands, AI cross-server commands, and MCP connections.
2. The app no longer opens new windows or navigates to external pages in-app. http/https links open in the system browser and other protocols are blocked.
3. Strengthened AI command review. Pipes, `||`, background jobs, subshells, input redirection, and wrapper commands are reviewed segment by segment or require approval. Destructive rules now cover disks, cloud resources, clusters, Git, and firewalls, and truncating files or writing to sensitive paths such as `/etc`, `~/.ssh`, and shell startup scripts always requires approval, while routine troubleshooting and ordinary file writes can still run automatically. Malformed tool arguments now trigger a new request instead of guessing commands from partial text, and an unconfigured model now points directly to Settings.
4. Cross-server approval cards show the resolved target (name and user@host:port), and approved commands run on exactly the confirmed server.
5. Final AI replies now stream as they are generated. Long-command progress reports back off from 30 seconds to 1 minute, 2 minutes, and then every 5 minutes, and progress for the same command is merged into a single message updated in place.
6. Fixed a conversation failing on every later request after a very long reply. Context is now ordered chronologically, improving prefix-cache hits on model services.
7. Improved AI request reliability. Timeouts are tracked separately for the first byte, gaps between output, and total duration, so long replies that keep streaming are no longer cut off. Rate limits and busy servers are retried with `Retry-After` or backoff, Responses API detection results persist across restarts, and DeepSeek and GLM models added in Settings are recognized by Base URL and use Chat Completions directly.
8. Failed AI requests now explain the cause, such as an invalid API key, a wrong Base URL or model name, exhausted quota, DNS or certificate errors, or an unresponsive service, along with the redacted server message.
9. Terminal context and command output are stripped of color and other control sequences, and multi-byte characters split across data chunks are no longer garbled. Markdown rendering is cached by content, so streaming re-renders only the message that is changing.
10. Conversation history now uses an in-memory cache with asynchronous atomic writes, so running AI commands no longer stalls the interface with long histories. Evicted conversations also release their context, and pending data is fully written when the app exits.
11. Unified the styling of buttons, switches, segmented controls, search bars, and empty states, simplified the theme palette, and fixed several undefined color variables.
12. Fixed startup diagnostic logs being written to the current working directory on macOS and Linux; they now go to the user log directory.

## v1.10.13

1. Replaced the "Enable AI" switch in Settings → AI with a "Normal mode / AI mode" choice. Normal mode keeps the terminal-focused interface with AI disabled; AI mode enables AI and switches to a conversation-focused workspace.
2. Added the AI mode workspace: the left side shows only the server list, the main view is the AI conversation, and conversation history sits on the right and can be collapsed. Terminal tabs stay at the top and switch normally, with the AI conversation following the server of the active tab.
3. In AI mode, clicking a server connects SSH in the background and only hides the terminal view. The new "Open SSH" button in the AI assistant title bar shows the current terminal in a dialog with the same search, context menu, paste confirmation, and status bar behavior as normal mode, and the session keeps running after the dialog closes.

## v1.10.12

1. Added a direct MCP mode to the packaged app. The OrbitSSH executable now starts the MCP server with a single `--mcp-stdio` argument through its bundled runtime, removing the dependency on a system Node.js installation and the `ELECTRON_RUN_AS_NODE` environment variable, which simplifies third-party AI client configuration.
2. Added a "How to install to your Agent?" entry in Settings → AI that generates an installation prompt with machine-specific paths for the MCP server and Skill directory. Copying it to any AI client with local STDIO MCP support registers the server and installs the Skill without manual path lookup.
3. Fixed context-menu positioning inside the file-transfer dialog. Menus are now mounted at the document root and follow viewport coordinates directly, no longer affected by dialog offsets or open/close animations.

## v1.10.11

1. Added MCP SFTP single-file uploads and downloads. Callers can provide exact local absolute and remote paths, start transfers asynchronously, and query status, byte progress, speed, and errors by task ID.
2. Added an independent SFTP MCP access switch beside the SSH MCP switch, disabled by default. Connection credentials remain confined to the OrbitSSH main process and are never returned to third-party AI clients.
3. MCP SFTP transfers reuse `.download` temporary files and overwrite the final target only after completion. Repeating a transfer with the same paths after an unexpected exit resumes the unfinished data while reusing the existing concurrency queue and connection pool.

## v1.10.10

1. Simplified the file-transfer task list by removing outer batch cards and summary rows. Selected files and directories now appear directly at the first level, with separators between batches.
2. Changed file-transfer batch scheduling so only the earliest unfinished batch can run at a time. The next batch starts only after the current batch completes or is deleted, while transfers within a batch remain concurrent.

## v1.10.9

1. Improved AI tool-call enforcement. Responses API and Chat Completions requests now require the model to call either a command tool or the final-response tool, reducing replies that describe an action without executing it.
2. Added compatibility fallback for AI request parameters. When an endpoint explicitly rejects `tool_choice` or streaming usage options, OrbitSSH removes the unsupported parameter, retries automatically, and caches the compatibility result for the current runtime.
3. Fixed reply handling after AI tool-protocol retries are exhausted. If the model still returns text without a tool call, the original response is now shown instead of an internal replanning message.

## v1.10.8

1. Added OrbitSSH MCP integration, allowing third-party AI clients to inspect servers and execute remote commands through saved connections only while OrbitSSH is running and access has been explicitly enabled. Connection passwords and private keys are never exposed to third-party processes.
2. Added a companion Codex Skill and local MCP setup guidance covering client-not-running, access-disabled, and unavailable-connection states, with local communication support for Windows and macOS.
3. Fixed the AI preset-prompt save button overlapping the default-mode controls. Vertically resizing the prompt now expands the settings row and moves subsequent options correctly.

## v1.10.7

1. Added a global “Allow cross-server operations” AI setting that is disabled by default. When disabled, local policy blocks AI access to other saved servers and clearly directs the user to the setting.
2. Strengthened cross-server execution checks so no permission mode or existing approval can bypass the global switch. The latest setting is checked again before opening an SSH connection, while enabled operations still require per-command approval.

## v1.10.6

1. Added per-server custom-command groups with create, rename, and delete operations, plus drag-and-drop and menu-based movement between groups and the ungrouped section. Groups and command assignments are persisted locally.
2. Expanded custom-command management with edit, delete, pin, and unpin actions. Deleting a group preserves its commands and moves them to the ungrouped section automatically.
3. Unified the server-group and command-group interfaces with consistent hierarchy, count badges, and collapsed states, plus clearer drop-target highlighting, hover-to-expand behavior, and completion feedback.
4. Added a fixed “Move to ungrouped” drop area at the bottom of each panel and a “Move to group” menu for servers and commands, reducing drag distance in long lists.

## v1.10.5

1. Improved SFTP pause and resume. Paused transfers retain their connection, worker slot, and resume progress for up to three minutes, allowing immediate continuation with less waiting.
2. Resuming no longer repeats file fingerprint, remote-state, or resume-offset checks. Uploads, downloads, and server-to-server relays continue directly from their recorded contiguous progress.

## v1.10.4

1. Reworked file-transfer task execution. Server-to-server transfers now always relay through local temporary files, the legacy direct-transfer implementation has been removed, and file-level scheduling uses exclusive per-server SFTP connection pools.
2. Added a dedicated transfer task center with a directory tree, inline progress bars, speed and status details, and pause, resume, delete, and retry controls for files, folders, and batches. Completed items disappear immediately, while submitting a new batch automatically opens the task center.
3. Improved transfer reliability and safety with identical-content skipping, overwrite handling, source-change detection, symbolic-link rejection, reserved disk space, same-path and nested-directory validation, and limits for batch depth, entry count, and global unfinished work.
4. Improved task lifecycle handling with debounced target refreshes, exit confirmation while tasks remain, temporary-file cleanup during shutdown, no task recovery after crashes, and stale relay cleanup on the next launch.
5. Simplified transfer entry points by removing upload actions from SFTP context menus and routing transfers through the dual-pane File Transfer window.

## v1.10.3

1. Strengthened approval for cross-server AI commands. Regardless of the active permission mode, accessing another saved server now displays a command card and executes only after explicit user approval.
2. Improved AI command safety detection and result reporting by blocking indirect cross-server execution through shells, script interpreters, and command substitution, while correctly marking non-zero exits and timeouts as failures.
3. Improved AI conversation state management. The main process now persists messages, command cards, and context summaries, validates terminal-to-server ownership, and restores conversations after restarts or across tabs.
4. Split oversized AI panel, state-management, and stylesheet files to reduce future maintenance overhead.

## v1.10.2

1. Added SFTP file-list sorting by modification time, with clickable ascending and descending switching and an arrow icon indicating the current direction.

## v1.10.1

1. Added sequential AI long-command monitoring. The model can choose between immediate and long-running commands, defaults to long-command mode when uncertain, and no longer subjects downloads, builds, or installations to the regular 20-second command timeout.
2. Added long-command progress reporting. Incremental Shell output is collected and summarized by the AI at most every 30 seconds; early command completion is reported immediately from the exit code, while silent intervals clearly indicate that execution is still in progress.
3. Improved long-command safety and cleanup by reusing existing permission approval and working-directory rules, handling user cancellation, tab closure, SSH interruption, model request failures, and a one-hour execution limit, while preventing duplicate starts and output-based completion guesses.

## v1.10.0

1. Added persistent AI conversation history. Conversations are stored locally per server and can be viewed, resumed, or deleted from the "History" list in the AI panel after restarting the app or reopening a terminal. Each server keeps up to 50 conversations, oversized command output is truncated automatically, and conversation titles are generated from the first question.
2. Deleting a server now also removes all of its AI conversation history to avoid leftover local data. Interrupted command records in restored conversations are marked as cancelled.
3. Improved sidebar panel resizer interaction: resizers of collapsed panels remain draggable and auto-expand the panel to its minimum height; once the adjacent panel reaches its minimum height, height can be transferred from the bottom auto-fill panel so the divider no longer gets stuck.

## v1.9.3

1. Added terminal multi-line paste confirmation. Text containing line breaks is previewed with its line count in an in-app dialog before being pasted, reducing accidental execution.
2. Improved multi-line input delivery by routing confirmed content through the terminal's native paste flow and the active shell's bracketed-paste mode, preventing continued commands from being executed line by line.

## v1.9.2

1. Added a system-level AI preset prompt with draft editing, explicit saving, and local persistence, preventing in-progress edits from changing AI behavior.
2. Added per-conversation preset prompt snapshots. Saved changes apply only to newly created conversations, while existing conversations and compressed context segments retain their original full prompt.
3. Improved preset prompt safety and context handling with a length limit, preserved priority for built-in permission rules, and Token budget accounting without including the preset prompt in conversation summaries.

## v1.9.1

1. Improved AI endpoint compatibility by preferring the Responses API and automatically falling back to Chat Completions only when the endpoint or model explicitly does not support it, with runtime compatibility caching to avoid repeated probes.
2. Added Responses API adapters for streaming replies, function calls, token usage, and context summaries, while logging the protocol actually used for each request.
3. Added AI token usage source logs that distinguish provider-reported usage from local estimates and record input, output, and total token counts.

## v1.9.0

1. Added a per-model AI context token limit in K units, with automatic context compression when usage reaches 80% of the configured window.
2. Added a context-usage ring in the prompt box. It prefers actual token usage returned by the API, falls back to a local estimate, and stays hidden when no limit is configured.
3. Upgraded long-conversation continuation: the UI remains in the same conversation while regular dialogue is summarized and all executed commands and command responses are carried into a new internal context segment.
4. Improved context failure handling: without a configured limit, compression only starts after an explicit context-window error; the request is retried once after compression, and a compression failure stops further model requests for that conversation.

## v1.8.3

1. Added an SFTP concurrent transfer setting with a range of 1 to 5 tasks. The global upload, download, and server-to-server transfer queue now runs 3 tasks concurrently by default and applies changes immediately.

## v1.8.2

1. Removed the local Codex CLI integration, detection, configuration, and UI entry points. AI models now use OpenAI-compatible endpoints consistently.
2. Refactored the AI Agent into focused modules for request and approval lifecycle, the Agent loop, action execution, and Electron event delivery, reducing future extension and maintenance costs.
3. Improved continuous AI diagnostics by increasing the per-turn command limit from 12 to 20 while retaining elapsed-time and repeated-no-progress safeguards.

## v1.8.1

1. Improved SFTP marquee selection: both the main SFTP panel and the transfer dialog support multi-selecting from the right-side blank area beside file rows.
2. Added edge auto-scroll for marquee selection. Dragging to the top or bottom keeps scrolling and expands the selection, then stops reliably at the real content boundary.
3. Fixed scroll-position rebound, marquee overflow beyond the list, and lost selections while marquee-selecting long file lists.

## v1.8.0

1. Added SSH TCP port-forwarding management for local-to-remote (`-L`) and remote-to-local (`-R`) access. Rules are persisted per server and can be created, edited, started, and disconnected centrally from Tools → Port Forwarding.
2. Port forwarding now runs through dedicated background SSH connections with live starting, running, and failure status; closing a terminal no longer interrupts an active forward.
3. Replaced native confirmation prompts for port-forward rules, servers, and server groups with custom in-app confirmation dialogs to prevent subsequent input issues.

## v1.7.2

1. Standardized dialog content layouts with default spacing provided by AppDialog, removing duplicated or missing outer padding across connection, file transfer, confirmation, update, automation, and AI configuration dialogs.

## v1.7.1

1. Added server group management with create, rename, delete, and drag-to-group support; group assignments are persisted locally.
2. Added background color settings for individual server and group entries. Entries are uncolored by default, and a custom color picker is available from the unified menu.
3. Improved server sidebar interactions with theme-aware custom icons for adding servers and groups, and removed drag borders from groups.
4. Fixed SSH connection timeouts still showing a green status indicator; failed connections now display the failure status correctly.
5. Fixed the global drag restriction blocking left-sidebar divider resizing, restoring panel-height resizing during connections.

## v1.7.0

1. Added three AI command permission levels: Approve Every Command, Autonomous, and Full Access. Autonomous is now the default and only requests confirmation for high-risk actions such as deletion, Docker changes, privilege escalation, and sensitive-data access, while legacy permission settings are migrated safely.
2. Upgraded the AI Agent execution flow with consistent permission decisions for the active server and saved servers. Cross-server operations can use locally saved connections, while direct SSH, SCP, or SFTP hops that bypass connection management remain blocked.
3. Improved AI request and conversation isolation by routing replies, stream chunks, and command cards with tab, conversation, and request identities. New requests reliably cancel superseded work without mixing or cancelling sessions when switching terminals.
4. Strengthened prompt, context, and sensitive-data protection by separating trusted rules from untrusted runtime data, applying consistent redaction to terminal output and command results, and bounding history, output, tool calls, elapsed time, and repeated no-progress actions.
5. Improved OpenAI-compatible API and Codex CLI adapters with consistent tool-message handling, timeouts, recoverable retries, active-server and saved-server actions, and the actual working directory shown on command cards.

## v1.6.3

1. Improved the right-side AI response panel: reply text now stays visible in the conversation, while consecutive commands are grouped by reply into collapsed execution sections that can be expanded to inspect commands, results, and errors.

## v1.6.2

1. Added stage-level and per-file logs for server-to-server transfers that fall back to a local relay. Failures now record connection status, transfer progress, and the original error to help diagnose interrupted transfers.
2. Fixed context-menu position drift in the two-server file transfer dialog. The menu now reliably follows the pointer and stays within the window bounds.

## v1.6.1

1. Fixed update checks failing because the custom Windows installer omitted `app-update.yml`; the build now generates the updater configuration from the publish settings.
2. Added build and archive validation for the updater configuration. Packaging now fails immediately if the update URL is missing or the configuration is absent from the application archive.

## v1.6.0

1. Upgraded the Windows installation experience with an OrbitSSH-branded custom installer, including a unified pure-black interface, application icon, titles, buttons, and license controls that match the app's dark theme.
2. Added high-DPI installer support with crisp branded images and control assets for 100%, 150%, and 200% display scaling.
3. Fixed installation progress jumping directly to completion by extracting in the background and updating progress from actual extracted bytes; application archive validation now prevents empty packages from being published.
4. Reworked the Windows release flow so `npm run dist` directly generates the custom installer and `latest.yml` metadata compatible with `electron-updater`.
5. Optimized package compression to keep the Windows installer below 100 MB without removing runtime files or language resources.

## v1.5.1

1. Upgraded the left sidebar layout: Servers, Custom Commands, and Remote Files can be freely reordered, independently collapsed, and restored from local settings; the bottom panel fills remaining space automatically.
2. Improved panel-height behavior: opening a collapsed panel expands it to the available maximum, and panels contract dynamically with window resizing to prevent overflow.
3. Fixed panel-divider dragging: a middle divider now transfers height between its adjacent expanded panels instead of being incorrectly limited by the bottom panel's remaining space.

## v1.5.0

1. Upgraded custom-command execution: after confirming the command preview, OrbitSSH opens a dedicated terminal tab instead of occupying the terminal currently in use.
2. Added sequential execution for multiple non-empty command lines. The terminal shows progress, the original command, and live output, and sends the next command only after the previous one finishes.
3. Closing a terminal tab created for a custom command immediately prevents any remaining commands from being sent.

## v1.4.0

1. Improved the Codex CLI setup flow. When local detection fails, users can manually enter the Codex CLI executable path and continue configuring the model and reasoning effort.
2. Unified terminal and SFTP context-menu styling, extracted a reusable menu component, and added grouped items, separators, and hover-expanded nested menus.
3. Added server-specific automation tasks: save multi-line Shell scripts, review them before execution, run them in an independent SSH session, stream output in real time, and stop a running task without affecting the current terminal session.

## v1.3.0

1. Added SFTP folder downloads. Selected folders are downloaded recursively with their complete directory structure, and users can choose the local destination before downloading. The picker defaults to Desktop on both Windows and macOS.
2. Upgraded AI collaboration across servers. The AI can target saved SSH connections for diagnostics without exposing connection credentials to the model. Commands that modify data, transfer files, or operate Docker are shown in an approval card and run only after user confirmation.
3. Reworked AI Agent execution orchestration by replacing the fixed 10-command limit with a dynamic budget based on elapsed time, repeated commands, and consecutive no-progress steps, allowing complex diagnostics to complete their required steps.
4. Fixed incomplete recognition of Docker read-only queries, so commands such as container-count checks can run normally. The AI is also prevented from using the current terminal to SSH, SCP, or SFTP into another server; cross-server actions always use saved connections.
5. Improved terminal session tabs. When many servers are open, tabs support horizontal mouse-wheel scrolling with a subtle scrollbar and no longer overflow into the AI panel. The close icon is centered correctly.

## v1.2.3

1. Fixed right-side overflow when narrowing the AI panel by unifying grid and child sizing, calculating drag width from the actual content boundary, and adding layout regression coverage.
2. Refined the AI panel header to match the terminal tab-bar height and display the active connection as a right-aligned tag. Disabling AI now removes the entire panel and divider so the terminal reclaims the space.
3. Improved AI conversation interactions with a new assistant icon and copy actions for both user prompts and AI responses.
4. Improved AI Settings and Codex configuration with consistent custom select controls, direct configuration after successful local Codex detection, and refined Settings visuals.
5. Reworked About OrbitSSH as a native system dialog showing the app version, commit metadata, and runtime versions, with one-click copying.

## v1.2.2

1. Improved native-client interactions by disabling arbitrary UI text selection and native image dragging by default, while preserving required text selection in inputs, About, terminals, and the remote file editor.

## v1.2.1

1. Fixed missing top corners on the first row of grouped Settings sections such as General and AI, which occurred because the section heading preceded the first setting item.

## v1.2.0

1. Reworked the light and dark visual system. The light theme now uses warm white and neutral-gray layers, primary actions use a Codex-inspired warm orange, and terminals use an independent themed work surface.
2. Rebuilt Settings as a full-screen preferences view, and standardized dialog spacing, icon sizing, the custom select control, and context-menu styling for more consistent file operations.
3. Upgraded the AI collaboration panel with clearer message hierarchy, command-process cards, execution feedback, and a refined composer. Full Access now consistently uses a warm-orange warning treatment in buttons, menus, and icons.
4. Standardized UI font sizing by removing inconsistent fractional and odd pixel sizes, and improved terminal-canvas and icon refresh behavior during theme switches.

## v1.1.16

1. Added local Codex CLI detection and integration, allowing installed Codex to be added as an AI chat model from Settings.
2. Added Codex model and reasoning-effort configuration. Users can enter any model name or use the local default model, and the AI model menu shows both the selected model and reasoning effort.
3. Improved the Codex request flow with non-interactive CLI turns for diagnosis and command suggestions. Remote commands continue to run through the active OrbitSSH SSH connection with existing approval policies preserved.

## v1.1.15

1. Fixed an error when opening remote text files with Windows CRLF line endings: the initial cursor position used the raw string length and could exceed the CodeMirror document range.

## v1.1.14

1. Fixed internal commands for real-time path synchronization being echoed in SSH terminals, while preserving SFTP sync after directory changes.
2. Improved selected states in the Settings sidebar for both light and dark themes with stronger fills, a left indicator, and clearer text contrast.

## v1.1.13

1. Released a maintenance version.

## v1.1.12

1. Fixed SFTP “Sync to Current Terminal Path” using only the initial SSH directory. Bash, zsh, and fish now report the current path whenever a prompt appears, so the file tree correctly follows directory changes.
2. Added Windows startup diagnostics. Main-process module-load failures, uncaught exceptions, page-load failures, renderer-process exits, and child-process exits are recorded in the user directory to diagnose cases where the app opens with no visible window.

## v1.1.11

1. Added local endpoints to File Transfer. The left side now opens the system user directory by default, while the right side selects the active server and its current SFTP path. Both sides can switch between Local and server endpoints, with local file/folder uploads and remote file downloads to the current local directory.
2. Improved transfer target refresh and endpoint guards. Completed transfers now refresh the actual destination pane, transfers are disabled when both sides are Local, and existing server-to-server transfers remain available.
3. Improved repeated large-file transfers. Uploads and server-to-server transfers larger than 5 MiB now use full SHA-256 fingerprint comparison and skip files only when both source and destination are stable and identical; verification failures safely fall back to normal transfer.
4. Refactored SFTP sessions, uploads, downloads, server-to-server transfers, and the shared transfer queue into focused modules, with additional SFTP and Renderer tests.
5. Fixed file or folder creation and renaming in File Transfer repeatedly selecting the entire name after each typed character, which caused the next character to overwrite the previous one.
6. Fixed `Ctrl+S` not saving in the remote file editor, with `Cmd+S` support on macOS. Newly opened files now place the cursor at the end of the content.

## v1.1.10

1. Added single-instance enforcement so only one OrbitSSH instance can run at a time. Launching the application again now restores, shows, and focuses the existing main window.

## v1.1.9

1. Fixed an issue where the main window could not be reopened after being hidden to the system tray. Clicking the tray icon now restores, shows, and focuses the main window.
2. Fixed an issue that prevented the AI from running the same command again within one turn. Repeated execution is now supported for state checks and change verification, while retaining the 10-command per-turn safety limit.

## v1.1.8

1. Added one-click Markdown copying for AI replies, preserving the original formatted response and showing feedback after a successful copy.
2. Improved AI response diagnostics by logging a truncated raw response structure for empty replies, HTTP errors, invalid tool calls, and response parsing failures.
3. Added one automatic retry for empty or abnormal AI responses; the user is notified only if the retry also fails, while valid tool calls are never executed twice.
4. Aligned the AI reply action hover style with the context-menu hover colors.

## v1.1.7

1. Added server pinning. Frequently used connections can be pinned or unpinned from the server list, with persistent pin state and consistent sorting across the main process, Preload bridge, and UI.
2. Hardened the AI command policy by separating confirmed readonly commands from unknown commands allowed only in Full Access, and by detecting absolute paths, quoted executables, `env`, `command`, `nice`, `nohup`, multiline commands, and compound command risks.
3. Added an AI terminal-context privacy control. Recent terminal output is no longer sent by default; when explicitly enabled, passwords, tokens, Authorization headers, URL credentials, and private keys are redacted before the bounded context is sent to the online model.
4. Fixed AI cancellation and approval lifecycle handling. Regular requests and post-approval commands can both be cancelled, SSH channels are closed on timeout or cancellation, and approvals now expire proactively, are consumed once, and are cleared on new requests or terminal closure.
5. Refactored the AI Agent into focused orchestration, provider, SSE parsing, context, input-validation, and approval-store modules. The per-turn command limit is now 10, with 15 focused tests powered by Node's built-in test runner.
6. Strengthened AI IPC validation with message, history, and command length limits, tab-context and approval ownership checks, `run_shell_command`-only tool handling, and support for SSE responses using `data:` without a following space.
7. Split oversized modules into focused units: Renderer tokens, terminal, dialog, and other styles now live in dedicated files, while remote-file interactions, terminal command execution, and system statistics are isolated in dedicated modules so related code files remain below 1,000 lines.

## v1.1.6

1. Improved the AI auto-execution policy by simplifying modes to "Ask Every Time" and "Full Access". In Full Access, commands are split for risk checks first, then the original AI command is executed once, avoiding duplicated sub-command cards in the conversation.
2. Improved AI command approval UX: pending approvals now appear as a floating card above the input box, disappear after approval or rejection, and are folded into the process details above.
3. Improved AI conversation display by hiding intermediate self-summaries and command execution cards. The conversation now shows user questions and final conclusions by default, with execution details available in the collapsible process row.
4. Improved AI process duration reporting. The process row now shows the full wall-clock time from the user question to the final AI conclusion, including AI requests, command execution, and approval waiting time.
5. Improved AI command safety detection for common readonly operations, including readonly fallback chains, `/dev/null` output discard, `command -v`, `docker-compose --version`, `kubectl version --client`, and `pm2 status`, while still requiring approval for installs, deletes, restarts, and file-writing redirects.
6. Improved repeated-command handling by recognizing equivalent command paths and clarifying successful no-output results, reducing repeated diagnostic queries.
7. Added resizing support for the right AI panel, with terminal layout refitting after width changes.
8. Improved window dragging behavior so only the top titlebar drag zone can move the window; content areas and controls are no longer draggable by default.

## v1.1.5

1. Improved SFTP upload entry behavior: the context menu now always shows "Upload File" and "Upload Folder" regardless of the current selection, and uploads always target the current directory.
2. Improved folder uploads by scanning child entries first, preserving relative paths, and then processing directory creation and file uploads as one queued upload group.
3. Fixed an issue where resuming a paused upload group could stay stuck in the queued state; paused uploads now wait for the current task to release the transfer slot before resuming.
4. Improved task center behavior so it opens automatically only when a transfer task is first created, instead of reopening for every progress event.
5. Improved upload and download temporary-file handling: uploads write to remote `.download` files and downloads write to local `.download` files before renaming them to the final filename after completion.
6. Improved upload group display in the task center with completed item count, total item count, and the current child item being processed.

## v1.1.4

- Added terminal copy and paste shortcuts `Ctrl+Shift+C` / `Ctrl+Shift+V` (`Cmd+Shift+C` / `Cmd+Shift+V` on macOS) to copy the current selection and paste clipboard text into the terminal.
- Added corresponding entries for terminal copy and paste to the shortcut list in the Settings dialog.
- Add system tray

## v1.1.3

1. Fixed the SFTP context menu staying open after creating a remote file or folder.
2. Fixed `Ctrl+A` while editing a newly created or renamed SFTP item so it selects the input text instead of selecting all files.
3. Improved macOS remote system stats collection by handling BSD `df`, `vm_stat`, and macOS shell output differences more reliably.
4. Improved SSH terminal Chinese input and output with streaming UTF-8 decoding and UTF-8 locale requests through SSH environment variables.
5. Improved macOS SSH terminal initialization by removing interactive long commands that could pollute shell history; initial path sync now uses a non-interactive command.
6. Improved macOS terminal directory color support by requesting `CLICOLOR` through SSH environment variables when the server accepts environment forwarding.

## v1.1.2

- Added a default local terminal. OrbitSSH now opens a "Local" tab on startup, entering `C:\` on Windows and the user home directory on Linux and macOS.
- Added local terminal interaction support, including input, terminal resize sync, close, reconnect, system status display, and AI command execution.

## v1.1.1

- Improved the AI follow-up experience by automatically focusing the bottom input box after an AI response finishes.
- Fixed an issue on macOS where pressing Enter while composing or selecting Chinese IME candidates could accidentally send the AI message; Enter now confirms the candidate first.
- Fixed reconnect failures after an SSH disconnect by allowing reconnect to restore the session from the original server information after the old session is cleaned up.
- Fixed missing focus after creating a remote file or folder; the inline name input now focuses automatically and selects the placeholder name for immediate renaming.

## v1.1.0

- Added an AI assistant panel with per-terminal-tab conversations, using the current server, terminal path, SFTP path, connection status, and recent terminal output as context.
- Added the AI Agent diagnostic workflow with OpenAI-compatible streaming responses, real-time Markdown rendering, command process cards, and multi-turn follow-up based on command results.
- Added AI permission modes: Ask Every Time, Auto Approval, and Full Access; includes a readonly command whitelist, mandatory approval for high-risk commands, and a 5-minute approval validity window.
- Added an AI settings page for enabling AI, managing multiple model configurations, switching the active model, setting the default mode, and displaying API keys in masked form locally.
- Improved AI failure and unconfigured states: when AI is disabled or model configuration is incomplete, OrbitSSH provides basic local suggestions; network and API errors now return clearer messages.
- Improved terminal and SFTP disconnect/reconnect handling. When SSH disconnects, stale SFTP file lists are cleared and a disconnected state is shown; after terminal reconnect succeeds, the main SFTP session is restored automatically.
- Added terminal reconnect support and fixed stale connection events affecting newly created sessions, reducing state confusion after reconnects.
- Improved core file interactions by unifying selection, select-all, range selection, and marquee selection behavior between the main SFTP panel and file transfer dialog.
- Strengthened parameter validation and session ownership checks for terminal, SFTP, and system status operations, reducing invalid input and cross-window call errors.
- Improved log security by automatically redacting sensitive fields such as password, API Key, token, secret, and private key.
- Added AI Agent execution documentation covering the conversation flow, command policy, approval process, and safety boundaries.

## v1.0.2

- Improved file selection interactions in the SFTP panel and file transfer dialog with Windows-like marquee selection, click-blank-area deselection, and drag-to-`..` moves into the parent directory.
- Fixed incorrect right-click menu and floating menu placement near window edges, preventing menus from overflowing or appearing in the wrong position.
- The file transfer dialog now allows both sides to use the same connection; transfers within the same connection are handled as copies and leave the source files unchanged.
- Improved the file transfer experience so creating a transfer task no longer automatically closes the file transfer dialog.
- The target-side file list now refreshes automatically after a file transfer task completes.
- Added drag-and-drop move operations in the SFTP panel and file transfer dialog, supporting single or multi-selected files and folders moved into another folder in the same directory with a confirmation prompt before moving.
- Extracted a shared remote file list component so the SFTP panel and file transfer dialog reuse the same file row rendering, rename behavior, and drag-and-drop interactions.
- Removed the SFTP tree view mode and its related setting, leaving only the current-directory file list view.
- Transfer tasks now automatically open the task list, and the task list layer has been raised so it appears above other floating panels.
- Renamed "Data Transfer" entries and prompts to "File Transfer" for consistency.

## v1.0.1

- Added an SSH/SFTP keepalive interval setting. The default is 10 seconds, it can be changed in Settings, and it can be set to 0 to disable keepalive.
- Added an idle disconnect setting. The default is 5 minutes; terminal and main SFTP sessions are automatically disconnected after a long period without activity, and it can be set to 0 to disable automatic disconnect.
- Improved SFTP connection stability. Main SFTP sessions, uploads, downloads, and remote transfers now all apply the keepalive configuration.
- Added the `dist-mac` script for building macOS packages.
- Improved the macOS window experience with left-side red/yellow/green window controls and integration with the native macOS menu bar.
- Added Settings, About, File Transfer, Edit, and fullscreen actions to the native macOS menu.
- Improved undo and redo behavior in the file editor so the native macOS Edit menu can act on the current editor.
- Improved the SFTP upload experience by supporting right-click upload of files or folders from blank areas in the file list to the current directory.
- Added an SFTP transfer queue. By default, at most 1 upload, download, or remote transfer task runs at the same time.
- Added an About dialog showing the current version and the project Gitee URL.
- Improved the app icon generation flow by generating unified rounded icons for Windows, macOS, and the app header.
- Temporarily hid the Check for Updates entry on macOS to avoid triggering an invalid update flow before signing is fully configured.

## v1.0.0

- Initial release.
