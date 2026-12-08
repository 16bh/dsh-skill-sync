import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readlink, symlink } from 'node:fs/promises';

import { createConfigLoader, createPanelService } from '../host/routes.js';
import { buildWriteFixture } from './fixture.js';

function serviceFor(config) {
  const loadValidated = async () => ({ ok: true, errors: [], config });
  return createPanelService({ loadValidated });
}

test('面板 apply：拒绝没有 confirm: true 的请求', async () => {
  const { config } = await buildWriteFixture();
  const service = serviceFor(config);
  await assert.rejects(() => service.apply({ kind: 'links' }), (error) => error.code === 'APPROVAL_REQUIRED');
});

test('面板 apply：补链接后宿主与 SSOT 一致', async () => {
  const { config, codex, claude, dsh, ssot } = await buildWriteFixture();
  const service = serviceFor(config);

  const before = await service.status();
  assert.ok(before.totals.high > 0 || before.totals.warnings > 0, '夹具应有差异');

  const outcome = await service.apply({ kind: 'links', confirm: true });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.noop, undefined);
  assert.ok(outcome.applied > 0);
  assert.equal(typeof outcome.managed, 'number');

  // beta 在 codex 侧是 missing，apply 后应指向 SSOT
  assert.equal(await readlink(path.join(codex, 'beta')), path.join(ssot, 'beta'));
  // claude 侧 beta 也是 missing
  assert.equal(await readlink(path.join(claude, 'beta')), path.join(ssot, 'beta'));

  const after = await service.status();
  assert.equal(after.hosts.find((host) => host.id === 'dsh').counts.missing ?? 0, 0);
  const codexAfter = after.hosts.find((host) => host.id === 'codex');
  assert.equal(codexAfter.counts.missing ?? 0, 0);
  assert.equal(codexAfter.counts.broken ?? 0, 0);

  // 落盘的计划与台账都在
  assert.equal(after.ledger.present, true);
  assert.ok(after.ledger.managed > 0);
});

test('面板 apply：计划为空时返回 noop 而不是报错', async () => {
  const { config } = await buildWriteFixture();
  const service = serviceFor(config);
  await service.apply({ kind: 'links', confirm: true });
  const second = await service.apply({ kind: 'links', confirm: true });
  assert.equal(second.ok, true);
  assert.equal(second.noop, true);
  assert.equal(second.applied, 0);
});

test('面板 apply：有阻塞项时拒绝执行', async () => {
  const { config } = await buildWriteFixture();
  // adopt 缺少 name/hostId，必然产生阻塞
  const service = serviceFor(config);
  await assert.rejects(() => service.apply({ kind: 'adopt', confirm: true }), (error) => {
    assert.equal(error.code !== undefined, true);
    return true;
  });
});

test('面板 apply：先 apply 后 plan 预览为 0 操作', async () => {
  const { config } = await buildWriteFixture();
  const service = serviceFor(config);
  await service.apply({ kind: 'links', confirm: true });
  const preview = await service.plan({ kind: 'links' });
  assert.equal(preview.preview, true);
  assert.equal(preview.summary.ops, 0);
});

test('面板 apply：不把 approvalToken 返回给调用方', async () => {
  const { config } = await buildWriteFixture();
  const service = serviceFor(config);
  const outcome = await service.apply({ kind: 'links', confirm: true });
  assert.equal(outcome.approvalToken, undefined);
  assert.equal(JSON.stringify(outcome).includes('approvalToken'), false);
});

test('createConfigLoader：内联配置可直接用', async () => {
  const { config } = await buildWriteFixture();
  const load = createConfigLoader({ config });
  const validated = await load();
  assert.equal(validated.ok, true);
  assert.equal(validated.config.hosts.length, 3);
});

test('面板 apply：带 name+host 的 links 只动这一条，其余保持原样', async () => {
  const { config, codex, claude, ssot } = await buildWriteFixture();
  const service = serviceFor(config);

  const before = await service.status();
  const pendingBefore = before.hosts
    .flatMap((host) => host.differences.map((item) => `${host.id}/${item.name}/${item.category}`))
    .sort();
  assert.ok(pendingBefore.length > 1, '夹具里应有多条差异，否则这条测试没有意义');

  // 只修 codex 上的 beta
  const outcome = await service.apply({ kind: 'links', name: 'beta', host: 'codex', confirm: true });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.applied, 1, '只应产生一个操作');
  assert.equal(await readlink(path.join(codex, 'beta')), path.join(ssot, 'beta'));

  const after = await service.status();
  const pendingAfter = after.hosts
    .flatMap((host) => host.differences.map((item) => `${host.id}/${item.name}/${item.category}`))
    .sort();
  const expected = pendingBefore.filter((key) => key !== 'codex/beta/missing');
  assert.deepEqual(pendingAfter, expected, '除被修的那一条外，其他差异必须原样保留');

  await assert.rejects(() => readlink(path.join(claude, 'beta')), 'claude 上的 beta 不应被顺手创建');
});

test('面板 apply：预览后链接现场改变时要求重新预览', async () => {
  const { config, codex, ssot } = await buildWriteFixture();
  const service = serviceFor(config);
  const params = { kind: 'links', host: 'codex', name: 'beta' };
  const preview = await service.plan(params);
  assert.equal(preview.ops.length, 1);
  await symlink(path.join(ssot, 'beta'), path.join(codex, 'beta'));
  await assert.rejects(() => service.apply({ ...params, confirm: true, previewDigest: preview.previewDigest }),
    (error) => error.code === 'PLAN_STALE');
  assert.equal(await readlink(path.join(codex, 'beta')), path.join(ssot, 'beta'));
});
