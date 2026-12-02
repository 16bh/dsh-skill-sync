import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { defaultConfig, loadConfigFile, validateConfig, expandHome } from './core/config.js';
import { CATEGORY, scan, severityOf } from './core/scan.js';
import { gitStatus } from './core/git.js';
import { buildPlan, loadPlan, PLAN_KINDS } from './core/plan.js';
import { applyPlan } from './core/apply.js';
import { countManaged, readLedger } from './core/ledger.js';
import { describeSync, syncOnce } from './core/sync.js';

const USAGE = `dsh-skill-sync — skill 实体与软链的同步工具

用法:
  dsh-skill-sync [scan] [--config <file>] [--json]      # 省略 --config 时读 ~/.dsh/skill-sync.json
  dsh-skill-sync git-status [--config <file>] [--json]
  dsh-skill-sync ledger   [--config <file>] [--json]
  dsh-skill-sync sync     [--config <file>] [--json]
  dsh-skill-sync plan  [--kind links|adopt|conflict] [--name X] [--host ID] [--choice keep-ssot]
  dsh-skill-sync apply --plan <planId> --token <token>
  dsh-skill-sync --help | --version

退出码:
  0  成功，或没有阻断级问题
  1  存在阻断级问题 / 计划被阻塞 / 执行失败
  2  用法或配置错误
  3  SSOT 不可用

scan 与 git-status 是只读的；plan 只生成计划并落盘，不改动任何目录；
真正写文件只发生在 apply，且需要 plan 打印的一次性令牌。
`;

function parseArgs(argv) {
  const out = {
    command: 'scan',
    config: null,
    json: false,
    help: false,
    version: false,
    kind: 'links',
    name: null,
    host: null,
    choice: 'keep-ssot',
    plan: null,
    token: null,
  };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--version' || arg === '-v') out.version = true;
    else if (arg === '--json') out.json = true;
    else if (arg === '--config') {
      out.config = argv[i + 1] ?? null;
      i += 1;
      if (out.config === null) throw new Error('--config 需要一个文件路径');
    } else if (arg.startsWith('--config=')) out.config = arg.slice('--config='.length);
    else if (arg === '--kind') { out.kind = argv[i + 1] ?? null; i += 1; }
    else if (arg === '--name') { out.name = argv[i + 1] ?? null; i += 1; }
    else if (arg === '--host') { out.host = argv[i + 1] ?? null; i += 1; }
    else if (arg === '--choice') { out.choice = argv[i + 1] ?? null; i += 1; }
    else if (arg === '--plan') { out.plan = argv[i + 1] ?? null; i += 1; }
    else if (arg === '--token') { out.token = argv[i + 1] ?? null; i += 1; }
    else if (arg.startsWith('--')) throw new Error(`未知参数: ${arg}`);
    else rest.push(arg);
  }
  if (rest.length > 0) out.command = rest[0];
  return out;
}

// 不带 --config 时读插件面板用的那份文件，二者指向同一来源；文件不存在才退回内置默认值。
const DEFAULT_CONFIG_FILE = '~/.dsh/skill-sync.json';

async function resolveConfig(args) {
  if (args.config === null) {
    const file = path.resolve(expandHome(DEFAULT_CONFIG_FILE));
    try {
      return validateConfig(await loadConfigFile(file));
    } catch (error) {
      if (error?.code === 'ENOENT') return validateConfig(defaultConfig());
      return { ok: false, errors: [`读取配置失败 ${file}: ${error.message}`], warnings: [], config: null };
    }
  }
  const file = path.resolve(expandHome(args.config));
  let parsed;
  try {
    parsed = await loadConfigFile(file);
  } catch (error) {
    return { ok: false, errors: [`读取配置失败 ${file}: ${error.message}`], warnings: [], config: null };
  }
  return validateConfig(parsed);
}

const pad = (s, n) => String(s).padEnd(n);

