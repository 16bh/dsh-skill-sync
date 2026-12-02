import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';

/** 配置里的路径一律支持 ~ 前缀。 */
export function expandHome(p) {
  if (typeof p !== 'string' || p === '') return p;
  if (p === '~') return homedir();
  if (p.startsWith('~/')) return path.join(homedir(), p.slice(2));
  return p;
}

/**
 * 尽量拿到真实路径：存在就 realpath（消掉软链与 /var → /private/var），
 * 不存在就退回词法 resolve，让校验仍能给出确定结论。
 */
export function canonical(p) {
  const abs = path.resolve(expandHome(p));
  try {
    return realpathSync(abs);
  } catch {
    return abs;
  }
}

/** child 是否等于 parent 或位于 parent 之下（都需已是绝对规范路径）。 */
export function isInside(child, parent) {
  const rel = path.relative(parent, child);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false;
  return rel !== '..' && !rel.startsWith(`..${path.sep}`);
}

/** 单层名字：不含分隔符，不是 . 或 ..，非空。 */
export function isSingleSegment(name) {
  return typeof name === 'string'
    && name !== ''
    && name !== '.'
    && name !== '..'
    && !name.includes('/')
    && !name.includes('\\')
    && !name.includes('\0');
}

export const DEFAULT_PROTECTED = ['.git', '.system', '.claude', '.DS_Store', 'AGENTS.md', '.gitignore'];

/**
 * 内置的消费端清单。这里只声明「有哪些 agent 可用」和各自的默认值，
 * 真正参与同步的由配置里的 hosts 决定 —— 用户可以把某一端删掉，也可以加自己的。
 */
export const KNOWN_HOSTS = [
  { id: 'codex', label: 'Codex', path: '~/.codex/skills', extraEntries: ['_config'] },
  { id: 'claude', label: 'Claude Code', path: '~/.claude/skills', extraEntries: [] },
  { id: 'dsh', label: 'DeepSeek Harness', path: '~/.dsh/skills', extraEntries: ['_config'] },
];

export function defaultConfig() {
  return {
    ssot: {
      path: '~/skills',
      protected: [...DEFAULT_PROTECTED],
    },
    hosts: KNOWN_HOSTS.map((host) => ({ ...host, extraEntries: [...host.extraEntries] })),
    stateDir: '~/.local/state/dsh-skill-sync',
    foreignLinkIgnore: [],
    git: {
      autoPullEnabled: false,
      intervalMinutes: 60,
      remote: 'origin',
      branch: 'auto',
      remoteUrl: '',
    },
  };
}

/**
 * 校验配置。返回 { ok, errors, warnings, config }；config 里的路径已 canonicalize。
 * 任何一条 error 都应阻断扫描，避免在不确定的路径上做判断。
 */
