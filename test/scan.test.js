import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chmod, rm } from 'node:fs/promises';

import { validateConfig } from '../src/core/config.js';
import { CATEGORY, scan } from '../src/core/scan.js';
import { buildCleanFixture, buildMixedFixture, categoriesOf, itemOf, makeLinks } from './fixture.js';

test('mixed fixture: SSOT 根分类正确', async () => {
  const { config } = await buildMixedFixture();
  const validated = validateConfig(config);
  assert.deepEqual(validated.errors, []);

  const result = await scan(validated.config);
  assert.equal(result.ssot.real !== null, true);
  assert.equal(result.ssot.skills, 5);
  assert.deepEqual(result.ssot.extras, ['_config']);
  assert.deepEqual(result.ssot.invalid, ['invalid-noskill']);
  assert.ok(result.ssot.ignored.some((i) => i.name === 'AGENTS.md' && i.reason === 'protected'));
  assert.ok(result.ssot.ignored.some((i) => i.name === '_host' && i.reason === 'undeclared-special'));
  assert.ok(result.ssot.unsupported.some((u) => u.name === 'plain.txt' && u.reason === 'ssot-file'));
  assert.equal(result.canWrite, false);
});

test('mixed fixture: codex 覆盖全部 host 侧状态', async () => {
  const { config } = await buildMixedFixture();
  const result = await scan(validateConfig(config).config);
  const codex = result.hosts.find((h) => h.id === 'codex');
  const cats = categoriesOf(codex);

  assert.equal(codex.desired, 6, '5 个 skill + 声明的 _config');
  assert.equal(cats['ok-skill'], CATEGORY.OK);
  assert.equal(cats['missing-skill'], CATEGORY.MISSING);
  assert.equal(cats['mismatch-skill'], CATEGORY.TARGET_MISMATCH);
  assert.equal(cats['broken-skill'], CATEGORY.BROKEN);
  assert.equal(cats['conflict-skill'], CATEGORY.ENTITY_CONFLICT);
  assert.equal(cats['orphan-skill'], CATEGORY.ENTITY_ORPHAN);
  assert.equal(cats['_config'], CATEGORY.OK);
  assert.equal(cats.foreign, CATEGORY.FOREIGN_LINK);
  assert.equal(cats['stray.txt'], CATEGORY.UNSUPPORTED_FILE);

  const mismatch = itemOf(codex, 'mismatch-skill');
  assert.equal(mismatch.detail, 'alias');
  assert.equal(mismatch.action, 'report-only', '未纳管的目标不符只报告');
  assert.equal(itemOf(codex, 'missing-skill').action, 'create-link');
  assert.equal(itemOf(codex, 'orphan-skill').action, 'adopt');
  assert.equal(itemOf(codex, 'broken-skill').action, 'remove-link', '未纳管的死链可删除，SSOT 里已无该实体');
});

test('mixed fixture: 无效 skill 不进入任何 host 期望投影', async () => {
  const { config } = await buildMixedFixture();
  const result = await scan(validateConfig(config).config);
  for (const host of result.hosts) {
    assert.equal(host.items.some((i) => i.name === 'invalid-noskill'), false);
  }
});

test('mixed fixture: 未声明的特殊条目按 ignored 处理', async () => {
  const { config } = await buildMixedFixture();
  const result = await scan(validateConfig(config).config);
  const dsh = result.hosts.find((h) => h.id === 'dsh');

  assert.equal(dsh.desired, 5, '_config 未声明，不进入 dsh 投影');
  const entry = itemOf(dsh, '_config');
  assert.equal(entry.category, CATEGORY.IGNORED);
  assert.equal(entry.reason, 'not-in-host-projection');
});

test('mixed fixture: 数量对比按各 host 自身投影', async () => {
  const { config } = await buildMixedFixture();
  const result = await scan(validateConfig(config).config);

  const codex = result.hosts.find((h) => h.id === 'codex');
  const claude = result.hosts.find((h) => h.id === 'claude');
  assert.equal(codex.counts[CATEGORY.OK], 2);
  assert.equal(claude.counts[CATEGORY.OK], 1);
  assert.equal(claude.counts[CATEGORY.MISSING], 4);
  assert.equal(claude.desired, 5);
});

test('clean fixture: 无问题时允许写', async () => {
  const { config } = await buildCleanFixture();
  const result = await scan(validateConfig(config).config);

  assert.equal(result.canWrite, true);
  assert.equal(result.totals.high, 0);
  assert.equal(result.totals.warnings, 0);
  assert.equal(result.totals.links, 2);
  assert.equal(result.ssot.skills, 2);
  assert.deepEqual(result.problems, []);
});

test('host 目录不可读: permission-denied 并阻断写', async () => {
  const { config, codex } = await buildCleanFixture();
  await chmod(codex, 0o000);
  try {
    const result = await scan(validateConfig(config).config);
    const host = result.hosts[0];

    assert.equal(result.canWrite, false);
    assert.ok(
      host.items.some((i) => i.category === CATEGORY.PERMISSION_DENIED)
      || host.error !== null,
    );
    assert.ok(result.problems.some((p) => p.category === CATEGORY.PERMISSION_DENIED));
  } finally {
    await chmod(codex, 0o755);
    await rm(path.dirname(codex), { recursive: true, force: true });
  }
});

