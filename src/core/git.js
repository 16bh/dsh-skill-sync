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

/** 面板里能完整展示的 diff 上限；再长就截断，避免把整份文件塞进右侧栏。 */
const MAX_PATCH_CHARS = 20_000;

/**
 * `git status --porcelain` 的一行 → { code, path }。
 * rename/copy 取箭头后面的新路径：提交时要按这个路径核对，
 * 用旧路径会在「文件不在未提交列表里」这一步被误拒。
 * 含特殊字符的路径 git 会加双引号，这里只脱引号，不还原转义。
 */
function parseStatusLine(line) {
  const raw = line.replace(/\s+$/, '');
  if (raw.length < 4) return null;
  const code = raw.slice(0, 2).trim();
  let rest = raw.slice(3);
  if (rest.length > 1 && rest.startsWith('"') && rest.endsWith('"')) {
    try {
      rest = JSON.parse(rest);
    } catch {
      rest = rest.slice(1, -1);
    }
  }
  const arrow = rest.lastIndexOf(' -> ');
  const filePath = arrow === -1 ? rest : rest.slice(arrow + 4);
  return filePath === '' ? null : { code, path: filePath };
}

/**
 * 未提交改动的明细。只读：不 add、不 stash、不动工作树。
 * patch 只含已跟踪文件的改动 —— 未跟踪文件本来就不在 git diff 里，
 * 单独列在 untracked 里，免得面板显示「无改动」却实际有新增文件。
 */
