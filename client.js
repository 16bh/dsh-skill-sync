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
    const { useState, useEffect, useCallback } = React

    const NS = 'skill-sync'
    const ROUTE = '/dsh-skill-sync'
    const POLL_MS = 30000
    // 成功提示是操作反馈，不是常驻状态：挂 10 秒就收起，
    // 否则修完一轮之后面板上会一直留着「已处理 1 项」这类过期文案。
    const NOTICE_MS = 10000
    // 仅本地预览页使用：window.__SKSS_PREVIEW__ 注入的设置页快照，正式运行时为 undefined。
    const settingsPreview = typeof window === 'undefined' ? undefined : window.__SKSS_PREVIEW__

    const DICT = {
      zh: {
        label: 'Skill 同步',
        chipLabel: 'Skill 同步',
        chipTitle: '查看 Skill 同步状态',
        panelTitle: 'Skill 同步',
        guideDescription: '查看并处理三端 Skill 链接问题',
        settingsSection: 'Skill 同步',
        entrySettings: '打开设置',
        entryDismiss: '收起这行提示',
        refresh: '刷新',
        scanning: '正在扫描…',
        failed: '读取失败：{error}',
        never: '从未',
        allNormal: '全部正常',
        allClean: '三端链接一致，无需处理',
        settingsTitle: 'Skill 同步',
        configSsot: 'Skills 目录（唯一实体）',
        configSsotHint: '所有 skill 实体都放在这里，各 Agent 目录只是指向它的软链。支持 ~ 开头。',
        configRepo: 'Git 仓库地址',
        configRepoHint: '留空则沿用 Skills 目录里已有的 origin；填写后会先对齐本地远端再拉取。',
        configAuto: '自动拉取',
        configAutoHint: '开启后由 DSH 进程按间隔自动 git pull；关掉只是不定时拉，面板里仍可手动同步。仓库地址也放在这一段，保存后一起生效。',
        configAutoToggle: '定时自动拉取',
        configAutoOffState: '已关闭',
        configInterval: '拉取间隔',
        configIntervalUnit: '分钟',
        configIntervalHint: '范围 30–1440 分钟；保存后立即生效，不用重启。',
        configAgents: '同步到哪些 Agent',
        configAgentsHint: '勾选即启用；取消勾选后该端不再参与同步，已有软链不会自动删除。',
        configAgentsMore: '后续新增的 Agent 会出现在这个列表里。',
        configIgnore: '忽略的外部链接',
        configIgnoreHint: '给其他工具自己维护的 skill 链接放行，例如安装器建在宿主目录里的链接。命中的条目归入「已忽略」，不计提醒也不会被改动。只对外部链接生效，断链和同名冲突照常报告。',
        configIgnoreName: '条目名',
        configIgnoreHosts: '右边每行选一个 Agent；点 + 再加一行，选多个表示这几端都忽略。',
        configIgnoreAllHosts: '所有 Agent',
        configIgnoreEmpty: '没有需要忽略的外部链接',
        configIgnoreAdd: '添加一条',
        configIgnoreRemove: '删除',
        configIgnoreAddHost: '再加一个 Agent',
        configSave: '保存',
        configSaving: '保存中…',
        configReload: '重新读取',
        configLoading: '正在读取配置…',
        configSaved: '已保存，新的配置已经生效。',
        configEmptyEmpty: '没有读到任何配置（返回了空对象），点重新读取再试',
        configReadonly: '当前配置由宿主内联提供：这里的改动不会落盘，要修改请改 {file}，并让插件配置的 configPath 指向它（CLI 用 --config 指定同一个文件）。',
        configLoadFailed: '读取配置失败',
        configSaveFailed: '保存失败',
        openSettings: '打开设置',
        backToIssues: '返回问题列表',
        summaryIssues: '{n} 个问题待处理',
        summaryWarnings: '{n} 个提醒待处理',
        ssot: 'SSOT',
        entityCount: '{n} 个实体',
        issueList: '问题列表',
        noIssues: '当前没有需要处理的问题',
        ignoredLine: '已忽略 {n} 条：{names}',
        ignoredNone: '已忽略 0 条',
        host: '宿主：{host}',
        applyAll: '一键全部修复',
        applying: '处理中…',
        fixing: '修复中…',
        applyFixable: '一键修复 {n} 项',
        nothingToFix: '没有可自动修复的问题',
        applied: '已处理 {n} 项',
        nothingToApply: '没有可修复的问题',
        applyFailed: '处理失败：{error}',
        noAction: '需手动处理',
        lastSync: '上次同步：{value}',
        autoSync: '自动拉取：{value}',
        autoEnabled: '每 {n} 分钟',
        autoDisabled: '已关闭',
        actionMissing: '补建链接',
        actionBroken: '修好链接',
        actionDeadLink: '删除死链',
        actionMismatch: '改指向 SSOT',
        actionOrphan: '收进 SSOT',
        actionConflict: '用 SSOT 覆盖',
        categoryMissing: '缺链接',
        categoryBroken: '链接已断',
        categoryMismatch: '指向别处',
        categoryForeign: '外部链接',
        categoryOrphan: '多出来的目录',
        categoryConflict: '同名冲突',
        categoryInvalid: '技能不完整',
        categoryUnsupported: '不支持的文件',
        categoryPermission: '权限不足',
        categoryScan: '扫描出错',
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
        freshUpToDate: 'SSOT 与远端一致',
        freshBehind: '远端有新提交，落后 {n} 个，建议同步',
        freshAhead: '本地领先远端 {n} 个提交，尚未推送',
        freshDiverged: '本地与远端已分叉（领先 {ahead} / 落后 {behind}）',
        freshDirty: 'SSOT 工作树有 {n} 项未提交改动',
        freshBranch: '当前分支 {branch} 与期望不符',
        freshCheckedAt: '上次检查：{value}',
        freshNeverPulled: '尚未联网检查，落后情况基于本地缓存',
        freshFetchFailed: '联网检查失败（{error}），下面是上次缓存的结果',
        checkRemote: '检查更新',
        checking: '检查中…',
        syncNow: '立即同步',
        syncing: '同步中…',
        syncedNotice: '已同步，拉到了新提交',
        upToDateNotice: '已同步，本来就是最新',
        syncHint: '落后时可以直接拉一次，用的是 --ff-only，工作树有改动会被拒绝。',
        freshDirtyHint: '需手动提交后才能恢复自动拉取：跟踪文件有未提交改动时，定时拉取会被拒绝。',
        freshAheadHint: '这些提交还没推上去：下次提交改动时会一并推送。',
        gitChanges: '未提交改动 {n} 项',
        gitView: '查看改动',
        gitHide: '收起改动',
        gitLoading: '正在读取改动…',
        gitLoadFailed: '读取改动失败：{error}',
        gitUntrackedNote: '{n} 个未跟踪文件不出现在 diff 里',
        gitTruncated: '改动过大，只显示了前面一段',
        gitMessage: '提交信息',
        gitCommitting: '提交并推送中…',
        gitCommitAndPush: '提交并推送',
        gitSelectAll: '全选',
        gitSelectNone: '全不选',
        gitNoSelection: '至少勾选一个文件',
        gitNoUpstream: '当前分支没有上游，提交后就推不出去；先在终端设一次上游再提交。',
        gitStagedNote: '暂存区已有内容时会被拒绝，避免把别的改动一起提交。',
        committedNotice: '已提交 {short}',
        pushedNotice: '已推送 {n} 个提交',
      },
      en: {
        label: 'Skill Sync',
        chipLabel: 'Skill Sync',
        chipTitle: 'View Skill Sync status',
        panelTitle: 'Skill Sync',
        guideDescription: 'Review and fix Skill links across hosts',
        settingsSection: 'Skill Sync',
        entrySettings: 'Open settings',
        entryDismiss: 'Hide this hint',
        refresh: 'Refresh',
        scanning: 'Scanning…',
        failed: 'Read failed: {error}',
        never: 'Never',
        allNormal: 'Everything is normal',
        allClean: 'All three hosts are consistent',
        settingsTitle: 'Skill sync',
        configSsot: 'Skills directory (single source)',
        configSsotHint: 'Every skill entity lives here; agent directories only link to it. ~ is allowed.',
        configRepo: 'Git remote',
        configRepoHint: 'Leave empty to keep the existing origin of the skills directory; when set, the local remote is aligned before pulling.',
        configAuto: 'Auto pull',
        configAutoHint: 'When on, the DSH process pulls on a schedule. Turning it off only stops the timer; the panel can still sync manually. The git remote lives in this section too and is saved together.',
        configAutoToggle: 'Pull on a schedule',
        configAutoOffState: 'off',
        configInterval: 'Interval',
        configIntervalUnit: 'min',
        configIntervalHint: 'Between 30 and 1440 minutes. Takes effect right after saving, no restart needed.',
        configAgents: 'Agents to sync',
        configAgentsHint: 'Checked means enabled. Unchecking stops syncing that agent; existing links are not removed.',
        configAgentsMore: 'Agents added later will show up in this list.',
        configIgnore: 'Ignored external links',
        configIgnoreHint: 'Allow links that other tools maintain themselves, such as skills a installer links into agent directories. Matched entries are marked ignored: no warning, never changed. Only external links are covered; broken links and name conflicts are still reported.',
        configIgnoreName: 'Entry name',
        configIgnoreHosts: 'Each row picks one agent; press + to add another row and ignore several agents.',
        configIgnoreAllHosts: 'All agents',
        configIgnoreEmpty: 'No external links are ignored',
        configIgnoreAdd: 'Add one',
        configIgnoreRemove: 'Delete',
        configIgnoreAddHost: 'Add another agent',
        configSave: 'Save',
        configSaving: 'Saving…',
        configReload: 'Reload',
        configLoading: 'Loading configuration…',
        configSaved: 'Saved. The new configuration is active.',
        configEmptyEmpty: 'Configuration came back empty; try reloading',
        configReadonly: 'This configuration is inlined by the host: edits here are not saved. Change {file} instead and point the plugin configPath (or CLI --config) at it.',
        configLoadFailed: 'Failed to load configuration',
        configSaveFailed: 'Failed to save',
        openSettings: 'Open settings',
        backToIssues: 'Back to issues',
        summaryIssues: '{n} issues need attention',
        summaryWarnings: '{n} warnings need attention',
        ssot: 'SSOT',
        entityCount: '{n} entities',
        issueList: 'Issues',
        noIssues: 'No issues need attention',
        ignoredLine: 'Ignored {n}: {names}',
        ignoredNone: 'Nothing ignored',
        host: 'Host: {host}',
        applyAll: 'Fix all issues',
        applying: 'Working…',
        fixing: 'Fixing…',
        applyFixable: 'Fix {n} item(s)',
        nothingToFix: 'Nothing to fix automatically',
        applied: 'Fixed {n} issues',
        nothingToApply: 'There are no fixable issues',
        applyFailed: 'Fix failed: {error}',
        noAction: 'Manual action needed',
        lastSync: 'Last sync: {value}',
        autoSync: 'Auto pull: {value}',
        autoEnabled: 'every {n} min',
        autoDisabled: 'off',
        actionMissing: 'Create link',
        actionBroken: 'Repair link',
        actionDeadLink: 'Delete dead link',
        actionMismatch: 'Point to SSOT',
        actionOrphan: 'Adopt into SSOT',
        actionConflict: 'Use SSOT copy',
        categoryMissing: 'Missing link',
        categoryBroken: 'Link is broken',
        categoryMismatch: 'Wrong target',
        categoryForeign: 'External link',
        categoryOrphan: 'Extra directory',
        categoryConflict: 'Name conflict',
        categoryInvalid: 'Incomplete skill',
        categoryUnsupported: 'Unsupported file',
        categoryPermission: 'Permission denied',
        categoryScan: 'Scan error',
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
        freshUpToDate: 'SSOT matches the remote',
        freshBehind: '{n} commit(s) behind the remote; sync recommended',
        freshAhead: '{n} local commit(s) not yet pushed',
        freshDiverged: 'Local and remote diverged (ahead {ahead} / behind {behind})',
        freshDirty: '{n} uncommitted change(s) in the SSOT working tree',
        freshBranch: 'Branch {branch} does not match the expected one',
        freshCheckedAt: 'Last checked: {value}',
        freshNeverPulled: 'Not checked online yet; behind-count is from the local cache',
        freshFetchFailed: 'Online check failed ({error}); showing the cached result',
        checkRemote: 'Check',
        checking: 'Checking…',
        syncNow: 'Sync now',
        syncing: 'Syncing…',
        syncedNotice: 'Synced: new commits pulled',
        upToDateNotice: 'Synced: already up to date',
        syncHint: 'Pulls with --ff-only; a dirty working tree is refused instead of merged.',
        freshDirtyHint: 'Commit to resume auto pull: the scheduled pull is refused while tracked files have uncommitted changes.',
        freshAheadHint: 'These commits are not pushed yet; the next commit sends them along.',
        gitChanges: '{n} uncommitted change(s)',
        gitView: 'View changes',
        gitHide: 'Hide changes',
        gitLoading: 'Reading changes…',
        gitLoadFailed: 'Could not read changes: {error}',
        gitUntrackedNote: '{n} untracked file(s) are not part of the diff',
        gitTruncated: 'Large diff; showing the beginning only',
        gitMessage: 'Commit message',
        gitCommitting: 'Committing and pushing…',
        gitCommitAndPush: 'Commit and push',
        gitSelectAll: 'All',
        gitSelectNone: 'None',
        gitNoSelection: 'Select at least one file',
        gitNoUpstream: 'This branch has no upstream, so the commit could not be pushed; set one in a terminal first.',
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
.skss-shell{display:flex;flex-direction:column;height:100%;min-height:0}
.skss-shell>.skss-root{flex:1 1 auto}
.skss-entry{display:flex;align-items:center;gap:8px;flex:0 0 auto;margin:10px 18px 0;padding:6px 8px 6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.skss-entry-link{flex:1 1 auto;min-width:0;padding:0;border:0;background:none;font:inherit;font-size:12px;font-weight:600;text-align:left;color:var(--dsw-alias-brand-primary,#4a6cf7);cursor:pointer}
.skss-entry-link:hover{text-decoration:underline}
.skss-entry-close{flex:0 0 auto;width:20px;height:20px;padding:0;border:0;border-radius:4px;background:none;color:var(--dsw-alias-label-tertiary);font-size:14px;line-height:20px;cursor:pointer}
.skss-entry-close:hover{background:var(--dsw-alias-bg-layer-2)}
.skss-root{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;padding:16px 18px 14px;gap:12px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:18px}
.skss-header{flex:0 0 auto;display:flex;flex-direction:column;gap:7px}
.skss-header-top{display:flex;align-items:flex-start;gap:10px}
.skss-summary{font-size:20px;line-height:26px;font-weight:650}
.skss-summary[data-tone=high]{color:var(--dsw-alias-state-error-primary)}
.skss-summary[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}
.skss-summary[data-tone=clean]{color:var(--dsw-alias-state-success-primary)}
.skss-header-spacer{flex:1 1 auto}
.skss-meta{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);word-break:break-all}
.skss-clean{font-size:12px;color:var(--dsw-alias-state-success-primary)}
.skss-refresh{flex:0 0 auto;height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.skss-refresh:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.skss-refresh:disabled{opacity:.5;cursor:default}
.skss-note{flex:0 0 auto;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:17px}
.skss-note[data-tone=error]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.skss-note[data-tone=success]{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.skss-list-wrap{display:flex;flex:1 1 auto;min-height:0;flex-direction:column;gap:6px}
.skss-list-title{flex:0 0 auto;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}.skss-ignored-line{flex:0 0 auto;margin-top:-2px;font-size:12px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
.skss-list{flex:1 1 auto;min-height:0;overflow:auto;padding-right:2px}
.skss-empty{padding:18px 0;color:var(--dsw-alias-label-tertiary);font-size:12px}
.skss-issue{display:flex;align-items:center;gap:10px;min-width:0;margin-bottom:7px;padding:9px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.skss-issue[data-severity=high]{border-left:3px solid var(--dsw-alias-state-error-primary)}
.skss-issue[data-severity=warn]{border-left:3px solid var(--dsw-alias-state-warn-primary)}
.skss-issue:hover{background:var(--dsw-alias-interactive-bg-hover)}
.skss-issue-main{flex:1 1 auto;min-width:0}
.skss-issue-title{display:flex;align-items:center;gap:6px;min-width:0;font-size:13px;line-height:18px;font-weight:600}
.skss-issue-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.skss-tag{flex:0 0 auto;padding:1px 6px;border:1px solid currentColor;border-radius:9px;font-size:10px;line-height:14px;font-weight:500;white-space:nowrap}
.skss-tag[data-tone=high]{color:var(--dsw-alias-state-error-primary)}
.skss-tag[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}
.skss-issue-description{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:17px;word-break:break-word}
.skss-issue-host{margin-top:2px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:15px}
.skss-action{flex:0 0 auto;min-height:27px;padding:3px 9px;border:1px solid var(--dsw-alias-border-l3);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap}
.skss-action:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.skss-action:disabled{opacity:.5;cursor:default}
.skss-footer{flex:0 0 auto;display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1)}
.skss-primary{width:100%;min-height:32px;padding:5px 12px;border:0;border-radius:7px;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-on-color);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.skss-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
.skss-primary:disabled{opacity:.5;cursor:default}
.skss-fresh{display:flex;flex-direction:column;gap:1px;padding:6px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-1);font-size:11px;line-height:16px}
.skss-fresh-top{display:flex;align-items:center;gap:8px}
.skss-fresh-actions{display:flex;align-items:center;gap:6px;margin-left:auto;flex-shrink:0}
.skss-fresh-btn{margin-left:auto;flex-shrink:0;padding:0 6px;height:18px;border-radius:4px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;cursor:pointer}
.skss-fresh-btn:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.skss-fresh-btn:disabled{opacity:.5;cursor:default}
.skss-fresh-btn[data-primary="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.skss-fresh[data-tone=warn]{border-left:2px solid var(--dsw-alias-state-warn-primary)}
.skss-fresh[data-tone=success]{border-left:2px solid var(--dsw-alias-state-success-primary)}
.skss-fresh-text{color:var(--dsw-alias-label-secondary)}
.skss-fresh[data-tone=warn] .skss-fresh-text{color:var(--dsw-alias-state-warn-primary)}
.skss-fresh-commit{color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.skss-fresh-hint{color:var(--dsw-alias-label-quaternary)}
.skss-git{display:flex;flex-direction:column;gap:6px;margin-top:6px;padding-top:6px;border-top:1px dashed var(--dsw-alias-border-l1)}
.skss-git-bar{display:flex;align-items:center;gap:6px;min-width:0}
.skss-git-count{flex:1 1 auto;min-width:0;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.skss-git-files{display:flex;flex-direction:column;gap:1px;max-height:120px;overflow:auto}
.skss-git-file{display:flex;align-items:baseline;gap:6px;min-width:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.skss-git-file input{margin:0;flex:0 0 auto;align-self:center}
.skss-git-code{flex:0 0 auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;color:var(--dsw-alias-label-tertiary)}
.skss-git-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.skss-git-patch{max-height:200px;overflow:auto;margin:0;padding:6px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:15px;white-space:pre;color:var(--dsw-alias-label-secondary)}
.skss-git-input{width:100%;box-sizing:border-box;height:26px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:11px}
.skss-git-input:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.skss-git-actions{display:flex;gap:6px}.skss-git-actions .skss-fresh-btn{margin-left:0;height:22px;padding:0 10px}
.skss-git-note{color:var(--dsw-alias-label-quaternary);font-size:11px;line-height:15px;word-break:break-word}
.skss-footer-meta{display:flex;justify-content:space-between;gap:8px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:15px;word-break:break-word}
.skss-chip{position:relative;display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap}
.skss-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.skss-badge{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--dsw-alias-state-error-primary);color:#fff;font-size:10px;font-weight:650;line-height:1}
.skss-settings{display:flex;flex-direction:column;gap:20px;padding:16px;max-width:640px}
.skss-field-group{display:flex;flex-direction:column;gap:6px}.skss-field-group:not([open])>:not(summary){display:none}
.skss-field-title{margin:0;font-size:13px;font-weight:650;color:var(--dsw-alias-label-primary)}
.skss-field-hint{margin:0;font-size:12px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
.skss-input{width:100%;box-sizing:border-box;height:32px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}
.skss-input:focus{outline:none;border-color:var(--dsw-alias-border-l1)}
.skss-input:disabled{opacity:.6}
.skss-agent-list{display:flex;flex-direction:column;gap:6px}
.skss-inline-field{display:flex;align-items:center;gap:8px;margin-top:6px}
.skss-inline-label{font-size:12px;color:var(--dsw-alias-label-secondary)}
.skss-input-num{width:88px}
.skss-agent{display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;font-size:12px;cursor:pointer}
.skss-agent[data-on="true"]{border-color:var(--dsw-alias-border-l1)}
.skss-agent-name{font-weight:600;color:var(--dsw-alias-label-primary);min-width:56px}
.skss-agent-path{margin-left:auto;color:var(--dsw-alias-label-tertiary);font-size:11px;word-break:break-all}
.skss-collapse{display:block}.skss-collapse>summary{cursor:pointer;display:flex;align-items:center;gap:6px;list-style:none}.skss-collapse>summary::-webkit-details-marker{display:none}.skss-collapse>summary::before{content:'▸';display:inline-block;width:10px;font-size:10px;color:var(--dsw-alias-label-tertiary);transition:transform .12s}.skss-collapse[open]>summary::before{transform:rotate(90deg)}.skss-collapse>summary:focus-visible{outline:2px solid var(--dsw-alias-border-l1);outline-offset:2px;border-radius:4px}.skss-ignore-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 6px}.skss-ignore-name{flex:1 1 100%;min-width:0;height:28px}.skss-ignore-hosts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;flex:1 1 auto;min-width:0}
.skss-add-btn{flex:0 0 auto;height:28px;padding:0 12px;border:1px dashed var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;font-weight:600;line-height:1;cursor:pointer}
.skss-add-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.skss-add-btn:disabled{opacity:.6;cursor:default}
.skss-ignore-hosts .skss-input{flex:0 0 auto;width:auto;min-width:104px;height:28px;padding:0 6px}.skss-ignore-empty{font-size:12px;line-height:17px;color:var(--dsw-alias-label-tertiary)}.skss-text-btn{flex:0 0 auto;padding:0 8px;height:24px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer}.skss-text-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.skss-text-btn:disabled{opacity:.6;cursor:default}.skss-settings-footer{display:flex;gap:8px;align-items:center}
.skss-icon-btn{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;line-height:1;cursor:pointer}
.skss-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.skss-icon-btn:focus-visible{outline:2px solid var(--dsw-alias-border-l1);outline-offset:1px}
.skss-icon-btn svg{display:block}
.skss-settings-head{display:flex;align-items:center;gap:8px}
.skss-settings-title{font-size:13px;font-weight:650;color:var(--dsw-alias-label-primary)}
@media (max-width:420px){.skss-root{padding-left:12px;padding-right:12px}.skss-issue{align-items:flex-start;flex-wrap:wrap}.skss-action{margin-left:auto}.skss-footer-meta{flex-direction:column;gap:1px}}
`

    let appCtx = null
    let t = (key) => key

    function apiUrl(path) {
      const base = new URL(document.baseURI)
      return new URL(ROUTE + path, base.origin).href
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
        throw new Error(detail || `HTTP ${String(response.status)}`)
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
        if (remoteInFlight) return
        remoteInFlight = true
        // 手动刷新是重新读取现场，上一轮的「已处理 N 项」到此为止。
        appliedTotal = 0
        clearNoticeTimer()
        emit({ fetching: true, notice: null })
        try {
          const data = await request('/status?fetch=1')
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
        if (snapshot.syncing) return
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
        if (snapshot.busy !== '') return
        clearNoticeTimer()
        emit({ busy: 'commit', error: '', errorKind: '', notice: null })
        try {
          const outcome = await request('/git/commit', { confirm: true, files: body.files, message: body.message })
          const short = outcome.commit?.short || ''
          const pushed = await request('/git/push', { confirm: true })
          setNotice({ kind: 'pushed', n: pushed.pushed ?? 0, short }, { busy: '' })
        } catch (error) {
          emit({ busy: '', error: messageOf(error), errorKind: 'action' })
        }
        await refresh()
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

      async function apply(body, key = '') {
        if (snapshot.busy !== '') return
        clearNoticeTimer()
        emit({
          busy: key !== '' ? key : (body.kind === 'links' && body.name === undefined ? 'all' : `${body.kind}:${body.name || ''}`),
          error: '',
          errorKind: '',
          notice: null,
        })
        try {
          const outcome = await request('/apply', body)
          const count = outcome.applied || 0
          if (outcome.noop !== true) appliedTotal += count
          setNotice({ kind: outcome.noop ? 'noop' : 'applied', count, total: appliedTotal }, { busy: '' })
          void refresh()
        } catch (error) {
          emit({ busy: '', error: messageOf(error), errorKind: 'action' })
        }
      }

      /**
       * 单行按钮只处理这一行：links 用 name+host 把范围收窄到该宿主上的这一个 skill。
       * 以前这里发的是不带 name 的 kind:'links'，等价于全量同步，点一条会顺带改掉所有能改的。
       */
      function applyIssue(issue) {
        if (!canApplyIssue(issue)) return
        const body = issue.category === 'entity-orphan'
          ? { kind: 'adopt', name: issue.name, host: issue.hostId, confirm: true }
          : issue.category === 'entity-conflict'
            ? { kind: 'conflict', name: issue.name, host: issue.hostId, confirm: true }
            : { kind: 'links', name: issue.name, host: issue.hostId, confirm: true }
        // busy 用这一行的 key，行内按钮才能显示「修复中…」，也避免点一行时整列都像在忙。
        void apply(body, issue.key)
      }

      function applyAll() {
        void apply({ kind: 'links', confirm: true })
      }

      return { subscribe, snapshot: () => snapshot, refresh, refreshRemote, syncNow, commit, applyIssue, applyAll }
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
      const ssotIssues = (Array.isArray(data.ssot?.invalid) ? data.ssot.invalid : []).map((name, index) => ({
        name,
        category: 'invalid-skill',
        action: null,
        hostId: 'ssot',
        hostLabel: 'SSOT',
        key: `ssot/${name}/${index}`,
      }))
      return hostIssues.concat(ssotIssues)
        .sort((a, b) => {
          const severity = (severityOf(a.category) === 'high' ? 0 : 1) - (severityOf(b.category) === 'high' ? 0 : 1)
          if (severity !== 0) return severity
          return `${a.name}/${a.hostLabel}`.localeCompare(`${b.name}/${b.hostLabel}`)
        })
    }

    function actionFor(issue) {
      if ((issue.category === 'missing' || issue.category === 'broken' || issue.category === 'target-mismatch') && !canApplyIssue(issue)) {
        return { label: t('noAction'), enabled: false }
      }
      if (issue.category === 'missing') return { label: t('actionMissing'), enabled: canApplyIssue(issue) }
      if (issue.category === 'broken') return {
        label: issue.action === 'remove-link' ? t('actionDeadLink') : t('actionBroken'),
        enabled: canApplyIssue(issue),
      }
      if (issue.category === 'target-mismatch') return { label: t('actionMismatch'), enabled: canApplyIssue(issue) }
      if (issue.category === 'entity-orphan') return { label: t('actionOrphan'), enabled: true }
      if (issue.category === 'entity-conflict') return { label: t('actionConflict'), enabled: true }
      return { label: t('noAction'), enabled: false }
    }

    function canApplyIssue(issue) {
      if (issue.category === 'entity-orphan' || issue.category === 'entity-conflict') return true
      return issue.action === 'create-link' || issue.action === 'repair-link' || issue.action === 'remove-link'
    }

    function IssueRow({ issue, busy }) {
      const action = actionFor(issue)
      const labelKey = CATEGORY_EXPLANATION[issue.reason] || CATEGORY_EXPLANATION[issue.category]
      const explanation = labelKey ? interpolate(t(labelKey), { host: issue.hostLabel }) : t('noAction')
      const busyHere = busy !== '' && busy === issue.key
      return h('div', {
        className: 'skss-issue',
        'data-severity': severityOf(issue.category),
        onClick: action.enabled ? () => store.applyIssue(issue) : undefined,
      },
        h('div', { className: 'skss-issue-main' },
          h('div', { className: 'skss-issue-title' },
            h('span', { className: 'skss-issue-name', title: issue.name }, issue.name),
            h('span', { className: 'skss-tag', 'data-tone': severityOf(issue.category) }, categoryLabel(issue.category))),
          h('div', { className: 'skss-issue-description' }, explanation),
          h('div', { className: 'skss-issue-host' }, interpolate(t('host'), { host: issue.hostLabel }))),
        h('button', {
          type: 'button',
          className: 'skss-action',
          'data-primary': action.enabled ? 'true' : 'false',
          disabled: busy !== '' || !action.enabled,
          onClick: (event) => { event.stopPropagation(); store.applyIssue(issue) },
        }, busyHere ? t('fixing') : action.label))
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

    function formatLastSync(data) {
      const last = data?.sync?.lastAttempt
      return last?.startedAt || t('never')
    }

    /**
     * SSOT 仓库相对上次拉取的落后情况。behind/ahead 是基于本地缓存的 upstream ref，
     * 不联网，所以文案必须说清「这是上次拉取时的判断」，不能说成远端实时状态。
     */
    function freshnessOf(git) {
      if (git === null || git === undefined || git.isRepo === false) return null
      if (git.dirty === true) return { key: 'freshDirty', tone: 'warn', vars: { n: git.changes?.length ?? 0 } }
      if (git.diverged === true) return { key: 'freshDiverged', tone: 'warn', vars: { ahead: git.ahead ?? 0, behind: git.behind ?? 0 } }
      if (git.needsPull === true) return { key: 'freshBehind', tone: 'warn', vars: { n: git.behind ?? 0 } }
      if (git.ahead !== null && git.ahead !== undefined && git.ahead > 0) return { key: 'freshAhead', tone: 'warn', vars: { n: git.ahead } }
      if (git.branchMatches === false) return { key: 'freshBranch', tone: 'warn', vars: { branch: git.branch ?? '-' } }
      return { key: 'freshUpToDate', tone: 'success', vars: {} }
    }

    /** 只在确实落后时才出现「立即同步」：能拉就拉，不能拉的时候按钮没有意义。 */
    function FreshnessBar({ git, sync, fetching, syncing, busy, onCheck, onSync, onCommit }) {
      const fresh = freshnessOf(git)
      if (fresh === null) return null
      const fetch = sync?.fetch ?? null
      const canSync = git.needsPull === true && typeof onSync === 'function'
      const dirty = git.dirty === true
      // ahead 为 null 表示还没有 upstream：那时推送不知道要推到哪，所以只提示不承诺。
      const aheadLocal = git.detached !== true && typeof git.ahead === 'number' && git.ahead > 0
      const working = busy !== '' || syncing || fetching
      const hint = fetch?.ok === true && fetch.fetchedAt
        ? interpolate(t('freshCheckedAt'), { value: fetch.fetchedAt })
        : (fetch?.ok === false
            ? interpolate(t('freshFetchFailed'), { error: fetch.message || fetch.code || '' })
            : t('freshNeverPulled'))
      return h('div', { className: 'skss-fresh', 'data-tone': fetch?.ok === false ? 'warn' : fresh.tone },
        h('div', { className: 'skss-fresh-top' },
          h('span', { className: 'skss-fresh-text' }, interpolate(t(fresh.key), fresh.vars)),
          h('div', { className: 'skss-fresh-actions' },
            canSync
              ? h('button', {
                  type: 'button',
                  className: 'skss-fresh-btn',
                  'data-primary': 'true',
                  disabled: working,
                  onClick: () => { void onSync() },
                }, syncing ? t('syncing') : t('syncNow'))
              : null,
            h('button', {
              type: 'button',
              className: 'skss-fresh-btn',
              disabled: working,
              onClick: () => { void onCheck() },
            }, fetching ? t('checking') : t('checkRemote')))),
        git.lastCommit !== null && git.lastCommit !== undefined
          ? h('span', { className: 'skss-fresh-commit' }, `${git.lastCommit.short} · ${git.lastCommit.subject}`)
          : null,
        canSync ? h('span', { className: 'skss-fresh-hint' }, t('syncHint')) : null,
        dirty ? h('span', { className: 'skss-fresh-hint' }, t('freshDirtyHint')) : null,
        aheadLocal && !dirty ? h('span', { className: 'skss-fresh-hint' }, t('freshAheadHint')) : null,
        dirty ? h(GitChanges, { git, busy, onCommit }) : null,
        h('span', { className: 'skss-fresh-hint' }, hint))
    }

    /**
     * 未提交改动：看 diff、勾文件、改提交信息，提交并推送。
     * 收起时不发请求——轮询每 30 秒一次，没必要每轮都读一遍工作树。
     */
    function GitChanges({ git, busy, onCommit }) {
      const [open, setOpen] = useState(false)
      const [phase, setPhase] = useState('idle')
      const [failure, setFailure] = useState('')
      const [diff, setDiff] = useState(null)
      const [selected, setSelected] = useState([])
      const [message, setMessage] = useState('')

      const load = useCallback(() => {
        setPhase('loading')
        setFailure('')
        request('/git/diff').then((payload) => {
          setDiff(payload)
          setSelected((payload.files ?? []).map((file) => file.path))
          setMessage(payload.suggestedMessage || '')
          setPhase('ready')
        }).catch((error) => {
          setFailure(messageOf(error))
          setPhase('error')
        })
      }, [])

      const toggle = () => {
        const next = !open
        setOpen(next)
        if (next && phase === 'idle') load()
      }

      const files = diff?.files ?? []
      const chosen = files.filter((file) => selected.includes(file.path))
      const disabled = busy !== ''
      // 提交和推送是一个动作：没有 upstream 或 detached 时先别提交，否则提交完卡在本地推不出去。
      const noUpstream = git?.detached === true || git?.upstream === null
      const canSubmit = !disabled && !noUpstream && chosen.length > 0 && message.trim() !== ''
      const submit = () => onCommit({ files: chosen.map((file) => file.path), message: message.trim() })

      const body = []
      if (phase === 'loading') {
        body.push(h('span', { key: 'loading', className: 'skss-git-note' }, t('gitLoading')))
      }
      if (phase === 'error') {
        body.push(h('span', { key: 'error', className: 'skss-git-note' }, interpolate(t('gitLoadFailed'), { error: failure })))
      }
      if (phase === 'ready') {
        body.push(h('div', { key: 'files', className: 'skss-git-files' },
          files.map((file) => h('label', { key: file.path, className: 'skss-git-file' },
            h('input', {
              type: 'checkbox',
              checked: selected.includes(file.path),
              onChange: () => setSelected((prev) => (prev.includes(file.path)
                ? prev.filter((item) => item !== file.path)
                : prev.concat(file.path))),
            }),
            h('span', { className: 'skss-git-code' }, file.code || 'M'),
            h('span', { className: 'skss-git-path' }, file.path)))))
        if ((diff.untracked ?? []).length > 0) {
          body.push(h('span', { key: 'untracked', className: 'skss-git-note' }, interpolate(t('gitUntrackedNote'), { n: diff.untracked.length })))
        }
        body.push(h('input', {
          key: 'message',
          className: 'skss-git-input',
          value: message,
          placeholder: t('gitMessage'),
          'aria-label': t('gitMessage'),
          onChange: (event) => setMessage(event.target.value),
        }))
        body.push(h('div', { key: 'actions', className: 'skss-git-actions' },
          h('button', {
            type: 'button',
            className: 'skss-fresh-btn',
            'data-primary': 'true',
            disabled: !canSubmit,
            onClick: submit,
          }, busy === 'commit' ? t('gitCommitting') : t('gitCommitAndPush'))))
        if (noUpstream) body.push(h('span', { key: 'upstream', className: 'skss-git-note' }, t('gitNoUpstream')))
        if (chosen.length === 0) body.push(h('span', { key: 'none', className: 'skss-git-note' }, t('gitNoSelection')))
        if (typeof diff.patch === 'string' && diff.patch !== '') {
          body.push(h('pre', { key: 'patch', className: 'skss-git-patch' }, diff.patch))
        }
        if (diff.patchTruncated === true) body.push(h('span', { key: 'truncated', className: 'skss-git-note' }, t('gitTruncated')))
        body.push(h('span', { key: 'staged', className: 'skss-git-note' }, t('gitStagedNote')))
      }

      return h('div', { className: 'skss-git' },
        h('div', { className: 'skss-git-bar' },
          h('span', { className: 'skss-git-count' }, interpolate(t('gitChanges'), { n: git?.changes?.length ?? files.length })),
          h('button', { type: 'button', className: 'skss-fresh-btn', disabled, onClick: toggle },
            open ? t('gitHide') : t('gitView'))),
        ...body)
    }

    function Panel({ view = 'issues', onNav = () => {} }) {
      const snapshot = useStore()
      const data = snapshot.data
      const issues = flattenDifferences(data)
      const highCount = issues.filter((issue) => severityOf(issue.category) === 'high').length
      const fixableCount = issues.filter((issue) => actionFor(issue).enabled).length
      const tone = issues.length === 0 ? 'clean' : (highCount > 0 ? 'high' : 'warn')
      const summary = tone === 'clean'
        ? t('allNormal')
        : interpolate(t(tone === 'high' ? 'summaryIssues' : 'summaryWarnings'), { n: issues.length })
      const headline = data === null
        ? (snapshot.phase === 'error' ? interpolate(t('failed'), { error: snapshot.error }) : t('scanning'))
        : summary
      const headlineTone = data === null && snapshot.phase === 'error' ? 'high' : tone
      const sync = data?.sync || {}
      const autoValue = sync.enabled ? interpolate(t('autoEnabled'), { n: sync.intervalMinutes }) : t('autoDisabled')
      const notices = []
      if (snapshot.error !== '') notices.push(h('div', { key: 'error', className: 'skss-note', 'data-tone': 'error', role: 'alert' }, interpolate(t(snapshot.errorKind === 'action' ? 'applyFailed' : 'failed'), { error: snapshot.error })))
      if (snapshot.notice !== null) notices.push(h('div', { key: 'notice', className: 'skss-note', 'data-tone': 'success', role: 'status' }, noticeText(snapshot.notice)))

      return h('div', { className: 'skss-root' },
        h('div', { className: 'skss-header' },
          h('div', { className: 'skss-header-top' },
            h('div', { className: 'skss-summary', 'data-tone': headlineTone }, headline),
            h('span', { className: 'skss-header-spacer' }),
            h('button', {
              type: 'button',
              className: 'skss-refresh',
              disabled: snapshot.busy !== '' || snapshot.fetching,
              onClick: () => { void store.refreshRemote() },
            }, snapshot.fetching ? t('checking') : t('refresh')),
            h('button', {
              type: 'button',
              className: 'skss-icon-btn',
              title: t('openSettings'),
              'aria-label': t('openSettings'),
              onClick: () => onNav('settings'),
            }, h(GearIcon))),
          tone === 'clean' && data !== null ? h('div', { className: 'skss-clean' }, t('allClean')) : null,
          h('div', { className: 'skss-meta' }, `${t('ssot')}: ${data?.ssot?.path || '-'} · ${interpolate(t('entityCount'), { n: data?.ssot?.skills || 0 })}`),
          data === null ? null : h(FreshnessBar, {
            git: sync.git,
            sync,
            fetching: snapshot.fetching,
            syncing: snapshot.syncing,
            busy: snapshot.busy,
            onCheck: () => { void store.refreshRemote() },
            onSync: () => { void store.syncNow() },
            onCommit: (body) => { void store.commit(body) },
          })),
        ...notices,
        h('div', { className: 'skss-list-wrap' },
          h('div', { className: 'skss-list-title' }, `${t('issueList')} · ${issues.length}`),
          ignoredText(data) === '' ? null : h('div', { className: 'skss-ignored-line' }, ignoredText(data)),
          h('div', { className: 'skss-list' },
            snapshot.phase === 'error' && issues.length === 0
              ? h('div', { className: 'skss-empty' }, interpolate(t('failed'), { error: snapshot.error }))
              : data === null
                ? h('div', { className: 'skss-empty' }, t('scanning'))
                : issues.length === 0
                  ? h('div', { className: 'skss-empty' }, t('noIssues'))
                  : issues.map((issue) => h(IssueRow, { key: issue.key, issue, busy: snapshot.busy })))),
        h('div', { className: 'skss-footer' },
          h('button', {
            type: 'button',
            className: 'skss-primary',
            disabled: snapshot.busy !== '' || fixableCount === 0,
            onClick: store.applyAll,
          }, snapshot.busy === 'all'
            ? t('applying')
            : (fixableCount === 0 ? t('nothingToFix') : interpolate(t('applyFixable'), { n: fixableCount }))),
          h('div', { className: 'skss-footer-meta' },
            h('span', null, interpolate(t('lastSync'), { value: formatLastSync(data) })),
            h('span', null, interpolate(t('autoSync'), { value: autoValue })))))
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

    /** 齿轮图标：内联 SVG，描边用 currentColor，跟随宿主主题色。 */
    function GearIcon() {
      return h('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        h('circle', { cx: 12, cy: 12, r: 3 }),
        h('path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' }))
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

    // ---- 设置页 ----

    const CONFIG_URL = '/dsh-skill-sync/config'

    function linesOf(text) {
      return text.split('\n').map((line) => line.trim()).filter((line) => line !== '')
    }

    /**
     * 设置页本体。
     *
     * 这里的表单状态是本地草稿：只有点「保存」才写盘，改一半关掉不会污染现有配置。
     * 路径允许写 ~，保存时后端展开成绝对路径再回写，换台机器也能用。
     */
    /**
     * 侧边栏那份设置收在「右上角齿轮」后面，很多人找不到，所以每次打开面板在顶部放一行直达链接；
     * collapsed 由本组件维护，点过一次就把这行收起来。
     */
    function SettingsEntry({ onOpen }) {
      const [collapsed, setCollapsed] = useState(false)
      if (collapsed) return null
      return h('div', { className: 'skss-entry' },
        h('button', {
          type: 'button',
          className: 'skss-entry-link',
          onClick: () => { setCollapsed(true); onOpen() },
        }, t('entrySettings')),
        h('button', {
          type: 'button',
          className: 'skss-entry-close',
          title: t('entryDismiss'),
          'aria-label': t('entryDismiss'),
          onClick: () => setCollapsed(true),
        }, '×'))
    }

    function SettingsBody({ onBack = () => {}, configUrl = CONFIG_URL, initialConfig = null }) {
      const [draft, setDraft] = useState(null)
      const [phase, setPhase] = useState('loading')
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [saving, setSaving] = useState(false)
      const [hostPaths, setHostPaths] = useState({})
      // 宿主 id → 展示名。来自后端 knownHosts；缺省时退回 id 本身。
      const [hostLabels, setHostLabels] = useState({})
      // 保存「哪些分组被折叠了」，默认全展开；刷新面板后回到全展开。
      const [collapsed, setCollapsed] = useState({})

      const load = useCallback(() => {
        setPhase('loading')
        setError('')
        if (initialConfig !== null) {
          setDraft(initialConfig.config || initialConfig)
          // 面板接口返回的是 { ok, config, knownHosts }；宿主直传原始配置时没有 config 一层。
          const paths = Object.fromEntries((initialConfig.knownHosts || []).map((host) => [host.id, host.path]))
          // 宿主标签也来自拦截器；缺了它会直接抛 TypeError，整页白屏。
          setHostLabels({ ...Object.fromEntries((initialConfig.knownHosts || []).map((host) => [host.id, host.label || host.id])), ...paths })
          setHostPaths(paths)
          setPhase('ready')
          return
        }
        fetch(configUrl, { cache: 'no-store' })
          .then((response) => response.json())
          .then((payload) => {
            if (payload.ok !== true) {
              setError(payload.error || t('configLoadFailed'))
              setPhase('error')
              return
            }
            setDraft(payload.config)
            const paths = {}
            const labels = {}
            for (const host of payload.knownHosts || []) {
              paths[host.id] = host.path
              labels[host.id] = host.label || host.id
            }
            setHostPaths(paths)
            setHostLabels(labels)
            setPhase('ready')
          })
          .catch((cause) => {
            setError(messageOf(cause))
            setPhase('error')
          })
      }, [configUrl, initialConfig])

      useEffect(() => { load() }, [load])

      const update = (patch) => setDraft((current) => ({ ...(current || {}), ...patch }))
      const updateGit = (patch) => setDraft((current) => ({ ...(current || {}), git: { ...(current?.git || {}), ...patch } }))

      const enabledIds = new Set((draft?.hosts || []).map((host) => host.id))
      const autoPull = draft?.git?.autoPullEnabled === true
      const ignoreList = Array.isArray(draft?.foreignLinkIgnore) ? draft.foreignLinkIgnore : []
      // 只允许挂在已启用的 Agent 上：没启用的一端本来就不扫描，写了也校验不过。
      const hostIds = (draft?.hosts || []).map((host) => host.id)

      // 每条豁免就是一个「名字 + 作用于哪些宿主」；hosts 为空表示所有宿主。
      const updateIgnore = (index, patch) => setDraft((current) => {
        const list = [...(Array.isArray(current?.foreignLinkIgnore) ? current.foreignLinkIgnore : [])]
        list[index] = { ...(list[index] || { name: '' }), ...patch }
        return { ...(current || {}), foreignLinkIgnore: list }
      })
      const addIgnore = () => setDraft((current) => ({
        ...(current || {}),
        foreignLinkIgnore: [...(Array.isArray(current?.foreignLinkIgnore) ? current.foreignLinkIgnore : []), { name: '', hosts: [] }],
      }))
      const removeIgnore = (index) => setDraft((current) => ({
        ...(current || {}),
        foreignLinkIgnore: (Array.isArray(current?.foreignLinkIgnore) ? current.foreignLinkIgnore : []).filter((_, i) => i !== index),
      }))
      // 选「所有 Agent」时给每个已启用的一端各留一行，等价于把它们逐个勾上；只勾某一个就再把它改回「所有 Agent」。
      const setIgnoreSlot = (index, slot, hostId) => {
        const hosts = Array.isArray(ignoreList[index]?.hosts) ? ignoreList[index].hosts : []
        const next = [...hosts]
        next[slot] = hostId
        const compact = next.filter((id) => id !== '__all__')
        updateIgnore(index, { hosts: compact.length === hostIds.length && hostIds.every((id) => compact.includes(id)) ? [] : compact })
      }
      const slotsCount = (entry) => {
        const hosts = Array.isArray(entry?.hosts) ? entry.hosts : []
        return hosts.length === 0 ? 1 : hosts.length
      }
      const addIgnoreSlot = (index) => {
        const hosts = Array.isArray(ignoreList[index]?.hosts) ? ignoreList[index].hosts : []
        const free = hostIds.find((id) => !hosts.includes(id))
        updateIgnore(index, { hosts: [...hosts, free || hostIds[0]] })
      }
      const removeIgnoreSlot = (index, slot) => {
        const hosts = Array.isArray(ignoreList[index]?.hosts) ? ignoreList[index].hosts : []
        updateIgnore(index, { hosts: hosts.filter((_, i) => i !== slot) })
      }

      const toggleHost = (id, next) => {
        setDraft((current) => {
          if (current === null) return current
          const rest = current.hosts.filter((host) => host.id !== id)
          if (!next) return { ...current, hosts: rest }
          const known = (current.hosts || []).find((host) => host.id === id)
          const seed = known || { id, label: id, path: hostPaths[id] || `~/.${id}/skills`, extraEntries: [] }
          return { ...current, hosts: [...rest, seed].sort((a, b) => a.id.localeCompare(b.id)) }
        })
      }

      const save = () => {
        if (draft === null) return
        setSaving(true)
        setError('')
        setNotice('')
        fetch(CONFIG_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(draft),
        })
          .then((response) => response.json())
          .then((payload) => {
            if (payload.ok !== true) throw new Error(payload.error || t('configSaveFailed'))
            setDraft(payload.config)
            setNotice(t('configSaved'))
            void store.refresh()
          })
          .catch((cause) => setError(messageOf(cause)))
          .finally(() => setSaving(false))
      }

      // 读到的是空对象（接口异常 / 编辑器回传空）时别渲染成一张空表：那会让人以为配置丢了。
      if (draft !== null && Object.keys(draft).length === 0) {
        return h('div', { className: 'skss-settings' },
          h('div', { className: 'skss-note', 'data-tone': 'error', role: 'alert' }, interpolate(t('failed'), { error: t('configEmptyEmpty') })),
          h('div', { className: 'skss-settings-footer' },
            h('button', { type: 'button', className: 'skss-primary', onClick: load }, t('configReload'))))
      }
      if (phase === 'loading' && draft === null) return h('div', { className: 'skss-empty' }, t('configLoading'))
      if (phase === 'error' && draft === null) return h('div', { className: 'skss-empty' }, interpolate(t('failed'), { error }))
      // 读到的是空对象（接口异常 / 编辑器回传空）时别渲染成一张空表：那会让人以为配置丢了。
      if (draft !== null && Object.keys(draft).length === 0) {
        return h('div', { className: 'skss-settings' },
          h('div', { className: 'skss-note', 'data-tone': 'error', role: 'alert' }, interpolate(t('failed'), { error: t('configEmpty') })),
          h('div', { className: 'skss-settings-footer' },
            h('button', { type: 'button', className: 'skss-primary', onClick: load }, t('configReload'))))
      }

      const readOnly = draft === null || draft.editable === false
      // 分段渲染：日常只用其中一两段，展开状态记在本组件里，保存时会保留。
      // body 是内容节点数组，按顺序铺在标题下面。
      // options.hintAfter：说明文字排到内容之后。列表区高而窄，长说明会把控件挤出可视区，
      // 长说明的分组用它让控件先出现。
      const group = (key, title, hint, body, options) => {
        const hintNode = hint === '' ? null : h('p', { className: 'skss-field-hint' }, hint)
        const hintAfter = (options || {}).hintAfter === true
        return h('details', {
          key,
          className: 'skss-field-group skss-collapse',
          open: collapsed[key] !== true,
          // 事件回调里读不到 currentTarget，改用 target（summary 冒泡上来也行）。
          // 状态值没变就别 setState：details 的 open 一被重设就会补发 toggle，无条件写状态会自己喂自己。
          onToggle: (event) => {
            const next = !(event.target.open ?? false)
            setCollapsed((current) => ((current || {})[key] === next ? current : { ...(current || {}), [key]: next }))
          },
        },
        h('summary', { className: 'skss-field-title' }, title),
        hintAfter ? null : hintNode,
        ...(Array.isArray(body) ? body : [body]),
        hintAfter ? hintNode : null)
      }
      return h('div', { className: 'skss-settings' },
        h('div', { className: 'skss-settings-head' },
          h('button', {
            type: 'button',
            className: 'skss-icon-btn',
            title: t('backToIssues'),
            'aria-label': t('backToIssues'),
            onClick: onBack,
          }, h('svg', {
            width: 14,
            height: 14,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.8,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': 'true',
          }, h('path', { d: 'M19 12H5M12 19l-7-7 7-7' }))),
          h('span', { className: 'skss-settings-title' }, t('settingsTitle'))),
        error !== '' ? h('div', { className: 'skss-note', 'data-tone': 'error', role: 'alert' }, error) : null,
        notice !== '' ? h('div', { className: 'skss-note', 'data-tone': 'success', role: 'status' }, notice) : null,
        readOnly && draft?.editable === false
          ? h('div', { className: 'skss-note' }, interpolate(t('configReadonly'), { file: draft?.defaultFile || '~/.dsh/skill-sync.json' }))
          : null,

        group('ssot', t('configSsot'), t('configSsotHint'), [
          h('input', {
            key: 'ssot-path',
            className: 'skss-input',
            type: 'text',
            value: draft?.ssot?.path || '',
            placeholder: '~/skills',
            disabled: readOnly,
            onChange: (event) => update({ ssot: { ...(draft?.ssot || {}), path: event.target.value } }),
          }),
        ]),

        group('auto', t('configAuto'), t('configAutoHint'), [
          h('label', { key: 'auto-toggle', className: 'skss-agent', 'data-on': autoPull ? 'true' : 'false' },
            h('input', {
              type: 'checkbox',
              checked: autoPull,
              disabled: readOnly,
              onChange: (event) => updateGit({ autoPullEnabled: event.target.checked }),
            }),
            h('span', { className: 'skss-agent-name' }, t('configAutoToggle')),
            h('span', { className: 'skss-agent-path' }, autoPull
              ? interpolate(t('autoEnabled'), { n: draft?.git?.intervalMinutes ?? 60 })
              : t('configAutoOffState'))),
          h('div', { key: 'auto-interval', className: 'skss-inline-field' },
            h('span', { className: 'skss-inline-label' }, t('configInterval')),
            h('input', {
              className: 'skss-input skss-input-num',
              type: 'number',
              min: 30,
              max: 1440,
              step: 1,
              value: draft?.git?.intervalMinutes ?? 60,
              disabled: readOnly || !autoPull,
              onChange: (event) => updateGit({ intervalMinutes: event.target.value === '' ? undefined : Number(event.target.value) }),
            }),
            h('span', { className: 'skss-inline-label' }, t('configIntervalUnit'))),
          h('p', { key: 'auto-interval-hint', className: 'skss-field-hint' }, t('configIntervalHint')),
          h('div', { key: 'auto-repo', className: 'skss-inline-field' },
            h('span', { className: 'skss-inline-label' }, t('configRepo')),
            h('input', {
              className: 'skss-input',
              type: 'text',
              value: draft?.git?.remoteUrl || '',
              placeholder: 'git@example.com:team/skills.git',
              disabled: readOnly,
              onChange: (event) => updateGit({ remoteUrl: event.target.value }),
            })),
          h('p', { key: 'auto-repo-hint', className: 'skss-field-hint' }, t('configRepoHint')),
        ]),

        group('agents', t('configAgents'), t('configAgentsHint'), [
          h('div', { key: 'agent-list', className: 'skss-agent-list' },
            Object.keys(hostPaths).map((id) => {
              const checked = enabledIds.has(id)
              const hostPath = (draft?.hosts || []).find((host) => host.id === id)?.path || hostPaths[id] || ''
              return h('label', { key: id, className: 'skss-agent', 'data-on': checked ? 'true' : 'false' },
                h('input', {
                  type: 'checkbox',
                  checked,
                  disabled: readOnly,
                  onChange: (event) => toggleHost(id, event.target.checked),
                }),
                h('span', { className: 'skss-agent-name' }, id),
                h('span', { className: 'skss-agent-path' }, hostPath))
            })),
          h('p', { key: 'agent-more', className: 'skss-field-hint' }, t('configAgentsMore')),
        ]),

        // 说明文字排到内容之后：这一段说明最长，放前面会把「添加一条」推到可视区外，
        // 看起来像「这一段只有说明、什么都不能填」。
        group('ignore', t('configIgnore'), t('configIgnoreHint'), [
          h('div', { key: 'ignore-add', className: 'skss-inline-field' },
            h('button', {
              type: 'button',
              className: 'skss-add-btn',
              disabled: readOnly,
              onClick: addIgnore,
            }, `+ ${t('configIgnoreAdd')}`)),
          ignoreList.length === 0 ? null : h('p', { key: 'ignore-hosts', className: 'skss-field-hint' }, t('configIgnoreHosts')),
          ignoreList.length === 0
            ? h('p', { key: 'ignore-empty', className: 'skss-ignore-empty' }, t('configIgnoreEmpty'))
            : h('div', { key: 'ignore-list', className: 'skss-agent-list' }, ignoreList.map((entry, index) => h('div', { key: index, className: 'skss-ignore-row' },
              h('input', {
                className: 'skss-input skss-ignore-name',
                type: 'text',
                value: entry?.name || '',
                placeholder: t('configIgnoreName'),
                'aria-label': t('configIgnoreName'),
                disabled: readOnly,
                onChange: (event) => updateIgnore(index, { name: event.target.value }),
              }),
              h('div', { className: 'skss-ignore-hosts' },
                (() => {
                  const slots = (entry?.hosts || []).length === 0 ? ['__all__'] : entry.hosts
                  return slots.map((slotId, slot) => h('select', {
                    key: slot,
                    className: 'skss-input',
                    disabled: readOnly,
                    value: slotId,
                    onChange: (event) => setIgnoreSlot(index, slot, event.target.value),
                  },
                  h('option', { value: '__all__' }, t('configIgnoreAllHosts')),
                  hostIds.map((id) => h('option', { key: id, value: id }, hostLabels[id] || id))))
                })(),
                slotsCount(ignoreList[index]) < hostIds.length
                  ? h('button', {
                    type: 'button',
                    className: 'skss-text-btn',
                    disabled: readOnly || hostIds.length === 0,
                    title: t('configIgnoreAddHost'),
                    onClick: () => addIgnoreSlot(index),
                  }, '+')
                  : null,
                (ignoreList[index]?.hosts || []).length > 1
                  ? h('button', {
                    type: 'button',
                    className: 'skss-text-btn',
                    disabled: readOnly,
                    title: t('configIgnoreRemove'),
                    onClick: () => removeIgnoreSlot(index, (ignoreList[index]?.hosts || []).length - 1),
                  }, '−')
                  : null),
              h('button', {
                type: 'button',
                className: 'skss-text-btn',
                disabled: readOnly,
                title: t('configIgnoreRemove'),
                onClick: () => removeIgnore(index),
              }, t('configIgnoreRemove'))))),
          ignoreList.length === 0 ? null : h('div', { key: 'ignore-add-more', className: 'skss-inline-field' },
            h('button', { type: 'button', className: 'skss-add-btn', disabled: readOnly, onClick: addIgnore }, `+ ${t('configIgnoreAdd')}`)),
        ], { hintAfter: true }),
        h('div', { className: 'skss-settings-footer' },
          h('button', { type: 'button', className: 'skss-primary', disabled: readOnly || saving, onClick: save },
            saving ? t('configSaving') : t('configSave')),
          h('button', { type: 'button', className: 'skss-refresh', disabled: saving, onClick: load }, t('configReload'))))
    }

    /**
     * 设置页出错时不让整栏白掉：把异常原样显示出来，给出「重试」。
     * 侧边栏在 React 里没有宿主兜底，RenderError 没接住就会把后面的兄弟节点一起吞掉。
     */
    class SettingsError extends React.Component {
      constructor(props) {
        super(props)
        this.state = { message: '' }
      }

      static getDerivedStateFromError(error) {
        return { message: String((error && error.message) || error) }
      }

      componentDidCatch(error) {
        console.error('[dsh-skill-sync] 设置页渲染失败', error, error && error.stack)
      }

      render() {
        if (this.state.message === '') return this.props.children
        return h('div', { className: 'skss-settings' },
          h('div', { className: 'skss-note', 'data-tone': 'error', role: 'alert' },
            interpolate(t('failed'), { error: this.state.message })),
          h('div', { className: 'skss-settings-footer' },
            h('button', {
              type: 'button',
              className: 'skss-primary',
              onClick: () => this.setState({ message: '' }),
            }, t('configReload'))))
      }
    }

    /**
     * 侧边栏根：在同一块右栏里切换「问题列表」和「设置」，不跳转宿主设置页，
     * 也不新开页面 —— 用户从这里改完配置直接回到列表看结果。
     */
    function SidebarBody() {
      const [view, setView] = useState('issues')
      if (view === 'settings') {
        return h(SettingsError, null, h(SettingsBody, { onBack: () => setView('issues'), ...(settingsPreview || {}) }))
      }
      const key = `${view}-entry`
      return h('div', { className: 'skss-shell' },
        h(SettingsEntry, { key, onOpen: () => setView('settings') }),
        h(Panel, { view, onNav: setView }))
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

        /**
         * 设置页分节：侧边栏那份设置只能从「打开右侧栏 → 齿轮」进，很多人根本找不到，
         * 所以同时在宿主设置页挂一节，两处共用同一个 SettingsBody。
         * 只提供 onBack（回问题列表）时，回退动作改为打开右侧栏。
         */
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: TAB_ID,
          order: 40,
          label: () => t('settingsSection'),
          locale: NS,
        }, () => h(SettingsError, null, h(SettingsBody, { initialConfig: null, onBack: openSidebar }))))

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