test('host 目录缺失: 记录 scan-error', async () => {
  const { config, codex } = await buildCleanFixture();
  await rm(codex, { recursive: true, force: true });

  const result = await scan(validateConfig(config).config);
  const host = result.hosts[0];

  assert.equal(host.real, null);
  assert.equal(host.error, 'host-missing');
  assert.equal(result.canWrite, false);
  assert.ok(result.problems.some((p) => p.category === CATEGORY.SCAN_ERROR));
});

test('host 隐藏目录不被当作孤儿实体', async () => {
  const { config, codex } = await buildCleanFixture();
  const { mkdir } = await import('node:fs/promises');
  await mkdir(path.join(codex, '.system'), { recursive: true });

  const result = await scan(validateConfig(config).config);
  const host = result.hosts[0];
  const entry = itemOf(host, '.system');

  assert.equal(entry.category, CATEGORY.IGNORED);
  assert.equal(entry.reason, 'special-entry');
  assert.equal(result.canWrite, true, '内置目录不影响写入判定');
});

test('SSOT 缺失: 直接判定不可写', async () => {
  const { config, ssot } = await buildCleanFixture();
  await rm(ssot, { recursive: true, force: true });

  const result = await scan(validateConfig(config).config);
  assert.equal(result.ssot.real, null);
  assert.equal(result.ok, false);
  assert.equal(result.canWrite, false);
  assert.equal(result.hosts.length, 0);
});

test('台账存在时标记 managed，缺失时 report-only', async () => {
  const { config, ssot, codex } = await buildMixedFixture();
  const validated = validateConfig(config).config;

  await chmod(codex, 0o755);
  const ledger = {
    path: path.join(validated.stateDir, 'managed.json'),
    present: true,
    error: null,
    links: { codex: { 'mismatch-skill': { target: path.join(ssot, 'mismatch-skill') } } },
  };

  const result = await scan(validated, { ledger });
  const codexHost = result.hosts.find((h) => h.id === 'codex');
  const entry = itemOf(codexHost, 'mismatch-skill');

  assert.equal(entry.managed, true);
  assert.equal(entry.action, 'repair-link');
  assert.equal(result.ledger.present, true);
});

test('foreignLinkIgnore: 命中白名单的外链归入 ignored，不再计入提醒', async () => {
  const { config } = await buildMixedFixture();
  const before = await scan(validateConfig(config).config);
  const warningsBefore = before.totals.warnings;

  const ignored = { ...config, foreignLinkIgnore: [{ name: 'foreign', hosts: ['codex'] }] };
  const result = await scan(validateConfig(ignored).config);
  const codex = result.hosts.find((h) => h.id === 'codex');
  const entry = itemOf(codex, 'foreign');

  assert.equal(entry.category, CATEGORY.IGNORED);
  assert.equal(entry.reason, 'foreign-link-ignored');
  assert.equal(entry.action, null, '被忽略的外链不产生任何动作');
  assert.equal(entry.target !== undefined, true, '原文保留链接目标，便于排查');
  assert.equal(codex.counts[CATEGORY.FOREIGN_LINK], 0);
  assert.equal(codex.counts[CATEGORY.IGNORED] >= 1, true);
  assert.equal(result.totals.warnings, warningsBefore - 1);
  assert.equal(result.problems.some((p) => p.name === 'foreign'), false);
});

test('foreignLinkIgnore: hosts 限定生效，未列出的 host 照常报 foreign-link', async () => {
  const { config, claude, elsewhere } = await buildMixedFixture();
  await makeLinks(claude, { foreign: path.join(elsewhere, 'shared') });

  const scoped = { ...config, foreignLinkIgnore: [{ name: 'foreign', hosts: ['codex'] }] };
  const result = await scan(validateConfig(scoped).config);
  assert.equal(itemOf(result.hosts.find((h) => h.id === 'codex'), 'foreign').category, CATEGORY.IGNORED);
  const other = itemOf(result.hosts.find((h) => h.id === 'claude'), 'foreign');
  assert.equal(other.category, CATEGORY.FOREIGN_LINK);
  assert.equal(other.action, 'report-only');
});

test('foreignLinkIgnore: 省略 hosts 表示所有宿主', async () => {
  const { config, claude, elsewhere } = await buildMixedFixture();
  await makeLinks(claude, { foreign: path.join(elsewhere, 'shared') });

  const all = { ...config, foreignLinkIgnore: [{ name: 'foreign' }] };
  const result = await scan(validateConfig(all).config);
  for (const id of ['codex', 'claude']) {
    const entry = itemOf(result.hosts.find((h) => h.id === id), 'foreign');
    assert.equal(entry.category, CATEGORY.IGNORED, id);
    assert.equal(entry.reason, 'foreign-link-ignored', id);
  }
});

test('foreignLinkIgnore: 只影响外链，悬空链接与孤儿目录照旧', async () => {
  const { config } = await buildMixedFixture();
  const blanket = { ...config, foreignLinkIgnore: [{ name: 'broken-skill' }, { name: 'orphan-skill' }] };
  const result = await scan(validateConfig(blanket).config);
  const codex = result.hosts.find((h) => h.id === 'codex');
  assert.equal(itemOf(codex, 'broken-skill').category, CATEGORY.BROKEN);
  assert.equal(itemOf(codex, 'orphan-skill').category, CATEGORY.ENTITY_ORPHAN);
});
