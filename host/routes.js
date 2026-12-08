/**
 * 面板接口。P2 确认流：面板里的「执行」是人类点击，
 * 由本进程把计划落盘、签发一次性令牌、当场执行 —— 令牌不出 Host，Agent 拿不到也伪造不了。
 */
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { defaultConfig, loadConfigFile, validateConfig, expandHome, toConfigFile, KNOWN_HOSTS } from '../src/core/config.js';
import { scan } from '../src/core/scan.js';
import { composePlan, computeDigest, savePlan, PLAN_KINDS } from '../src/core/plan.js';
import { applyPlan } from '../src/core/apply.js';
import { readLedger } from '../src/core/ledger.js';
import { describeSync } from '../src/core/sync.js';
import { gitFetch, gitDiff, gitCommit, gitPush } from '../src/core/git.js';
import { buildCommitMessage } from '../src/core/commit-message.js';

const DEFAULT_CONFIG_PATH = '~/.dsh/skill-sync.json';
const MAX_OPS = 60;
const MAX_PROBLEMS = 60;
const FETCH_MIN_INTERVAL_MS = 60_000;

export const ROUTE = '/dsh-skill-sync';

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

// 配置里可能有很多条忽略项，8KB 已经不够；放宽到 256KB，远超正常手工维护的量。
const MAX_BODY = 256 * 1024;

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error(`请求体超过 ${MAX_BODY / 1024}KB 上限，配置没保存`), { code: 'BAD_REQUEST' });
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('invalid-json'), { code: 'BAD_REQUEST' });
  }
}

/** 配置：内联对象 > configPath > 默认文件 > 内置默认三端。 */
export function createConfigLoader(pluginConfig) {
  let pending = null;
  const load = () => {
    if (pending === null) {
      pending = (async () => {
        const inline = pluginConfig?.config;
        if (inline !== null && typeof inline === 'object') {
          return validateConfig({ ...defaultConfig(), ...inline });
        }
        const file = expandHome(typeof pluginConfig?.configPath === 'string' ? pluginConfig.configPath : DEFAULT_CONFIG_PATH);
        try {
          return validateConfig(await loadConfigFile(file));
        } catch (error) {
          if (error?.code === 'ENOENT') return validateConfig(defaultConfig());
          throw new Error(`读取配置失败 ${file}: ${error instanceof Error ? error.message : String(error)}`);
        }
      })();
    }
    return pending;
  };
  // 保存配置后让下一次读取重新落盘解析，否则改完还要重启才生效。
  load.reset = () => { pending = null; };
  return load;
}

/**
 * 配置文件的落点：内联配置（宿主里写死）时不写文件，直接拒绝 —— 
 * 写了也不会被读回来，只会让用户以为保存成功了。
 */
function configPathOf(pluginConfig) {
  if (pluginConfig?.config !== null && typeof pluginConfig?.config === 'object') return null;
  return expandHome(typeof pluginConfig?.configPath === 'string' ? pluginConfig.configPath : DEFAULT_CONFIG_PATH);
}

export async function saveConfigFile(file, config) {
  await mkdir(path.dirname(file), { recursive: true });
  const body = `${JSON.stringify(toConfigFile(config), null, 2)}\n`;
  await writeFile(file, body, 'utf8');
  return body;
}

function requireConfig(validated) {
  if (!validated.ok) throw new Error(`配置无效: ${validated.errors.join('; ')}`);
  return validated.config;
}

function previewDigest(plan) {
  return computeDigest([plan.ssot, plan.digest, plan.ops]);
}

