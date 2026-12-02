# dsh-skill-sync

把 skill 收成**一份实体**，用软链分发到 Codex、Claude Code 与 DeepSeek Harness。

默认约定是：一个目录存放 skill 实体（同时是 git 仓库），`~/.codex/skills`、`~/.claude/skills`、`~/.dsh/skills` 只是指向它的软链。这个仓库要做的是把这层「实体 → 消费端」的映射变成可解释、可校验、可修复的，而不是继续依赖一段从文档里复制的 `ln -sfn` 循环。

实体目录、git 远端、参与同步的 Agent 全部可配：在面板右上角的齿轮里改，或直接编辑配置文件。

![面板](assets/panel.png)

![设置](assets/settings.png)

## 当前状态

**P0a：只读巡检 CLI（已完成）。** 扫描实体与各宿主软链，给出数量、一致性与差异分类，不联网、不写文件。

**P1a：计划 / 执行 CLI（已完成）。** 写操作拆成「生成计划 → 打印一次性令牌 → 用令牌执行」两步，带台账、SSOT 级互斥锁、执行前摘要比对、失败逆序回滚。

**P1b：装进 DSH（已完成，可用）。** 作为 bundle 以 `link:` 方式装进 desktop profile，会话里直接可问，两个工具都是只读的：

| 工具 | 作用 |
| --- | --- |
| `skill_sync_status` | 实体数、三端软链数与每类差异、git 工作树与领先/落后、台账条数 |
| `skill_sync_plan_preview` | 预览某次操作会做哪些事；不落盘、不发令牌 |

写操作**故意不暴露给 Agent**：Agent 不能自己确认自己。真正的执行仍在终端用 `plan` 打印的令牌跑 `apply`。

**P3：定时 `git pull --ff-only`（已接上）。** 插件进程内每 60 秒检查一次是否到点，到点才拉；配置 `git.autoPullEnabled: true` 才生效。拉取前持锁复查分支、未提交改动、网络超时（30s，SSH 用 `BatchMode` 不等人输入）；成功与失败都写 `sync-state.json`，失败按 15 分钟退避重试。**DSH 关闭就不再同步**，这是用户已确认的取舍。

**P2：会话头入口 + 右侧栏面板（已接入）。** 会话头右侧有一个「Skill 同步」入口，括号里是当前问题数（红点）；点开拉起右侧栏，按「问题 → 处理方式」逐条列出，每条自带修复按钮，底部是「一键修复 N 项」。收编散落在消费端的实体 skill、解决同名冲突也在这份列表里，各自带对应的处理按钮。

**P4：侧边栏内设置（已接入）。** 面板右上角的齿轮切到配置视图，可以改实体目录、git 远端、参与同步的 Agent（当前支持 Codex / Claude Code / DSH，可勾选取消），以及忽略的外部链接名单。各段标题可以点开收起，条目多时不用一路往下翻。保存后立即生效，不需要重启。

尚未实现：Windows 支持。

## 模型

| 概念 | 含义 |
| --- | --- |
| SSOT | 实体 skill 的唯一存放目录，默认 `~/skills`，在设置里改 |
| 宿主 host | 消费端目录，默认 Codex / Claude Code / DSH 三端，可在设置里勾选或加自定义项 |
| 期望投影 | 某个宿主「应该」拥有的条目集合 = 全部有效 skill + 该宿主声明的 `extraEntries` |
| 台账 | 插件自己创建或认领的链接记录，决定某条链接能否被自动修复 |

投影按宿主独立计算，所以数量对比不是「139 vs 139」的粗对，而是每个宿主各自的期望集合。

`_config` 这类非 skill 的特殊条目只在宿主显式声明 `extraEntries` 时才会分发——这正好覆盖三端现状：Codex 和 DSH 有 `_config`，Claude 没有。

## 用法

