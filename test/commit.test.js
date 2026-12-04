import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';

import { gitCommit, gitDiff, gitPush, gitStatus } from '../src/core/git.js';
import { buildCommitMessage } from '../src/core/commit-message.js';
import { makeFiles, tempRoot } from './fixture.js';

const exec = promisify(execFile);

async function git(cwd, ...args) {
  const { stdout } = await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return stdout.trim();
}

async function initRepo(dir) {
  await exec('git', ['init', '-q', '-b', 'main', dir]);
  await git(dir, 'config', 'user.email', 'test@example.com');
  await git(dir, 'config', 'user.name', 'Test');
  await makeFiles(dir, { 'README.md': 'init\n' });
  await git(dir, 'add', 'README.md');
  await git(dir, 'commit', '-q', '-m', 'init');
}

/** 一个带跟踪文件改动 + 一个未跟踪文件的工作树。 */
async function dirtyRepo(dir) {
  await initRepo(dir);
  await makeFiles(dir, { 'README.md': 'init\nchanged\n' });
  await writeFile(path.join(dir, 'new.txt'), 'x\n');
}

test('buildCommitMessage: 单文件带 scope 与增删行数', () => {
  const message = buildCommitMessage([{ path: '_host/dsh-prompt-history-lite/templates.json', code: 'M', insertions: 6, deletions: 4 }]);
  assert.equal(message, 'chore(dsh-prompt-history-lite): 更新 templates.json（+6/-4）');
});

test('buildCommitMessage: 全是 .md 用 docs 前缀，跨目录退成 skills', () => {
  const message = buildCommitMessage([
    { path: '_host/a/SKILL.md', code: 'M', insertions: 2, deletions: 1 },
    { path: '_host/b/README.md', code: 'M', insertions: 1, deletions: 0 },
  ]);
  assert.match(message, /^docs\(skills\): /);
  assert.match(message, /等 2 个文件/);
});

test('buildCommitMessage: 全新文件用「新增」，空列表有兜底', () => {
  assert.equal(buildCommitMessage([{ path: 'use-aka/SKILL.md', code: '??' }]), 'docs(use-aka): 新增 SKILL.md');
  assert.equal(buildCommitMessage([]), 'chore: 更新 skill 内容');
});

test('gitDiff: 列出已跟踪改动与未跟踪文件', async () => {
  const root = await tempRoot();
  await dirtyRepo(root);

  const diff = await gitDiff(root);
  assert.equal(diff.ok, true);
  assert.equal(diff.branch, 'main');
  const paths = diff.files.map((file) => file.path).sort();
  assert.deepEqual(paths, ['README.md', 'new.txt']);
  assert.deepEqual(diff.untracked, ['new.txt']);
  assert.equal(diff.insertions, 1);
  assert.match(diff.patch, /\+changed/);
});

test('gitDiff: 非仓库返回 NOT_A_REPO 而不是抛异常', async () => {
  const root = await tempRoot();
  const diff = await gitDiff(root);
  assert.equal(diff.ok, false);
  assert.equal(diff.code, 'NOT_A_REPO');
});

test('gitCommit: 只提交勾选文件，未勾选的留在工作树', async () => {
  const root = await tempRoot();
  await dirtyRepo(root);

  const result = await gitCommit(root, { files: ['README.md'], message: 'chore: 只提交 README' });
  assert.equal(result.ok, true);
  assert.equal(result.noop, undefined);
  assert.ok(result.commit.short.length >= 7);
  assert.equal(result.commit.subject, 'chore: 只提交 README');

  const status = await gitStatus(root);
  assert.deepEqual(status.changes, ['?? new.txt'], '未跟踪文件没被一起提交');
  assert.equal(await git(root, 'log', '-1', '--format=%s'), 'chore: 只提交 README');
});

test('gitCommit: 不在未提交列表里的路径被拒绝', async () => {
  const root = await tempRoot();
  await dirtyRepo(root);

  const result = await gitCommit(root, { files: ['README.md', 'nope.txt'], message: 'chore: x' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNKNOWN_FILES');
  assert.deepEqual(result.files, ['nope.txt']);
  assert.equal(await git(root, 'log', '-1', '--format=%s'), 'init', '拒绝时不能留下提交');
});

test('gitCommit: 暂存区已有内容时拒绝，避免夹带别的改动', async () => {
  const root = await tempRoot();
  await dirtyRepo(root);
  await git(root, 'add', 'new.txt');

  const result = await gitCommit(root, { files: ['README.md'], message: 'chore: x' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INDEX_DIRTY');
});

test('gitCommit: 空提交信息与空文件列表都拒绝', async () => {
  const root = await tempRoot();
  await dirtyRepo(root);
  assert.equal((await gitCommit(root, { files: ['README.md'], message: '   ' })).code, 'EMPTY_MESSAGE');
  assert.equal((await gitCommit(root, { files: [], message: 'chore: x' })).code, 'NO_FILES');
});

test('gitPush: 推送本地提交，再次推送为 noop', async () => {
  const root = await tempRoot();
  const repo = path.join(root, 'repo');
  const remote = path.join(root, 'remote.git');
  await exec('git', ['init', '-q', '--bare', remote]);
  await dirtyRepo(repo);
  await git(repo, 'remote', 'add', 'origin', remote);
  await git(repo, 'push', '-q', '-u', 'origin', 'main');

  const committed = await gitCommit(repo, { files: ['README.md', 'new.txt'], message: 'chore: 提交改动' });
  assert.equal(committed.ok, true);

  const pushed = await gitPush(repo, { remote: 'origin', branch: 'auto' });
  assert.equal(pushed.ok, true);
  assert.equal(pushed.pushed, 1);
  assert.equal(pushed.upstream, 'origin/main');

  const remoteHead = await git(remote, 'log', '-1', '--format=%s', 'main');
  assert.equal(remoteHead, 'chore: 提交改动');

  const again = await gitPush(repo, { remote: 'origin', branch: 'auto' });
  assert.equal(again.ok, true);
  assert.equal(again.noop, true);
});

test('gitPush: 没有 upstream 时给出 NO_UPSTREAM', async () => {
  const root = await tempRoot();
  await dirtyRepo(root);
  const result = await gitPush(root, { remote: 'origin', branch: 'auto' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'NO_UPSTREAM');
});
