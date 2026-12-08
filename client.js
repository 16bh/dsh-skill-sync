/**
 * Skill sync client.
 *
 * The session header chip opens the native right sidebar. The sidebar owns one
 * compact issue list; both surfaces share the same module-level status store.
 * Only React is loaded from the client runtime.
 */
window.__ModuleLoader__.load({
  id: 'dsh-skill-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    const NS = 'skill-sync'
    const ROUTE = '/dsh-skill-sync'
    const POLL_MS = 30000
    // 成功提示是操作反馈，不是常驻状态：挂 10 秒就收起，
    // 否则修完一轮之后面板上会一直留着「已处理 1 项」这类过期文案。
    const NOTICE_MS = 10000

    const DICT = {
      zh: {
        localTab: "本地链接",
        gitTab: "Git 仓库",
        settingsTab: "设置",
        linkGroup: "可修复链接",
        reviewGroup: "需单独确认",
        manualGroup: "仅提示",
        preview: "预览",
        view: "查看",
        previewEntry: "预览 {name}",
        viewEntry: "查看 {name}",
        back: "返回",
        cancel: "取消",
        retry: "重试",
        batchTitle: "预览批量修复",
        planScope: "{n} 条链接 · {hosts} 个宿主",
        planLoading: "正在生成预览…",
        planBlocked: "执行受阻",
        planChanged: "变更清单发生变化。请重新预览后确认。",
        retryPreview: "重新预览",
        batchScope: "在「{scope}」范围内补建缺失链接、修复或移除已纳管的链接。",
        operations: "变更清单",
        createOp: "创建软链",
        repairOp: "修复软链",
        removeOp: "移除软链",
        adoptOp: "备份并移入实体目录",
        conflictOp: "备份并移走宿主实体",
        adoptNote: "备份后，将宿主里的独立 Skill 移入实体目录，再为受影响的宿主建链。",
        conflictNote: "采用实体目录中的版本，原宿主目录先完整备份，再按清单建链。",
        targetPath: "目标路径",
        keepPath: "保留实体",
        confirmAdopt: "确认收编",
        confirmConflict: "采用实体版本",
        confirmLink: "确认修复",
        confirmLinks: "确认修复 {n} 条",
        allHosts: "全部",
        pendingCount: "{n} 项待处理",
        localCounts: "{n} 个 Skill · {hosts} 个宿主",
        linksConsistent: "本地链接一致",
        scanLocal: "扫描本地链接",
        scanFailed: "扫描失败",
        scanIncomplete: "扫描未完成",
        scanFailedHint: "检查实体目录的路径和权限后重试。",
        scanBlockedHint: "部分目录或条目无法扫描，修复可在预览中查看阻塞原因。",
        checkSettings: "检查目录设置",
        hostFilter: "按宿主筛选",
        hostConsistent: "此宿主没有待处理差异。",
        scannedAt: "扫描于 {value}",
        previewBatch: "预览批量修复（{n}）",
        branchStatus: "分支状态",
        checkedAt: "上次检查",
        cacheOnly: "当前结果来自本地缓存",
        noComparison: "暂无可比较的上游状态",
        notGit: "实体目录未检测到 Git 仓库。",
        pullDirty: "工作区有未提交改动。处理改动后可拉取更新。",
        localChanges: "本地改动",
        changeCount: "{n} 个未提交改动",
        cleanTree: "工作区干净",
        whileRunning: "DSH 运行期间",
        lastPull: "上次拉取",
        pullSucceeded: "成功",
        pullFailed: "失败",
        pushOnlyTitle: "推送本地提交",
        reviewPush: "预览推送",
        pushOnlyText: "向 {target} 推送 {n} 个已提交的改动。",
        commitTarget: "目标分支 {target}",
        pushExisting: "这次也会推送本地已有的 {n} 个待推送提交。",
        confirmPush: "确认推送",
        previewCommit: "预览提交并推送",
        gitReviewHint: "勾选要提交的文件，再检查提交说明。",
        gitFiles: "文件列表",
        filesSelected: "已选 {n} 个文件",
        gitBlockedBranch: "当前分支需要有效的上游且必须符合设置，才能提交并推送。",
        pushFailedAfterCommit: "已在本地提交 {short}，推送失败。可从 Git 仓库页重试。{error}",
        syncSettings: "同步设置",
        openPanel: "打开同步侧栏",
        sourcePath: "Skill 实体目录",
        sourcePathHint: "填写绝对路径或以 ~/ 开头的路径。",
        enabledHosts: "已启用 {n}",
        gitAutoSettings: "Git 与自动拉取",
        intervalMinutesLabel: "拉取间隔（分钟）",
        intervalHelp: "DSH 运行期间生效，范围为 30–1440 分钟。",
        remoteHelp: "填写后，检查或拉取时会先更新仓库的远端地址。",
        useRepoRemote: "沿用仓库配置",
        ruleCount: "{n} 条规则",
        ignoreHelp: "匹配的外部链接会从差异列表隐藏。",
        readOnly: "只读",
        unsaved: "有未保存的修改",
        settingsSaved: "设置已保存",
        revertSettings: "还原修改",
        leaveHint: "放弃这次修改并离开设置？",
        discardLeave: "放弃修改",
        label: 'Skill 同步',
        chipLabel: 'Skill 同步',
        chipTitle: '查看 Skill 同步状态',
        panelTitle: 'Skill 同步',
        guideDescription: "查看本地链接、Git 状态和同步设置",
        settingsSection: 'Skill 同步',
        scanning: '正在扫描…',
        failed: '读取失败：{error}',
        never: '从未',
        configSsot: "实体目录",
        configRepo: 'Git 仓库地址',
        configAuto: '自动拉取',
        configAutoToggle: '定时自动拉取',
        configAutoOffState: '已关闭',
        configAgents: "参与同步的宿主",
        configAgentsHint: '勾选即启用；取消勾选后该端不再参与同步，已有软链不会自动删除。',
        configIgnore: '忽略的外部链接',
        configIgnoreName: "外部链接名称",
        configIgnoreAllHosts: '所有 Agent',
        configIgnoreAdd: "添加规则",
        configIgnoreRemove: "移除",
        configSave: "保存设置",
        configSaving: '保存中…',
        configLoading: '正在读取配置…',
        configSaved: '已保存，新的配置已经生效。',
        configReadonly: '当前配置由宿主内联提供：这里的改动不会落盘，要修改请改 {file}，并让插件配置的 configPath 指向它（CLI 用 --config 指定同一个文件）。',
        configLoadFailed: '读取配置失败',
        openSettings: '打开设置',
        ssot: 'SSOT',
        branch: '分支',
        detachedHead: '游离 HEAD',
        ignoredLine: '已忽略 {n} 条：{names}',
        ignoredNone: '已忽略 0 条',
        host: '宿主：{host}',
        applying: '处理中…',
        applied: '已处理 {n} 项',
        nothingToApply: '没有可修复的问题',
        noAction: '需手动处理',
        autoEnabled: '每 {n} 分钟',
        categoryMissing: '缺链接',
        explainMissing: '{host} 里没有这个技能的链接，补一条就好',
        explainBroken: '这个链接指向的目录已不存在，是条死链',
        explainMismatch: '这个链接指向了另一个 SSOT 技能，需要改回正确目录',
        explainForeign: '这个链接指向 SSOT 之外的目录，不能自动接管',
        explainOrphan: '{host} 里有个实体目录，SSOT 里没有，可以收进去统一管理',
        explainConflict: '同名技能在 SSOT 和 {host} 里各有一份，内容可能不同',
        explainInvalid: 'SSOT 里的技能缺少可读的 SKILL.md，暂时不能同步',
        explainUnsupported: '这里不是软链或技能目录，自动同步会跳过它',
        explainPermission: '没有权限读取这个目录，先修复权限再同步',
        explainScan: '扫描这个目录时出错，暂时不能安全修改',
        explainNotInLedger: '这条链接不是插件创建的，删除前需要你先确认',
        freshUpToDate: "与缓存的远端一致",
        freshBehind: "落后 {n} 个提交",
        freshAhead: '本地领先远端 {n} 个提交，尚未推送',
        freshDiverged: '本地与远端已分叉（领先 {ahead} / 落后 {behind}）',
        freshBranch: '当前分支 {branch} 与期望不符',
        freshFetchFailed: '联网检查失败（{error}），下面是上次缓存的结果',
        checkRemote: '检查更新',
        checking: '检查中…',
        syncNow: "拉取更新",
        syncing: '同步中…',
        syncedNotice: '已同步，拉到了新提交',
        upToDateNotice: '已同步，本来就是最新',
        gitView: '查看改动',
        gitLoading: '正在读取改动…',
        gitLoadFailed: '读取改动失败：{error}',
        gitUntrackedNote: '{n} 个是新文件：勾选会一起提交，但 diff 里看不到内容',
        gitShowPatch: '查看 diff（+{ins} -{del}）',
        gitTruncated: '改动过大，只显示了前面一段',
        gitMessage: '提交信息',
        gitCommitting: '提交并推送中…',
        gitCommitAndPush: '提交并推送',
        gitStagedNote: '暂存区已有内容时会被拒绝，避免把别的改动一起提交。',
        committedNotice: '已提交 {short}',
        pushedNotice: '已推送 {n} 个提交',
      },
      en: {
        localTab: "Local links",
        gitTab: "Git repository",
        settingsTab: "Settings",
        linkGroup: "Repairable links",
        reviewGroup: "Review individually",
        manualGroup: "Informational",
        preview: "Preview",
        view: "View",
        previewEntry: "Preview {name}",
        viewEntry: "View {name}",
        back: "Back",
        cancel: "Cancel",
        retry: "Retry",
        batchTitle: "Preview batch repair",
        planScope: "{n} links · {hosts} hosts",
        planLoading: "Preparing preview…",
        planBlocked: "Operation blocked",
        planChanged: "The operation list changed. Refresh the preview before confirming.",
        retryPreview: "Refresh preview",
        batchScope: "Within {scope}, create missing links and repair or remove managed links.",
        operations: "Operation list",
        createOp: "Create link",
        repairOp: "Repair link",
        removeOp: "Remove link",
        adoptOp: "Back up and move to the source directory",
        conflictOp: "Back up and move the host copy aside",
        adoptNote: "Back up the standalone skill, move it to the source directory, and link the affected hosts.",
        conflictNote: "Keep the source version. Back up the host copy before relinking.",
        targetPath: "Target",
        keepPath: "Keep",
        confirmAdopt: "Confirm adoption",
        confirmConflict: "Keep source version",
        confirmLink: "Confirm repair",
        confirmLinks: "Repair {n} links",
        allHosts: "All hosts",
        pendingCount: "{n} pending",
        localCounts: "{n} skills · {hosts} hosts",
        linksConsistent: "Local links match",
        scanLocal: "Scan local links",
        scanFailed: "Scan failed",
        scanIncomplete: "Scan incomplete",
        scanFailedHint: "Check the source directory path and permissions, then retry.",
        scanBlockedHint: "Some entries could not be scanned. Preview a repair to see what blocks it.",
        checkSettings: "Check directory settings",
        hostFilter: "Filter by host",
        hostConsistent: "This host has no pending differences.",
        scannedAt: "Scanned {value}",
        previewBatch: "Preview batch repair ({n})",
        branchStatus: "Branch status",
        checkedAt: "Last check",
        cacheOnly: "Local cache",
        noComparison: "Upstream status unavailable",
        notGit: "No Git repository detected in the source directory.",
        pullDirty: "Resolve uncommitted changes before pulling updates.",
        localChanges: "Local changes",
        changeCount: "{n} uncommitted changes",
        cleanTree: "Working tree clean",
        whileRunning: "While DSH is running",
        lastPull: "Last pull",
        pullSucceeded: "Succeeded",
        pullFailed: "Failed",
        pushOnlyTitle: "Push local commits",
        reviewPush: "Preview push",
        pushOnlyText: "Push {n} local commits to {target}.",
        commitTarget: "Destination {target}",
        pushExisting: "This also sends {n} existing local commits.",
        confirmPush: "Confirm push",
        previewCommit: "Preview commit and push",
        gitReviewHint: "Select files, then review the commit message.",
        gitFiles: "Files",
        filesSelected: "{n} files selected",
        gitBlockedBranch: "Commit and push requires a configured upstream and the expected branch.",
        pushFailedAfterCommit: "Commit {short} was created locally. Retry the push from the Git tab. {error}",
        syncSettings: "Sync settings",
        openPanel: "Open sync sidebar",
        sourcePath: "Skill source directory",
        sourcePathHint: "Enter an absolute path or start with ~/.",
        enabledHosts: "{n} enabled",
        gitAutoSettings: "Git and auto pull",
        intervalMinutesLabel: "Pull interval (minutes)",
        intervalHelp: "Runs while DSH is open. Range 30–1440 minutes.",
        remoteHelp: "When set, checks and pulls update the repository remote first.",
        useRepoRemote: "Use existing repository remote",
        ruleCount: "{n} rules",
        ignoreHelp: "Matching external links are hidden from the issue list.",
        readOnly: "Read only",
        unsaved: "Unsaved changes",
        settingsSaved: "Settings saved",
        revertSettings: "Revert changes",
        leaveHint: "Leave Settings and discard your changes?",
        discardLeave: "Discard changes",
        label: 'Skill Sync',
        chipLabel: 'Skill Sync',
        chipTitle: 'View Skill Sync status',
        panelTitle: 'Skill Sync',
        guideDescription: "Manage local links, Git status, and sync settings",
        settingsSection: 'Skill Sync',
        scanning: 'Scanning…',
        failed: 'Read failed: {error}',
        never: 'Never',
        configSsot: "Source directory",
        configRepo: 'Git remote',
        configAuto: 'Auto pull',
        configAutoToggle: 'Pull on a schedule',
        configAutoOffState: 'off',
        configAgents: "Participating hosts",
        configAgentsHint: 'Checked means enabled. Unchecking stops syncing that agent; existing links are not removed.',
        configIgnore: 'Ignored external links',
        configIgnoreName: "External link name",
        configIgnoreAllHosts: 'All agents',
        configIgnoreAdd: "Add rule",
        configIgnoreRemove: "Remove",
        configSave: "Save settings",
        configSaving: 'Saving…',
        configLoading: 'Loading configuration…',
        configSaved: 'Saved. The new configuration is active.',
        configReadonly: 'This configuration is inlined by the host: edits here are not saved. Change {file} instead and point the plugin configPath (or CLI --config) at it.',
        configLoadFailed: 'Failed to load configuration',
        openSettings: 'Open settings',
        ssot: 'SSOT',
        branch: 'Branch',
        detachedHead: 'detached HEAD',
        ignoredLine: 'Ignored {n}: {names}',
        ignoredNone: 'Nothing ignored',
        host: 'Host: {host}',
        applying: 'Working…',
        applied: 'Fixed {n} issues',
        nothingToApply: 'There are no fixable issues',
        noAction: 'Manual action needed',
        autoEnabled: 'every {n} min',
        categoryMissing: 'Missing link',
        explainMissing: 'This skill has no link in {host}; create one to fix it',
        explainBroken: 'The link points to a directory that no longer exists',
        explainMismatch: 'The link points to another SSOT skill; point it back to the right one',
        explainForeign: 'The link points outside the SSOT and cannot be adopted automatically',
        explainOrphan: '{host} has a real skill directory that is not in the SSOT; adopt it to manage it centrally',
        explainConflict: 'The SSOT and {host} both have a real skill with this name; their contents may differ',
        explainInvalid: 'The SSOT skill has no readable SKILL.md, so it cannot sync yet',
        explainUnsupported: 'This entry is not a link or skill directory, so sync skips it',
        explainPermission: 'This directory cannot be read; fix permissions before syncing',
        explainScan: 'Scanning this directory failed, so it cannot be changed safely',
        explainNotInLedger: 'This link was not created by the plugin; confirm before deleting it',
        freshUpToDate: "Matches cached remote",
        freshBehind: "{n} commits behind",
        freshAhead: '{n} local commit(s) not yet pushed',
        freshDiverged: 'Local and remote diverged (ahead {ahead} / behind {behind})',
        freshBranch: 'Branch {branch} does not match the expected one',
        freshFetchFailed: 'Online check failed ({error}); showing the cached result',
        checkRemote: 'Check',
        checking: 'Checking…',
        syncNow: "Pull updates",
        syncing: 'Syncing…',
        syncedNotice: 'Synced: new commits pulled',
        upToDateNotice: 'Synced: already up to date',
        gitView: 'View changes',
        gitLoading: 'Reading changes…',
        gitLoadFailed: 'Could not read changes: {error}',
        gitUntrackedNote: '{n} are new files: checking them commits them, but the diff shows no content',
        gitShowPatch: 'Show diff (+{ins} -{del})',
        gitTruncated: 'Large diff; showing the beginning only',
        gitMessage: 'Commit message',
        gitCommitting: 'Committing and pushing…',
        gitCommitAndPush: 'Commit and push',
        gitStagedNote: 'Refused when the index already has content, so unrelated changes cannot sneak in.',
        committedNotice: 'Committed {short}',
        pushedNotice: 'Pushed {n} commit(s)',
      },
    }

    // 这些值是面板上直接展示给用户的中文人话；英文由 DICT 提供。
    const CATEGORY_LABEL = {
      missing: '缺链接',
      broken: '链接已断',
      'target-mismatch': '指向别处',
      'foreign-link': '外部链接',
      'entity-orphan': '多出来的目录',
      'entity-conflict': '同名冲突',
      'invalid-skill': '技能不完整',
      'unsupported-file': '不支持的文件',
      'permission-denied': '权限不足',
      'scan-error': '扫描出错',
    }

    const CATEGORY_LABEL_EN = {
      missing: 'Missing link',
      broken: 'Link is broken',
      'target-mismatch': 'Wrong target',
      'foreign-link': 'External link',
      'entity-orphan': 'Extra directory',
      'entity-conflict': 'Name conflict',
      'invalid-skill': 'Incomplete skill',
      'unsupported-file': 'Unsupported file',
      'permission-denied': 'Permission denied',
      'scan-error': 'Scan error',
    }

    const CATEGORY_EXPLANATION = {
      missing: 'explainMissing',
      broken: 'explainBroken',
      'target-mismatch': 'explainMismatch',
      'foreign-link': 'explainForeign',
      'entity-orphan': 'explainOrphan',
      'entity-conflict': 'explainConflict',
      'invalid-skill': 'explainInvalid',
      'unsupported-file': 'explainUnsupported',
      'permission-denied': 'explainPermission',
      'scan-error': 'explainScan',
      'not-in-ledger': 'explainNotInLedger',
    }

    const HIGH_CATEGORIES = new Set([
      'missing',
      'broken',
      'entity-orphan',
      'entity-conflict',
      'permission-denied',
      'scan-error',
    ])

    const CSS_NS = 'dsh-skill-sync/sidebar.css'
    const CSS = `
.skss-root {
  --skss-bg: var(--dsw-alias-bg-base);
  --skss-layer: var(--dsw-alias-bg-layer-1);
  --skss-text: var(--dsw-alias-label-primary);
  --skss-muted: var(--dsw-alias-label-secondary);
  --skss-line: var(--dsw-alias-border-l2);
  --skss-divider: var(--dsw-alias-border-l1);
  --skss-accent: var(--dsw-alias-link);
  --skss-primary: var(--dsw-static-blue-600);
  --skss-on-primary: var(--dsw-alias-label-on-color);
  --skss-blue: color-mix(in srgb, var(--skss-accent) 9%, var(--skss-bg));
  --skss-amber: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, var(--skss-bg));
  --skss-violet: color-mix(in srgb, var(--dsw-static-violet-400) 12%, var(--skss-bg));
  --skss-green: color-mix(in srgb, var(--dsw-alias-state-success-primary) 11%, var(--skss-bg));
  --skss-red: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, var(--skss-bg));
  position:relative; display:flex; flex-direction:column; height:100%; min-height:0; min-width:0;
  color:var(--skss-text); background:var(--skss-bg); font-size:13px; line-height:1.45;
  container-type:inline-size;
}
.skss-root * { box-sizing:border-box }
.skss-root h2,.skss-root h3,.skss-root p,.skss-root dl,.skss-root dd { margin:0 }
.skss-root h2 { font-size:18px; font-weight:680; line-height:1.25; overflow-wrap:anywhere }
.skss-root h3 { font-size:13px; font-weight:670 }
.skss-root code,.skss-root pre { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:11px; overflow-wrap:anywhere }
.skss-root svg { flex:none; display:block }
.skss-root :is(button,input,summary,pre):focus-visible { outline:2px solid var(--skss-accent); outline-offset:2px }
.skss-root input:is([type=radio],[type=checkbox]) { accent-color:var(--skss-accent); margin:0; flex:none }
.skss-tabpanel { display:flex; flex-direction:column; flex:1; min-height:0 }
.skss-tabs { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); padding:0 14px; border-bottom:1px solid var(--skss-line); flex:none }
.skss-tabs button {
  position:relative; min-height:39px; padding:5px; border:0; background:none; color:var(--skss-muted);
  font:inherit; font-weight:540; cursor:pointer;
}
.skss-tabs button:hover,.skss-tabs [aria-selected=true] { color:var(--skss-accent) }
.skss-tabs [aria-selected=true] { font-weight:680 }
.skss-tabs [aria-selected=true]::after {
  content:''; position:absolute; left:14%; right:14%; bottom:-1px; height:2px;
  background:var(--skss-accent); border-radius:2px;
}
.skss-work { display:flex; flex-direction:column; flex:1; min-height:0; gap:12px; overflow:auto; overscroll-behavior:contain; padding:14px }
.skss-work > * { flex:none; min-width:0 }
.skss-small { color:var(--skss-muted); font-size:12px; font-weight:400; overflow-wrap:anywhere }
.skss-root .skss-overview-copy > p,.skss-root .skss-position p,.skss-root .skss-row p { margin-top:3px }
.skss-overview,.skss-git-card { background:var(--skss-blue); border-radius:9px; padding:12px }
.skss-overview { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:9px; align-items:start }
.skss-root [data-tone=success].skss-overview, .skss-root [data-tone=success].skss-message { background:var(--skss-green) }
.skss-root [data-tone=error].skss-overview, .skss-root [data-tone=error].skss-message { background:var(--skss-red) }
.skss-root [data-tone=warn].skss-message { background:var(--skss-amber) }
.skss-overview-copy,.skss-row-main { min-width:0; overflow-wrap:anywhere }
.skss-path { display:flex; align-items:flex-start; gap:6px; color:var(--skss-muted); margin-top:7px; min-width:0 }
.skss-symbol { display:grid; place-items:center; width:29px; height:29px; border-radius:7px; background:var(--skss-blue); color:var(--skss-accent); flex:none }
.skss-overview > .skss-symbol,.skss-git-card .skss-symbol {
  width:35px; height:35px; background:color-mix(in srgb, var(--skss-accent) 18%, var(--skss-bg));
}
.skss-overview[data-tone=error] .skss-symbol { color:var(--dsw-alias-state-error-primary); background:var(--skss-bg) }
.skss-overview[data-tone=success] .skss-symbol { color:var(--dsw-alias-state-success-primary); background:var(--skss-bg) }
.skss-symbol[data-tone=review] { color:var(--dsw-alias-state-warn-label); background:var(--skss-amber) }
.skss-symbol[data-tone=manual] { background:var(--skss-violet); color:var(--skss-text) }
.skss-btn {
  display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; gap:6px;
  min-height:30px; border:1px solid var(--skss-line); border-radius:7px; padding:4px 9px;
  background:var(--skss-bg); color:var(--skss-text); font:inherit; font-size:12px; font-weight:600;
  cursor:pointer; max-width:100%; overflow-wrap:anywhere;
}
.skss-btn:hover:not(:disabled) { color:var(--skss-accent); border-color:var(--skss-accent) }
.skss-btn[data-primary=true],.skss-filters [aria-pressed=true] { background:var(--skss-primary); border-color:var(--skss-primary); color:var(--skss-on-primary) }
.skss-btn[data-primary=true]:hover:not(:disabled) { background:var(--dsw-static-blue-800); color:var(--skss-on-primary) }
.skss-btn:disabled { opacity:.53; cursor:default }
.skss-filters { display:flex; gap:3px; padding:3px; max-width:100%; border:1px solid var(--skss-line); border-radius:8px; overflow:auto; scrollbar-width:thin }
.skss-filters button {
  flex:1 0 auto; min-height:26px; padding:3px 6px; white-space:nowrap; border:0; border-radius:5px; background:none;
  color:var(--skss-muted); font:inherit; font-size:11px; font-weight:580; cursor:pointer;
}
.skss-filters button:hover:not([aria-pressed=true]) { color:var(--skss-accent) }
.skss-group,.skss-table { border:1px solid var(--skss-line); border-radius:8px; overflow:hidden }
.skss-group > summary {
  display:flex; gap:7px; align-items:center; min-height:33px; padding:5px 9px;
  background:var(--skss-layer); list-style:none; cursor:pointer; font-size:12px; font-weight:670;
}
.skss-group summary::-webkit-details-marker { display:none }
.skss-group[data-tone=review] > summary { background:var(--skss-amber); color:var(--dsw-alias-state-warn-label) }
.skss-group[data-tone=manual] > summary { background:var(--skss-violet) }
.skss-chevron { margin-left:auto }
.skss-group[open] .skss-chevron { transform:rotate(90deg) }
.skss-row { display:flex; gap:8px; align-items:center; min-width:0; min-height:47px; padding:7px 9px }
.skss-row + .skss-row { border-top:1px solid var(--skss-divider) }
.skss-row-main { flex:1 }
.skss-row-main strong { display:block; font-size:13px; font-weight:640 }
.skss-host-label { padding:2px 6px; background:var(--skss-layer); color:var(--skss-muted); border-radius:4px; font-size:11px; max-width:30%; overflow-wrap:anywhere }
.skss-section,.skss-git-card { display:grid; gap:9px }
.skss-section-head,.skss-position,.skss-actions { display:flex; gap:8px; align-items:center }
.skss-section-head { justify-content:space-between }
.skss-position { align-items:flex-start }
.skss-position > div { min-width:0 }
.skss-actions { flex-wrap:wrap; justify-content:flex-start }
.skss-message {
  display:flex; align-items:flex-start; gap:8px; padding:8px 9px; background:var(--skss-blue); border-radius:7px;
  overflow-wrap:anywhere; font-size:12px;
}
.skss-message svg { color:var(--skss-accent); margin-top:1px }
.skss-message[data-tone=error] svg { color:var(--dsw-alias-state-error-primary) }
.skss-message[data-tone=warn] svg { color:var(--dsw-alias-state-warn-label) }
.skss-message[data-tone=success] svg { color:var(--dsw-alias-state-success-primary) }
.skss-message ul,.skss-confirm ul { margin:5px 0 0; padding-left:18px }
.skss-foot { display:flex; flex-wrap:wrap; flex:none; justify-content:space-between; align-items:center; min-height:47px; gap:8px; padding:8px 14px; border-top:1px solid var(--skss-line); background:var(--skss-layer) }
.skss-foot > .skss-btn,.skss-foot > .skss-actions { margin-left:auto }
.skss-empty { text-align:center; padding:12px; color:var(--skss-muted) }
.skss-meta-row { display:grid; grid-template-columns:minmax(68px,auto) minmax(0,1fr); gap:10px; padding:3px 0; font-size:12px }
.skss-meta-row dt { display:flex; gap:6px; align-items:flex-start; color:var(--skss-muted) }
.skss-meta-row dt svg { margin-top:2px }
.skss-meta-row dd { overflow-wrap:anywhere }
.skss-table .skss-meta-row { padding:8px 10px }
.skss-table .skss-meta-row + .skss-meta-row { border-top:1px solid var(--skss-divider) }
.skss-pull-error { padding:0 10px 8px }
.skss-git-file { cursor:pointer; justify-content:flex-start; min-height:35px }
.skss-git-summary { min-height:38px }
.skss-file-code { flex:none; color:var(--skss-muted) }
.skss-git-patch { max-height:203px; overflow:auto; margin:0; padding:8px 10px; background:var(--skss-layer); color:var(--skss-text) }
.skss-git-patch + p { padding:7px 9px }
.skss-field { display:grid; gap:5px; font-size:12px; font-weight:600 }
.skss-input {
  width:100%; min-width:0; height:32px; padding:4px 8px; color:var(--skss-text); background:var(--skss-bg);
  border:1px solid var(--skss-line); border-radius:6px; font:inherit; font-weight:400;
}
.skss-input:disabled { opacity:.6 }
.skss-fields { display:grid; gap:9px; padding:10px }
.skss-setting .skss-setting-status { margin-left:auto; text-align:right }
.skss-setting .skss-setting-status + .skss-chevron { margin-left:0 }
.skss-setting-check { display:flex; gap:7px; align-items:center; min-width:0; font-size:12px }
.skss-setting-check + .skss-setting-check { border-top:1px solid var(--skss-divider); padding-top:7px }
.skss-setting-check > span { flex:none; max-width:42%; overflow-wrap:anywhere }
.skss-setting-check code { min-width:0; margin-left:auto; text-align:right; overflow-wrap:anywhere }
.skss-setting-checks { display:flex; flex-wrap:wrap; gap:6px 10px; font-size:12px }
.skss-setting-checks label { display:flex; align-items:center; gap:5px }
.skss-ignore-rule { display:grid; gap:6px; padding:7px 0; border-bottom:1px solid var(--skss-divider) }
.skss-ignore-rule .skss-actions { justify-content:flex-end }
.skss-confirm { padding:11px; background:var(--skss-bg); border-radius:8px; border:1px solid var(--skss-line); overflow-wrap:anywhere }
.skss-confirm .skss-actions { justify-content:flex-end; margin-top:9px }
.skss-discard { position:absolute; inset:0; z-index:1; display:grid; place-items:center; padding:14px; background:var(--dsw-alias-bg-mask-1) }
.skss-discard .skss-confirm { width:min(310px,100%) }
.skss-host-settings { height:auto }
.skss-host-settings > .skss-work { flex:auto; overflow:visible }
.skss-chip { display:inline-flex; align-items:center; gap:6px; height:28px; padding:0 9px; border:1px solid var(--dsw-alias-border-l2); border-radius:14px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; cursor:pointer; white-space:nowrap }
.skss-chip:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary) }
.skss-badge { display:grid; place-items:center; min-width:16px; height:16px; padding:0 4px; border-radius:8px; background:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-label-on-color); font-size:10px; font-weight:650 }
@container (max-width:360px) {
  .skss-work,.skss-foot,.skss-tabs { padding-left:10px; padding-right:10px }
  .skss-overview { padding:9px; gap:7px }
  .skss-filters button { padding-inline:5px }
}
`

    let appCtx = null
    let t = (key) => key

    function apiUrl(path) {
      return new URL(ROUTE + path, document.baseURI).href
    }

    function messageOf(error) {
      if (error === null || error === undefined) return 'unknown error'
      if (typeof error === 'string') return error
      if (typeof error.message === 'string' && error.message !== '') return error.message
      return String(error)
    }

    async function request(path, body) {
      const init = body === undefined
        ? { method: 'GET', credentials: 'same-origin', headers: { accept: 'application/json' } }
        : {
            method: 'POST',
            credentials: 'same-origin',
            headers: { accept: 'application/json', 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }
      const response = await fetch(apiUrl(path), init)
      const text = await response.text()
      let payload = null
      if (text !== '') {
        try {
          payload = JSON.parse(text)
        } catch {
          payload = null
        }
      }
      if (!response.ok || payload === null || (body !== undefined && payload.ok !== true)) {
        const error = payload !== null ? payload.error : null
        const detail = error !== null && error !== undefined
          ? (typeof error === 'string' ? error : error.message)
          : `HTTP ${String(response.status)}`
        throw Object.assign(new Error(detail || `HTTP ${String(response.status)}`), { code: payload?.code })
      }
      return payload
    }

    function createStore() {
      let snapshot = { phase: 'idle', data: null, error: '', errorKind: '', notice: null, busy: '', fetching: false, syncing: false }
      const listeners = new Set()
      let timer = null
      let inFlight = false
      let queued = false
      let remoteInFlight = false
      let check = null
      // 面板里逐条修复时，成功提示要能累计：点 6 次就该显示「已处理 6 项」，
      // 而不是每次都被重置成「已处理 1 项」。显式刷新/同步时归零。
      let appliedTotal = 0
      let noticeTimer = null

      function emit(patch) {
        snapshot = Object.assign({}, snapshot, patch)
        for (const listener of Array.from(listeners)) listener(snapshot)
      }

      function clearNoticeTimer() {
        if (noticeTimer !== null) clearTimeout(noticeTimer)
        noticeTimer = null
      }

      /** 设置/清空提示条，并给它重新计时。 */
      function setNotice(notice, patch = {}) {
        clearNoticeTimer()
        emit(Object.assign({}, patch, { notice }))
        if (notice !== null) {
          noticeTimer = setTimeout(() => {
            noticeTimer = null
            // 提示收起就说明这一轮操作结束了，累计值跟着归零，
            // 免得过一阵再点一条还显示上一轮的旧总数。
            appliedTotal = 0
            emit({ notice: null })
          }, NOTICE_MS)
        }
      }

      async function refresh() {
        // 轮询正在跑时不能直接丢掉这次刷新：apply 之后必须读到新状态，
        // 否则列表会停在旧数据上最多一个轮询周期。排队补一次即可。
        if (inFlight) { queued = true; return }
        inFlight = true
        try {
          const data = await request('/status')
          if (check?.path !== data.ssot.path) check = null
          if (check && !data.sync.fetch) data.sync.fetch = check.result
          const patch = { phase: 'ready', data }
          if (snapshot.errorKind === 'fetch') {
            patch.error = ''
            patch.errorKind = ''
          }
          emit(patch)
        } catch (error) {
          emit({ phase: snapshot.data === null ? 'error' : 'ready', error: messageOf(error), errorKind: 'fetch' })
        } finally {
          inFlight = false
          if (queued) {
            queued = false
            void refresh()
          }
        }
      }

      /** 轮询只读本地缓存；联网 fetch 只在用户主动点刷新或点「检查」时发生。 */
      async function refreshRemote() {
        if (remoteInFlight || snapshot.busy || snapshot.syncing) return
        remoteInFlight = true
        // 手动刷新是重新读取现场，上一轮的「已处理 N 项」到此为止。
        appliedTotal = 0
        clearNoticeTimer()
        emit({ fetching: true, notice: null })
        try {
          const data = await request('/status?fetch=1')
          check = { path: data.ssot.path, result: data.sync.fetch }
          emit({ phase: 'ready', data, fetching: false, error: '', errorKind: '' })
        } catch (error) {
          emit({ fetching: false, error: messageOf(error), errorKind: 'fetch' })
        } finally {
          remoteInFlight = false
        }
      }

      /**
       * 手动同步：POST /sync 让 Host 立刻 pull 一次。
       * 和「检查更新」的区别是它会真的拉代码，而不只是 fetch 比一下。
       */
      async function syncNow() {
        if (snapshot.syncing || snapshot.busy || snapshot.fetching) return
        clearNoticeTimer()
        emit({ syncing: true, error: '', errorKind: '', notice: null })
        try {
          const outcome = await request('/sync', {})
          setNotice({ kind: outcome.changed === true ? 'synced' : 'upToDate' }, { syncing: false })
        } catch (error) {
          emit({ syncing: false, error: messageOf(error), errorKind: 'action' })
        }
        await refresh()
      }

      /**
       * 提交勾选的改动并推上去：只提交不推送等于没做完，所以合成一个动作。
       * 推送失败时提交已经落地，错误原样抛给用户，下一次提交会把落下的提交一起推走。
       */
      async function commit(body) {
        if (snapshot.busy || snapshot.fetching || snapshot.syncing) return false
        clearNoticeTimer()
        emit({ busy: 'commit', error: '', errorKind: '', notice: null })
        let short = ''
        let committed = false
        try {
          if (body) {
            const outcome = await request('/git/commit', { confirm: true, files: body.files, message: body.message })
            short = outcome.commit?.short || ''
            committed = outcome.noop !== true
          }
          const pushed = await request('/git/push', { confirm: true })
          setNotice({ kind: 'pushed', n: pushed.pushed ?? 0, short })
          return true
        } catch (error) {
          emit({ error: committed ? interpolate(t('pushFailedAfterCommit'), { short, error: messageOf(error) }) : messageOf(error), errorKind: 'action' })
          return committed
        } finally {
          await refresh()
          emit({ busy: '' })
        }
      }

      function start() {
        if (timer !== null) return
        void refresh()
        timer = setInterval(() => { void refresh() }, POLL_MS)
      }

      function stop() {
        if (timer === null) return
        clearInterval(timer)
        timer = null
      }

      function subscribe(listener) {
        listeners.add(listener)
        if (listeners.size === 1) start()
        listener(snapshot)
        return () => {
          listeners.delete(listener)
          if (listeners.size === 0) stop()
        }
      }

      async function apply(body) {
        if (snapshot.busy || snapshot.syncing || snapshot.fetching) throw new Error(t('applying'))
        clearNoticeTimer()
        emit({ busy: 'apply', error: '', errorKind: '', notice: null })
        try {
          const outcome = await request('/apply', body)
          const count = outcome.applied || 0
          if (outcome.noop !== true) appliedTotal += count
          setNotice({ kind: outcome.noop ? 'noop' : 'applied', count, total: appliedTotal })
          await refresh()
        } finally {
          emit({ busy: '' })
        }
      }
      return { subscribe, snapshot: () => snapshot, refresh, refreshRemote, syncNow, commit, apply }
    }

    const store = createStore()

    function useStore() {
      const [snapshot, setSnapshot] = React.useState(store.snapshot())
      React.useEffect(() => store.subscribe(setSnapshot), [])
      return snapshot
    }

    function interpolate(template, vars) {
      if (!vars) return template
      return template.replace(/\{(\w+)\}/g, (_, name) => vars[name] === undefined ? `{${name}}` : String(vars[name]))
    }

    function categoryLabel(category) {
      const locale = t('categoryMissing') === DICT.en.categoryMissing ? 'en' : 'zh'
      return locale === 'en' ? (CATEGORY_LABEL_EN[category] || category) : (CATEGORY_LABEL[category] || category)
    }

    /**
     * 「已忽略 N 条：a、b」——只读展示，让人能确认外链白名单真的命中了。
     * 同一条链在多个宿主命中时合并成一条，避免重复念名字。
     */
    function ignoredText(data) {
      if (!data || !Array.isArray(data.hosts)) return ''
      const names = new Set()
      let total = 0
      for (const host of data.hosts) {
        const list = Array.isArray(host.ignored) ? host.ignored : []
        for (const item of list) {
          if (item.reason !== 'foreign-link-ignored') continue
          total += 1
          if (item && item.name) names.add(item.name)
        }
      }
      if (total === 0) return t('ignoredNone')
      const shown = [...names].slice(0, 6).join('、')
      const more = names.size > 6 ? ` 等 ${names.size} 个` : ''
      return interpolate(t('ignoredLine'), { n: total, names: `${shown}${more}` })
    }

    function severityOf(category) {
      return HIGH_CATEGORIES.has(category) ? 'high' : 'warn'
    }

    function flattenDifferences(data) {
      if (!data || !Array.isArray(data.hosts)) return []
      const hostIssues = data.hosts
        .flatMap((host) => (Array.isArray(host.differences) ? host.differences : []).map((item, index) => ({
          ...item,
          hostId: host.id,
          hostLabel: host.label,
          key: `${host.id}/${item.name}/${index}`,
        })))
      const ssotIssues = (data.problems ?? []).filter((item) => item.scope === 'ssot').map((item, index) => ({
        ...item,
        hostId: 'ssot',
        hostLabel: t('configSsot'),
        key: `ssot/${item.name}/${index}`,
      }))
      return hostIssues.concat(ssotIssues)
        .sort((a, b) => {
          const severity = (severityOf(a.category) === 'high' ? 0 : 1) - (severityOf(b.category) === 'high' ? 0 : 1)
          if (severity !== 0) return severity
          return `${a.name}/${a.hostLabel}`.localeCompare(`${b.name}/${b.hostLabel}`)
        })
    }

    const LINK_ACTIONS = new Set(['create-link', 'repair-link', 'remove-link'])
    const GROUPS = [
      { id: 'links', title: 'linkGroup', icon: 'tool' },
      { id: 'review', title: 'reviewGroup', icon: 'alert' },
      { id: 'manual', title: 'manualGroup', icon: 'info' },
    ]

    function groupOf(issue) {
      if (issue.category === 'entity-orphan' || issue.category === 'entity-conflict') return 'review'
      return LINK_ACTIONS.has(issue.action) ? 'links' : 'manual'
    }

    function planParams(issue, hostId) {
      if (!issue) return hostId ? { kind: 'links', host: hostId } : { kind: 'links' }
      const kind = issue.category === 'entity-orphan' ? 'adopt' : issue.category === 'entity-conflict' ? 'conflict' : 'links'
      return { kind, name: issue.name, host: issue.hostId }
    }

    function Icon({ name, size = 15 }) {
      const paths = {
        link: 'M10 13a5 5 0 0 0 7 .5l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-4 4a5 5 0 0 0 7 7l2-2',
        branch: 'M6 7.5v9M18 9.5c0 5-3 6-7 6H6 M8.5 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M20.5 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M8.5 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
        folder: 'M3 6h7l2 2h9v11H3z',
        next: 'm9 5 7 7-7 7',
        arrow: 'M4 12h15m-6-6 6 6-6 6',
        back: 'M20 12H5m6-6-6 6 6 6',
        refresh: 'M20 10a8 8 0 0 0-13-4L4 9m0-5v5h5m-5 5a8 8 0 0 0 13 4l3-3m-5 0h5v5',
        check: 'm5 12 4 4L19 6',
        alert: 'M10.4 4.6 3 18a1.3 1.3 0 0 0 1.2 2h15.6a1.3 1.3 0 0 0 1.2-2L13.6 4.6a1.8 1.8 0 0 0-3.2 0Z M12 9v4m0 3h.01',
        info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 11v5m0-8h.01',
        tool: 'M20 5a5.3 5.3 0 0 1-7 7L6 20a2.1 2.1 0 0 1-3-3l8-7a5.3 5.3 0 0 1 7-7L15 6l3 2z',
        plus: 'M12 5v14M5 12h14',
        pull: 'M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4',
        diff: 'M13 3H5v18h14V9zM13 3v6h6M8 13h6m-3-3v6m-3 2h6',
        archive: 'M4 4h16v4H4zM5 8v12h14V8m-9 4h4',
        remove: 'M5 12h14',
        clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5h4',
        monitor: 'M3 4h18v13H3zM8 21h8m-4-4v4',
      }
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('path', { d: paths[name] }))
    }

    function Button({ primary, icon, label, iconOnly, ...props }) {
      return h('button', { type: 'button', className: 'skss-btn', 'data-primary': primary || undefined,
        'aria-label': iconOnly ? label : props['aria-label'], title: iconOnly ? label : props.title, ...props },
      icon ? h(Icon, { name: icon }) : null, iconOnly ? null : label)
    }

    function Symbol({ icon, tone }) {
      return h('span', { className: 'skss-symbol', 'data-tone': tone }, h(Icon, { name: icon }))
    }

    function Message({ tone, children }) {
      if (!children) return null
      return h('div', { className: 'skss-message', 'data-tone': tone, role: tone === 'error' ? 'alert' : 'status' },
        h(Icon, { name: tone === 'success' ? 'check' : tone === 'error' ? 'alert' : 'info' }), h('div', null, children))
    }

    function formatTime(value) {
      if (!value) return t('never')
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return value
      return new Intl.DateTimeFormat(t('categoryMissing') === DICT.en.categoryMissing ? 'en' : 'zh-CN',
        { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(date)
    }

    function SnapshotMessage({ snapshot }) {
      if (snapshot.error) return h(Message, { tone: 'error' }, snapshot.error)
      return snapshot.notice ? h(Message, { tone: 'success' }, noticeText(snapshot.notice)) : null
    }

    function DetailHeading({ title, subtitle, back, disabled }) {
      const ref = useRef(null)
      useEffect(() => { ref.current?.focus() }, [])
      return h('div', { className: 'skss-position' },
        h(Button, { icon: 'back', iconOnly: true, label: t('back'), onClick: back, disabled }),
        h('div', null, h('h2', { tabIndex: -1, ref }, title), subtitle ? h('p', { className: 'skss-small' }, subtitle) : null))
    }

    function IssueGroup({ group, issues, onIssue, expanded, onToggle }) {
      if (!issues.length) return null
      return h('details', { className: 'skss-group', 'data-tone': group.id, open: expanded,
        onToggle: (event) => onToggle(group.id, event.currentTarget.open) },
      h('summary', null, h(Icon, { name: group.icon }), t(group.title), h('span', { className: 'skss-small' }, issues.length),
        h('span', { className: 'skss-chevron' }, h(Icon, { name: 'next', size: 13 }))),
      issues.map((issue) => h('div', { key: issue.key, className: 'skss-row' },
        h(Symbol, { icon: group.id === 'links' ? 'link' : group.icon, tone: group.id }),
        h('div', { className: 'skss-row-main' },
          h('strong', null, issue.name ?? categoryLabel(issue.category)),
          h('p', { className: 'skss-small' }, issue.hostLabel, ' · ', categoryLabel(issue.category))),
        h(Button, { label: t(group.id === 'links' ? 'preview' : 'view'), onClick: (event) => onIssue(issue, event.currentTarget),
          'aria-label': interpolate(t(group.id === 'links' ? 'previewEntry' : 'viewEntry'), { name: issue.name ?? categoryLabel(issue.category) }) }))))
    }

    function PlanDetail({ detail, snapshot, onBack }) {
      const { issue, scope, params } = detail
      const [attempt, setAttempt] = useState(0)
      const [result, setResult] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const working = useRef(false)

      useEffect(() => {
        if (!params) return
        let cancelled = false
        const query = new URLSearchParams({ ...params, full: '1' })
        request('/plan?' + query).then(
          (payload) => { if (!cancelled) setResult(payload) },
          (cause) => { if (!cancelled) setError(messageOf(cause)) },
        )
        return () => { cancelled = true }
      }, [params, attempt])

      const retry = () => { setResult(null); setError(''); setAttempt(attempt + 1) }
      const confirm = async () => {
        if (working.current || !result || result.summary.blocked || !result.ops.length) return
        working.current = true
        setBusy(true)
        setError('')
        try {
          await store.apply({ ...params, previewDigest: result.previewDigest, confirm: true })
          onBack(false)
        } catch (cause) {
          setError(cause.code === 'PLAN_STALE' ? t('planChanged') : messageOf(cause))
          setResult(null)
        } finally {
          working.current = false
          setBusy(false)
        }
      }

      const kind = params?.kind
      const title = issue ? issue.name ?? categoryLabel(issue.category) : t('batchTitle')
      const subtitle = issue ? issue.hostLabel + ' · ' + categoryLabel(issue.category)
        : result ? interpolate(t('planScope'), { n: result.ops.length, hosts: new Set(result.ops.map((op) => op.hostId)).size }) : scope
      const explanation = !params ? t(CATEGORY_EXPLANATION[issue.reason] || CATEGORY_EXPLANATION[issue.category] || 'noAction')
        : kind === 'adopt' ? t('adoptNote') : kind === 'conflict' ? t('conflictNote')
          : !issue ? interpolate(t('batchScope'), { scope }) : null
      const operation = {
        'create-link': ['plus', 'createOp'], 'repair-link': ['refresh', 'repairOp'], 'remove-link': ['remove', 'removeOp'],
        adopt: ['archive', 'adoptOp'], 'backup-and-remove': ['archive', 'conflictOp'],
      }
      const rows = result?.ops.map((op, index) => {
        const [icon, label] = operation[op.type]
        const host = snapshot.data?.hosts.find((item) => item.id === op.hostId)?.label ?? op.hostId
        const current = op.linkPath ?? op.from
        const target = op.target ?? op.to
        return h('div', { className: 'skss-row', key: index },
          h(Symbol, { icon, tone: icon === 'archive' ? 'review' : 'links' }),
          h('div', { className: 'skss-row-main' },
            h('strong', null, t(label), ' · ', op.name),
            h('code', null, current),
            target ? h('p', { className: 'skss-small' }, t(op.type === 'backup-and-remove' ? 'keepPath' : 'targetPath'), ' ', h('code', null, target)) : null),
          host ? h('span', { className: 'skss-host-label' }, host) : null)
      })
      const confirmLabel = kind === 'adopt' ? t('confirmAdopt') : kind === 'conflict' ? t('confirmConflict')
        : issue ? t('confirmLink') : interpolate(t('confirmLinks'), { n: result?.ops.length ?? 0 })
      return h(React.Fragment, null,
        h('div', { className: 'skss-work', onKeyDown: (event) => {
          if (event.key === 'Escape' && !busy) { event.stopPropagation(); onBack() }
        } },
        h(DetailHeading, { title, subtitle, back: () => onBack(), disabled: busy }),
        h(Message, { tone: kind === 'adopt' || kind === 'conflict' ? 'warn' : undefined },
          interpolate(explanation ?? '', { host: issue?.hostLabel })),
        error ? h(Message, { tone: 'error' }, error) : null,
        params && !result && !error ? h('p', { className: 'skss-small', role: 'status' }, t('planLoading')) : null,
        !params && (issue.target || issue.link) ? h('code', { className: 'skss-path' }, issue.target || issue.link) : null,
        result?.summary.blocked ? h(Message, { tone: 'error' }, t('planBlocked'),
          h('ul', null, result.blockers.map((blocker, index) => h('li', { key: index },
            (blocker.hostId ? blocker.hostId + ' · ' : '') + blocker.reason)))) : null,
        rows?.length ? h('section', { className: 'skss-section' }, h('h3', null, t('operations')), h('div', { className: 'skss-table' }, rows)) : null,
        result && !result.summary.blocked && !rows.length ? h(Message, null, t('nothingToApply')) : null),
        h('div', { className: 'skss-foot', onKeyDown: (event) => {
          if (event.key === 'Escape' && !busy) { event.stopPropagation(); onBack() }
        } }, h('div', { className: 'skss-actions' },
          h(Button, { label: t(params ? 'cancel' : 'back'), onClick: () => onBack(), disabled: busy }),
          params && (error || result?.summary.blocked) ? h(Button, { label: t('retryPreview'), onClick: retry }) : null,
          result && !result.summary.blocked && rows.length ? h(Button, { primary: true,
            label: busy ? t('applying') : confirmLabel, onClick: confirm, disabled: busy || snapshot.syncing || snapshot.fetching || snapshot.busy !== '' }) : null)))
    }

    function LocalLinks({ snapshot, scope, setScope, detail, openDetail, closeDetail, expanded, setExpanded, openSettings }) {
      const scrollRef = useRef(null)
      const { data } = snapshot
      if (detail) return h(PlanDetail, { detail, snapshot, onBack: closeDetail })
      const issues = flattenDifferences(data)
      const hosts = data?.hosts ?? []
      const effectiveScope = hosts.some((host) => host.id === scope) ? scope : null
      const visible = effectiveScope ? issues.filter((issue) => issue.hostId === effectiveScope) : issues
      const scopeName = hosts.find((host) => host.id === effectiveScope)?.label ?? t('allHosts')
      const links = visible.filter((issue) => groupOf(issue) === 'links')
      const failed = data?.ssot?.real === null || (!data && snapshot.phase === 'error')
      const success = data && !failed && issues.length === 0 && data.canWrite
      const title = failed ? t('scanFailed') : !data ? t('scanning') : success ? t('linksConsistent')
        : issues.length ? interpolate(t('pendingCount'), { n: issues.length }) : t('scanIncomplete')
      const counts = new Map()
      for (const issue of issues) counts.set(issue.hostId, (counts.get(issue.hostId) ?? 0) + 1)
      const ignored = hosts.some((host) => host.ignored?.some((item) => item.reason === 'foreign-link-ignored'))
      return h(React.Fragment, null,
        h('div', { className: 'skss-work', ref: scrollRef },
          h('div', { className: 'skss-overview', 'data-tone': failed ? 'error' : success ? 'success' : undefined },
            h(Symbol, { icon: failed ? 'alert' : success ? 'check' : 'link' }),
            h('div', { className: 'skss-overview-copy' },
              h('h2', null, title),
              data && !failed ? h('p', { className: 'skss-small' }, interpolate(t('localCounts'), { n: data.ssot.skills, hosts: hosts.length })) : null,
              data?.ssot?.path ? h('div', { className: 'skss-path' }, h(Icon, { name: 'folder', size: 13 }), h('code', null, data.ssot.path)) : null),
            h(Button, { icon: 'refresh', iconOnly: true, label: t('scanLocal'), onClick: () => store.refresh(), disabled: snapshot.busy !== '' })),
          h(SnapshotMessage, { snapshot }),
          failed ? h(React.Fragment, null, h(Message, { tone: 'error' }, t('scanFailedHint')),
            h('div', null, h(Button, { label: t('checkSettings'), onClick: openSettings }))) : null,
          data?.canWrite === false && !failed ? h(Message, { tone: 'warn' }, t('scanBlockedHint')) : null,
          issues.length > 0 && !failed ? h('div', { className: 'skss-filters', role: 'group', 'aria-label': t('hostFilter') },
            [{ id: null, label: t('allHosts') }, ...hosts].map((host) => h('button', {
              key: host.id ?? 'all', type: 'button', 'aria-pressed': host.id === effectiveScope,
              onClick: () => setScope(host.id),
            }, host.label, ' ', host.id ? counts.get(host.id) ?? 0 : issues.length))) : null,
          !failed ? GROUPS.map((group) => h(IssueGroup, { key: group.id, group,
            issues: visible.filter((issue) => groupOf(issue) === group.id),
            expanded: expanded[group.id] !== false,
            onToggle: (id, open) => setExpanded((current) => (current[id] !== false) === open ? current : { ...current, [id]: open }),
            onIssue: (issue, trigger) => openDetail({ issue, params: group.id === 'manual' ? null : planParams(issue), scope: scopeName }, trigger, scrollRef.current),
          })) : null,
          issues.length > 0 && !visible.length ? h('p', { className: 'skss-empty' }, t('hostConsistent')) : null,
          ignored && !effectiveScope ? h('p', { className: 'skss-small' }, ignoredText(data)) : null),
        data?.scannedAt && !failed ? h('div', { className: 'skss-foot' },
          h('span', { className: 'skss-small' }, interpolate(t('scannedAt'), { value: formatTime(data.scannedAt) }),
            effectiveScope ? ' · ' + scopeName : ''),
          links.length ? h(Button, { primary: true, icon: 'arrow', label: interpolate(t('previewBatch'), { n: links.length }),
            onClick: (event) => openDetail({ params: planParams(null, effectiveScope), scope: scopeName }, event.currentTarget, scrollRef.current) }) : null)
          : null)
    }

    function noticeText(notice) {
      if (notice.kind === 'synced') return t('syncedNotice')
      if (notice.kind === 'upToDate') return t('upToDateNotice')
      if (notice.kind === 'noop') return t('nothingToApply')
      if (notice.kind === 'pushed') {
        const pushed = interpolate(t('pushedNotice'), { n: notice.n ?? 0 })
        return notice.short ? `${interpolate(t('committedNotice'), { short: notice.short })} · ${pushed}` : pushed
      }
      // 逐条处理时显示累计值；只有一次操作时 count 与 total 相同。
      return interpolate(t('applied'), { n: notice.total ?? notice.count })
    }

    function freshnessOf(git) {
      if (git.detached) return t('detachedHead')
      if (git.branchMatches === false) return interpolate(t('freshBranch'), { branch: git.branch ?? '–' })
      if (git.diverged) return interpolate(t('freshDiverged'), git)
      if (git.needsPull) return interpolate(t('freshBehind'), { n: git.behind })
      if (git.ahead > 0) return interpolate(t('freshAhead'), { n: git.ahead })
      return t(git.upstream && git.ahead === 0 && git.behind === 0 ? 'freshUpToDate' : 'noComparison')
    }

    function GitMeta({ icon, label, value }) {
      return h('div', { className: 'skss-meta-row' },
        h('dt', null, h(Icon, { name: icon, size: 13 }), label), h('dd', null, value))
    }

    function GitPage({ snapshot, mode, navigate, returnToChanges }) {
      const data = snapshot.data
      const sync = data?.sync
      const git = sync?.git
      const working = snapshot.busy !== '' || snapshot.syncing || snapshot.fetching
      if (mode === 'changes' && git) {
        return h(GitChanges, { git, working, snapshot, onBack: returnToChanges })
      }
      if (!git) return h('div', { className: 'skss-work' },
        h(SnapshotMessage, { snapshot }), h(Message, null, t(data ? 'notGit' : 'scanning')))
      const goodBranch = !git.detached && git.branchMatches && !git.diverged
      const fetch = sync.fetch
      const attempt = sync.lastAttempt
      const target = git.remote + '/' + git.branch
      return h('div', { className: 'skss-work' },
        h(SnapshotMessage, { snapshot }),
        h('section', { className: 'skss-git-card' },
          h('div', { className: 'skss-position' }, h(Symbol, { icon: 'branch' }),
            h('div', null, h('h2', null, t('branchStatus')), h('p', { className: 'skss-small' }, freshnessOf(git)))),
          h('dl', null,
            h(GitMeta, { icon: 'folder', label: t('configSsot'), value: h('code', null, data.ssot.path) }),
            h(GitMeta, { icon: 'branch', label: t('branch'), value: h('code', null, git.detached ? 'HEAD' : git.branch ?? '–') }),
            h(GitMeta, { icon: 'clock', label: t('checkedAt'), value: fetch?.ok ? formatTime(fetch.fetchedAt) : t('cacheOnly') })),
          h('div', { className: 'skss-actions' },
            h(Button, { icon: 'refresh', label: t(snapshot.fetching ? 'checking' : 'checkRemote'), disabled: working, onClick: store.refreshRemote }),
            git.needsPull ? h(Button, { icon: 'pull', primary: true, label: t(snapshot.syncing ? 'syncing' : 'syncNow'),
              disabled: working || !goodBranch || git.dirty, onClick: store.syncNow }) : null,
            git.ahead > 0 && goodBranch && git.upstream ? h(Button, { primary: true, icon: 'arrow',
              label: t('reviewPush'), disabled: working, onClick: () => navigate('push') }) : null)),
        fetch?.ok === false ? h(Message, { tone: 'warn' }, interpolate(t('freshFetchFailed'), { error: fetch.message || fetch.code || '' })) : null,
        git.needsPull && git.dirty ? h(Message, { tone: 'warn' }, t('pullDirty')) : null,
        mode === 'push' ? h('section', { className: 'skss-section skss-confirm' },
          h('h3', null, t('pushOnlyTitle')),
          h('p', null, interpolate(t('pushOnlyText'), { n: git.ahead, target })),
          h('div', { className: 'skss-actions' },
            h(Button, { label: t('cancel'), onClick: () => navigate(null), disabled: working }),
            h(Button, { label: t('confirmPush'), primary: true, disabled: working || !goodBranch || !(git.ahead > 0), onClick: async () => {
              await store.commit(null)
              navigate(null)
            } }))) : null,
        h('section', { className: 'skss-section' },
          h('div', { className: 'skss-section-head' }, h('h3', null, t('localChanges')),
            git.dirty ? h(Button, { icon: 'diff', label: t('gitView'), onClick: (event) => navigate('changes', event.currentTarget) }) : null),
          h('div', { className: 'skss-table' },
            git.changes.slice(0, 4).map((line) => h('div', { key: line, className: 'skss-row skss-git-summary' },
              h(Symbol, { icon: 'diff' }), h('code', { className: 'skss-file-code' }, line.slice(0, 2).trim()),
              h('code', null, line.slice(3)))),
            git.changes.length > 4 || git.changes.length === 0 ? h('div', { className: 'skss-row' },
              h('p', { className: 'skss-small' }, git.dirty ? interpolate(t('changeCount'), { n: git.changes.length }) : t('cleanTree'))) : null)),
        h('section', { className: 'skss-table' },
          h('dl', null,
            h(GitMeta, { icon: 'refresh', label: t('configAuto'),
              value: (sync.enabled ? interpolate(t('autoEnabled'), { n: sync.intervalMinutes }) : t('configAutoOffState')) + ' · ' + t('whileRunning') }),
            h(GitMeta, { icon: 'clock', label: t('lastPull'),
              value: attempt ? formatTime(attempt.pulledAt || attempt.startedAt) + ' · ' + t(attempt.ok ? 'pullSucceeded' : 'pullFailed') : t('never') })),
          attempt?.ok === false && attempt.message ? h('p', { className: 'skss-small skss-pull-error' }, attempt.message) : null))
    }

    function GitChanges({ git, working, snapshot, onBack }) {
      const [diff, setDiff] = useState(null)
      const [failure, setFailure] = useState('')
      const [selection, setSelection] = useState([])
      const [message, setMessage] = useState('')
      const [confirm, setConfirm] = useState(false)
      const [attempt, setAttempt] = useState(0)
      useEffect(() => {
        let cancelled = false
        request('/git/diff').then((payload) => {
          if (cancelled) return
          if (!payload.ok) throw new Error(payload.message)
          setDiff(payload)
          setSelection(payload.files.map((file) => file.path))
          setMessage(payload.suggestedMessage || '')
        }).catch((error) => { if (!cancelled) setFailure(messageOf(error)) })
        return () => { cancelled = true }
      }, [attempt])
      const target = git.remote + '/' + git.branch
      const existing = Number(git.ahead) || 0
      const noUpstream = !git.upstream || git.detached || !git.branchMatches
      const canSubmit = diff && !working && !noUpstream && !git.diverged && git.ahead !== null && selection.length > 0 && message.trim() !== ''
      const submit = async () => {
        if (!canSubmit) return
        const committed = await store.commit({ files: selection, message: message.trim() })
        if (committed) onBack(false)
        else setConfirm(false)
      }
      const onEscape = (event) => {
        if (event.key !== 'Escape' || working) return
        event.stopPropagation()
        if (confirm) setConfirm(false)
        else onBack()
      }
      return h(React.Fragment, null,
        h('div', { className: 'skss-work', onKeyDown: onEscape },
          h(DetailHeading, { title: t('gitView'), subtitle: t('gitReviewHint'), back: () => onBack(), disabled: working }),
          h(SnapshotMessage, { snapshot }),
          failure ? h(Message, { tone: 'error' }, interpolate(t('gitLoadFailed'), { error: failure }),
            h(Button, { label: t('retry'), onClick: () => { setFailure(''); setAttempt(attempt + 1) } }))
            : !diff ? h(Message, null, t('gitLoading')) : null,
          diff && !confirm ? h('section', { className: 'skss-section' }, h('h3', null, t('gitFiles')),
            h('div', { className: 'skss-table' }, diff.files.map((file) => h('label', { key: file.path, className: 'skss-row skss-git-file' },
              h('input', { type: 'checkbox', checked: selection.includes(file.path), onChange: (event) => {
                const checked = event.currentTarget.checked
                setSelection((current) => checked ? [...current, file.path] : current.filter((item) => item !== file.path))
              }, disabled: working }),
              h('code', { className: 'skss-file-code' }, file.code), h('code', null, file.path))))) : null,
          diff && !confirm && diff.patch ? h('details', { className: 'skss-group', open: true },
            h('summary', null, h(Icon, { name: 'diff' }), interpolate(t('gitShowPatch'), { ins: diff.insertions, del: diff.deletions })),
            h('pre', { className: 'skss-git-patch', tabIndex: 0 }, diff.patch),
            diff.patchTruncated ? h('p', { className: 'skss-small' }, t('gitTruncated')) : null) : null,
          diff && !confirm && diff.untracked?.length ? h('p', { className: 'skss-small' }, interpolate(t('gitUntrackedNote'), { n: diff.untracked.length })) : null,
          diff && !confirm ? h('label', { className: 'skss-field' }, t('gitMessage'),
            h('input', { className: 'skss-input', value: message, onChange: (event) => setMessage(event.currentTarget.value), disabled: working })) : null,
          noUpstream ? h(Message, { tone: 'warn' }, t('gitBlockedBranch')) : null,
          git.diverged ? h(Message, { tone: 'warn' }, freshnessOf(git)) : null,
          diff && !confirm ? h('p', { className: 'skss-small' }, t('gitStagedNote')) : null,
          confirm ? h('section', { className: 'skss-section skss-confirm' },
            h('h3', null, t('gitCommitAndPush')), h('p', null, interpolate(t('commitTarget'), { target })),
            existing > 0 ? h('p', { className: 'skss-small' }, interpolate(t('pushExisting'), { n: existing })) : null,
            h('ul', null, selection.map((file) => h('li', { key: file }, h('code', null, file)))),
            h('p', null, message)) : null),
        diff ? h('div', { className: 'skss-foot', onKeyDown: onEscape },
          h('span', { className: 'skss-small' }, interpolate(t('filesSelected'), { n: selection.length })),
          h('div', { className: 'skss-actions' },
            confirm ? h(Button, { label: t('cancel'), onClick: () => setConfirm(false), disabled: working }) : null,
            h(Button, { primary: true, disabled: !canSubmit,
              label: t(working ? 'gitCommitting' : confirm ? 'confirmPush' : 'previewCommit'),
              onClick: confirm ? submit : () => setConfirm(true) }))) : null)
    }

    const TAB_ID = 'dsh-skill-sync/issues'
    const TAB_KIND = 'skill-sync'

    function openSidebar() {
      if (appCtx === null) return
      const sidebar = appCtx.get('sidebarRight')
      if (sidebar === undefined || sidebar === null || typeof sidebar.openTab !== 'function') return
      try {
        sidebar.openTab(TAB_KIND)
      } catch (error) {
        console.warn('[dsh-skill-sync] 打开右侧栏失败：', messageOf(error))
      }
    }

    function Chip() {
      const snapshot = useStore()
      const issues = flattenDifferences(snapshot.data)
      const count = issues.length
      return h('button', {
        type: 'button',
        className: 'skss-chip',
        title: t('chipTitle'),
        'aria-label': t('chipTitle'),
        onClick: openSidebar,
      },
        h('span', null, t('chipLabel')),
        count > 0 ? h('span', { className: 'skss-badge' }, count > 99 ? '99+' : String(count)) : null)
    }

    function SettingGroup({ title, icon, summary, initiallyOpen, children }) {
      const [open, setOpen] = useState(initiallyOpen || false)
      return h('details', { className: 'skss-group skss-setting', open, onToggle: (event) => setOpen(event.currentTarget.open) },
        h('summary', null, h(Icon, { name: icon }), t(title),
          summary ? h('span', { className: 'skss-small skss-setting-status' }, summary) : null,
          h('span', { className: 'skss-chevron' }, h(Icon, { name: 'next', size: 13 }))),
        h('div', { className: 'skss-fields' }, children))
    }

    function SettingInput({ label, hint, ...props }) {
      return h('label', { className: 'skss-field' }, t(label), h('input', { className: 'skss-input', ...props }),
        hint ? h('span', { className: 'skss-small' }, t(hint)) : null)
    }

    function SettingsBody({ onDirty, onBack, focusDirectory, onDirectoryFocused }) {
      const [saved, setSaved] = useState(null)
      const [draft, setDraft] = useState(null)
      const [known, setKnown] = useState([])
      const [loading, setLoading] = useState(true)
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [readonly, setReadonly] = useState('')
      const [attempt, setAttempt] = useState(0)
      const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved)
      const ruleId = React.useId()

      useEffect(() => { onDirty?.(dirty || saving) }, [dirty, saving, onDirty])
      useEffect(() => {
        let cancelled = false
        request('/config').then((payload) => {
          if (cancelled) return
          if (!payload.ok || !payload.config) throw new Error(payload.error || t('configLoadFailed'))
          setSaved(payload.config)
          setDraft(payload.config)
          setKnown(payload.knownHosts ?? [])
          setReadonly(payload.editable === false ? payload.defaultFile : '')
        }).catch((cause) => { if (!cancelled) setError(messageOf(cause)) })
          .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
      }, [attempt])

      const retry = () => { setLoading(true); setError(''); setAttempt(attempt + 1) }
      const save = async () => {
        if (!dirty || saving || readonly) return
        setSaving(true)
        setError('')
        setNotice('')
        try {
          const payload = await request('/config', draft)
          setSaved(payload.config)
          setDraft(payload.config)
          setNotice(t('configSaved'))
          void store.refresh()
        } catch (cause) {
          setError(messageOf(cause))
        } finally {
          setSaving(false)
        }
      }
      const update = (patch) => { setDraft((current) => ({ ...current, ...patch })); setNotice(''); setError('') }
      const updateGit = (patch) => update({ git: { ...draft.git, ...patch } })
      if (!draft) return h('div', { className: 'skss-work' },
        h(Message, { tone: error ? 'error' : undefined }, error || t('configLoading')),
        loading ? null : h('div', null, h(Button, { label: t('retry'), onClick: retry })))

      const disabled = saving || Boolean(readonly)
      const hostIds = new Set(draft.hosts.map((host) => host.id))
      const allHosts = new Map([...known, ...saved.hosts, ...draft.hosts].map((host) => [host.id, host]))
      const rules = draft.foreignLinkIgnore ?? []
      const updateRule = (index, patch) => update({ foreignLinkIgnore: rules.map((rule, at) => at === index ? { ...rule, ...patch } : rule) })
      const toggleHost = (host, enabled) => {
        if (enabled) {
          const entry = saved.hosts.find((item) => item.id === host.id) ?? host
          update({ hosts: [...draft.hosts, entry] })
          return
        }
        const remaining = draft.hosts.filter((item) => item.id !== host.id)
        // 暂停宿主时清除仅指向该宿主的规则，避免把它扩为全局豁免。
        const ignores = rules.flatMap((rule) => {
          if (!rule.hosts?.includes(host.id)) return [rule]
          const scoped = rule.hosts.filter((id) => id !== host.id)
          return scoped.length ? [{ ...rule, hosts: scoped }] : []
        })
        update({ hosts: remaining, foreignLinkIgnore: ignores })
      }
      const toggleRuleHost = (index, id, checked) => {
        const scope = rules[index].hosts ?? []
        updateRule(index, { hosts: checked ? [...scope, id] : scope.filter((host) => host !== id) })
      }
      return h(React.Fragment, null,
        h('div', { className: 'skss-work skss-settings' },
          h('div', { className: 'skss-section-head' },
            h('h2', null, t('syncSettings')),
            onBack ? h(Button, { label: t('openPanel'), onClick: onBack }) : null),
          h(Message, { tone: 'error' }, error),
          h(Message, { tone: 'success' }, notice),
          readonly ? h(Message, { tone: 'warn' }, interpolate(t('configReadonly'), { file: readonly })) : null,
          h(SettingGroup, { title: 'configSsot', icon: 'folder', initiallyOpen: true },
            h(SettingInput, { label: 'sourcePath', hint: 'sourcePathHint', value: draft.ssot.path, disabled,
              autoFocus: focusDirectory,
              onFocus: onDirectoryFocused,
              onChange: (event) => update({ ssot: { ...draft.ssot, path: event.currentTarget.value } }) })),
          h(SettingGroup, { title: 'configAgents', icon: 'monitor', initiallyOpen: true,
            summary: interpolate(t('enabledHosts'), { n: hostIds.size }) },
            Array.from(allHosts.values()).map((host) => h('label', { key: host.id, className: 'skss-setting-check' },
              h('input', { type: 'checkbox', disabled, checked: hostIds.has(host.id), onChange: (event) => toggleHost(host, event.currentTarget.checked) }),
              h('span', null, host.label ?? host.id),
              h('code', { className: 'skss-small' }, host.path))),
            h('p', { className: 'skss-small' }, t('configAgentsHint'))),
          h(SettingGroup, { title: 'gitAutoSettings', icon: 'branch',
            summary: draft.git.autoPullEnabled ? interpolate(t('autoEnabled'), { n: draft.git.intervalMinutes }) : t('configAutoOffState') },
            h('label', { className: 'skss-setting-check' }, h('input', { type: 'checkbox', checked: draft.git.autoPullEnabled, disabled,
              onChange: (event) => updateGit({ autoPullEnabled: event.currentTarget.checked }) }), t('configAutoToggle')),
            h(SettingInput, { label: 'intervalMinutesLabel', hint: 'intervalHelp', type: 'number', min: 30, max: 1440,
              disabled: disabled || !draft.git.autoPullEnabled, value: draft.git.intervalMinutes ?? '',
              onChange: (event) => updateGit({ intervalMinutes: event.currentTarget.value === '' ? '' : Number(event.currentTarget.value) }) }),
            h(SettingInput, { label: 'configRepo', hint: 'remoteHelp', value: draft.git.remoteUrl ?? '', placeholder: t('useRepoRemote'), disabled,
              onChange: (event) => updateGit({ remoteUrl: event.currentTarget.value }) })),
          h(SettingGroup, { title: 'configIgnore', icon: 'info', summary: interpolate(t('ruleCount'), { n: rules.length }) },
            h('p', { className: 'skss-small' }, t('ignoreHelp')),
            rules.map((rule, index) => h('div', { className: 'skss-ignore-rule', key: index },
              h(SettingInput, { label: 'configIgnoreName', value: rule.name, disabled,
                onChange: (event) => updateRule(index, { name: event.currentTarget.value }) }),
              h('div', { className: 'skss-setting-checks', role: 'group', 'aria-label': t('hostFilter') },
                h('label', null, h('input', { type: 'radio', name: ruleId + '-' + index, checked: !rule.hosts?.length, disabled,
                  onChange: () => updateRule(index, { hosts: [] }) }), t('configIgnoreAllHosts'))),
              h('div', { className: 'skss-setting-checks' }, [...hostIds].map((id) => h('label', { key: id },
                h('input', { type: 'checkbox', checked: rule.hosts?.includes(id) ?? false, disabled,
                  onChange: (event) => toggleRuleHost(index, id, event.currentTarget.checked) }), allHosts.get(id)?.label || id))),
              h('div', { className: 'skss-actions' }, h(Button, { label: t('configIgnoreRemove'), disabled,
                onClick: () => update({ foreignLinkIgnore: rules.filter((_, at) => at !== index) }) })))),
            h('div', null, h(Button, { icon: 'plus', label: t('configIgnoreAdd'), disabled,
              onClick: () => update({ foreignLinkIgnore: [...rules, { name: '', hosts: [] }] }) })))),
        h('div', { className: 'skss-foot' },
          h('span', { className: 'skss-small' }, t(readonly ? 'readOnly' : dirty ? 'unsaved' : 'settingsSaved')),
          h('div', { className: 'skss-actions' },
            dirty ? h(Button, { label: t('revertSettings'), disabled: saving, onClick: () => { setDraft(saved); setError(''); setNotice('') } }) : null,
            h(Button, { label: t(saving ? 'configSaving' : 'configSave'), primary: true, disabled: !dirty || disabled, onClick: save }))))
    }

    const TABS = [['local', 'localTab'], ['git', 'gitTab'], ['settings', 'settingsTab']]

    function SidebarBody() {
      const [tab, setTab] = useState('local')
      const [scope, setScope] = useState(null)
      const [detail, setDetail] = useState(null)
      const [expanded, setExpanded] = useState({})
      const [gitMode, setGitMode] = useState(null)
      const [dirty, setDirty] = useState(false)
      const [leavingFor, setLeavingFor] = useState(null)
      const [focusDirectory, setFocusDirectory] = useState(false)
      const snapshot = useStore()
      const tabs = useRef({})
      const scrollPoint = useRef(0)
      const focusLocal = useRef(null)
      const focusGit = useRef(null)
      const root = useRef(null)
      const discard = useRef(null)
      const id = React.useId()
      const working = snapshot.busy !== ''
      function navigate(next) {
        if (tab === next || working) return
        if (tab === 'settings' && dirty) { setLeavingFor(next); return }
        setTab(next)
      }
      useEffect(() => {
        if (leavingFor) discard.current?.focus()
      }, [leavingFor])
      useEffect(() => {
        if (tab !== 'local' || detail) return
        const work = root.current?.querySelector('.skss-work')
        if (work) work.scrollTop = scrollPoint.current
        if (focusLocal.current) {
          const focus = [...root.current.querySelectorAll('button')].find((button) =>
            (button.getAttribute('aria-label') || button.textContent) === focusLocal.current)
          const target = focus ?? tabs.current.local
          target?.focus({ preventScroll: true })
          focusLocal.current = null
        }
      }, [tab, detail])
      const closeDetail = (restore = true) => {
        if (!restore) { scrollPoint.current = 0; focusLocal.current = null; tabs.current.local?.focus() }
        setDetail(null)
      }
      const closeGit = (restore = true) => {
        setGitMode(null)
        if (restore && focusGit.current) {
          requestAnimationFrame(() => root.current?.querySelector('.skss-section-head .skss-btn')?.focus())
        } else tabs.current.git?.focus()
      }
      const settingsBack = () => {
        setLeavingFor(null)
        requestAnimationFrame(() => tabs.current.settings?.focus())
      }
      return h('div', { className: 'skss-root', ref: root },
        h('div', { role: 'tablist', className: 'skss-tabs', 'aria-label': t('panelTitle'), inert: leavingFor ? true : undefined,
          onKeyDown: (event) => {
            const index = TABS.findIndex(([key]) => key === tab)
            const next = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[event.key]
            if (next === undefined) return
            event.preventDefault()
            const key = TABS[next][0]
            if (!(tab === 'settings' && dirty) && !working) tabs.current[key]?.focus()
            navigate(key)
          } },
        TABS.map(([key, title]) => h('button', { key, id: id + '-' + key, type: 'button', role: 'tab', 'aria-selected': tab === key,
          'aria-controls': id + '-panel', tabIndex: tab === key ? 0 : -1, ref: (node) => { tabs.current[key] = node },
          onClick: () => navigate(key) }, t(title)))),
        h('div', { className: 'skss-tabpanel', role: 'tabpanel', id: id + '-panel', 'aria-labelledby': id + '-' + tab,
          inert: leavingFor ? true : undefined },
          tab === 'local' ? h(LocalLinks, { snapshot, scope, setScope, detail, closeDetail, expanded, setExpanded,
            openDetail: (value, trigger, work) => {
              scrollPoint.current = work?.scrollTop ?? 0
              focusLocal.current = trigger.getAttribute('aria-label') || trigger.textContent
              setDetail(value)
            },
            openSettings: () => { setFocusDirectory(true); navigate('settings') } })
            : tab === 'git' ? h(GitPage, { snapshot, mode: gitMode, returnToChanges: closeGit,
              navigate: (mode, trigger) => { focusGit.current = Boolean(trigger); setGitMode(mode) } })
            : h(SettingsBody, { onDirty: setDirty, focusDirectory, onDirectoryFocused: () => setFocusDirectory(false) })),
        leavingFor ? h('div', { className: 'skss-discard', role: 'alertdialog', 'aria-label': t('unsaved'),
          onKeyDown: (event) => {
            if (event.key === 'Escape') { event.stopPropagation(); settingsBack() }
          } },
          h('div', { className: 'skss-confirm' }, h('h3', null, t('unsaved')), h('p', null, t('leaveHint')),
            h('div', { className: 'skss-actions' },
              h('button', { className: 'skss-btn', type: 'button', ref: discard, onClick: settingsBack }, t('cancel')),
              h(Button, { label: t('discardLeave'), primary: true, onClick: () => {
                setDirty(false)
                setTab(leavingFor)
                setLeavingFor(null)
                requestAnimationFrame(() => tabs.current[leavingFor]?.focus())
              } })))) : null)
    }

    return {
      name: 'dsh-skill-sync',
      inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        appCtx = ctx
        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-plugin-css', CSS_NS)
          style.textContent = CSS
          document.head.appendChild(style)
          return () => {
            if (style.parentNode !== null) style.parentNode.removeChild(style)
          }
        }, 'dsh-skill-sync: styles')
        ctx.effect(() => ctx.locale.register(NS, DICT), 'dsh-skill-sync: dictionaries')
        t = ctx.locale.bind(NS)

        // 第一阶段：声明右侧栏 tab 类型；openTab 接收 kind，而不是 id。
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          priority: 'extension',
          keepMounted: true,
          title: () => t('panelTitle'),
          guide: [{
            id: 'issues',
            order: 30,
            title: () => t('panelTitle'),
            description: () => t('guideDescription'),
          }],
        }), 'dsh-skill-sync: sidebar tab type')

        // 第二阶段：正文注册 key 必须等于第一阶段的 id。
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          locale: NS,
        }, SidebarBody)), 'dsh-skill-sync: sidebar tab body')

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: TAB_ID,
          order: 40,
          label: () => t('settingsSection'),
          locale: NS,
        }, () => h('div', { className: 'skss-root skss-host-settings' }, h(SettingsBody, { onBack: openSidebar }))))

        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'skill-sync-chip',
          order: 1,
          locale: NS,
        }, Chip))
      },
    }
  },
})