```bash
# 在仓库根目录直接跑，无需安装
./bin/skill-sync.js --config config.json          # 扫描，人类可读
./bin/skill-sync.js --json --config config.json   # 扫描，机器可读
./bin/skill-sync.js git-status --config config.json
./bin/skill-sync.js ledger --config config.json   # 查看纳管台账
./bin/skill-sync.js sync --config config.json     # 立刻做一次 ff-only 拉取（定时任务的同一套逻辑）

# 省略 --config 时读 ~/.dsh/skill-sync.json（与面板设置同一份文件），文件不存在才退回内置默认值
./bin/skill-sync.js scan

# 补链接：先生成计划，再用打印出来的令牌执行
./bin/skill-sync.js plan --kind links --config config.json
./bin/skill-sync.js apply --plan links-1a2b3c4d5e6f --token <令牌> --config config.json

# 收编宿主里的实体目录（先确认内容，再执行）
./bin/skill-sync.js plan --kind adopt --name some-skill --host codex --config config.json
```

也可以 `npm i -g .` 后直接用 `dsh-skill-sync`。

退出码：`0` 无高危项，`1` 存在高危项 / 计划被阻塞 / 执行失败，`2` 用法或配置错误，`3` SSOT 不可用。

配置参考 `config.example.json`：

```json
{
  "ssot": { "path": "~/skills", "protected": [".git", ".system", "AGENTS.md"] },
  "hosts": [
    { "id": "codex", "label": "Codex", "path": "~/.codex/skills", "extraEntries": ["_config"] },
    { "id": "claude", "label": "Claude Code", "path": "~/.claude/skills", "extraEntries": [] },
    { "id": "dsh", "label": "DeepSeek Harness", "path": "~/.dsh/skills", "extraEntries": ["_config"] }
  ],
  "stateDir": "~/.local/state/dsh-skill-sync",
  "foreignLinkIgnore": [
    { "name": "agent-autoloop", "hosts": ["codex", "claude"] }
  ],
  "git": { "autoPullEnabled": true, "intervalMinutes": 60, "remote": "origin", "branch": "auto", "remoteUrl": "" }
}
```

- `ssot.path`：实体目录，也是被同步的 git 仓库。
- `hosts`：参与同步的 Agent，删掉某一项就等于该端退出同步（已有软链不会被删除）。
- `git.remoteUrl`：留空则沿用实体目录里已有的远端；填写后每次 fetch/pull 前会先对齐本地远端。
  支持 `git@host:group/repo.git`、`https://...` 与本地路径。
- `foreignLinkIgnore`：已知的、由其他工具自己维护的外部链接。命中的条目归入 `ignored`，不再计入提醒，也不会被计划或同步改动。每项写 `{ "name": 条目名, "hosts": [宿主 id] }`，省略 `hosts` 表示所有宿主。它只豁免「指向 SSOT 之外」这一种状态：悬空链接、孤儿目录、同名冲突照常报告。典型用法是 AutoLoop 这类安装器在自己的目录里放 skill、再软链进宿主，该目录不归这里管。
- DSH 里改配置通常不用手写这个文件：面板右上角的齿轮会直接读写它，其中「忽略的外部链接」一栏就是 `foreignLinkIgnore` 的可视化编辑。

路径必须是绝对路径或 `~` 开头；SSOT 与任一宿主目录不得互相包含（否则拒绝运行）。

## 差异分类

只扫 SSOT 根目录的**直接子项**，不递归。

| 分类 | 含义 | 严重度 |
| --- | --- | --- |
| `ok` | 软链指向正确的实体 | — |
| `missing` | 该有但没有 | 提醒 |
| `target-mismatch` | 指向 SSOT 里的**另一个** skill（含改名别名） | 提醒 |
| `foreign-link` | 软链指向 SSOT 之外 | 提醒 |
| `invalid-skill` | SSOT 里的目录没有 `SKILL.md` | 提醒 |
| `ignored` | 受保护项、未声明的特殊条目、宿主侧隐藏目录；`reason: foreign-link-ignored` 表示外链命中 `foreignLinkIgnore` | — |
| `broken` | 悬空软链 | 高危 |
| `entity-orphan` | 宿主里是实体目录，SSOT 没有同名 | 高危 |
| `entity-conflict` | 宿主里是实体目录，SSOT 也有同名 | 高危 |
| `unsupported-file` | 该位置是普通文件或非常规类型 | 高危 |
| `permission-denied` | 读不了 | 高危 |
| `scan-error` | 其他扫描失败 | 高危 |

