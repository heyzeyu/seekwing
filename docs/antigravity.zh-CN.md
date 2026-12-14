# SeekWing 0.6.0 · Google Antigravity CLI

## 从 Codex 调用

安装支持 `agy acp` 的 [Google Antigravity CLI](https://antigravity.google/docs/cli/acp/)，再启用 SeekWing。可以直接说“用 SeekWing 让 agy 审查当前目录的代码。只读文件，不执行命令。你负责验证它指出的问题。”

插件通过标准输入输出与本机官方 CLI 通信。它会启动后台会话，保留任务和原生会话之间的对应关系。当前版本不连接已经打开的 IDE 会话。工作目录在本机，模型请求仍交给所选后端处理，请按项目的数据使用要求选择任务。

| 操作 | 使用方式 |
| --- | --- |
| 检查环境 | `list_backends` 只检查可执行文件。再用 `doctor` 并指定 `backend: agy` 核对原生协议握手。 |
| 确认登录和模型 | 给 `inspect_models` 指定 `backend: agy` 和绝对路径 `workspace`。插件会新建并关闭一个空会话，不发送提示词。 |
| 派发 | `start_task` 使用 `backend: agy` 和 `sessionMode: background`。模型选择用 `modelValue`。推理档位用 `reasoningEffort`，映射到原生的 `thought_level`。 |
| 审批 | `wait_task` 返回 `needs_attention` 时，核对具体文件、命令和操作范围。使用 `respond_to_permission` 选择本次允许或拒绝。只读任务不能提权。 |
| 续聊和取消 | 用 `reply_task` 在同一原生会话继续。取消用 `cancel_task`，已完成的文件改动仍会保留。 |
| 复查 | 在 `list_tasks` 中按 `backend: agy` 筛选。检查 `get_task` 的停止原因、错误、失败调用和截断标识，再独立核对文件或运行测试。 |

### 登录与模型

默认复用 CLI 的 Google 登录。遇到登录提示时，先在同一系统账号下执行 `agy acp --login` 或打开交互式 `agy` 登录，再重新读取模型。不要把密钥、验证码或登录链接写进任务。

- `SEEKWING_AGY_COMMAND` 可指定官方 CLI 的绝对路径。默认先检查用户本地 bin 目录，再检查 PATH。
- `SEEKWING_AGY_AUTH` 默认是 `cached`。只有显式选择 `gemini-api-key` 时，插件才会向 agy 传递 `GEMINI_API_KEY`。显式选择 `agent-platform` 使用 Google 应用默认凭据、`GOOGLE_CLOUD_PROJECT` 和 `GOOGLE_CLOUD_LOCATION`。方法须由 CLI 声明支持。认证失败后不会切换到其他方式。
- `SEEKWING_AGY_MODEL` 可指定新任务的默认模型。请使用当前账号目录中的真实值。不同模型的推理档位可能不同，未指定时沿用 CLI 选择。指定值未获确认时会停止派发。
- `SEEKWING_BACKEND=agy` 可将新任务的默认后端切换到 Antigravity。原有的 DeepSeek、Grok 任务保持原后端。查看[官方会话、模型与认证说明](https://antigravity.google/docs/ide/extensions/acp/)。

### 文件与权限

插件按工作区的规范路径和权限模式，在 SeekWing 的状态目录下分别保存 CLI 配置和会话。它通过 `--gemini-dir` 使用独立配置，启动时启用 `--sandbox`，加载前核对默认审批模式，发送前核对权限设置。个人 CLI 配置保持原样。

| 任务模式 | 文件 | 命令 |
| --- | --- | --- |
| `read-only` | 可直接读取工作区文件，拒绝写入 | 禁止执行命令，包括测试命令 |
| `workspace-write` | 编辑前请求审批 | 沙箱内命令需要审批，禁止无沙箱命令 |

两种模式都禁用原生外部 MCP 工具和网页操作。终端沙箱只限制命令，文件工具还要受 [Google CLI 权限规则](https://antigravity.google/docs/permissions/?tab=cli) 约束。运行时会保存配置、日志和会话。工作区内的 `.agents/hooks.json` 可触发独立命令，因此插件检测到此文件时会停止启动该后端。可在不含项目钩子的隔离副本中工作。

### 验证记录

在 macOS 上使用官方 agy 1.5.30 和缓存 Google 登录，通过 SeekWing 的 MCP 服务完成了三轮 Gemini 4 Neon 小规模验收。

1. 只读读取临时目录里的一行随机内容，结果与文件一致。
2. 重新启动 MCP，使用原会话继续。模型复述了随机内容。直接编辑工具的一次测试写入被拒绝，检查目录确认目标文件不存在。
3. 新建可写任务，核对目标路径和固定内容后批准一次。模型创建了测试文件，独立读回结果一致。

本次账号目录返回了 8 个选项。实际生成仅测试 `gemini-4-neon`，推理档位为 `low`。目录数量和选项由账号与服务决定。其他模型、企业认证、真实终端命令、Linux 和 Windows 尚未实机验收。自动化测试使用本地 ACP 模拟器，覆盖配置变化、取消、会话恢复、权限和身份校验，不需要真实凭据。
