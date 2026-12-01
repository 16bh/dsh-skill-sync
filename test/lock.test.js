import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tempRoot } from './fixture.js';
import { acquireLock, LOCK_FILE } from '../src/core/lock.js';
import { exists } from '../src/core/fsutil.js';

async function stateDir() {
  const root = await tempRoot();
  const dir = path.join(root, 'state');
  await mkdir(dir, { recursive: true });
  return dir;
}

test('同一 state 目录同时只能有一个持有者', async () => {
  const dir = await stateDir();
  const first = await acquireLock(dir, { op: 'apply:links' });
  assert.equal(first.op, 'apply:links');

  const error = await acquireLock(dir).catch((err) => err);
  assert.equal(error.code, 'LOCKED');
  assert.equal(error.holder.pid, process.pid);

  await first.release();
  assert.equal(await exists(path.join(dir, LOCK_FILE)), false);

  const second = await acquireLock(dir, { op: 'apply:links' });
  await second.release();
});

test('释放时只删自己的锁，被别人接管后不再动锁文件', async () => {
  const dir = await stateDir();
  const file = path.join(dir, LOCK_FILE);

  const mine = await acquireLock(dir);
  await writeFile(file, JSON.stringify({ id: 'other', pid: process.pid, op: 'x', startedAt: new Date().toISOString() }));

  await mine.release();
  assert.equal(await exists(file), true);
  const holder = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(holder.id, 'other');
});

test('持有者进程已死时接管陈旧锁', async () => {
  const dir = await stateDir();
  const file = path.join(dir, LOCK_FILE);
  await writeFile(file, JSON.stringify({ id: 'dead', pid: 999999, op: 'crashed', startedAt: new Date().toISOString() }));

  const lock = await acquireLock(dir, { op: 'apply:links' });
  assert.equal(lock.op, 'apply:links');
  assert.notEqual(lock.id, 'dead');
  await lock.release();
});

test('超过 TTL 的活跃进程锁也可接管', async () => {
  const dir = await stateDir();
  const file = path.join(dir, LOCK_FILE);
  const old = new Date(Date.now() - 10 * 60_000).toISOString();
  await writeFile(file, JSON.stringify({ id: 'slow', pid: process.pid, op: 'stuck', startedAt: old }));

  const fresh = new Date().toISOString();
  const lock = await acquireLock(dir, { op: 'apply:links', ttlMs: 60_000 });
  assert.notEqual(lock.id, 'slow');

  await writeFile(file, JSON.stringify({ id: 'slow', pid: process.pid, op: 'stuck', startedAt: fresh }));
  await assert.rejects(() => acquireLock(dir, { ttlMs: 60_000 }), { code: 'LOCKED' });
  await lock.release();
});

test('并发调用同时抢锁只有一个成功', async () => {
  const dir = await stateDir();
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () => acquireLock(dir, { op: 'race' })),
  );
  const winners = results.filter((entry) => entry.status === 'fulfilled');
  const losers = results.filter((entry) => entry.status === 'rejected');
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 4);
  for (const loser of losers) assert.equal(loser.reason.code, 'LOCKED');
  await winners[0].value.release();
});