export async function gitDiff(ssotPath, { maxPatchChars = MAX_PATCH_CHARS } = {}) {
  const inside = await git(['rev-parse', '--is-inside-work-tree'], ssotPath);
  if (!inside.ok || inside.out !== 'true') {
    return { ok: false, isRepo: false, code: 'NOT_A_REPO', message: 'SSOT 不是 git 仓库' };
  }
  const head = await git(['rev-parse', '--abbrev-ref', 'HEAD'], ssotPath);
  const branch = head.ok ? head.out : null;

  const status = await git(['status', '--porcelain', '--untracked-files=all'], ssotPath);
  if (!status.ok) return { ok: false, isRepo: true, code: 'STATUS_FAILED', message: status.stderr || 'git status 失败' };

  const parsed = (status.out === '' ? [] : status.out.split('\n')).map(parseStatusLine).filter(Boolean);

  const numstat = await git(['diff', '--numstat', '--'], ssotPath);
  const counts = new Map();
  if (numstat.ok && numstat.out !== '') {
    for (const line of numstat.out.split('\n')) {
      const [insertions, deletions, ...rest] = line.split('\t');
      const filePath = rest.join('\t').split(' => ').pop();
      counts.set(filePath, {
        insertions: insertions === '-' ? 0 : Number.parseInt(insertions, 10) || 0,
        deletions: deletions === '-' ? 0 : Number.parseInt(deletions, 10) || 0,
      });
    }
  }

  const files = parsed.map((item) => {
    const stat = counts.get(item.path) ?? { insertions: 0, deletions: 0 };
    return { path: item.path, code: item.code, insertions: stat.insertions, deletions: stat.deletions };
  });
  const untracked = files.filter((file) => file.code === '??').map((file) => file.path);

  const patchResult = await git(['diff', '--no-color', '--unified=2', '--'], ssotPath);
  const full = patchResult.ok ? patchResult.out : '';
  const truncated = full.length > maxPatchChars;

  return {
    ok: true,
    isRepo: true,
    branch,
    files,
    untracked,
    insertions: files.reduce((sum, file) => sum + file.insertions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
    patch: truncated ? full.slice(0, maxPatchChars) : full,
    patchTruncated: truncated,
  };
}

const MAX_MESSAGE_CHARS = 2_000;

function unsafePath(file) {
  return file.startsWith('/') || file.split('/').includes('..') || file.includes('\0');
}

/**
 * 只提交面板上勾选的文件。
 *
 * 三道前置检查，任何一项不过都直接拒绝，不做「尽力而为」：
 *   1. 文件必须出现在当前的 git status 里 —— 面板传来的路径不能绕过 untracked 之外的任何东西；
 *   2. 暂存区必须干净 —— 否则这次 commit 会顺手带上别人提前 add 的内容；
 *   3. 全程 git add -- <paths>，不用 -A，也不碰没被勾选的路径。
 */
export async function gitCommit(ssotPath, { files = [], message = '' } = {}) {
  const text = typeof message === 'string' ? message.trim() : '';
  if (text === '') return { ok: false, code: 'EMPTY_MESSAGE', message: '提交信息不能为空' };
  if (text.length > MAX_MESSAGE_CHARS) return { ok: false, code: 'MESSAGE_TOO_LONG', message: `提交信息超过 ${MAX_MESSAGE_CHARS} 字符` };
  if (!Array.isArray(files) || files.length === 0) return { ok: false, code: 'NO_FILES', message: '没有勾选任何文件' };

  const inside = await git(['rev-parse', '--is-inside-work-tree'], ssotPath);
  if (!inside.ok || inside.out !== 'true') return { ok: false, code: 'NOT_A_REPO', message: 'SSOT 不是 git 仓库' };

  const head = await git(['rev-parse', '--abbrev-ref', 'HEAD'], ssotPath);
  const branch = head.ok ? head.out : null;
  if (branch === null) return { ok: false, code: 'NO_HEAD', message: '读不到当前分支' };
  if (branch === 'HEAD') return { ok: false, code: 'DETACHED', message: 'SSOT 处于 detached HEAD，拒绝提交' };

  const wanted = [...new Set(files.map((file) => String(file ?? '').trim()))].filter((file) => file !== '');
  if (wanted.length === 0) return { ok: false, code: 'NO_FILES', message: '没有勾选任何文件' };
  const unsafe = wanted.filter(unsafePath);
  if (unsafe.length > 0) return { ok: false, code: 'UNSAFE_PATH', message: `路径不合法：${unsafe.slice(0, 3).join('、')}` };

  const status = await git(['status', '--porcelain', '--untracked-files=all'], ssotPath);
  if (!status.ok) return { ok: false, code: 'STATUS_FAILED', message: status.stderr || 'git status 失败' };
  const known = new Set((status.out === '' ? [] : status.out.split('\n')).map(parseStatusLine).filter(Boolean).map((item) => item.path));
  const unknown = wanted.filter((file) => !known.has(file));
  if (unknown.length > 0) {
    return {
      ok: false,
      code: 'UNKNOWN_FILES',
      message: `这些路径不在未提交列表里：${unknown.slice(0, 5).join('、')}`,
      files: unknown,
    };
  }

  const staged = await git(['diff', '--cached', '--name-only'], ssotPath);
  if (!staged.ok) return { ok: false, code: 'STATUS_FAILED', message: staged.stderr || '读不到暂存区' };
  if (staged.out !== '') {
    return {
      ok: false,
      code: 'INDEX_DIRTY',
      message: `暂存区已有 ${staged.out.split('\n').length} 个文件，先处理它们再从这里提交`,
      staged: staged.out.split('\n').slice(0, 10),
    };
  }

  const added = await git(['add', '--', ...wanted], ssotPath);
  if (!added.ok) return { ok: false, code: 'ADD_FAILED', message: added.stderr || 'git add 失败' };

  const afterAdd = await git(['diff', '--cached', '--name-only'], ssotPath);
  if (!afterAdd.ok) return { ok: false, code: 'STATUS_FAILED', message: afterAdd.stderr || '读不到暂存区' };
  if (afterAdd.out === '') {
    return { ok: true, code: 'NOOP', noop: true, message: '勾选的文件没有可提交的改动', branch, files: wanted };
  }

  const commit = await git(['commit', '-q', '-m', text], ssotPath);
  if (!commit.ok) return { ok: false, code: 'COMMIT_FAILED', message: commit.stderr || 'git commit 失败', branch };

  const last = await git(['log', '-1', '--format=%h%x09%aI%x09%s'], ssotPath);
  const [short, committedAt, subject] = last.ok ? last.out.split('\t') : [null, null, null];
  return {
    ok: true,
    code: null,
    branch,
    files: wanted,
    commit: short === undefined || short === '' ? null : { short, committedAt, subject },
  };
}

/**
 * 推送本地提交。没有 upstream 或没有本地提交时直接返回，
 * 不让面板把「已经是最新」显示成失败。
 */
export async function gitPush(ssotPath, { remote = 'origin', branch = 'auto', timeout = NETWORK_TIMEOUT_MS } = {}) {
  const inside = await git(['rev-parse', '--is-inside-work-tree'], ssotPath);
  if (!inside.ok || inside.out !== 'true') return { ok: false, code: 'NOT_A_REPO', message: 'SSOT 不是 git 仓库' };

  const head = await git(['rev-parse', '--abbrev-ref', 'HEAD'], ssotPath);
  const current = head.ok ? head.out : null;
  if (current === null) return { ok: false, code: 'NO_HEAD', message: '读不到当前分支' };
  if (current === 'HEAD') return { ok: false, code: 'DETACHED', message: 'SSOT 处于 detached HEAD，拒绝推送' };
  const expected = branch === 'auto' ? current : branch;
  if (current !== expected) {
    return { ok: false, code: 'BRANCH_MISMATCH', message: `当前分支 ${current} 与期望 ${expected} 不一致，拒绝推送`, branch: current };
  }

  const upstream = await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], ssotPath);
  if (!upstream.ok || upstream.out === '') {
    return { ok: false, code: 'NO_UPSTREAM', message: `分支 ${current} 没有 upstream，先在终端设一次`, branch: current };
  }
  const counts = await git(['rev-list', '--count', '@{u}..HEAD'], ssotPath);
  if (!counts.ok) return { ok: false, code: 'STATUS_FAILED', message: counts.stderr || '算不出待推送提交', branch: current };
  const ahead = Number.parseInt(counts.out, 10) || 0;
  if (ahead === 0) return { ok: true, code: 'NOOP', noop: true, pushed: 0, branch: current, upstream: upstream.out };

  const pushed = await git(['push', '--porcelain', remote, current], ssotPath, { timeout, network: true });
  if (!pushed.ok) {
    return {
      ok: false,
      code: pushed.code === 'ETIMEDOUT' ? 'TIMEOUT' : 'PUSH_FAILED',
      message: pushed.stderr || 'git push 失败',
      branch: current,
      upstream: upstream.out,
    };
  }
  return {
    ok: true,
    code: null,
    branch: current,
    upstream: upstream.out,
    pushed: ahead,
    output: pushed.out.split('\n').filter((line) => line !== '').slice(-5),
    pushedAt: new Date().toISOString(),
  };
}