function formatCounts(counts) {
  const order = [
    CATEGORY.OK, CATEGORY.MISSING, CATEGORY.TARGET_MISMATCH, CATEGORY.FOREIGN_LINK,
    CATEGORY.BROKEN, CATEGORY.ENTITY_ORPHAN, CATEGORY.ENTITY_CONFLICT,
    CATEGORY.INVALID_SKILL, CATEGORY.UNSUPPORTED_FILE,
    CATEGORY.PERMISSION_DENIED, CATEGORY.SCAN_ERROR, CATEGORY.IGNORED,
  ];
  const labels = {
    [CATEGORY.OK]: '一致',
    [CATEGORY.MISSING]: '缺失',
    [CATEGORY.TARGET_MISMATCH]: '目标不符',
    [CATEGORY.FOREIGN_LINK]: '外部链',
    [CATEGORY.BROKEN]: '断链',
    [CATEGORY.ENTITY_ORPHAN]: '孤儿实体',
    [CATEGORY.ENTITY_CONFLICT]: '实体冲突',
    [CATEGORY.INVALID_SKILL]: '无效skill',
    [CATEGORY.UNSUPPORTED_FILE]: '不支持项',
    [CATEGORY.PERMISSION_DENIED]: '无权限',
    [CATEGORY.SCAN_ERROR]: '扫描错误',
    [CATEGORY.IGNORED]: '忽略',
  };
  return order
    .filter((c) => (counts[c] ?? 0) > 0)
    .map((c) => `${labels[c]} ${counts[c]}`)
    .join(' · ');
}

function explain(item) {
  const bits = [];
  if (item.link) bits.push(`-> ${item.link}`);
  if (item.detail) bits.push(`(${item.detail})`);
  if (item.reason) bits.push(`[${item.reason}]`);
  if (item.action) bits.push(`建议: ${item.action}`);
  if (item.managed === false) bits.push('未纳管');
  return bits.join(' ');
}

function renderScan(result, config) {
  const lines = [];
  lines.push(`SSOT  ${config.ssot.path}`);
  if (result.ssot.real && result.ssot.real !== config.ssot.path) lines.push(`      realpath ${result.ssot.real}`);
  if (!result.ssot.real) {
    lines.push('      不可用：SSOT 路径不存在或不可访问');
    for (const p of result.problems) lines.push(`      ! ${p.category} ${p.reason ?? ''}`);
    return lines.join('\n');
  }
  lines.push(`      实体 ${result.ssot.skills} · 额外条目 ${result.ssot.extras.join(',') || '无'} · 无效 ${result.ssot.invalid.length}`);
  if (result.ssot.ignored.length > 0) {
    lines.push(`      忽略 ${result.ssot.ignored.map((i) => `${i.name}(${i.reason})`).join(', ')}`);
  }
  lines.push('');

  const hostWidth = Math.max(...result.hosts.map((h) => h.label.length), 4) + 2;
  for (const host of result.hosts) {
    lines.push(`HOST  ${pad(host.label, hostWidth)}${host.path}`);
    lines.push(`      期望 ${host.desired} · ${formatCounts(host.counts)}`);
    if (host.error) lines.push(`      ! ${host.error}`);
    const interesting = host.items.filter((item) => severityOf(item.category) !== 'none');
    for (const item of interesting) {
      const mark = severityOf(item.category) === 'high' ? 'x' : '-';
      lines.push(`      ${mark} ${pad(item.category, 16)}${pad(item.name, 32)}${explain(item)}`);
    }
    lines.push('');
  }

  lines.push(`合计  实体 ${result.totals.files} · 一致链接 ${result.totals.links} · 提醒 ${result.totals.warnings} · 高危 ${result.totals.high}`);
  lines.push(`写入  ${result.canWrite ? '允许' : '阻断（存在阻断级问题，需先人工处理）'}`);
  lines.push(`台账  ${result.ledger.present ? `${result.ledger.managed} 条已纳管` : '不存在（P1a 才建立）'}  ${result.ledger.path}`);
  return lines.join('\n');
}

