import path from 'node:path';
import { readlink } from 'node:fs/promises';
import { scan } from './scan.js';
import { acquireLock } from './lock.js';
import { countManaged, dropManaged, readLedger, setManaged, writeLedger } from './ledger.js';
import {
  copyTree, createLink, exists, isSymlink, manifest, moveDir, removeLink, replaceLink, writeJsonAtomic,
} from './fsutil.js';
import { computeDigest, scopeRows, verifyApproval } from './plan.js';

class ApplyError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'ApplyError';
    this.code = code;
    Object.assign(this, extra);
  }
}

async function backupDirectory(stateDir, src, label) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(stateDir, 'backups', stamp, label);
  await copyTree(src, dest);
  const summary = await manifest(dest);
  await writeJsonAtomic(`${dest}.manifest.json`, {
    source: src,
    createdAt: new Date().toISOString(),
    ...summary,
  });
  return { dest, manifest: summary };
}

/** 逐条执行并记录 undo；任何一步失败都按逆序回滚。 */
async function runOps({ ops, config, ledger, faults }) {
  const journal = [];
  const backupsMade = [];

  const record = (desc, undo) => journal.push({ desc, undo });

  try {
    for (const [index, op] of ops.entries()) {
      const linkPath = op.linkPath ?? null;

      if (op.type === 'create-link') {
        if (await exists(linkPath)) {
          throw new ApplyError('PRECONDITION', `目标已存在，拒绝创建: ${linkPath}`);
        }
        await createLink(op.target, linkPath);
        record(`create-link ${linkPath}`, async () => removeLink(linkPath));
        setManaged(ledger, op.hostId, op.name, op.target);
      } else if (op.type === 'repair-link') {
        if (!(await isSymlink(linkPath))) {
          throw new ApplyError('PRECONDITION', `不是软链，拒绝修复: ${linkPath}`);
        }
        const current = await readlink(linkPath);
        if (op.currentLink !== null && current !== op.currentLink) {
          throw new ApplyError('PRECONDITION', `链接已被外部改动: ${linkPath}`);
        }
        await replaceLink(op.target, linkPath);
        record(`repair-link ${linkPath}`, async () => replaceLink(current, linkPath));
        setManaged(ledger, op.hostId, op.name, op.target);
      } else if (op.type === 'remove-link') {
        if (!(await isSymlink(linkPath))) {
          throw new ApplyError('PRECONDITION', `不是软链，拒绝删除: ${linkPath}`);
        }
        const current = await readlink(linkPath);
        if (op.prevLink !== null && current !== op.prevLink) {
          throw new ApplyError('PRECONDITION', `链接已被外部改动: ${linkPath}`);
        }
        await removeLink(linkPath);
        record(`remove-link ${linkPath}`, async () => createLink(current, linkPath));
        dropManaged(ledger, op.hostId, op.name);
      } else if (op.type === 'adopt') {
        if (await exists(op.to)) {
          throw new ApplyError('PRECONDITION', `SSOT 已存在同名目录: ${op.to}`);
        }
        if (!(await exists(op.from)) || (await isSymlink(op.from))) {
          throw new ApplyError('PRECONDITION', `源目录不可用: ${op.from}`);
        }
        const backup = await backupDirectory(config.stateDir, op.from, op.name);
        backupsMade.push(backup.dest);
        const moved = await moveDir(op.from, op.to);
        record(`adopt ${op.from} -> ${op.to}`, async () => moveDir(op.to, op.from));
        if (moved.mode === 'copy') backupsMade.push(`${op.name}(copy-verified)`);
      } else if (op.type === 'backup-and-remove') {
        if (!(await exists(op.from)) || (await isSymlink(op.from))) {
          throw new ApplyError('PRECONDITION', `源目录不可用: ${op.from}`);
        }
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const dest = path.join(config.stateDir, 'backups', stamp, op.name);
        await copyTree(op.from, dest);
        const summary = await manifest(op.from);
        await writeJsonAtomic(`${dest}.manifest.json`, {
          source: op.from,
          createdAt: new Date().toISOString(),
          ...summary,
        });
        backupsMade.push(dest);
        await moveDir(op.from, `${dest}.removed`);
        record(`backup-and-remove ${op.from}`, async () => moveDir(`${dest}.removed`, op.from));
      } else {
        throw new ApplyError('BAD_OP', `未知操作: ${op.type}`);
      }

      if (typeof faults?.afterOp === 'function') {
        await faults.afterOp({ index, op });
      }
    }
  } catch (error) {
    error.__journal = journal;
    error.__backups = backupsMade;
    throw error;
  }

  return { journal, backupsMade };
}

async function rollback(journal) {
  const errors = [];
  for (const entry of [...journal].reverse()) {
    try {
      await entry.undo();
    } catch (error) {
      errors.push(`${entry.desc}: ${error.code ?? error.message}`);
    }
  }
  return errors;
}

/**
 * 执行计划。顺序：校验令牌 → 加锁 → 重新扫描比对摘要 → 执行 → 写台账 → 解锁。
 * 任何失败都会逆序回滚已执行的操作。
 */
export async function applyPlan({ config, planRecord, token, ledger: providedLedger = null, faults = {} }) {
  verifyApproval(planRecord, token);

  if ((planRecord.blockers ?? []).length > 0) {
    throw new ApplyError('BLOCKED', `计划存在阻塞项: ${JSON.stringify(planRecord.blockers)}`);
  }

  const lock = await acquireLock(config.stateDir, { op: `apply:${planRecord.kind}` });
  try {
    const fresh = await scan(config, { ledger: providedLedger });
    const freshDigest = computeDigest(scopeRows(fresh, planRecord.kind, planRecord.params ?? {}));
    if (freshDigest !== planRecord.digest) {
      throw new ApplyError('PLAN_STALE', '现场与生成计划时不一致，请重新 plan');
    }
    if (!fresh.canWrite) {
      throw new ApplyError('BLOCKED', '扫描出现阻断级问题，拒绝写入');
    }

    const ledger = providedLedger ?? (await readLedger(config.stateDir));
    if (!ledger.links) ledger.links = {};

    let outcome;
    try {
      outcome = await runOps({
        ops: planRecord.ops ?? [],
        config,
        ledger,
        faults,
      });
    } catch (error) {
      const rollbackErrors = await rollback(error.__journal ?? []);
      throw new ApplyError('APPLY_FAILED', error.message, {
        cause: error,
        rollbackErrors,
        originalCode: error.code ?? null,
      });
    }

    await writeLedger(config.stateDir, ledger);

    return {
      ok: true,
      planId: planRecord.planId,
      kind: planRecord.kind,
      applied: (planRecord.ops ?? []).length,
      journal: outcome.journal.map((entry) => entry.desc),
      backups: outcome.backupsMade,
      managed: countManaged(ledger),
      lockId: lock.id,
    };
  } finally {
    await lock.release();
  }
}

export { ApplyError };