高危不等于自动修复：每个条目还带 `action`（`create-link` / `repair-link` / `adopt` / `resolve-conflict` / `report-only`），未纳管的链接一律只报告。

## 写操作

写操作永远分成 `plan` 与 `apply` 两步，中间由「一次性批准令牌」隔开：

| 环节 | 作用 | 关键约束 |
| --- | --- | --- |
| `plan` | 重新扫描、算出要做的操作、落盘计划 | 不改动任何 skill 目录；落盘只有令牌摘要 `tokenHash`，令牌本身只打印一次 |
| `apply` | 校验令牌 → 加锁 → 重扫比对 → 执行 → 写台账 | 计划 5 分钟过期；现场与计划不一致直接拒绝 |

`--kind` 支持三种：

- `links`：补建缺失链接、修复错指/悬空链接、清理**已纳管**的失效链接。
- `adopt --name X --host Y`：把宿主里的实体目录移入 SSOT（先做完整备份），再给三端补链接。要求 SSOT 是 git 仓库且工作树干净。
- `conflict --name X --host Y --choice keep-ssot`：宿主里是实体目录且 SSOT 有同名时，备份并移走宿主目录，改用 SSOT 内容。`keep-ssot` 之外的取舍会改写 SSOT，本版直接拒绝。

`apply` 的安全网：

- **锁**：`<stateDir>/lock`，`O_EXCL` 原子创建；持有者进程已死或超过 60s TTL 才允许接管。
- **摘要比对**：执行前重新扫描，计划范围内任何变化都会让 `apply` 拒绝执行（`PLAN_STALE`）。
- **台账**：`<stateDir>/managed.json` 记录每条由插件创建或认领的链接；未纳管的链接永不自动删除。
- **回滚**：任何一步失败都按逆序撤销已执行操作，台账不落盘，并报告 `rollbackErrors`。
- **备份**：`adopt` 与 `conflict` 会先把目录完整复制到 `<stateDir>/backups/<时间戳>/`，同目录写 `.manifest.json`（文件数、字节数、sha256 摘要）。

## 安全边界

- `scan`、`git-status`、`ledger`、`plan` 都是只读的：不建链、不删链、不移动目录、不执行 `git fetch` 或 `git pull`。
- `git status` 的 ahead/behind 是相对**本地缓存**的 upstream ref，不代表远端最新状态。
- 宿主侧隐藏目录（如 Codex 的 `.system`）一律忽略，不会被误判成待收编的孤儿实体。
- 真实环境默认不执行写操作：仓库自带的测试全部跑在临时目录里的夹具上。

## 开发

```bash
node --test        # 90 个用例：扫描分类、配置校验、git 状态、计划生成、执行与回滚、锁、CLI、面板接口
```

## 本地 UI 冒烟检查

界面改动没法靠单测覆盖（`node --check` 只查语法，查不出未定义标识符这类渲染错误）。仓库带一个浏览器冒烟脚本：

```bash
npm run test:ui                        # 自动起临时实例，跑完自动关
npm run test:ui -- <带 token 的 URL>   # 复用已启动的实例
```

它会在临时 `dsh web` 实例里走一遍：进会话 → 点会话头入口 → 断言右侧栏渲染出内容 → 切设置视图，全程收集页面异常，最后把截图存到 `$TMPDIR/dsh-skill-sync-ui`。

要求：

- `web` profile 里装了本插件（`dsh.profile.bundles` 含 `dsh-skill-sync`，依赖用 `link:` 指向本仓库）
- 本机有 Playwright 和 Chrome；脚本会依次找全局、npx 缓存里的 playwright，用系统 Chrome 启动

它不进 `npm test`：别让单测依赖浏览器和服务进程。
