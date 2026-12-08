import path from 'node:path';
import { randomId, readJson, sha256Text, writeJsonAtomic } from './fsutil.js';
import { gitStatus } from './git.js';
import { hasReadableSkill } from './scan.js';

export const PLAN_TTL_MS = 5 * 60_000;
export const PLAN_KINDS = ['links', 'adopt', 'conflict'];

export function planFile(stateDir, planId) {
  return path.join(stateDir, 'plans', `${planId}.json`);
}

/** 只有软链类条目可以被直接替换；实体目录与有效链接都算内容冲突。 */
const REPLACEABLE_LINK = new Set(['broken', 'foreign-link', 'target-mismatch', 'missing']);

function contentConflicts(scanResult, hostId, name, allowCategory) {
  const blockers = [];
  for (const other of scanResult.hosts) {
    const item = itemOf(other, name);
    if (!item) continue;
    if (other.id === hostId && item.category === allowCategory) continue;
    if (REPLACEABLE_LINK.has(item.category)) continue;
    blockers.push({ hostId: other.id, name, reason: `同名条目已存在于 ${other.id}(${item.category})` });
  }
  return blockers;
}

function itemOf(host, name) {
  return host.items.find((item) => item.name === name) ?? null;
}

/** 计划摘要的取样范围：links 取全量，其余只取同一个 skill 名。 */
export function scopeRows(scanResult, kind, params = {}) {
  // name 存在时范围收窄到这一个 skill：只比对三端同名条目的现场，改动别的 skill 不会让摘要失配。
  if (kind !== 'links' || typeof params.name === 'string') {
    const name = params.name ?? null;
    const rows = (scanResult.hosts ?? [])
      .filter((host) => typeof params.hostId !== 'string' || params.hostId === '' || host.id === params.hostId)
      .map((host) => {
        const item = name === null ? null : itemOf(host, name);
        return [host.id, name, item?.category ?? 'absent', item?.link ?? null, item?.target ?? null];
      });
    return [...rows, ['ssot', name, scanResult.ssot?.real ?? null]];
  }

  return (scanResult.hosts ?? []).flatMap((host) => host.items.map((item) => [
    host.id,
    item.name,
    item.category,
    item.link ?? null,
    item.target ?? null,
  ]));
}

export function computeDigest(rows) {
  return sha256Text(JSON.stringify(rows));
}

function linkOpsForHosts(scanResult, ssotReal, name, { skipOk = true } = {}) {
  const ops = [];
  const blockers = [];
  for (const host of scanResult.hosts) {
    const item = itemOf(host, name);
    if (skipOk && item?.category === 'ok') continue;
    if (host.real === null) {
      blockers.push({ hostId: host.id, name, reason: 'host-missing' });
      continue;
    }
    const linkPath = path.join(host.real, name);
    const target = path.join(ssotReal, name);
    // 已有软链（悬空/别名/错指）走修复，避免 create-link 撞上已存在的路径。
    if (item?.link) {
      ops.push({ type: 'repair-link', hostId: host.id, name, linkPath, target, currentLink: item.link, reason: item.category });
    } else {
      ops.push({ type: 'create-link', hostId: host.id, name, linkPath, target });
    }
  }
  return { ops, blockers };
}

/**
 * 在内存里算出计划，不落盘、不产生令牌副作用。返回的对象含 approvalToken。
 * 供 Host 的只读预览使用：预览不写 plans 目录，真正的执行仍走 CLI 的两步式流程。
 */
