import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { makeFiles, buildWriteFixture } from './fixture.js';
import { scan } from '../src/core/scan.js';
import { buildPlan, computeDigest, loadPlan, scopeRows, verifyApproval } from '../src/core/plan.js';

test('links 计划覆盖三端缺失的链接，实体目录不自动处理', async () => {
  const { config } = await buildWriteFixture();
  const result = await scan(config);
  const plan = await buildPlan({ config, scanResult: result, kind: 'links' });

  assert.deepEqual(plan.ops.map((op) => [op.type, op.hostId, op.name]).sort(), [
    ['create-link', 'claude', 'alpha'],
    ['create-link', 'claude', 'beta'],
    ['create-link', 'claude', 'conflict-skill'],
    ['create-link', 'codex', 'beta'],
    ['create-link', 'dsh', 'conflict-skill'],
  ]);
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(
    plan.skip.map((entry) => [entry.hostId, entry.name]).sort(),
    [['claude', 'orphan-skill'], ['codex', 'conflict-skill']],
  );
  assert.equal(plan.summary.ops, 5);
  assert.equal(plan.digest, computeDigest(scopeRows(result, 'links', {})));
});

test('计划落盘只存令牌摘要，令牌本身只返回一次', async () => {
  const { config } = await buildWriteFixture();
  const result = await scan(config);
  const plan = await buildPlan({ config, scanResult: result, kind: 'links' });

  assert.match(plan.approvalToken, /^[0-9a-f]{32}$/);
  const stored = await loadPlan(config.stateDir, plan.planId);
  assert.equal(stored.approvalToken, undefined);
  assert.notEqual(stored.tokenHash, plan.approvalToken);
  assert.equal(stored.digest, plan.digest);

  verifyApproval(stored, plan.approvalToken);

  assert.throws(() => verifyApproval(stored, 'f'.repeat(32)), { code: 'APPROVAL_MISMATCH' });
  assert.throws(() => verifyApproval(stored, ''), { code: 'APPROVAL_REQUIRED' });
  assert.throws(
    () => verifyApproval({ ...stored, expiresAt: new Date(Date.now() - 1000).toISOString() }, plan.approvalToken),
    { code: 'PLAN_EXPIRED' },
  );
});

test('现场变化会让摘要失配', async () => {
  const { config, codex, ssot } = await buildWriteFixture();
  const result = await scan(config);
  const plan = await buildPlan({ config, scanResult: result, kind: 'links' });

  const { symlink } = await import('node:fs/promises');
  await symlink(path.join(ssot, 'beta'), path.join(codex, 'beta'));

  const after = await scan(config);
  assert.notEqual(computeDigest(scopeRows(after, 'links', {})), plan.digest);
});

test('adopt 计划 = 移动目录 + 三端补链接', async () => {
  const { config } = await buildWriteFixture();
  const result = await scan(config);
  const plan = await buildPlan({
    config,
    scanResult: result,
    kind: 'adopt',
    params: { name: 'orphan-skill', hostId: 'claude' },
  });

  assert.deepEqual(plan.blockers, []);
  const adopt = plan.ops.find((op) => op.type === 'adopt');
  assert.equal(adopt.from, path.join(config.hosts[1].path, 'orphan-skill'));
  assert.equal(adopt.to, path.join(config.ssot.path, 'orphan-skill'));
  assert.deepEqual(
    plan.ops.filter((op) => op.type === 'create-link').map((op) => op.hostId).sort(),
    ['claude', 'codex', 'dsh'],
  );
});

test('adopt 对已有软链的宿主生成修复而不是创建', async () => {
  const { config, dsh, ssot } = await buildWriteFixture();
  const { symlink } = await import('node:fs/promises');
  await symlink(path.join(ssot, 'gone-skill'), path.join(dsh, 'orphan-skill'));

  const result = await scan(config);
  const plan = await buildPlan({
    config,
    scanResult: result,
    kind: 'adopt',
    params: { name: 'orphan-skill', hostId: 'claude' },
  });

  assert.deepEqual(plan.blockers, []);
  const dshOp = plan.ops.find((op) => op.hostId === 'dsh');
  assert.equal(dshOp.type, 'repair-link');
  assert.equal(dshOp.currentLink, path.join(ssot, 'gone-skill'));
  assert.equal(plan.ops.find((op) => op.hostId === 'codex').type, 'create-link');
});

test('SSOT 工作树不干净时 adopt 与 conflict 都拒绝', async () => {
  const { config, ssot } = await buildWriteFixture();
  await makeFiles(ssot, { 'alpha/notes.md': 'dirty\n' });
  const result = await scan(config);

  const adopt = await buildPlan({
    config,
    scanResult: result,
    kind: 'adopt',
    params: { name: 'orphan-skill', hostId: 'claude' },
  });
  assert.ok(adopt.blockers.some((blocker) => /不干净/.test(blocker.reason)));

  const conflict = await buildPlan({
    config,
    scanResult: result,
    kind: 'conflict',
    params: { name: 'conflict-skill', hostId: 'codex', choice: 'keep-ssot' },
  });
  assert.ok(conflict.blockers.some((blocker) => /不干净/.test(blocker.reason)));
});

test('adopt 拒绝其他 host 的同名条目与缺 SKILL.md 的目录', async () => {
  const { config, claude } = await buildWriteFixture();
  const { rm, mkdir } = await import('node:fs/promises');
  await rm(path.join(claude, 'orphan-skill'), { recursive: true });
  await mkdir(path.join(claude, 'no-skill'));
  const result = await scan(config);

  const plan = await buildPlan({
    config,
    scanResult: result,
    kind: 'adopt',
    params: { name: 'no-skill', hostId: 'claude' },
  });
  assert.ok(plan.blockers.length > 0);
});

test('conflict 只支持 keep-ssot', async () => {
  const { config } = await buildWriteFixture();
  const result = await scan(config);
  const keep = await buildPlan({
    config,
    scanResult: result,
    kind: 'conflict',
    params: { name: 'conflict-skill', hostId: 'codex', choice: 'keep-ssot' },
  });
  assert.deepEqual(keep.blockers, []);
  assert.deepEqual(
    keep.ops.map((op) => [op.type, op.hostId]).sort(),
    [['backup-and-remove', 'codex'], ['create-link', 'claude'], ['create-link', 'codex'], ['create-link', 'dsh']],
  );

  const other = await buildPlan({
    config,
    scanResult: result,
    kind: 'conflict',
    params: { name: 'conflict-skill', hostId: 'codex', choice: 'overwrite-ssot' },
  });
  assert.ok(other.blockers.some((blocker) => /keep-ssot/.test(blocker.reason)));
});

test('未知计划类型被拒绝', async () => {
  const { config } = await buildWriteFixture();
  const result = await scan(config);
  await assert.rejects(() => buildPlan({ config, scanResult: result, kind: 'nope' }), { code: 'BAD_KIND' });
});
