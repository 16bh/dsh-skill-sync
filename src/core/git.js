import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

const TIMEOUT_MS = 8_000;
const MAX_BUFFER = 4 * 1024 * 1024;

/**
 * 只以 argv 调 git，绝不拼 shell 字符串。
 * 不设置 GIT_TERMINAL_PROMPT=0 的话，缺凭证时会卡住等待输入。
 */
async function git(args, cwd, { timeout = TIMEOUT_MS, network = false } = {}) {
  try {
    const { stdout } = await exec('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      timeout,
      maxBuffer: MAX_BUFFER,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_OPTIONAL_LOCKS: '0',
        ...(network ? { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=10' } : {}),
      },
    });
    return { ok: true, out: stdout.replace(/\s+$/, '') };
  } catch (error) {
    return {
      ok: false,
      code: typeof error.code === 'string' ? error.code : 'git-failed',
      stderr: String(error.stderr ?? '').trim() || String(error.message ?? ''),
      out: String(error.stdout ?? '').replace(/\s+$/, ''),
    };
  }
}

/**
 * 只读的仓库状态。不执行 fetch，因此 ahead/behind 是相对本地缓存的 upstream ref，
 * 不能当作远端当前状态来汇报 —— 调用方若刚刚 fetch 过，用 fetchedAt 说明这一点。
 */
export async function gitStatus(ssotPath, { remote = 'origin', branch = 'auto', fetchedAt = null } = {}) {
  const note = fetchedAt === null
    ? 'ahead/behind 相对本地缓存的 upstream ref；本命令不联网，未反映远端最新提交'
    : `ahead/behind 相对 ${fetchedAt} 拉取到的远端状态`;

  const inside = await git(['rev-parse', '--is-inside-work-tree'], ssotPath);
  if (!inside.ok || inside.out !== 'true') {
    return {
      isRepo: false,
      ok: false,
      note,
      error: inside.ok ? 'not-a-work-tree' : inside.code,
      stderr: inside.ok ? null : inside.stderr,
    };
  }

  const top = await git(['rev-parse', '--show-toplevel'], ssotPath);
  const head = await git(['rev-parse', '--abbrev-ref', 'HEAD'], ssotPath);
  const detached = head.ok ? head.out === 'HEAD' : null;
  const current = head.ok ? head.out : null;

  const last = await git(['log', '-1', '--format=%h%x09%aI%x09%s'], ssotPath);
  const [shortHash, committedAt, subject] = last.ok
    ? last.out.split('\t')
    : [null, null, null];

  const status = await git(['status', '--porcelain', '--untracked-files=all'], ssotPath);
  const changes = status.ok && status.out !== '' ? status.out.split('\n') : [];
  const dirty = !status.ok || changes.length > 0;

  const upstream = await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], ssotPath);
  const upstreamName = upstream.ok && upstream.out !== '' ? upstream.out : null;

  let ahead = null;
  let behind = null;
  let diverged = null;
  if (upstreamName !== null) {
    const counts = await git(['rev-list', '--left-right', '--count', '@{u}...HEAD'], ssotPath);
    if (counts.ok) {
      const [left, right] = counts.out.split(/\s+/);
      behind = Number.parseInt(left, 10);
      ahead = Number.parseInt(right, 10);
      diverged = ahead > 0 && behind > 0;
    }
  }

  const expectedRemote = remote;
  const expectedBranch = branch === 'auto' ? current : branch;
  const branchMatches = current !== null && expectedBranch !== null
    ? current === expectedBranch
    : false;

  return {
    isRepo: true,
    ok: true,
    toplevel: top.ok ? top.out : null,
    branch: current,
    detached,
    dirty,
    changes,
    lastCommit: shortHash === undefined || shortHash === ''
      ? null
      : { short: shortHash, committedAt, subject },
    remote: expectedRemote,
    upstream: upstreamName,
    ahead,
    behind,
    diverged,
    needsPull: behind !== null && behind > 0,
    expectedBranch,
    branchMatches,
    note,
    fetchedAt,
  };
}

const NETWORK_TIMEOUT_MS = 30_000;
/**
 * 把「配置里填的仓库地址」与「仓库现有的远端」对齐。
 *
 * 用户可能在设置页直接填一个从没 clone 过的地址：此时 SSOT 里没有这个远端，
 * fetch/pull 都会失败。这里只在「配置值与现有值不同」时执行一次
 * `git remote set-url`（远端不存在则 add），配置为空时完全不碰本地仓库。
 * 失败不抛，交给后续 fetch/pull 报出真实原因。
 */
async function applyRemoteUrl(ssotPath, remote, remoteUrl) {
  const url = typeof remoteUrl === 'string' ? remoteUrl.trim() : '';
  if (url === '') return { ok: true, skipped: true };
  const listed = await git(['remote'], ssotPath);
  if (!listed.ok) return { ok: false, code: 'REMOTE_LIST_FAILED', message: listed.stderr };
  const exists = listed.out.split('\n').map((line) => line.trim()).includes(remote);
  if (!exists) {
    const added = await git(['remote', 'add', remote, url], ssotPath);
    return added.ok ? { ok: true, created: true } : { ok: false, code: 'REMOTE_ADD_FAILED', message: added.stderr };
  }
  const current = await git(['remote', 'get-url', remote], ssotPath);
  if (current.ok && current.out.trim() === url) return { ok: true, unchanged: true };
  const set = await git(['remote', 'set-url', remote, url], ssotPath);
  return set.ok ? { ok: true, updated: true } : { ok: false, code: 'REMOTE_SET_FAILED', message: set.stderr };
}

