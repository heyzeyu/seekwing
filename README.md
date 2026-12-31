# SeekWing

<img src="assets/seekwing-logo.png" width="128" alt="SeekWing: DeepSeek whale with a plugin badge">

**DeepSeek, Grok and Google Antigravity subagents for Codex.** Delegate with MCP. Execute through ACP or visible Desktop sessions. Review with Codex.

[简体中文](README.zh-CN.md) · [MIT](LICENSE)

SeekWing lets Codex assign scoped work to DeepSeek Harness, Grok or Antigravity, wait for results, continue the same session with corrections, and independently check files and tests. **Seek** comes from DeepSeek; **Wing** is your coding wingman.

**v0.6.3** Clarifies how to verify local tests, remote commits and deployments separately.

**v0.6.2** separates local checks from managed tasks. Run the following from the installed plugin root.

```sh
node dist/seekwing.mjs --version
node dist/seekwing.mjs --help
node dist/seekwing.mjs doctor --backend deepseek --session-mode background
```

Version and help work without a backend. For a handshake, choose `deepseek`, `grok` or `agy`. Desktop mode is available for DeepSeek. In an active Codex session use MCP `doctor` to check the host's environment. Both routes call the same diagnostic and send no model prompt. A shell alias or executable named `dsh` may point elsewhere. Use the packaged launcher for diagnostics and MCP for model selection, submissions, follow-ups, approvals and cancellation.