export function validateConfig(input) {
  const errors = [];
  const warnings = [];
  const raw = input ?? {};

  const ssotRaw = raw.ssot ?? {};
  if (typeof ssotRaw.path !== 'string' || ssotRaw.path === '') {
    errors.push('ssot.path 缺失');
  }
  const protectedList = Array.isArray(ssotRaw.protected) ? ssotRaw.protected : DEFAULT_PROTECTED;
  for (const name of protectedList) {
    if (!isSingleSegment(name)) errors.push(`ssot.protected 含非法名字: ${JSON.stringify(name)}`);
  }

  const hostsRaw = Array.isArray(raw.hosts) ? raw.hosts : [];
  if (hostsRaw.length === 0) errors.push('hosts 为空');

  const ids = new Set();
  const paths = new Set();
  const hosts = [];
  for (const [i, h] of hostsRaw.entries()) {
    const at = `hosts[${i}]`;
    if (typeof h?.id !== 'string' || h.id === '') {
      errors.push(`${at}.id 缺失`);
      continue;
    }
    if (ids.has(h.id)) errors.push(`${at}.id 重复: ${h.id}`);
    ids.add(h.id);

    if (typeof h.path !== 'string' || h.path === '') {
      errors.push(`${at}.path 缺失`);
      continue;
    }
    const real = canonical(h.path);
    if (!path.isAbsolute(expandHome(h.path))) {
      errors.push(`${at}.path 必须是绝对路径或 ~ 开头: ${h.path}`);
    }
    if (paths.has(real)) errors.push(`${at}.path 与其他 host 相同: ${real}`);
    paths.add(real);

    const extraEntries = Array.isArray(h.extraEntries) ? h.extraEntries : [];
    for (const name of extraEntries) {
      if (!isSingleSegment(name)) errors.push(`${at}.extraEntries 含非法名字: ${JSON.stringify(name)}`);
    }

    hosts.push({
      id: h.id,
      label: typeof h.label === 'string' && h.label !== '' ? h.label : h.id,
      path: path.resolve(expandHome(h.path)),
      real: real,
      extraEntries: [...new Set(extraEntries)],
    });
  }

  let ssotPath = null;
  let ssotReal = null;
  if (typeof ssotRaw.path === 'string' && ssotRaw.path !== '') {
    ssotPath = path.resolve(expandHome(ssotRaw.path));
    ssotReal = canonical(ssotPath);
  }

  if (ssotReal !== null) {
    if (!path.isAbsolute(expandHome(ssotRaw.path))) {
      errors.push(`ssot.path 必须是绝对路径或 ~ 开头: ${ssotRaw.path}`);
    }
    for (const h of hosts) {
      if (isInside(h.real, ssotReal) || isInside(ssotReal, h.real)) {
        errors.push(`ssot 与 host ${h.id} 路径互相包含，拒绝继续: ${h.real}`);
      }
    }
  }

  const stateDir = typeof raw.stateDir === 'string' && raw.stateDir !== ''
    ? path.resolve(expandHome(raw.stateDir))
    : path.resolve(homedir(), '.local/state/dsh-skill-sync');

  const ignoreRaw = raw.foreignLinkIgnore ?? [];
  const foreignLinkIgnore = [];
  if (!Array.isArray(ignoreRaw)) {
    errors.push('foreignLinkIgnore 必须是数组');
  } else {
    for (const [i, entry] of ignoreRaw.entries()) {
      const at = `foreignLinkIgnore[${i}]`;
      if (typeof entry?.name !== 'string' || !isSingleSegment(entry.name)) {
        errors.push(`${at}.name 必须是单层名字: ${JSON.stringify(entry?.name)}`);
        continue;
      }
      const hosts = entry.hosts ?? null;
      if (hosts !== null && !Array.isArray(hosts)) {
        errors.push(`${at}.hosts 必须是数组`);
        continue;
      }
      const unknown = (hosts ?? []).filter((id) => !ids.has(id));
      if (unknown.length > 0) {
        errors.push(`${at}.hosts 含未声明的 host: ${unknown.join(', ')}`);
        continue;
      }
      foreignLinkIgnore.push({
        name: entry.name,
        hosts: hosts === null ? null : [...new Set(hosts)],
      });
    }
  }

  const gitRaw = raw.git ?? {};
  const intervalMinutes = Number.isInteger(gitRaw.intervalMinutes) ? gitRaw.intervalMinutes : 60;
  if (intervalMinutes < 30 || intervalMinutes > 1440) {
    errors.push(`git.intervalMinutes 必须在 30–1440 之间，当前 ${intervalMinutes}`);
  }

  const config = {
    ssot: {
      path: ssotPath,
      real: ssotReal,
      protected: [...new Set(protectedList)],
    },
    hosts,
    stateDir,
    foreignLinkIgnore,
    git: {
      autoPullEnabled: gitRaw.autoPullEnabled === true,
      intervalMinutes,
      remote: typeof gitRaw.remote === 'string' && gitRaw.remote !== '' ? gitRaw.remote : 'origin',
      branch: typeof gitRaw.branch === 'string' && gitRaw.branch !== '' ? gitRaw.branch : 'auto',
      remoteUrl: normalizeRemoteUrl(gitRaw.remoteUrl),
    },
  };

  return { ok: errors.length === 0, errors, warnings, config };
}

/**
 * 仓库地址只校验形状，不联网。空串代表「沿用 SSOT 里已有的 origin」。
 * 支持 https / ssh(scp 形式与 ssh://) / file 路径，覆盖自建 GitLab 与普通本地仓库。
 */
export function normalizeRemoteUrl(value) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (url === '') return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url;
  // scp 形式：git@host:group/repo.git
  if (/^[\w.-]+@[\w.-]+:.+$/.test(url)) return url;
  return url;
}

/**
 * 把内部 config 还原成可持久化的 JSON。绝对路径回写成 ~ 前缀，
 * 否则换一台机器（用户名不同）直接失效。
 */
export function toConfigFile(config) {
  const tilde = (p) => {
    const home = homedir();
    if (typeof p !== 'string') return p;
    return p === home ? '~' : (p.startsWith(`${home}${path.sep}`) ? `~/${p.slice(home.length + 1)}` : p);
  };
  return {
    ssot: { path: tilde(config.ssot?.path), protected: [...(config.ssot?.protected ?? DEFAULT_PROTECTED)] },
    hosts: (config.hosts ?? []).map((host) => ({
      id: host.id,
      label: host.label,
      path: tilde(host.path),
      extraEntries: [...(host.extraEntries ?? [])],
    })),
    stateDir: tilde(config.stateDir),
    // hosts 为空等于「所有宿主」，落盘时不写出这个键，保持「省略即全部」的语义。
    foreignLinkIgnore: (config.foreignLinkIgnore ?? []).map((entry) => (
      entry.hosts === null || entry.hosts === undefined || entry.hosts.length === 0
        ? { name: entry.name }
        : { name: entry.name, hosts: [...entry.hosts] }
    )),
    git: {
      autoPullEnabled: config.git?.autoPullEnabled === true,
      intervalMinutes: config.git?.intervalMinutes ?? 60,
      remote: config.git?.remote ?? 'origin',
      branch: config.git?.branch ?? 'auto',
      remoteUrl: config.git?.remoteUrl ?? '',
    },
  };
}

export async function loadConfigFile(file) {
  const text = await readFile(file, 'utf8');
  return JSON.parse(text);
}
