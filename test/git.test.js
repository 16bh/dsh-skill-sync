import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';

import { gitFetch, gitStatus } from '../src/core/git.js';
import { makeFiles, tempRoot } from './fixture.js';

const exec = promisify(execFile);

async function git(cwd, ...args) {
  const { stdout } = await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return stdout.trim();
}

async function initRepo(dir, email = 'test@example.com') {
  await exec('git', ['init', '-q', '-b', 'main', dir]);
  await git(dir, 'config', 'user.email', email);
  await git(dir, 'config', 'user.name', 'Test');
  await makeFiles(dir, { 'README.md': 'init\n' });
  await git(dir, 'add', 'README.md');
  await git(dir, 'commit', '-q', '-m', 'init');
}

test('非仓库路径返回 isRepo=false', async () => {
  const root = await tempRoot();
  const status = await gitStatus(root);
  assert.equal(status.isRepo, false);
  assert.equal(status.ok, false);
});

test('干净仓库: dirty=false 且带分支与最新提交', async () => {
  const root = await tempRoot();
  await initRepo(root);

  const status = await gitStatus(root, { branch: 'auto' });
  assert.equal(status.isRepo, true);
  assert.equal(status.dirty, false);
  assert.deepEqual(status.changes, []);
  assert.equal(status.branch, 'main');
  assert.equal(status.detached, false);
  assert.equal(status.branchMatches, true);
  assert.ok(status.lastCommit.short.length >= 7);
  assert.equal(status.upstream, null);
  assert.equal(status.ahead, null);
  assert.ok(status.note.includes('不联网'));
});

test('未跟踪文件算脏，且 changes 精确', async () => {
  const root = await tempRoot();
  await initRepo(root);
  await writeFile(path.join(root, 'new.txt'), 'x\n');

  const status = await gitStatus(root);
  assert.equal(status.dirty, true);
  assert.equal(status.changes.length, 1);
  assert.equal(status.changes[0].includes('new.txt'), true);
});

test('分支不符时 branchMatches=false', async () => {
  const root = await tempRoot();
  await initRepo(root); // 仓库在 main，按 dev 期望即为不符
  const status = await gitStatus(root, { branch: 'dev' });
  assert.equal(status.branchMatches, false);
  assert.equal(status.expectedBranch, 'dev');
});

test('ahead/behind 相对于本地缓存的 upstream ref', async () => {
  const root = await tempRoot();
  const repo = path.join(root, 'repo');
  const remote = path.join(root, 'remote.git');

  await exec('git', ['init', '-q', '--bare', remote]);
  await initRepo(repo);
  await git(repo, 'remote', 'add', 'origin', remote);
  await git(repo, 'push', '-q', '-u', 'origin', 'main');

  const synced = await gitStatus(repo);
  assert.equal(synced.upstream, 'origin/main');
  assert.equal(synced.ahead, 0);
  assert.equal(synced.behind, 0);
  assert.equal(synced.needsPull, false);
  assert.equal(synced.diverged, false);

  await writeFile(path.join(repo, 'local.txt'), 'local\n');
  await git(repo, 'add', 'local.txt');
  await git(repo, 'commit', '-q', '-m', 'local work');

  const ahead = await gitStatus(repo);
  assert.equal(ahead.ahead, 1);
  assert.equal(ahead.behind, 0);
  assert.equal(ahead.needsPull, false);

  // 另一路提交推进远端，再 fetch 让本地缓存 ref 落后
  const peer = path.join(root, 'peer');
  await exec('git', ['clone', '-q', remote, peer]);
  await git(peer, 'config', 'user.email', 'peer@example.com');
  await git(peer, 'config', 'user.name', 'Peer');
  await writeFile(path.join(peer, 'peer.txt'), 'peer\n');
  await git(peer, 'add', 'peer.txt');
  await git(peer, 'commit', '-q', '-m', 'peer work');
  await git(peer, 'push', '-q', 'origin', 'main');

  await git(repo, 'fetch', '-q', 'origin');

  const diverged = await gitStatus(repo);
  assert.equal(diverged.ahead, 1);
  assert.equal(diverged.behind, 1);
  assert.equal(diverged.diverged, true);
  assert.equal(diverged.needsPull, true);
});

test('gitFetch 更新远端引用但不动工作树与分支', async () => {
  const root = await tempRoot();
  const repo = path.join(root, 'repo');
  const remote = path.join(root, 'remote.git');

  await exec('git', ['init', '-q', '--bare', remote]);
  await initRepo(repo);
  await git(repo, 'remote', 'add', 'origin', remote);
  await git(repo, 'push', '-q', '-u', 'origin', 'main');

  const peer = path.join(root, 'peer');
  await exec('git', ['clone', '-q', remote, peer]);
  await git(peer, 'config', 'user.email', 'peer@example.com');
  await git(peer, 'config', 'user.name', 'Peer');
  await writeFile(path.join(peer, 'peer.txt'), 'peer\n');
  await git(peer, 'add', 'peer.txt');
  await git(peer, 'commit', '-q', '-m', 'peer work');
  await git(peer, 'push', '-q', 'origin', 'main');

  const before = await gitStatus(repo);
  assert.equal(before.behind, 0, '未 fetch 前看不到远端新提交');
  const localHead = await git(repo, 'rev-parse', 'HEAD');

  const fetched = await gitFetch(repo);
  assert.equal(fetched.ok, true);
  assert.equal(typeof fetched.fetchedAt, 'string');

  const after = await gitStatus(repo, { fetchedAt: fetched.fetchedAt });
  assert.equal(after.behind, 1, 'fetch 之后能看到落后量');
  assert.equal(after.needsPull, true);
  assert.equal(after.fetchedAt, fetched.fetchedAt);
  assert.match(after.note, /拉取到的远端状态/);

  assert.equal(await git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'fetch 不改分支');
  assert.equal(await git(repo, 'rev-parse', 'HEAD'), localHead, 'fetch 不移动本地 HEAD');
});

test('gitFetch 在非仓库上跳过而不是报错', async () => {
  const root = await tempRoot();
  const result = await gitFetch(root);
  assert.equal(result.ok, false);
  assert.equal(result.skipped, true);
  assert.equal(result.code, 'NOT_A_REPO');
});

test('gitFetch 对不可达远端返回失败但不抛异常', async () => {
  const root = await tempRoot();
  const repo = path.join(root, 'repo');
  await initRepo(repo);
  await git(repo, 'remote', 'add', 'origin', path.join(root, 'missing.git'));

  const result = await gitFetch(repo);
  assert.equal(result.ok, false);
  assert.equal(result.skipped, false);
  assert.equal(typeof result.message, 'string');
});