**v0.6.0** adds Google Antigravity CLI through `agy acp`. Choose `backend: agy` for background tasks, exact model and thinking level selection, file review, one-time approvals and persistent follow-ups. [Antigravity setup](#use-google-antigravity)

**v0.5.1** checks the selected model and reasoning effort before submitting a prompt. It isolates the two providers' API key variables, gives cancellation priority over unsent permissions and coalesces streaming writes. Finished task cards support navigating to failed calls and paging through retained tool evidence.

**v0.5.0** added light and dark themes, responsive panels and expandable long replies. [UI behavior and verification](docs/task-visibility.zh-CN.md#v050-界面与阅读体验打磨).

**v0.4.4 adds a terminal-style live view:** commands and tool output grow in a shared console, with stable output nodes and pause/resume following. Active cards sync local ACP evidence every 0.5 seconds. This displays events emitted by the CLI; it does not mirror its full native TUI or simulate token streaming.

**v0.4.3 renders Markdown replies:** headings, lists, tables and code blocks are formatted directly. Runtime metadata is collapsed under task details, and refresh preserves disclosure and reading positions. The renderer is bundled locally with raw HTML disabled.

**v0.4.2 shows live execution logs:** visible replies, commands, tool status and text results appear without expanding raw JSON. Long sessions continue retaining recent tools beyond the first 100 calls. Verified with a real Grok command producing output while running.

**v0.4.1 fixed empty task cards:** bind the run from tool input before completion, read compatible result formats, and follow the latest output every second. Reopen the card in a fresh chat after updating.

**v0.4.0 added caller attribution, capability discovery and optional MCP Apps task cards.** See [visibility and ownership](docs/task-visibility.zh-CN.md). Cards render only in compatible hosts; native Codex sidebar chats require an explicit host-created supervisor workflow.

**v0.3.0 added the Grok adapter:** one MCP toolset with `backend: deepseek | grok`, shared durable tasks and independent runtime configuration. Existing DeepSeek defaults and history stay compatible. [Implementation and real test evidence](docs/grok-adapter.zh-CN.md).

Visible Desktop sessions were introduced in v0.2.0 alongside background ACP. Real generation, same-session follow-up and file edits have been verified on macOS with Harness Desktop **0.2.1-rc.2**, Node **24.12.0** and DeepSeek Flash / High. Windows and other Harness versions remain untested.

```mermaid
flowchart LR
    C[Codex: assign and review] <-->|MCP stdio| S[SeekWing]
    S <-->|Official ACP stdio| H[DeepSeek Harness worker]
    S <-->|Authenticated loopback bridge| D[Harness Desktop companion]
    S <-->|Official ACP stdio| G[Grok worker]
    S <-->|Official ACP stdio| A[Antigravity CLI]
    G --> W[Local workspace and persisted session]
    A --> W
    H --> W
    D --> W
```

The plugin packages an MCP server and a review skill. Background turns use an isolated official ACP process; Desktop turns run inside the current Harness Host. Both support persistent follow-up. Execution is local; P330/SSH routing is not included.

## Install in Codex

Use Node.js **22+** and a current Codex build with plugin support. Install and sign in to the backend you want to use. Choose [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), [Grok Build](https://github.com/xai-org/grok-build) or [Antigravity CLI](https://antigravity.google/docs/cli/acp/).

```sh
codex plugin marketplace add heyzeyu/seekwing
codex plugin add seekwing@seekwing-marketplace
```

The prebuilt server and dependency licenses are committed. Plugin installation needs no npm release, `npm install` or build step. Open a fresh local Codex chat if tools are not yet available.

For local development, clone this repo, enter its directory, then use:

```sh
codex plugin marketplace add "$PWD"
codex plugin add seekwing@seekwing-marketplace
node ./dist/seekwing.mjs doctor
```

Configure `DEEPSEEK_API_KEY` in the environment of the process that launches Codex for the default official API route. The Codex compatibility overlay forwards it and the documented SeekWing/proxy variables to this MCP server. An already running GUI app may not inherit variables exported in a new terminal. Do not commit credentials or send them in prompts.

On macOS, SeekWing prefers the real Desktop CLI:

```text
/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh
```

Otherwise it finds `dsh` on `PATH`. Set `SEEKWING_DSH_COMMAND` to an absolute executable path for another installation. The executable must identify itself as the official Harness ACP agent. SeekWing never downloads or executes a package through `npx` automatically.

`doctor` verifies the configured mode's handshake without calling a model. It does not validate credentials or prove generation works. For an end-to-end check, delegate a small read-only task and wait for its result. Desktop diagnostics report the MCP `version` and running `companionVersion` separately, with an upgrade/restart warning when they differ.

## Use Google Antigravity

Choose `backend: agy` in `doctor`, `inspect_models` and `start_task`. Say “Use SeekWing and Antigravity to review this workspace read-only, then verify the findings.” New tasks still default to DeepSeek. Antigravity uses [Google’s ACP server](https://antigravity.google/docs/ide/extensions/acp/) in the background. It does not attach to the IDE.

Run `agy acp --help` and `node dist/seekwing.mjs doctor --backend agy`. Use the cached Google login or sign in with `agy acp --login`. Check the workspace with `inspect_models` before choosing a model or effort. The adapter maps `reasoningEffort` to the native `thought_level`. A model change can change the available efforts.

Each workspace and permission mode has a dedicated CLI profile under SeekWing’s state directory. The CLI runs with its terminal sandbox and default review mode. Read-only denies direct edits and commands. Write tasks request review for both. Native CLI rules block unsandboxed commands, external MCP tools and URL access. SeekWing rejects projects containing `.agents/hooks.json` because command hooks can run outside the approval flow. The CLI still needs network access for Google and can save profile data. [Details and test coverage](docs/antigravity.zh-CN.md)

## Use Grok

Install the official CLI and run `grok login`, then:

```sh
node ./dist/seekwing.mjs doctor --backend grok
```

Check `authentication.status` in the result. `advertised` means the CLI offered a background method. `login_required` means it offered interactive login only. Run `grok login` using the same Grok home. For `unavailable`, check the CLI version and account policy. SeekWing sends no authentication request and opens no browser during this check. Use `inspect_models` to verify session setup without sending a prompt.

An explicit `XAI_API_KEY` takes precedence when the CLI offers `xai.api_key`. Otherwise SeekWing prefers `cached_token`, then an advertised CLI-managed `xai.api_key`. A failed authentication ends setup. Workers strip the other providers’ known credentials and launcher arguments. This filtering covers the documented provider keys only.

Select `"backend": "grok"` in `start_task`, `inspect_models` and `doctor`, or ask Codex to delegate to Grok through SeekWing. Set `SEEKWING_BACKEND=grok` to change the default for new tasks. Model values must come from the same backend's catalog, for example the tested `grok-4.7-build-fast`; DeepSeek's opaque provider/model values are not Grok model IDs.

Grok runs as an owned `grok agent --no-leader stdio` process using native login and history in `~/.grok`. After completion, run `grok --resume <sessionId>` in the task workspace to continue it manually. Do not operate the same session simultaneously from the TUI and SeekWing. This adapter does not attach to a running TUI or support Grok `desktop` mode. A DeepSeek Desktop default does not affect Grok tasks.

Replies retain backend, workspace, model, permissions and session mode across MCP restarts and default changes. Records from older versions without a backend remain DeepSeek records; no history is migrated or replayed.

On macOS/Linux, Grok uses its native `read-only` or `workspace` sandbox (the latter maps to SeekWing `workspace-write`). Before prompting, SeekWing verifies the native session's sandbox, workspace and ID. Mismatches fail closed. Yolo/auto, automatic Bash approval and the CLI auto-updater are disabled for the owned process. Grok's profiles allow writes to runtime data and temporary directories; workspace mode additionally permits the assigned workspace. Reads can reach outside the workspace. Child networking is unrestricted on macOS; Linux read-only mode restricts it. Windows is not supported by the Grok adapter.

## Enable DeepSeek Desktop mode

From this repository or the installed SeekWing plugin directory:

```sh
node ./dist/seekwing.mjs desktop-install
node ./dist/seekwing.mjs desktop-doctor
```

The installer copies the companion to a stable SeekWing state directory and registers it with official `dsh plugin --profile desktop add`, preserving existing profile configuration. First installation may hot-load. **Restart DeepSeek Harness after companion updates**, then run `desktop-doctor`. Open a fresh local Codex chat after upgrading the Codex plugin to load its new tool schemas.

| Mode | Runtime | Desktop visibility | Credentials and approvals |
| --- | --- | --- | --- |
| `background` (default) | Isolated official ACP worker | Separate history | SeekWing Home; permission requests reach Codex |
| `desktop` | Companion inside the current Harness Host | Native workspace and conversation list | Existing Desktop login/models; approvals and questions stay in Harness |

Pass `"sessionMode": "desktop"` to `start_task`, `doctor` or `inspect_models`. Or ask Codex to use Desktop mode so the conversation is visible in Harness. Expand the workspace to find `SeekWing · <directory>`. `reply_task` preserves the original mode, workspace and permission policy. Set `SEEKWING_SESSION_MODE=desktop` to change the new-task default.

The companion binds only a random loopback port, uses a fresh Host token and private endpoint descriptor, and rejects browser Origins, incorrect Hosts and stale instances. **Treat the descriptor as a credential.** Connection errors fail explicitly rather than falling back to another model/runtime. Existing background sessions are not migrated automatically.

An unchanged selection does not rewrite defaults. Explicit Desktop model selection uses the official API, which also changes the Harness model default, matching its native UI behavior. A busy session is rejected. Do not send another manual prompt into a delegated turn; foreign prompts make result ownership uncertain. Cancellation stops only the owned turn and preserves the conversation and Desktop app. Host restart/disconnection never automatically replays instructions. Model controls, prompt admission, cancellation and cleanup are serialized per turn; a cancelled turn cannot be submitted later. Cleanup preserves a later manual conversation turn.

To remove the companion, use Desktop's bundled `dsh plugin --profile desktop remove seekwing-desktop`, then restart Harness. Background mode remains available.

## Use it

Give Codex an assignment such as:

> Use SeekWing to have DeepSeek investigate the failing test in this workspace, read-only. Verify its diagnosis against the source yourself.

> Have DeepSeek fix this bug. It may edit the files needed in this workspace. Review the diff and independently rerun relevant tests before accepting it.

> Send these review findings back to the same DeepSeek session and check the corrected result.

The skill makes scope and acceptance criteria explicit. Default tasks are read-only; authorized edits use `workspace-write`. It preserves an explicitly selected model using the exact choice returned by `inspect_models` for that runtime.

## MCP tools

| Tool | Purpose |
| --- | --- |
| `list_backends` | Inspect adapter capabilities and current caller attribution without starting a runtime. |
| `doctor` | Check the selected background ACP or Desktop companion handshake without generation. |
| `inspect_models` | Read runtime-specific model/reasoning options; Desktop creates no empty session. |
| `start_task` | Start a task and return its run ID; defaults to read-only and a 600-second deadline. |
| `get_task` | Read output, progress, permissions and independently paged tool evidence. |
| `wait_task` | Wait up to 30 seconds for completion or attention; timeout leaves the task running. |
| `reply_task` | Resume a finished run's session, preserving workspace and permission mode. |
| `cancel_task` | Cancel and wait for the owned worker to stop; does not undo edits. |
| `respond_to_permission` | Select an advertised one-time permission decision. Never automatically approved. |
| `list_tasks` | Filter durable runs by current chat/all, backend, status or root run, before limiting. |

Example `start_task` arguments:

```json
{
  "title": "Fix the addition bug",
  "backend": "deepseek",
  "workspace": "/absolute/path/to/project",
  "instruction": "Fix the addition bug in sum.mjs. Change only that file.",
  "acceptance": "The existing node --test sum.test.mjs passes; tests remain unchanged.",
  "permissionMode": "workspace-write",
  "sessionMode": "desktop",
  "timeoutSeconds": 600,
  "idempotencyKey": "sum-fix-1"
}
```

Creation is an acknowledgement, not completion. Reuse an idempotency key only for identical inputs. Records include session and parent-run IDs, `sessionMode`, selected `modelValue`, output, tool statuses, timestamps, stop reason and cleanup errors. `configuredDefaultRoute` is the process fallback; the actual selection is in `modelValue` and `configOptions`.

A confirmed `end_turn` response stays `completed` if a user cancel races with completion; the cancellation request is still recorded. Task deadlines still fail expired work.

`completed` means the native turn ended and SeekWing released its worker. Desktop conversations remain open. **Codex still checks the acceptance criteria.** Token-limit stops are `incomplete`; model/transport errors are `failed`. Failed tool calls remain visible even in a completed turn. An interrupted task is never automatically replayed: inspect its workspace before resuming.

## Ownership and visible progress

Task records retain the original delegating `origin`, this turn's `submittedBy`, a user-visible `title`, and `rootRunId`. Caller identity comes from supported per-request metadata, explicit `callerThreadId`, or the MCP process environment, in that order. A shared server should use per-request identity; the process environment can be stale. Only pass the actual calling chat ID. This is attribution, not authentication or an ACL. Old records are not retroactively assigned to a chat.

`list_tasks` defaults to `scope: auto`: current-chat origin when known, otherwise an explicitly labeled all-local listing. `scope: current` returns no claimed tasks if identity is missing; `scope: all` also includes legacy/unidentified runs. Replies preserve origin and record the current submitter separately.

Task tools return a self-contained MCP Apps card for compatible hosts, with status, read-only refresh, paginated output and tool evidence. Active visible cards refresh every second, pause when hidden and stop on errors or completion. Text/structured results remain the fallback. No permission grants, extra model calls, public deployment or native Codex chats are performed by the card. A separate Codex supervisor chat is an optional host workflow documented in the skill, not an external native-agent registration API.

### Review tool failures

After a task ends, use the card's failure button to jump to the failed step. Repeated clicks cycle through retained failures. The two navigation buttons page through tool records independently of the text reply.

`get_task` shows the latest 20 calls by default. Use `toolCallOffset: 0` for the first page and continue with `nextToolCallOffset` until it is null. To inspect a failure directly, pass an offset from `failedToolCallOffsets`. The record keeps up to 100 calls. When `toolCallsTruncated` is true, earlier evidence is unavailable. `failedToolCallCount` counts retained failures only. Active tasks may change the offsets.

## Permissions and data

DeepSeek background mode sets `DSH_PERMISSION_MODE` and a final native configuration overlay. Desktop mode sets native session-level sandbox and approval events. `read-only` and `workspace-write` are actual native sandbox modes, not just prompt instructions. It does not expose `danger-full-access`. Read-only tasks cannot be escalated through SeekWing. Background workspace-write permission requests are forwarded to Codex; Desktop approvals stay in Harness; `allow_once` requires human authorization for that specific operation. Normal permission to edit a project does not grant access outside its sandbox.

Instructions are not a per-file enforcement mechanism. Use a separate checkout/worktree when isolation is needed. `SEEKWING_ALLOWED_ROOTS` checks the selected workspace, including its real path; it is not an additional read-access sandbox. Trust the configured native executable, home and plugins.

Default private state locations:

| Platform | Directory |
| --- | --- |
| macOS | `~/Library/Application Support/SeekWing` |
| Linux | `$XDG_STATE_HOME/seekwing` or `~/.local/state/seekwing` |
| Windows, untested | `%LOCALAPPDATA%/SeekWing` |

The background Harness home is `<state>/harness`, separate from Desktop. Desktop mode uses the current Host's native storage. Bridge records are atomically written with private file permissions and contain task instructions and evidence. Known credential environment values, their common JSON-escaped forms in records and nested native tool evidence, and common bearer/key patterns are redacted. Arbitrary secrets in source files are not guaranteed to be recognized. Avoid unnecessarily delegating sensitive data. The bridge does not retain thought chunks; Harness retains its normal session history.

Cross-process cancellation and permission controls are published as complete files; owners cannot consume a partially written message. Failed writes deliver no command. Concurrent retries keep the original `idempotencyKey`; losing or uncertain requests create no replacement task record and never automatically replay an instruction.

Desktop HTTP bodies are capped at 512 KiB and decoded after byte assembly, preserving split UTF-8 and supported long prompts. Both backends reject incompatible protocol versions before sending instructions. Upgrade an incompatible companion with `desktop-install`, then restart Harness. The v0.4.0 attribution and task-card changes need a fresh Codex chat, not a native runtime restart; an already compatible companion still works.

Task deadlines range from 10 to 3600 seconds. Background cancellation uses ACP and then its owned process group if needed. Desktop uses native session cancellation and never kills the Host; uncertain cleanup is reported. Terminal status follows cleanup. Concurrency is limited per MCP server, with an additional eight-run limit in the Desktop Host; session locks are shared by servers using the same state directory. History has no automatic expiry; stop related tasks before removing state.

Evidence write failures cancel the affected turn and expose `persistenceError`; the task cannot report normal completion. Transient failures recover the write queue and persist the failure. If storage remains unavailable, this MCP retains failed results in memory and refuses new execution. Restore storage and restart that MCP. Unpersisted results cannot survive process exit; older records are treated as interrupted and instructions are never replayed automatically.

Session locks are published atomically and stale-owner reclamation is serialized and revalidated. A crash during reclamation can leave a `.recovery` marker. Recovery then fails closed with its path; confirm the relevant process and native turn have stopped before inspecting and removing that marker. Never clear lock files while tasks are running.

History listing reads at most eight records concurrently and retains only the requested newest records. It still scans history; it does not yet use a paginated index.

## Configuration

| Variable | Default / purpose |
| --- | --- |
| `CODEX_THREAD_ID` / `CODEX_SESSION_ID` | Host environment fallback for caller attribution; per-request metadata and explicit caller ID take precedence. |
| `SEEKWING_BACKEND` | `deepseek` (default), `grok` or `agy`. Each new task may override this. |
| `SEEKWING_AGY_COMMAND` | Optional absolute executable path. Defaults to the local bin directory, then PATH. |
| `SEEKWING_AGY_MODEL` | Exact default model from the Antigravity catalog. Omit to keep the CLI selection. |
| `SEEKWING_AGY_AUTH` | `cached` by default. Explicit `gemini-api-key` uses `GEMINI_API_KEY`. Explicit `agent-platform` uses Google ADC with project and location. |
| `SEEKWING_GROK_COMMAND` | Absolute CLI path; prefers `~/.grok/bin/grok`, then `PATH`. |
| `SEEKWING_GROK_ARGS` | Trusted launcher prefix arguments as a JSON array, default `[]`. |
| `SEEKWING_GROK_HOME` | `GROK_HOME` or `~/.grok`; uses native login and history. |
| `SEEKWING_GROK_MODEL` | Optional default model; otherwise Grok's native selection. Independent of DeepSeek routing. |
| `XAI_API_KEY` | Optional. Used only when Grok advertises API-key authentication. |
| `SEEKWING_DSH_COMMAND` | Absolute official CLI; macOS Desktop first, then `PATH`. |
| `SEEKWING_DSH_ARGS` | JSON array of trusted launcher prefix arguments, default `[]`. Task text goes over ACP, never through shell interpolation. |
| `SEEKWING_STATE_DIR` | Platform state directory above. |
| `SEEKWING_SESSION_MODE` | `background` or `desktop`; per-task overrides are supported. |
| `SEEKWING_DESKTOP_ENDPOINT` | `<state>/desktop/endpoint.json`; custom directories and filenames are supported. Use the same value for installation and the client. |
| `SEEKWING_DESKTOP_HOME` | Installer only: `DSH_HOME` or `~/.dsh`, selecting the Desktop profile. |
| `SEEKWING_DSH_HOME` | `<state>/harness`; explicitly choose an existing trusted home to reuse it. |
| `SEEKWING_PROVIDER` | `deepseek-official`. |
| `SEEKWING_MODEL` | `deepseek-flash`; must exist in the installed Harness/provider. |
| `SEEKWING_ALLOWED_ROOTS` | Optional absolute roots separated by the platform path delimiter. |
| `SEEKWING_MAX_CONCURRENT` | `2`, configurable from `1` to `8` per server. |
| `DEEPSEEK_API_KEY` | Credential for the default official API provider. |

Desktop mode uses the current Harness login and was verified with `deepseek-account/deepseek-flash`, High. Merely sharing `DSH_HOME` with an ACP worker does not register sessions in the running Desktop workspace or deliver live events; use the companion for that behavior.

For another MCP client, launch `node /absolute/path/to/seekwing/dist/seekwing.mjs mcp` and configure its environment forwarding. Stdout is MCP-only. Portable manifests are accompanied by a Codex compatibility overlay for environment forwarding.

## Development and tests

```sh
npm ci --ignore-scripts
npm run check
npm run build
npm test
npm pack --dry-run
```

The regression tests use independent DeepSeek, Grok and Antigravity ACP wire fixtures and a native Host adapter, covering both modes, loopback authentication, session ownership, cancellation and explicit failure without fallback. They cover completion, durable follow-up, idempotency, permission forwarding, session locks, cross-process cancellation and permission rejection, deadlines, output caps, redaction, workspace-root validation and crash recovery. Grok coverage includes noninteractive auth, exact model selection, backend isolation, legacy history, refusing prompts under an unexpected sandbox, and cross-process cancellation. No provider credentials are needed.

The opt-in smoke test **calls DeepSeek or Grok and consumes normal provider usage**. It edits only its generated scratch workspace and independently reruns the example test:

```sh
SEEKWING_NATIVE_TEST_ROOT=/absolute/path/to/scratch node test/native-smoke.mjs

# Grok: generation, restart/resume, file edit, read-only denial and cancellation
SEEKWING_NATIVE_TEST_ROOT=/absolute/path/to/scratch node test/native-grok-smoke.mjs

# With the companion installed and Harness running:
SEEKWING_SESSION_MODE=desktop SEEKWING_NATIVE_TEST_ROOT=/absolute/path/to/scratch node test/native-smoke.mjs
```

The committed `dist/seekwing.mjs`, `desktop/index.mjs` and `dist/THIRD_PARTY_NOTICES.txt` make clean plugin installs runnable. CI rebuilds and checks for differences. Dependencies are locked; ACP SDK **1.4.0** matches the tested Harness.

## References and license

- [Official Harness ACP](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/acp/acp)
- [Official Grok ACP documentation](https://docs.x.ai/build/cli/headless-scripting)
- [Official Grok source](https://github.com/xai-org/grok-build)
- [Agent Client Protocol](https://agentclientprotocol.com/)
- [OpenAI plugin packaging](https://developers.openai.com/plugins/build/plugins)

Independent project, not affiliated with DeepSeek AI, xAI or OpenAI. Source: [MIT](LICENSE). Bundled dependencies: [third-party notices](dist/THIRD_PARTY_NOTICES.txt).