export function createPanelService({ loadValidated, scheduler = null, pluginConfig = null }) {
  const withConfig = async (fn) => {
    const config = requireConfig(await loadValidated());
    return fn(config);
  };

  /**
   * 刷新时顺手 fetch：面板轮询每 30 秒一次，每次都联网会打爆远端，
   * 所以 60 秒内的重复刷新复用上一次结果；同时进行的刷新共用同一个 Promise。
   */
  let fetchCache = null;
  let fetchInFlight = null;
  function refreshRemote(config) {
    const now = Date.now();
    if (fetchCache !== null && now - fetchCache.at < FETCH_MIN_INTERVAL_MS) return Promise.resolve(fetchCache.result);
    if (fetchInFlight !== null) return fetchInFlight;
    fetchInFlight = gitFetch(config.ssot.path, config.git)
      .catch((error) => ({ ok: false, code: 'FETCH_FAILED', message: error instanceof Error ? error.message : String(error) }))
      .then((result) => {
        fetchCache = { at: Date.now(), result };
        fetchInFlight = null;
        return result;
      });
    return fetchInFlight;
  }

  /**
   * 当前生效的配置 + 可选项清单。写死的内联配置不给编辑（保存不了，见 configPathOf）。
   */
  async function configRead() {
    const validated = await loadValidated();
    const config = requireConfig(validated);
    const file = configPathOf(pluginConfig);
    return {
      ok: true,
      editable: file !== null,
      file,
      // 只读时告诉用户该去哪个文件改，以及 CLI 该怎么指到这份配置。
      defaultFile: expandHome(DEFAULT_CONFIG_PATH),
      config: toConfigFile(config),
      knownHosts: KNOWN_HOSTS,
    };
  }

  /**
   * 保存配置。先校验再落盘：不合法时一个字节都不写，
   * 也不允许把 hosts 清空 —— 三端全删等于插件不工作，那不是配置而是误操作。
   */
  async function configSave(input) {
    const file = configPathOf(pluginConfig);
    if (file === null) throw Object.assign(new Error('当前配置写在宿主配置里，无法从界面保存'), { code: 'READONLY' });
    if (input === null || typeof input !== 'object') throw Object.assign(new Error('配置格式不对'), { code: 'BAD_REQUEST' });
    if (Array.isArray(input.hosts) && input.hosts.length === 0) {
      throw Object.assign(new Error('至少要保留一个 Agent，否则没有可同步的目标'), { code: 'BAD_REQUEST' });
    }
    const merged = { ...defaultConfig(), ...input, ssot: { ...defaultConfig().ssot, ...(input.ssot ?? {}) }, git: { ...defaultConfig().git, ...(input.git ?? {}) } };
    // 界面上的空行是编辑中的残留，不该把整份配置卡成不合法：名字为空的直接丢弃。
    if (Array.isArray(merged.foreignLinkIgnore)) {
      merged.foreignLinkIgnore = merged.foreignLinkIgnore
        .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.name === 'string' && entry.name.trim() !== '')
        .map((entry) => ({ ...entry, name: entry.name.trim() }));
    }
    const validated = validateConfig(merged);
    if (!validated.ok) throw Object.assign(new Error(`配置无效: ${validated.errors.join('; ')}`), { code: 'INVALID_CONFIG' });
    await saveConfigFile(file, validated.config);
    loadValidated.reset?.();
    return { ok: true, file, config: toConfigFile(validated.config) };
  }

  return {
    configRead,
    configSave,
    status: (query = {}) => withConfig(async (config) => {
      const fetch = query.fetch === '1' || query.fetch === 'true' ? await refreshRemote(config) : null;
      const ledger = await readLedger(config.stateDir);
      const result = await scan(config, { ledger });
      const sync = await describeSync(config, { fetch });
      const hosts = result.hosts.map((host) => ({
        id: host.id,
        label: host.label,
        path: host.path,
        real: host.real,
        desired: host.desired,
        counts: host.counts,
        ok: host.counts?.ok ?? 0,
        differences: host.items
          .filter((item) => item.category !== 'ok' && item.category !== 'ignored')
          .map((item) => ({ name: item.name, category: item.category, action: item.action ?? null, reason: item.reason ?? null, link: item.link ?? null, target: item.target ?? null })),
        ignored: host.items.filter((item) => item.category === 'ignored').map((item) => ({ name: item.name, reason: item.reason ?? null })),
        error: host.error,
      }));
      return {
        scannedAt: result.scannedAt,
        ok: result.ok,
        canWrite: result.canWrite,
        ssot: {
          path: result.ssot.path,
          real: result.ssot.real,
          skills: result.ssot.skills,
          extras: result.ssot.extras,
          invalid: result.ssot.invalid,
        },
        hosts,
        totals: result.totals,
        ledger: result.ledger,
        sync,
        problems: result.problems.slice(0, MAX_PROBLEMS),
        problemsTotal: result.problems.length,
        /**
         * 需要人工逐个决策的实体：orphan 走 adopt，conflict 走 conflict(keep-ssot)。
         * links 计划碰不到它们，所以面板必须单独给入口。
         */
        pending: hosts.flatMap((host) => host.differences
          .filter((item) => item.category === 'entity-orphan' || item.category === 'entity-conflict')
          .map((item) => ({
            hostId: host.id,
            hostLabel: host.label,
            name: item.name,
            category: item.category,
            kind: item.category === 'entity-orphan' ? 'adopt' : 'conflict',
          }))),
      };
    }),

    /** 面板预览：不落盘、不发令牌。 */
    plan: (query) => withConfig(async (config) => {
      const kind = typeof query.kind === 'string' && PLAN_KINDS.includes(query.kind) ? query.kind : 'links';
      const ledger = await readLedger(config.stateDir);
      const scanResult = await scan(config, { ledger });
      const plan = await composePlan({
        config,
        scanResult,
        kind,
        params: {
          name: typeof query.name === 'string' && query.name !== '' ? query.name : null,
          hostId: typeof query.host === 'string' && query.host !== '' ? query.host : null,
          choice: 'keep-ssot',
        },
      });
      return {
        planId: plan.planId,
        kind: plan.kind,
        params: plan.params,
        summary: plan.summary,
        ops: query.full === '1' ? plan.ops : plan.ops.slice(0, MAX_OPS),
        blockers: plan.blockers.slice(0, 20),
        opsOmitted: query.full === '1' ? 0 : Math.max(0, plan.ops.length - MAX_OPS),
        previewDigest: previewDigest(plan),
        preview: true,
      };
    }),

    /**
     * 面板「执行」：重新扫描 → 落盘计划 → 当场签发并消费令牌 → 执行。
     * 令牌全程留在 Host 进程里，不返回给 Client。
     */
    apply: (body = {}) => withConfig(async (config) => {
      if (body.confirm !== true) {
        throw Object.assign(new Error('需要 confirm: true'), { code: 'APPROVAL_REQUIRED' });
      }
      const kind = typeof body.kind === 'string' && PLAN_KINDS.includes(body.kind) ? body.kind : 'links';
      const ledger = await readLedger(config.stateDir);
      const scanResult = await scan(config, { ledger });
      const plan = await composePlan({
        config,
        scanResult,
        kind,
        params: {
          name: typeof body.name === 'string' && body.name !== '' ? body.name : null,
          hostId: typeof body.host === 'string' && body.host !== '' ? body.host : null,
          choice: 'keep-ssot',
        },
      });
      if (plan.blockers.length > 0) {
        const error = new Error(`计划存在阻塞项: ${plan.blockers.map((b) => b.reason ?? b.category ?? 'unknown').join('; ')}`);
        error.code = 'BLOCKED';
        throw error;
      }
      if (body.previewDigest !== undefined && body.previewDigest !== previewDigest(plan)) {
        throw Object.assign(new Error('The operation list changed after preview.'), { code: 'PLAN_STALE' });
      }
      if (plan.ops.length === 0) {
        return { ok: true, planId: plan.planId, kind, applied: 0, journal: [], backups: [], managed: 0, noop: true };
      }
      const record = await savePlan(config.stateDir, plan);
      const outcome = await applyPlan({ config, planRecord: record, token: plan.approvalToken });
      return {
        ok: true,
        planId: outcome.planId,
        kind: outcome.kind,
        applied: outcome.applied,
        journal: outcome.journal,
        backups: outcome.backups,
        managed: outcome.managed,
      };
    }),

    /**
     * 手动同步：面板按钮 → POST /sync。走 withConfig 拿已校验配置，
     * 与「自动拉取」开关无关；失败时带上 error 文案，面板照常抛错展示。
     */
    sync: () => withConfig(async (config) => {
      if (scheduler === null || typeof scheduler.runManual !== 'function') {
        return { ok: false, code: 'DISABLED', message: '同步调度器未启用', error: '当前宿主没有启用同步调度器' };
      }
      const result = await scheduler.runManual(config);
      if (result.ok === true) return { ...result, ok: true };
      const message = result.message ?? '同步失败';
      return { ...result, ok: false, error: message };
    }),

    /**
     * 工作树改动的只读明细，附带一条预填的提交信息。
     * 不用扫描 skill 目录：这里只关心 git，扫描结果由 /status 提供。
     */
    gitDiff: () => withConfig(async (config) => {
      const diff = await gitDiff(config.ssot.path);
      if (diff.ok !== true) return diff;
      return { ...diff, suggestedMessage: buildCommitMessage(diff.files) };
    }),

    /**
     * 面板「提交」：人类点击 + confirm 双条件，Agent 走不到这里。
     * 只提交勾选的文件，gitCommit 内部会重新核对它们仍然在未提交列表里。
     */
    gitCommit: (body = {}) => withConfig(async (config) => {
      if (body.confirm !== true) throw Object.assign(new Error('需要 confirm: true'), { code: 'APPROVAL_REQUIRED' });
      const result = await gitCommit(config.ssot.path, { files: body.files, message: body.message });
      if (result.ok !== true) {
        throw Object.assign(new Error(result.message ?? '提交失败'), { code: result.code ?? 'COMMIT_FAILED', detail: result });
      }
      return result;
    }),

    /** 面板「推送」：把本地提交推到 upstream，没有待推送提交时返回 noop 而不是报错。 */
    gitPush: (body = {}) => withConfig(async (config) => {
      if (body.confirm !== true) throw Object.assign(new Error('需要 confirm: true'), { code: 'APPROVAL_REQUIRED' });
      const result = await gitPush(config.ssot.path, config.git);
      if (result.ok !== true) throw Object.assign(new Error(result.message ?? '推送失败'), { code: result.code ?? 'PUSH_FAILED' });
      return result;
    }),
  };
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {ReturnType<typeof createPanelService>} service
 */
