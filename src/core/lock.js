import path from 'node:path';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { randomId } from './fsutil.js';

export const LOCK_FILE = 'lock';
export const DEFAULT_TTL_MS = 60_000;

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

async function readHolder(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * SSOT 级互斥锁：O_EXCL 原子创建。
 * 持有者进程已死或超过 TTL 视为陈旧锁，可以接管；否则立刻抛 LOCKED。
 */
export async function acquireLock(stateDir, { op = 'apply', ttlMs = DEFAULT_TTL_MS } = {}) {
  const file = path.join(stateDir, LOCK_FILE);
  await mkdir(stateDir, { recursive: true });
  const payload = JSON.stringify({
    id: randomId(4),
    pid: process.pid,
    op,
    startedAt: new Date().toISOString(),
  });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let handle = null;
    try {
      handle = await open(file, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const holder = await readHolder(file);
      const age = holder?.startedAt ? Date.now() - Date.parse(holder.startedAt) : Number.POSITIVE_INFINITY;
      const stale = holder === null || !pidAlive(holder.pid) || age > ttlMs;
      if (!stale) {
        throw Object.assign(
          new Error(`另有操作进行中: ${holder.op} (pid ${holder.pid}，开始于 ${holder.startedAt})`),
          { code: 'LOCKED', holder },
        );
      }
      await unlink(file).catch(() => {});
      continue;
    }

    try {
      await handle.writeFile(payload, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }

    const meta = JSON.parse(payload);
    return {
      file,
      ...meta,
      release: async () => {
        const current = await readHolder(file);
        if (current?.id === meta.id) await unlink(file).catch(() => {});
      },
    };
  }

  throw Object.assign(new Error('获取锁失败：锁文件反复被抢占'), { code: 'LOCKED' });
}
