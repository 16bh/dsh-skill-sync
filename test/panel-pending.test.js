import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { lstat, readlink } from 'node:fs/promises';

import { createPanelService } from '../host/routes.js';
import { buildCleanFixture, buildWriteFixture } from './fixture.js';

function serviceFor(config) {
  const loadValidated = async () => ({ ok: true, errors: [], config });
  return createPanelService({ loadValidated });
}

test('面板 status：pending 列出 orphan 与 conflict 并给出处理动作', async () => {
  const { config } = await buildWriteFixture();
  const service = serviceFor(config);
  const status = await service.status();

  const pending = status.pending;
  assert.ok(Array.isArray(pending));
  const orphan = pending.find((item) => item.name === 'orphan-skill');
  assert.deepEqual(orphan, {
    hostId: 'claude',
    hostLabel: 'Claude Code',
    name: 'orphan-skill',
    category: 'entity-orphan',
    kind: 'adopt',
  });
  const conflict = pending.find((item) => item.name === 'conflict-skill');
  assert.equal(conflict.hostId, 'codex');
  assert.equal(conflict.kind, 'conflict');
  assert.equal(conflict.category, 'entity-conflict');
});

test('面板 status：一致时 pending 为空', async () => {
  const { config } = await buildCleanFixture();
  const service = serviceFor({ ...config, git: { remote: 'origin' } });
  const status = await service.status();
  assert.deepEqual(status.pending, []);
});

test('面板 apply：links 计划不处理 pending，orphan 仍然存在', async () => {
  const { config, claude } = await buildWriteFixture();
  const service = serviceFor(config);

  const outcome = await service.apply({ kind: 'links', confirm: true });
  assert.equal(outcome.ok, true);
  assert.ok(outcome.applied > 0);

  const status = await service.status();
  assert.ok(status.pending.some((item) => item.name === 'orphan-skill'), 'links 计划不该吞掉 orphan');
  const stat = await lstat(path.join(claude, 'orphan-skill'));
  assert.equal(stat.isDirectory(), true, 'orphan 应该还是实体目录');
});

test('面板 apply：从 pending 条目收编 orphan 后三端都有软链', async () => {
  const { config, ssot, codex, claude, dsh } = await buildWriteFixture();
  const service = serviceFor(config);

  const before = await service.status();
  const orphan = before.pending.find((item) => item.name === 'orphan-skill');
  assert.ok(orphan);

  const outcome = await service.apply({ kind: orphan.kind, name: orphan.name, host: orphan.hostId, confirm: true });
  assert.equal(outcome.ok, true);
  assert.ok(outcome.applied > 0);

  const target = path.join(ssot, 'orphan-skill');
  for (const host of [codex, claude, dsh]) {
    assert.equal(await readlink(path.join(host, 'orphan-skill')), target);
  }

  const after = await service.status();
  assert.equal(after.pending.some((item) => item.name === 'orphan-skill'), false);
});

test('面板 apply：从 pending 条目裁定 conflict（保留 SSOT）后变为软链', async () => {
  const { config, ssot, codex } = await buildWriteFixture();
  const service = serviceFor(config);

  const before = await service.status();
  const conflict = before.pending.find((item) => item.name === 'conflict-skill');
  assert.ok(conflict);

  const outcome = await service.apply({ kind: conflict.kind, name: conflict.name, host: conflict.hostId, confirm: true });
  assert.equal(outcome.ok, true);
  assert.equal(await readlink(path.join(codex, 'conflict-skill')), path.join(ssot, 'conflict-skill'));

  const after = await service.status();
  assert.equal(after.pending.some((item) => item.name === 'conflict-skill'), false);
});