export function registerRoute(ctx, service) {
  const webServer = typeof ctx.get === 'function' ? ctx.get('webServer', false) : undefined;
  if (webServer === undefined) return false;
  ctx.effect(() => webServer.register({
    kind: 'prefix',
    path: ROUTE,
    handler: async (req, res) => {
      const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');
      const query = Object.fromEntries(searchParams.entries());
      try {
        if (req.method === 'POST' && pathname === `${ROUTE}/config`) {
          send(res, 200, await service.configSave(await readJsonBody(req)));
          return;
        }
        if (req.method === 'POST' && pathname === `${ROUTE}/apply`) {
          send(res, 200, await service.apply(await readJsonBody(req)));
          return;
        }
        if (req.method === 'POST' && pathname === `${ROUTE}/sync`) {
          send(res, 200, await service.sync());
          return;
        }
        if (req.method === 'POST' && pathname === `${ROUTE}/git/commit`) {
          send(res, 200, await service.gitCommit(await readJsonBody(req)));
          return;
        }
        if (req.method === 'POST' && pathname === `${ROUTE}/git/push`) {
          send(res, 200, await service.gitPush(await readJsonBody(req)));
          return;
        }
        if (req.method !== 'GET') {
          send(res, 405, { error: 'method-not-allowed' });
          return;
        }
        if (pathname === `${ROUTE}/config`) {
          send(res, 200, await service.configRead());
        } else if (pathname === `${ROUTE}/status`) {
          send(res, 200, await service.status(query));
        } else if (pathname === `${ROUTE}/plan`) {
          send(res, 200, await service.plan(query));
        } else if (pathname === `${ROUTE}/git/diff`) {
          send(res, 200, await service.gitDiff());
        } else if (pathname === `${ROUTE}/sync` && req.method === 'GET') {
          send(res, 200, { error: 'use-post' });
        } else {
          send(res, 404, { error: 'not-found' });
        }
      } catch (error) {
        const stale = error?.code === 'PLAN_STALE';
        send(res, stale ? 409 : 500, { error: error instanceof Error ? error.message : String(error), ...(stale ? { code: error.code } : {}) });
      }
    },
  }), 'dsh-skill-sync: panel route');
  return true;
}
