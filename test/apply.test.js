import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { lstat, readFile, readdir, readlink, symlink } from 'node:fs/promises';
import { buildWriteFixture, makeFiles } from './fixture.js';
import { scan } from '../src/core/scan.js';
import { buildPlan, loadPlan } from '../src/core/plan.js';
import { applyPlan } from '../src/core/apply.js';
import { readLedger } from '../src/core/ledger.js';
import { exists, isSymlink } from '../src/core/fsutil.js';

async function prepared(fixture, kind = 'links', params = {}) {
  const scanResult = await scan(fixture.config);
  return buildPlan({ config: fixture.config, scanResult, kind, params });
}

test('apply 建立缺失链接并写入台账', async () => {
  const fixture = await buildWriteFixture();
  const { config, codex, claude, dsh, ssot } = fixture;
  const plan = await prepared(fixture);

  const outcome = await applyPlan({ config, planRecord: plan, token: plan.approvalToken });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.applied, 5);
  assert.deepEqual(outcome.backups, []);

  assert.equal(await readlink(path.join(codex, 'beta')), path.join(ssot, 'beta'));
  assert.equal(await readlink(path.join(claude, 'alpha')), path.join(ssot, 'alpha'));
  assert.equal(await readlink(path.join(claude, 'conflict-skill')), path.join(ssot, 'conflict-skill'));
  assert.equal(await readlink(path.join(dsh, 'conflict-skill')), path.join(ssot, 'conflict-skill'));

  const ledger = await readLedger(config.stateDir);
  assert.equal(ledger.present, true);
  assert.equal(Object.keys(ledger.links.codex).length, 1);
  assert.equal(ledger.links.codex.beta.target, path.join(ssot, 'beta'));
  assert.equal(Object.keys(ledger.links.claude).length, 3);
  assert.equal(outcome.managed, 5);

  const again = await prepared(fixture);
  assert.deepEqual(again.ops, []);
  assert.equal(again.summary.skipped, 2);
});

test('令牌错误或计划被阻塞时拒绝执行', async () => {
  const fixture = await buildWriteFixture();
  const { config, ssot, codex } = fixture;
  const plan = await prepared(fixture);

  await assert.rejects(() => applyPlan({ config, planRecord: plan, token: '0'.repeat(16) }), {
    code: 'APPROVAL_MISMATCH',
  });
  await assert.rejects(() => applyPlan({ config, planRecord: plan, token: '' }), { code: 'APPROVAL_REQUIRED' });

  await makeFiles(ssot, { 'alpha/notes.md': 'dirty\n' });
  const blocked = await prepared(fixture, 'adopt', { name: 'orphan-skill', hostId: 'claude' });
  await assert.rejects(() => applyPlan({ config, planRecord: blocked, token: blocked.approvalToken }), {
    code: 'BLOCKED',
  });
  assert.equal(await exists(path.join(codex, 'beta')), false);
});

test('生成计划后现场变化会被摘要检查拦下', async () => {
  const fixture = await buildWriteFixture();
  const { config, codex, ssot } = fixture;
  const plan = await prepared(fixture);

  await symlink(path.join(ssot, 'beta'), path.join(codex, 'beta'));

  await assert.rejects(() => applyPlan({ config, planRecord: plan, token: plan.approvalToken }), {
    code: 'PLAN_STALE',
  });
  assert.equal(await exists(path.join(config.stateDir, 'managed.json')), false);
});

test('中途失败按逆序回滚，台账不落盘', async () => {
  const fixture = await buildWriteFixture();
  const { config, codex, claude, dsh } = fixture;
  const plan = await prepared(fixture);

  let calls = 0;
  const error = await applyPlan({
    config,
    planRecord: plan,
    token: plan.approvalToken,
    faults: {
      afterOp: () => {
        calls += 1;
        if (calls === 3) throw new Error('注入的故障');
      },
    },
  }).catch((err) => err);

  assert.equal(error.code, 'APPLY_FAILED');
  assert.match(error.message, /注入的故障/);
  assert.deepEqual(error.rollbackErrors, []);

  for (const [dir, name] of [[codex, 'beta'], [claude, 'alpha'], [claude, 'beta'], [claude, 'conflict-skill'], [dsh, 'conflict-skill']]) {
    assert.equal(await lstat(path.join(dir, name)).catch(() => null).then((s) => s !== null), false, `${dir}/${name} 未回滚`);
  }
  assert.equal(await exists(path.join(config.stateDir, 'managed.json')), false);
});

