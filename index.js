/**
 * Host 半边：读接口走 HTTP 路由给面板用，同时向 Agent 暴露只读工具。
 * 写操作不在这里：Agent 与面板都不能自己确认自己，执行仍走 CLI 的两步式 plan → apply。
 */
import { createConfigLoader, createPanelService, registerRoute } from './host/routes.js';
import { startSyncScheduler } from './host/scheduler.js';
import { PLAN_KINDS } from './src/core/plan.js';

/** `locale` 是 Client 半边的事，Host 侧只声明 `tools`。 */
export const inject = ['tools'];

const MAX_PROBLEMS = 20;
const MAX_OPS = 40;

const CATEGORY_LABEL = {
  ok: '一致',
  missing: '缺链接',
  'target-mismatch': '指向别处',
  'foreign-link': '外部链接',
  broken: '悬空',
  'entity-orphan': '待收编实体',
  'entity-conflict': '同名冲突',
  'invalid-skill': '缺 SKILL.md',
  'unsupported-file': '不支持的文件',
  'permission-denied': '无权限',
  'scan-error': '扫描失败',
  ignored: '忽略',
};

function countsLine(counts) {
  const parts = [];
  for (const [category, count] of Object.entries(counts ?? {})) {
    if (category === 'ok' || count === 0) continue;
    parts.push(`${CATEGORY_LABEL[category] ?? category} ${count}`);
  }
  return parts.length === 0 ? '无差异' : parts.join(' · ');
}

function renderStatus(value) {
  const lines = [
    `SSOT ${value.ssot.path}：实体 ${value.ssot.skills} 个${value.ssot.extras.length > 0 ? ` · 额外条目 ${value.ssot.extras.join('、')}` : ''}`,
  ];
  for (const host of value.hosts) {
    lines.push(`${host.label}：期望 ${host.desired} · 一致 ${host.counts.ok ?? 0} · ${countsLine(host.counts)}`);
  }
  lines.push(`合计：实体 ${value.totals.files} · 一致链接 ${value.totals.links} · 提醒 ${value.totals.warnings} · 高危 ${value.totals.high}`);
  const git = value.sync?.git ?? null;
  if (git !== null) {
    lines.push(git.isRepo
      ? `git ${git.branch ?? '(detached)'}：${git.dirty ? `工作树有 ${git.changes.length} 项未提交` : '干净'} · ${git.upstream ?? '无 upstream'} 领先 ${git.ahead ?? 0}/落后 ${git.behind ?? 0}（相对本地缓存）`
      : 'git：SSOT 不是 git 仓库');
  }
  lines.push(`定时拉取：${value.sync?.enabled ? `已启用 · 每 ${value.sync.intervalMinutes} 分钟` : '未启用'} · 上次 ${value.sync?.lastText ?? '从未执行'}`);
  lines.push(`台账：${value.ledger.present ? `${value.ledger.managed} 条自管链接` : '尚未生成（还没有插件创建过链接）'}`);
  lines.push(`写入：${value.canWrite ? '允许' : '被阻断'}`);
  if (value.problemsTotal > 0) {
    lines.push(`问题 ${value.problemsTotal} 条${value.problemsTotal > MAX_PROBLEMS ? `（只列前 ${MAX_PROBLEMS} 条）` : ''}：`);
    for (const problem of value.problems) {
      const where = problem.name === undefined || problem.name === null ? problem.scope : `${problem.scope}/${problem.name}`;
      lines.push(`  - ${where} ${CATEGORY_LABEL[problem.category] ?? problem.category}${problem.reason ? ` (${problem.reason})` : ''}`);
    }
  } else {
    lines.push('问题：无');
  }
  return lines.join('\n');
}

