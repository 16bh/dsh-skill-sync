import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';

import { createPanelService } from '../host/routes.js';
import { startSyncScheduler } from '../host/scheduler.js';
import { validateConfig } from '../src/core/config.js';
import { gitPull } from '../src/core/git.js';
import { isDue, readSyncState, syncOnce, STATE_FILE } from '../src/core/sync.js';
import { makeSkill, tempRoot } from './fixture.js';

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: 'pipe' });
const commitAll = (dir, message) => {
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '-m', message);
};

/** 造一对 bare 远端 + 本地克隆，回到一个确定的分支名。 */
async function buildRemoteFixture() {
  const root = await tempRoot();
  const bare = path.join(root, 'remote.git');
  const seed = path.join(root, 'seed');
  const clone = path.join(root, 'clone');
  const other = path.join(root, 'other');
  await mkdir(bare, { recursive: true });
  await mkdir(path.join(root, 'hosts/codex'), { recursive: true });
  git(bare, 'init', '-q', '--bare', '--initial-branch=work');

  await mkdir(seed, { recursive: true });
  git(seed, 'init', '-q', '--initial-branch=work');
  await makeSkill(seed, 'alpha');
  commitAll(seed, 'init');
  git(seed, 'remote', 'add', 'origin', bare);
  git(seed, 'push', '-q', 'origin', 'work');

  git(root, 'clone', '-q', bare, clone);
  git(clone, 'checkout', '-q', 'work');
  git(clone, 'branch', '--set-upstream-to=origin/work', 'work');
  git(root, 'clone', '-q', bare, other);

  const config = validateConfig({
    ssot: { path: clone },
    hosts: [{ id: 'codex', label: 'Codex', path: path.join(root, 'hosts/codex'), extraEntries: [] }],
    stateDir: path.join(root, 'state'),
    git: { autoPullEnabled: true, intervalMinutes: 60, remote: 'origin', branch: 'auto' },
  });
  assert.deepEqual(config.errors, []);
  return { root, bare, clone, other, config: config.config };
}

function pushFromOther(other, name) {
  execFileSync('sh', ['-c', `mkdir -p "${path.join(other, name)}" && printf '%s\n' "# ${name}" > "${path.join(other, name, 'SKILL.md')}"`]);
  commitAll(other, `add ${name}`);
  git(other, 'push', '-q', 'origin', 'work');
}

test('gitPull: 干净仓库能快进，拉到远端新提交', async () => {
  const { other, config } = await buildRemoteFixture();
  pushFromOther(other, 'beta');
  const result = await gitPull(config.ssot.path, config.git);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.changed, true);
  assert.notEqual(result.from, result.to);
  assert.equal(result.branch, 'work');
});

test('gitPull: 没有新提交时 changed=false', async () => {
  const { config } = await buildRemoteFixture();
  const first = await gitPull(config.ssot.path, config.git);
  assert.equal(first.ok, true, first.message);
  const second = await gitPull(config.ssot.path, config.git);
  assert.equal(second.ok, true, second.message);
  assert.equal(second.changed, false);
});

test('gitPull: 跟踪文件有未提交改动时拒绝拉取', async () => {
  const { clone, other, config } = await buildRemoteFixture();
  pushFromOther(other, 'gamma');
  await writeFile(path.join(clone, 'alpha', 'SKILL.md'), '# changed locally\n');
  const result = await gitPull(config.ssot.path, config.git);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'DIRTY');
  assert.equal(git(clone, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'work');
});