test('adopt 把实体目录移入 SSOT，备份后在三端补链接', async () => {
  const fixture = await buildWriteFixture();
  const { config, ssot, claude, codex, dsh } = fixture;
  const plan = await prepared(fixture, 'adopt', { name: 'orphan-skill', hostId: 'claude' });

  const outcome = await applyPlan({ config, planRecord: plan, token: plan.approvalToken });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.applied, 4);
  assert.equal(outcome.backups.length, 1);

  assert.equal(await exists(path.join(claude, 'orphan-skill')), true);
  assert.equal(await isSymlink(path.join(claude, 'orphan-skill')), true);
  assert.equal(await readlink(path.join(claude, 'orphan-skill')), path.join(ssot, 'orphan-skill'));
  assert.equal(await exists(path.join(ssot, 'orphan-skill', 'SKILL.md')), true);
  assert.equal(await readlink(path.join(codex, 'orphan-skill')), path.join(ssot, 'orphan-skill'));
  assert.equal(await readlink(path.join(dsh, 'orphan-skill')), path.join(ssot, 'orphan-skill'));

  const backupDir = outcome.backups[0];
  assert.match(backupDir, /backups/);
  assert.equal(await exists(path.join(backupDir, 'SKILL.md')), true);
  const manifestFile = JSON.parse(await readFile(`${backupDir}.manifest.json`, 'utf8'));
  assert.equal(manifestFile.fileCount, 1);
  assert.match(manifestFile.digest, /^[0-9a-f]{64}$/);

  const ledger = await readLedger(config.stateDir);
  assert.equal(ledger.links.claude['orphan-skill'].target, path.join(ssot, 'orphan-skill'));
});

test('conflict keep-ssot 把宿主的同名实体目录移入备份并替换为链接', async () => {
  const fixture = await buildWriteFixture();
  const { config, ssot, codex, claude, dsh } = fixture;
  const plan = await prepared(fixture, 'conflict', { name: 'conflict-skill', hostId: 'codex', choice: 'keep-ssot' });

  const outcome = await applyPlan({ config, planRecord: plan, token: plan.approvalToken });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.applied, 4);
  assert.equal(outcome.backups.length, 1);

  assert.equal(await isSymlink(path.join(codex, 'conflict-skill')), true);
  assert.equal(await readlink(path.join(codex, 'conflict-skill')), path.join(ssot, 'conflict-skill'));
  assert.equal(await readlink(path.join(claude, 'conflict-skill')), path.join(ssot, 'conflict-skill'));
  assert.equal(await readlink(path.join(dsh, 'conflict-skill')), path.join(ssot, 'conflict-skill'));

  const removed = await readdir(path.join(outcome.backups[0], '..'));
  assert.ok(removed.some((name) => name.endsWith('.removed')));
  const ledger = await readLedger(config.stateDir);
  assert.equal(ledger.links.codex['conflict-skill'].target, path.join(ssot, 'conflict-skill'));
});

test('计划文件不含令牌，loadPlan 可读回', async () => {
  const fixture = await buildWriteFixture();
  const plan = await prepared(fixture);
  const stored = await loadPlan(fixture.config.stateDir, plan.planId);
  assert.equal(stored.planId, plan.planId);
  assert.equal(stored.tokenHash.length, 64);
  assert.equal(stored.approvalToken, undefined);
  await assert.rejects(() => loadPlan(fixture.config.stateDir, 'links-nope'), { code: 'PLAN_MISSING' });
});