const FETCH_TIMEOUT_MS = 10_000;

/**
 * 只更新远端跟踪引用，不动工作树、不动分支、不合并。
 * 存在的唯一目的是让随后的 gitStatus 能算出真实落后量 —— 面板刷新时调用。
 * 网络不通、缺凭证、超时都只是失败结果，不影响后续的只读扫描。
 */
export async function gitFetch(ssotPath, { remote = 'origin', remoteUrl = '', timeout = FETCH_TIMEOUT_MS } = {}) {
  const fetchedAt = new Date().toISOString();
  const inside = await git(['rev-parse', '--is-inside-work-tree'], ssotPath);
  if (!inside.ok || inside.out !== 'true') {
    return { ok: false, skipped: true, code: 'NOT_A_REPO', message: 'SSOT 不是 git 仓库', fetchedAt };
  }
  const aligned = await applyRemoteUrl(ssotPath, remote, remoteUrl);
  if (aligned.ok === false) {
    return { ok: false, skipped: false, code: aligned.code, message: aligned.message || '远端地址设置失败', fetchedAt };
  }
  const pull = await git(['fetch', '--prune', '--quiet', remote], ssotPath, { timeout, network: true });
  if (!pull.ok) {
    return {
      ok: false,
      skipped: false,
      code: pull.code === 'ETIMEDOUT' ? 'TIMEOUT' : 'FETCH_FAILED',
      message: pull.stderr || 'git fetch 失败',
      fetchedAt,
    };
  }
  return { ok: true, skipped: false, code: null, fetchedAt };
}

/**
 * 在锁内只做 `git pull --ff-only`。每一步前置条件都在持锁状态下重新取，
 * 不信任调用方传入的旧状态：
 *   ff-only 拉取遇到本地未提交改动、分支不符、分叉都会直接失败，不会合并也不会丢弃内容。
 */
export async function gitPull(ssotPath, { remote = 'origin', branch = 'auto', remoteUrl = '', timeout = NETWORK_TIMEOUT_MS } = {}) {
  const inside = await git(['rev-parse', '--is-inside-work-tree'], ssotPath);
  if (!inside.ok || inside.out !== 'true') {
    return { ok: false, code: 'NOT_A_REPO', message: 'SSOT 不是 git 仓库', pulledAt: new Date().toISOString() };
  }

  const head = await git(['rev-parse', '--abbrev-ref', 'HEAD'], ssotPath);
  const current = head.ok ? head.out : null;
  if (current === null) {
    return { ok: false, code: 'NO_HEAD', message: '读不到当前分支', pulledAt: new Date().toISOString() };
  }
  if (current === 'HEAD') {
    return { ok: false, code: 'DETACHED', message: 'SSOT 处于 detached HEAD，拒绝拉取', branch: current };
  }
  const expected = branch === 'auto' ? current : branch;
  if (current !== expected) {
    return {
      ok: false,
      code: 'BRANCH_MISMATCH',
      message: `当前分支 ${current} 与期望 ${expected} 不一致，拒绝拉取`,
      branch: current,
    };
  }

  const status = await git(['status', '--porcelain', '--untracked-files=no'], ssotPath);
  if (!status.ok) {
    return { ok: false, code: 'STATUS_FAILED', message: `git status 失败: ${status.stderr}`, branch: current };
  }
  if (status.out !== '') {
    const count = status.out.split('\n').length;
    return {
      ok: false,
      code: 'DIRTY',
      message: `跟踪文件有 ${count} 项未提交改动，拒绝自动拉取`,
      branch: current,
      changes: status.out.split('\n').slice(0, 10),
    };
  }

  const aligned = await applyRemoteUrl(ssotPath, remote, remoteUrl);
  if (aligned.ok === false) {
    return { ok: false, code: aligned.code, message: aligned.message || '远端地址设置失败', branch: current };
  }

  const before = await git(['rev-parse', 'HEAD'], ssotPath);
  const pulledAt = new Date().toISOString();
  const pull = await git(['pull', '--ff-only', '--no-rebase', remote, current], ssotPath, { timeout, network: true });
  if (!pull.ok) {
    return {
      ok: false,
      code: pull.code === 'ETIMEDOUT' ? 'TIMEOUT' : 'PULL_FAILED',
      message: pull.stderr || 'git pull 失败',
      branch: current,
      pulledAt,
    };
  }

  const after = await git(['rev-parse', 'HEAD'], ssotPath);
  const from = before.ok ? before.out : null;
  const to = after.ok ? after.out : null;
  return {
    ok: true,
    code: null,
    branch: current,
    from,
    to,
    changed: from !== to,
    output: pull.out.split('\n').filter((line) => line !== '').slice(-5),
    pulledAt,
  };
}