function renderGit(status, config) {
  const lines = [];
  lines.push(`SSOT  ${config.ssot.path}`);
  if (!status.isRepo) {
    lines.push(`      ! 不是 git 工作树 (${status.error})`);
    if (status.stderr) lines.push(`      ${status.stderr.split('\n')[0]}`);
    return lines.join('\n');
  }
  lines.push(`      分支 ${status.branch}${status.detached ? ' (detached)' : ''}${status.branchMatches ? '' : ` · 期望 ${status.expectedBranch}`}`);
  lines.push(`      工作树 ${status.dirty ? `脏 (${status.changes.length} 项)` : '干净'}`);
  if (status.lastCommit) lines.push(`      最新 ${status.lastCommit.short} ${status.lastCommit.committedAt} ${status.lastCommit.subject}`);
  if (status.upstream === null) {
    lines.push('      upstream 未设置');
  } else {
    const arrow = status.diverged ? '已分叉' : status.behind > 0 ? '落后' : status.ahead > 0 ? '领先' : '同步';
    lines.push(`      upstream ${status.upstream} · 领先 ${status.ahead} / 落后 ${status.behind} · ${arrow}`);
  }
  lines.push(`      说明 ${status.note}`);
  return lines.join('\n');
}

export async function runCli(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    stderr.write(`${error.message}\n\n${USAGE}`);
    return 2;
  }

  if (args.help) {
    stdout.write(USAGE);
    return 0;
  }
  if (args.version) {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    stdout.write(`${pkg.version}\n`);
    return 0;
  }

  const commands = new Set(['scan', 'git-status', 'plan', 'apply', 'ledger', 'sync']);
  if (!commands.has(args.command)) {
    stderr.write(`未知子命令: ${args.command}\n\n${USAGE}`);
    return 2;
  }

  const validated = await resolveConfig(args);
  if (!validated.ok) {
    stderr.write(`配置无效:\n${validated.errors.map((e) => `  - ${e}`).join('\n')}\n`);
    return 2;
  }
  const config = validated.config;

  if (args.command === 'git-status') {
    const status = await gitStatus(config.ssot.path, config.git);
    if (args.json) stdout.write(`${JSON.stringify(status, null, 2)}\n`);
    else stdout.write(`${renderGit(status, config)}\n`);
    if (!status.isRepo) return 3;
    return 0;
  }

  if (args.command === 'ledger') {
    const ledger = await readLedger(config.stateDir);
    if (args.json) {
      stdout.write(`${JSON.stringify({ file: ledger.file, present: ledger.present, managed: countManaged(ledger), links: ledger.links }, null, 2)}\n`);
      return 0;
    }
    const lines = [`台账  ${ledger.file}`];
    if (!ledger.present) lines.push('      不存在');
    else {
      lines.push(`      纳管 ${countManaged(ledger)} 条`);
      for (const [hostId, perHost] of Object.entries(ledger.links ?? {})) {
        lines.push(`      ${pad(hostId, 10)}${Object.keys(perHost ?? {}).length}`);
      }
    }
    stdout.write(`${lines.join('\n')}\n`);
    return 0;
  }

  if (args.command === 'sync') {
    const result = await syncOnce(config, { trigger: 'manual' });
    if (args.json) stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else {
      const view = await describeSync(config);
      stdout.write(`${result.ok ? '同步  完成' : `同步  ${result.message ?? `失败(${result.code})`}`}\n`);
      stdout.write(`      当前分支 ${result.branch ?? '-'}\n`);
      if (result.ok) {
        stdout.write(`      上次  ${view.lastText}\n`);
        if (view.git !== null && view.git !== undefined) {
          const ahead = view.git.ahead ?? 0;
          const behind = view.git.behind ?? 0;
          stdout.write(`      领先 ${ahead} / 落后 ${behind}（相对本地缓存）${view.git.dirty ? ` · 跟踪文件有 ${view.git.changes.length} 项未提交` : ''}\n`);
        }
      }
      stdout.write(`      自动拉取 ${view.enabled ? `已启用（每 ${view.intervalMinutes} 分钟）` : '未启用'}${view.nextDueAt ? ` · 下次 ${view.nextDueAt}` : ''}\n`);
    }
    return result.ok ? 0 : 1;
  }

  if (args.command === 'plan') {
    if (!PLAN_KINDS.includes(args.kind)) {
      stderr.write(`--kind 只支持 ${PLAN_KINDS.join(' / ')}\n`);
      return 2;
    }
    const result = await scan(config);
    if (!result.ssot.real) {
      stderr.write('SSOT 不可用，无法生成计划\n');
      return 3;
    }
    const params = { name: args.name, hostId: args.host, choice: args.choice };
    const plan = await buildPlan({ config, scanResult: result, kind: args.kind, params });

    if (args.json) {
      const { approvalToken, ...rest } = plan;
      stdout.write(`${JSON.stringify({ ...rest, approvalToken }, null, 2)}\n`);
      return plan.blockers.length > 0 ? 1 : 0;
    }
    stdout.write(`${renderPlan(plan)}\n`);
    return plan.blockers.length > 0 ? 1 : 0;
  }

  if (args.command === 'apply') {
    if (!args.plan || !args.token) {
      stderr.write('apply 需要 --plan <planId> 与 --token <token>\n');
      return 2;
    }
    const record = await loadPlan(config.stateDir, args.plan).catch((error) => {
      stderr.write(`${error.message}\n`);
      return null;
    });
    if (record === null) return 2;
    try {
      const outcome = await applyPlan({ config, planRecord: record, token: args.token });
      if (args.json) stdout.write(`${JSON.stringify(outcome, null, 2)}\n`);
      else {
        const lines = [
          `执行  ${outcome.planId} (${outcome.kind})`,
          `      已执行 ${outcome.applied} 项 · 台账 ${outcome.managed} 条 · 锁 ${outcome.lockId}`,
        ];
        for (const desc of outcome.journal) lines.push(`      ✓ ${desc}`);
        for (const dir of outcome.backups) lines.push(`      备份 ${dir}`);
        stdout.write(`${lines.join('\n')}\n`);
      }
      return 0;
    } catch (error) {
      if (args.json) stdout.write(`${JSON.stringify({ ok: false, code: error.code, message: error.message, rollbackErrors: error.rollbackErrors ?? [] }, null, 2)}\n`);
      else {
        stderr.write(`执行失败 [${error.code ?? 'ERROR'}] ${error.message}\n`);
        if (error.rollbackErrors?.length) {
          stderr.write(`回滚未完成:\n${error.rollbackErrors.map((e) => `  - ${e}`).join('\n')}\n`);
        }
      }
      return 1;
    }
  }

  const result = await scan(config);
  if (args.json) stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  else stdout.write(`${renderScan(result, config)}\n`);
  if (!result.ssot.real) return 3;
  return result.totals.high > 0 ? 1 : 0;
}