test('gitPull: 分支与期望不符时拒绝拉取', async () => {
  const { config } = await buildRemoteFixture();
  const result = await gitPull(config.ssot.path, { ...config.git, branch: 'main' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'BRANCH_MISMATCH');
});

test('gitPull: 非 git 目录直接报 NOT_A_REPO', async () => {
  const dir = await tempRoot();
  const result = await gitPull(dir, { remote: 'origin', branch: 'auto' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'NOT_A_REPO');
});

test('syncOnce: 成功与失败都写 sync-state.json', async () => {
  const { config } = await buildRemoteFixture();
  const okState = await syncOnce(config, { trigger: 'manual' });
  assert.equal(okState.ok, true, okState.message);
  let state = await readSyncState(config.stateDir);
  assert.equal(state.lastAttempt.ok, true);
  assert.equal(state.lastSuccess.ok, true);
  assert.ok(state.nextDueAt !== null);
  assert.ok(state.lastAttempt.startedAt <= state.nextDueAt);

  const bad = await syncOnce({ ...config, git: { ...config.git, branch: 'nope' } }, { trigger: 'manual' });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'BRANCH_MISMATCH');
  state = await readSyncState(config.stateDir);
  assert.equal(state.lastAttempt.ok, false);
  assert.equal(state.lastSuccess.ok, true, '失败不应覆盖上次成功记录');
  assert.ok(STATE_FILE.length > 0);
});

function panelOf(config) {
  const scheduler = startSyncScheduler({ effect: () => () => {} }, { getConfig: () => config, logger: null });
  const service = createPanelService({
    loadValidated: async () => ({ ok: true, errors: [], warnings: [], config }),
    scheduler,
    pluginConfig: { config },
  });
  return { scheduler, service };
}

test('面板手动同步：autoPullEnabled 关着也能立刻拉，定时器仍然不动', async () => {
  const { other, clone, config } = await buildRemoteFixture();
  pushFromOther(other, 'manual-one');
  const validated = validateConfig({
    ssot: { path: config.ssot.path, protected: config.ssot.protected },
    hosts: config.hosts,
    stateDir: config.stateDir,
    git: { ...config.git, autoPullEnabled: false },
  });
  assert.deepEqual(validated.errors, []);
  const { scheduler, service } = panelOf(validated.config);

  assert.equal(await scheduler.runNow('timer'), null, '自动拉取关闭时定时器不该动手');

  const result = await service.sync();
  assert.equal(result.ok, true, result.error);
  assert.equal(result.changed, true);
  assert.equal(result.trigger, 'manual');
  assert.equal(existsSync(path.join(clone, 'manual-one', 'SKILL.md')), true, '手动同步应真的拉到远端提交');
});

test('面板手动同步：工作树有改动时拒绝拉取并给出原因', async () => {
  const { other, clone, config } = await buildRemoteFixture();
  pushFromOther(other, 'manual-two');
  await writeFile(path.join(clone, 'alpha', 'SKILL.md'), '# local edit\n');
  const { service } = panelOf(config);

  const result = await service.sync();
  assert.equal(result.ok, false);
  assert.equal(result.code, 'DIRTY');
  assert.match(result.error, /未提交改动/);
  assert.equal(existsSync(path.join(clone, 'manual-two')), false, '脏工作树不能被拉取改动');
});

test('isDue: 未启用间隔内不拉，成功后等到下个间隔，失败按退避重试', async () => {
  const now = Date.parse('2026-11-30T10:00:00.000Z');
  assert.equal(isDue({ lastAttempt: null }, { now }), true);

  const ok = { lastAttempt: { ok: true, startedAt: new Date(now - 10 * 60_000).toISOString() } };
  assert.equal(isDue(ok, { now, intervalMinutes: 60 }), false);
  assert.equal(isDue(ok, { now: now + 51 * 60_000, intervalMinutes: 60 }), true);

  const failed = { lastAttempt: { ok: false, startedAt: new Date(now - 10 * 60_000).toISOString() } };
  assert.equal(isDue(failed, { now, intervalMinutes: 60 }), false);
  assert.equal(isDue(failed, { now: now + 6 * 60_000, intervalMinutes: 60 }), true);
});

test('调度器：effect 卸载后不再有定时器，tick 在未启用时不动手', async () => {
  const { startSyncScheduler } = await import('../host/scheduler.js');
  const effects = [];
  const ctx = {
    effect(fn) {
      const dispose = fn();
      effects.push(dispose);
      return () => {};
    },
  };
  const before = process.getActiveResourcesInfo?.().filter((x) => x === 'Timeout').length ?? 0;
  const scheduler = startSyncScheduler(ctx, { getConfig: () => null, logger: null });
  assert.equal(typeof scheduler.runNow, 'function');
  for (const dispose of effects) dispose();
  const after = process.getActiveResourcesInfo?.().filter((x) => x === 'Timeout').length ?? 0;
  assert.ok(after <= before, `卸载后定时器应被清掉: ${before} -> ${after}`);
});