function renderPlan(value) {
  const lines = [
    `计划 ${value.planId}（${value.kind}）：${value.summary.ops} 个操作 · 跳过 ${value.summary.skipped} · 阻塞 ${value.summary.blocked}`,
  ];
  for (const op of value.ops) {
    lines.push(`  - ${op.type} ${op.hostId === undefined ? '' : `${op.hostId}/`}${op.name ?? ''}`.trimEnd());
  }
  if (value.opsOmitted > 0) lines.push(`  … 另有 ${value.opsOmitted} 个操作未列出`);
  for (const blocker of value.blockers.slice(0, 10)) {
    lines.push(`  阻塞：${blocker.reason ?? '未知'}${blocker.name ? ` (${blocker.hostId}/${blocker.name})` : ''}`);
  }
  if (value.summary.blocked > 10) lines.push(`  … 另有 ${value.summary.blocked - 10} 条阻塞`);
  lines.push('这是只读预览，没有落盘也没有生成令牌。要真正执行请在终端运行：');
  lines.push(`  dsh-skill-sync plan --kind ${value.kind}${value.params?.name ? ` --name ${value.params.name}` : ''}${value.params?.hostId ? ` --host ${value.params.hostId}` : ''}`);
  lines.push('  dsh-skill-sync apply --plan <planId> --token <令牌>');
  return lines.join('\n');
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ configPath?: string, config?: object }} [pluginConfig]
 */
/**
 * 调度器是同步取配置的，而配置加载是异步的：把最近一次成功加载的配置留住，
 * 首次 tick 时配置已由面板/工具或上一次 tick 填好。
 */
let latestConfig = null;
function resolveConfigNow(loadValidated) {
  loadValidated()
    .then((validated) => {
      latestConfig = validated.ok ? validated.config : null;
    })
    .catch(() => {
      latestConfig = null;
    });
  return latestConfig;
}

export function apply(ctx, pluginConfig) {
  const loadValidated = createConfigLoader(pluginConfig);
  const logger = typeof ctx.get === 'function' ? ctx.get('logger', false) : ctx.logger;
  const scheduler = startSyncScheduler(ctx, {
    getConfig: () => resolveConfigNow(loadValidated),
    logger,
  });
  const service = createPanelService({ loadValidated, scheduler, pluginConfig });
  registerRoute(ctx, service);

  ctx.effect(() => ctx.tools.register({
    name: 'skill_sync_status',
    description: 'Report skill SSOT consistency: entity count in the configured skills directory, per-host symlink counts for each enabled agent (Codex/Claude Code/DSH by default), every difference category, git working-tree and ahead/behind state, and managed-link ledger size. Read-only.',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          canWrite: { type: 'boolean' },
          scannedAt: { type: 'string' },
          page: { type: 'string' },
        },
        required: ['ok', 'canWrite', 'page'],
      },
      render: (_args, value) => [{ type: 'text', text: value.page }],
    },
    isConcurrencySafe: () => true,
    execute: async () => {
      const value = await service.status();
      return { ...value, page: renderStatus(value) };
    },
  }), 'dsh-skill-sync: status tool');

  ctx.effect(() => ctx.tools.register({
    name: 'skill_sync_plan_preview',
    description: 'Preview the operations an apply would perform — link creation, link repair, link removal, entity adoption, or conflict resolution — without writing anything or issuing an approval token. Use it to explain what a real run would change; actual runs go through the dsh-skill-sync CLI.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: PLAN_KINDS, description: 'links: bring every host to the SSOT list. adopt: move one entity directory from a host into the SSOT then link it everywhere. conflict: resolve a same-name entity already inside the SSOT. Defaults to links.' },
        name: { type: 'string', description: 'Skill name; required for adopt and conflict.' },
        host: { type: 'string', description: 'Host id such as codex, claude, dsh; required for adopt and conflict.' },
        choice: { type: 'string', enum: ['keep-ssot'], description: 'Conflict resolution choice; only keep-ssot is supported.' },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          planId: { type: 'string' },
          kind: { type: 'string' },
          page: { type: 'string' },
        },
        required: ['planId', 'kind', 'page'],
      },
      render: (_args, value) => [{ type: 'text', text: value.page }],
    },
    isConcurrencySafe: () => true,
    execute: async (args = {}) => {
      const value = await service.plan({
        kind: args.kind,
        name: args.name,
        host: args.host,
      });
      return { ...value, page: renderPlan(value) };
    },
  }), 'dsh-skill-sync: plan preview tool');
}
