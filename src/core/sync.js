import path from 'node:path';
import { gitPull, gitStatus } from './git.js';
import { acquireLock } from './lock.js';
import { readJson, writeJsonAtomic } from './fsutil.js';

export const STATE_FILE = 'sync-state.json';

export function syncStateFile(stateDir) {
  return path.join(stateDir, STATE_FILE);
}

export async function readSyncState(stateDir) {
  try {
    return await readJson(syncStateFile(stateDir));
  } catch {
    return { lastAttemptAt: null, lastAttempt: null, lastSuccess: null, nextDueAt: null };
  }
}

/**
 * 一次同步尝试：持锁 → 状态复查 → `git pull --ff-only`。
 * 无论成败都更新 sync-state.json，让面板能说清「上次为什么没拉」。
 */
export async function syncOnce(config, { trigger = 'timer', now = () => Date.now() } = {}) {
  const intervalMs = config.git.intervalMinutes * 60_000;
  const startedAt = new Date(now()).toISOString();
  const outcome = { trigger, startedAt, ok: false, code: null, message: null, pulledAt: null, changed: false, from: null, to: null };

  let lock = null;
  try {
    lock = await acquireLock(config.stateDir, { op: 'sync' });
  } catch (error) {
    Object.assign(outcome, { code: 'LOCKED', message: '另一处正在执行，本次跳过' });
    await record(config.stateDir, outcome, { intervalMs });
    return outcome;
  }

  try {
    const pulled = await gitPull(config.ssot.path, config.git);
    Object.assign(outcome, {
      ok: pulled.ok === true,
      code: pulled.code ?? null,
      message: pulled.ok ? null : pulled.message ?? null,
      pulledAt: pulled.pulledAt ?? null,
      changed: pulled.changed === true,
      from: pulled.from ?? null,
      to: pulled.to ?? null,
      branch: pulled.branch ?? null,
    });
    if (pulled.changes !== undefined) outcome.changes = pulled.changes;
  } catch (error) {
    Object.assign(outcome, { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) });
  } finally {
    await lock.release();
  }

  await record(config.stateDir, outcome, { intervalMs });
  return outcome;
}

async function record(stateDir, outcome, { intervalMs = 0 } = {}) {
  const previous = await readSyncState(stateDir);
  const next = {
    lastAttemptAt: outcome.startedAt,
    lastAttempt: outcome,
    lastSuccess: outcome.ok ? outcome : previous.lastSuccess ?? null,
    nextDueAt: intervalMs > 0 ? new Date(Date.parse(outcome.startedAt) + intervalMs).toISOString() : previous.nextDueAt ?? null,
  };
  await writeJsonAtomic(syncStateFile(stateDir), next);
}

/**
 * 判定现在是否该拉。纯函数，便于测试：
 *  - 未启用 → 不拉
 *  - 上次成功不足一个间隔 → 不拉
 *  - 上次失败则退避：15 分钟后重试，最多退避到 intervalMinutes
 */
export function isDue(state, { now = Date.now(), intervalMinutes = 60 } = {}) {
  const intervalMs = intervalMinutes * 60_000;
  const last = state?.lastAttempt ?? null;
  if (last === null) return true;
  const lastAt = Date.parse(last.startedAt ?? last.lastAttemptAt ?? '');
  if (Number.isNaN(lastAt)) return true;
  const since = now - lastAt;
  if (last.ok === true) return since >= intervalMs;
  const backoff = Math.min(intervalMs, 15 * 60_000);
  return since >= backoff;
}

/** 给面板用的视图：把 pull 结果翻译成一句人话。 */
export async function describeSync(config, { fetch = null } = {}) {
  const state = await readSyncState(config.stateDir);
  let git = null;
  try {
    const status = await gitStatus(config.ssot.path, { ...config.git, fetchedAt: fetch?.fetchedAt ?? null });
    if (status.isRepo) git = status;
  } catch {
    git = null;
  }
  const last = state.lastAttempt ?? null;
  let text = '从未执行';
  if (last !== null) {
    text = last.ok
      ? `${last.pulledAt ?? last.startedAt} ${last.changed ? '拉到新提交' : '已是最新'}`
      : `${last.startedAt} 失败（${last.code}）：${last.message ?? ''}`;
  }
  return {
    enabled: config.git.autoPullEnabled === true,
    intervalMinutes: config.git.intervalMinutes,
    nextDueAt: state.nextDueAt ?? null,
    lastAttempt: last,
    lastSuccess: state.lastSuccess ?? null,
    lastText: text,
    git,
    fetch,
  };
}