export async function composePlan({ config, scanResult, kind = 'links', params = {} }) {
  if (!PLAN_KINDS.includes(kind)) throw Object.assign(new Error(`未知计划类型: ${kind}`), { code: 'BAD_KIND' });

  const blockers = [];
  const skip = [];
  let ops = [];
  const ssotReal = scanResult.ssot?.real ?? null;

  if (ssotReal === null) blockers.push({ reason: 'ssot-missing' });

  if (kind === 'links') {
    if (!scanResult.canWrite) blockers.push({ reason: 'scan-blocked' });
    const onlyName = typeof params.name === 'string' && params.name !== '' ? params.name : null;
    const onlyHost = typeof params.hostId === 'string' && params.hostId !== '' ? params.hostId : null;
    for (const host of scanResult.hosts) {
      if (onlyHost !== null && host.id !== onlyHost) continue;
      if (host.real === null) {
        blockers.push({ hostId: host.id, reason: host.error ?? 'host-missing' });
        continue;
      }
      for (const item of host.items) {
        if (onlyName !== null && item.name !== onlyName) continue;
        if (item.action === 'create-link') {
          ops.push({
            type: 'create-link',
            hostId: host.id,
            name: item.name,
            linkPath: path.join(host.real, item.name),
            target: path.join(ssotReal, item.name),
          });
        } else if (item.action === 'repair-link') {
          ops.push({
            type: 'repair-link',
            hostId: host.id,
            name: item.name,
            linkPath: path.join(host.real, item.name),
            target: path.join(ssotReal, item.name),
            currentLink: item.link ?? null,
            reason: item.category,
          });
        } else if (item.action === 'remove-link') {
          ops.push({
            type: 'remove-link',
            hostId: host.id,
            name: item.name,
            linkPath: path.join(host.real, item.name),
            prevLink: item.link ?? null,
            reason: item.category,
          });
        } else if (item.category !== 'ok' && item.category !== 'ignored') {
          skip.push({ hostId: host.id, name: item.name, category: item.category, action: item.action });
        }
      }
    }
  }

  if (kind === 'adopt') {
    const { name, hostId } = params;
    if (typeof name !== 'string' || typeof hostId !== 'string') {
      blockers.push({ reason: 'adopt 需要 name 与 hostId' });
    } else {
      const host = scanResult.hosts.find((h) => h.id === hostId);
      const item = host ? itemOf(host, name) : null;
      if (!host || host.real === null) blockers.push({ hostId, name, reason: 'host-missing' });
      else if (!item || item.category !== 'entity-orphan') blockers.push({ hostId, name, reason: '不是 entity-orphan' });
      else {
        const from = path.join(host.real, name);
        if (!(await hasReadableSkill(from))) blockers.push({ hostId, name, reason: '源目录缺少可读 SKILL.md' });
        blockers.push(...contentConflicts(scanResult, hostId, name, 'entity-orphan'));
        const gs = await gitStatus(config.ssot.path, config.git);
        if (!gs.isRepo) blockers.push({ reason: 'SSOT 不是 git 仓库，拒绝移动目录' });
        else if (gs.dirty) blockers.push({ reason: `SSOT 工作树不干净(${gs.changes.length} 项)，拒绝移动目录` });

        if (blockers.length === 0) {
          ops.push({ type: 'adopt', hostId, name, from, to: path.join(ssotReal, name) });
          const link = linkOpsForHosts(scanResult, ssotReal, name, { skipOk: true });
          ops.push(...link.ops);
          blockers.push(...link.blockers);
        }
      }
    }
  }

  if (kind === 'conflict') {
    const { name, hostId, choice = 'keep-ssot' } = params;
    if (choice !== 'keep-ssot') {
      blockers.push({ reason: `P1a 只支持 keep-ssot，${choice} 会改写 SSOT 内容，留待后续版本` });
    } else if (typeof name !== 'string' || typeof hostId !== 'string') {
      blockers.push({ reason: 'conflict 需要 name 与 hostId' });
    } else {
      const host = scanResult.hosts.find((h) => h.id === hostId);
      const item = host ? itemOf(host, name) : null;
      if (!host || host.real === null) blockers.push({ hostId, name, reason: 'host-missing' });
      else if (!item || item.category !== 'entity-conflict') blockers.push({ hostId, name, reason: '不是 entity-conflict' });
      else {
        const gs = await gitStatus(config.ssot.path, config.git);
        if (!gs.isRepo) blockers.push({ reason: 'SSOT 不是 git 仓库，拒绝移动目录' });
        else if (gs.dirty) blockers.push({ reason: `SSOT 工作树不干净(${gs.changes.length} 项)，拒绝移动目录` });

        blockers.push(...contentConflicts(scanResult, hostId, name, 'entity-conflict'));
        ops.push({
          type: 'backup-and-remove',
          hostId,
          name,
          from: path.join(host.real, name),
          target: path.join(ssotReal, name),
        });
        const link = linkOpsForHosts(scanResult, ssotReal, name, { skipOk: true });
        ops.push(...link.ops);
        blockers.push(...link.blockers);
      }
    }
  }

  const rows = scopeRows(scanResult, kind, params);
  const digest = computeDigest(rows);
  const planId = `${kind}-${randomId(6)}`;
  const approvalToken = randomId(16);
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + PLAN_TTL_MS).toISOString();

  const record = {
    planId,
    kind,
    params,
    createdAt,
    expiresAt,
    digest,
    scope: rows,
    ops,
    skip,
    blockers,
    summary: summarize(ops, skip, blockers),
    tokenHash: sha256Text(approvalToken),
    ssot: config.ssot.path,
    scanAt: scanResult.scannedAt,
  };

  return { ...record, approvalToken };
}

/**
 * 生成不可变执行计划并落盘。返回的对象含 approvalToken（只打印一次，不落盘），
 * 落盘文件里只有 tokenHash。
 */
export async function buildPlan(args) {
  const plan = await composePlan(args);
  await savePlan(args.config.stateDir, plan);
  return plan;
}

export async function savePlan(stateDir, plan) {
  const { approvalToken, ...record } = plan;
  await writeJsonAtomic(planFile(stateDir, plan.planId), record);
  return record;
}

function summarize(ops, skip, blockers) {
  const byType = {};
  for (const op of ops) byType[op.type] = (byType[op.type] ?? 0) + 1;
  return { ops: ops.length, byType, skipped: skip.length, blocked: blockers.length };
}

export function verifyApproval(record, token) {
  if (typeof token !== 'string' || token === '') {
    throw Object.assign(new Error('缺少批准令牌'), { code: 'APPROVAL_REQUIRED' });
  }
  if (sha256Text(token) !== record.tokenHash) {
    throw Object.assign(new Error('批准令牌不匹配'), { code: 'APPROVAL_MISMATCH' });
  }
  if (Date.parse(record.expiresAt) < Date.now()) {
    throw Object.assign(new Error(`计划已过期(${record.expiresAt})，请重新 plan`), { code: 'PLAN_EXPIRED' });
  }
}

export async function loadPlan(stateDir, planId) {
  const file = planFile(stateDir, planId);
  try {
    return await readJson(file);
  } catch (error) {
    throw Object.assign(new Error(`找不到计划 ${planId}`), { code: 'PLAN_MISSING', cause: error });
  }
}
