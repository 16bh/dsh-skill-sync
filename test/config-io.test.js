import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mkdtemp, readFile } from 'node:fs/promises';

import { createConfigLoader, createPanelService } from '../host/routes.js';
import { KNOWN_HOSTS, defaultConfig, normalizeRemoteUrl, toConfigFile } from '../src/core/config.js';

function serviceAt(file) {
  const loadValidated = createConfigLoader({ configPath: file });
  return createPanelService({ loadValidated, pluginConfig: { configPath: file } });
}

async function tempFile() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'skill-sync-config-'));
  return path.join(dir, 'skill-sync.json');
}

test('配置：默认三端与已知 Agent 一致', () => {
  const config = defaultConfig();
  assert.deepEqual(config.hosts.map((host) => host.id), KNOWN_HOSTS.map((host) => host.id));
  assert.equal(config.git.remoteUrl, '');
});

test('配置：仓库地址只接受合法形状，空值代表沿用本地远端', () => {
  assert.equal(normalizeRemoteUrl(''), '');
  assert.equal(normalizeRemoteUrl('   '), '');
  assert.equal(normalizeRemoteUrl('git@example.com:team/skills.git'), 'git@example.com:team/skills.git');
  assert.equal(normalizeRemoteUrl('https://example.com/team/skills.git'), 'https://example.com/team/skills.git');
  assert.equal(normalizeRemoteUrl(undefined), '');
});

test('配置：写回时把家目录还原成 ~，换机器不会失效', () => {
  const home = os.homedir();
  const round = toConfigFile({
    ...defaultConfig(),
    ssot: { path: path.join(home, 'skills'), protected: [] },
    hosts: [{ id: 'codex', label: 'Codex', path: path.join(home, '.codex/skills'), extraEntries: [] }],
  });
  assert.equal(round.ssot.path, '~/skills');
  assert.equal(round.hosts[0].path, '~/.codex/skills');
});

test('配置接口：读出的配置可编辑，路径保持 ~ 形式', async () => {
  const service = serviceAt(await tempFile());
  const payload = await service.configRead();
  assert.equal(payload.ok, true);
  assert.equal(payload.editable, true);
  assert.deepEqual(payload.knownHosts.map((host) => host.id), ['codex', 'claude', 'dsh']);
  assert.ok(payload.config.hosts.every((host) => host.path.startsWith('~')));
});

test('配置接口：保存后重新读取拿到新值，且立即生效', async () => {
  const file = await tempFile();
  const service = serviceAt(file);

  await service.configSave({
    ssot: { path: '~/my-skills' },
    hosts: [{ id: 'codex', label: 'Codex', path: '~/.codex/skills', extraEntries: ['_config'] }],
    git: { autoPullEnabled: true, intervalMinutes: 30, remoteUrl: 'git@example.com:team/skills.git' },
  });

  const written = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(written.ssot.path, '~/my-skills');
  assert.equal(written.git.remoteUrl, 'git@example.com:team/skills.git');

  const again = await service.configRead();
  assert.equal(again.config.ssot.path, '~/my-skills');
  assert.deepEqual(again.config.hosts.map((host) => host.id), ['codex']);
  assert.equal(again.config.git.intervalMinutes, 30);
});

test('配置接口：拒绝把 Agent 清空，也拒绝非法目录', async () => {
  const file = await tempFile();
  const service = serviceAt(file);
  await service.configSave({ ssot: { path: '~/skills' }, hosts: [{ id: 'codex', label: 'Codex', path: '~/.codex/skills' }] });

  await assert.rejects(() => service.configSave({ hosts: [] }), (error) => error.code === 'BAD_REQUEST');
  await assert.rejects(() => service.configSave({ ssot: { path: '' } }), (error) => error.code === 'INVALID_CONFIG');

  // 被拒的保存不能改动已落盘的配置
  const written = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(written.hosts.length, 1);
  assert.equal(written.ssot.path, '~/skills');
});

test('配置接口：忽略外链名单可从界面保存，空行被丢弃，空 hosts 落盘时省略', async () => {
  const file = await tempFile();
  const service = serviceAt(file);

  await service.configSave({
    ssot: { path: '~/skills' },
    hosts: [{ id: 'codex', label: 'Codex', path: '~/.codex/skills' }],
    foreignLinkIgnore: [
      { name: ' agent-autoloop ', hosts: ['codex'] },
      { name: 'all-hosts', hosts: [] },
      { name: '   ' },
    ],
  });

  const written = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(written.foreignLinkIgnore, [
    { name: 'agent-autoloop', hosts: ['codex'] },
    { name: 'all-hosts' },
  ]);

  const again = await service.configRead();
  assert.deepEqual(again.config.foreignLinkIgnore, written.foreignLinkIgnore);
});

test('配置接口：忽略名单里写了没启用的 Agent 会被拒绝', async () => {
  const file = await tempFile();
  const service = serviceAt(file);
  await service.configSave({ ssot: { path: '~/skills' }, hosts: [{ id: 'codex', label: 'Codex', path: '~/.codex/skills' }] });
  await assert.rejects(
    () => service.configSave({
      ssot: { path: '~/skills' },
      hosts: [{ id: 'codex', label: 'Codex', path: '~/.codex/skills' }],
      foreignLinkIgnore: [{ name: 'x', hosts: ['dsh'] }],
    }),
    (error) => error.code === 'INVALID_CONFIG',
  );
});

test('配置接口：宿主内联配置只读', async () => {
  const loadValidated = async () => ({ ok: true, errors: [], config: defaultConfig() });
  const service = createPanelService({ loadValidated, pluginConfig: { config: { ssot: { path: '~/skills' } } } });
  const payload = await service.configRead();
  assert.equal(payload.editable, false);
  // 只读时告诉用户去哪个文件改
  assert.ok(String(payload.defaultFile).endsWith('.dsh/skill-sync.json'));
  await assert.rejects(() => service.configSave({ ssot: { path: '~/x' } }), (error) => error.code === 'READONLY');
});
test('配置接口：忽略名单很长时仍能保存（请求体上限不再卡 8KB）', async () => {
  const file = await tempFile();
  const service = serviceAt(file);
  // 200 条长名字，序列化后远超旧的 8KB 上限。
  const foreignLinkIgnore = Array.from({ length: 200 }, (_, index) => ({ name: `external-skill-${index}-${'x'.repeat(60)}` }));
  await service.configSave({
    ssot: { path: '~/skills' },
    hosts: [{ id: 'codex', label: 'Codex', path: '~/.codex/skills' }],
    foreignLinkIgnore,
  });
  assert.ok(JSON.stringify(foreignLinkIgnore).length > 8 * 1024);
  const written = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(written.foreignLinkIgnore.length, 200);
});