const OP_MARK = {
  'create-link': '+',
  'repair-link': '~',
  'remove-link': '-',
  adopt: '>',
  'backup-and-remove': '!',
};

function renderPlan(plan) {
  const lines = [];
  const ttl = Math.max(0, Math.round((Date.parse(plan.expiresAt) - Date.now()) / 1000));
  lines.push(`计划  ${plan.planId}  ${plan.kind}  生成于 ${plan.createdAt}`);
  lines.push(`      操作 ${plan.summary.ops} · ${Object.entries(plan.summary.byType).map(([k, v]) => `${k} ${v}`).join(' · ') || '无'}`);
  if (plan.summary.skipped > 0) lines.push(`      跳过 ${plan.summary.skipped}（未纳管或不支持自动处理，见下）`);
  for (const op of plan.ops) {
    const mark = OP_MARK[op.type] ?? '?';
    lines.push(`      ${mark} ${pad(op.type, 18)}${pad(op.hostId ?? '', 8)}${pad(op.name ?? '', 28)}${op.from ? `${op.from} -> ${op.to}` : ''}`);
  }
  for (const note of plan.skip) {
    lines.push(`      . ${pad(note.category, 18)}${pad(note.hostId, 8)}${pad(note.name, 28)}只报告: ${note.action}`);
  }
  if (plan.blockers.length > 0) {
    lines.push('      阻塞:');
    for (const blocker of plan.blockers) {
      lines.push(`      ! ${JSON.stringify(blocker)}`);
    }
  }
  lines.push(`      有效期 ${ttl}s`);
  if (plan.blockers.length === 0 && plan.ops.length > 0) {
    lines.push('');
    lines.push(`批准令牌（只显示这一次）: ${plan.approvalToken}`);
    lines.push(`执行: dsh-skill-sync apply --plan ${plan.planId} --token ${plan.approvalToken}`);
  }
  return lines.join('\n');
}
