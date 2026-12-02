import path from 'node:path';
import { constants as FS } from 'node:fs';
import { access, lstat, readdir, readlink, realpath } from 'node:fs/promises';
import { isInside } from './config.js';
import { isManaged, readLedger } from './ledger.js';

export const SKILL_FILE = 'SKILL.md';

export const CATEGORY = {
  OK: 'ok',
  MISSING: 'missing',
  TARGET_MISMATCH: 'target-mismatch',
  FOREIGN_LINK: 'foreign-link',
  BROKEN: 'broken',
  ENTITY_ORPHAN: 'entity-orphan',
  ENTITY_CONFLICT: 'entity-conflict',
  INVALID_SKILL: 'invalid-skill',
  IGNORED: 'ignored',
  UNSUPPORTED_FILE: 'unsupported-file',
  PERMISSION_DENIED: 'permission-denied',
  SCAN_ERROR: 'scan-error',
};

/** none / warn / high。high 会同时阻断写操作。 */
export const SEVERITY = {
  [CATEGORY.OK]: 'none',
  [CATEGORY.IGNORED]: 'none',
  [CATEGORY.MISSING]: 'warn',
  [CATEGORY.TARGET_MISMATCH]: 'warn',
  [CATEGORY.FOREIGN_LINK]: 'warn',
  [CATEGORY.INVALID_SKILL]: 'warn',
  [CATEGORY.BROKEN]: 'high',
  [CATEGORY.ENTITY_ORPHAN]: 'high',
  [CATEGORY.ENTITY_CONFLICT]: 'high',
  [CATEGORY.UNSUPPORTED_FILE]: 'high',
  [CATEGORY.PERMISSION_DENIED]: 'high',
  [CATEGORY.SCAN_ERROR]: 'high',
};

export function severityOf(category) {
  return SEVERITY[category] ?? 'high';
}

const HIGH = 'high';

async function lstatSafe(p) {
  try {
    return { stat: await lstat(p) };
  } catch (error) {
    return { error };
  }
}

async function realpathSafe(p) {
  try {
    return await realpath(p);
  } catch {
    return null;
  }
}

/** 目录里有可读的普通文件 SKILL.md 才算 skill。 */
export async function hasReadableSkill(dir) {
  const p = path.join(dir, SKILL_FILE);
  const { stat, error } = await lstatSafe(p);
  if (error) return false;
  if (!stat.isFile()) return false;
  try {
    await access(p, FS.R_OK);
    return true;
  } catch {
    return false;
  }
}

function errorCategory(error) {
  const code = error?.code;
  if (code === 'EACCES' || code === 'EPERM') return CATEGORY.PERMISSION_DENIED;
  return CATEGORY.SCAN_ERROR;
}

/**
 * 扫描 SSOT 根的直接子项，不递归。
 * 返回 { skills, extras, invalid, ignored, unsupported, errors }，名字均已去重。
 */
export async function scanSsotRoot(ssotReal, protectedNames, extraNames) {
  const protectedSet = new Set(protectedNames);
  const extraSet = new Set(extraNames);
  const result = { skills: [], extras: [], invalid: [], ignored: [], unsupported: [], errors: [] };

  let dirents;
  try {
    dirents = await readdir(ssotReal, { withFileTypes: true });
  } catch (error) {
    result.errors.push({ name: null, category: errorCategory(error), reason: error.code ?? 'readdir-failed' });
    return result;
  }

  for (const dirent of [...dirents].sort((a, b) => a.name.localeCompare(b.name))) {
    const name = dirent.name;

    if (protectedSet.has(name)) {
      result.ignored.push({ name, reason: 'protected' });
      continue;
    }
    if (dirent.isSymbolicLink()) {
      result.unsupported.push({ name, reason: 'ssot-symlink' });
      continue;
    }
    if (!dirent.isDirectory()) {
      result.unsupported.push({ name, reason: dirent.isFile() ? 'ssot-file' : 'ssot-special' });
      continue;
    }

    const special = name.startsWith('.') || name.startsWith('_');
    if (special) {
      if (extraSet.has(name)) {
        result.extras.push({ name });
      } else {
        result.ignored.push({ name, reason: 'undeclared-special' });
      }
      continue;
    }

    if (await hasReadableSkill(path.join(ssotReal, name))) {
      result.skills.push({ name });
    } else {
      result.invalid.push({ name });
    }
  }

  return result;
}

function managedCheck(ledger, hostId, name, expected) {
  const entry = ledger?.links?.[hostId]?.[name];
  if (!entry) return false;
  return typeof entry.target === 'string' && entry.target === expected;
}

/** 配了白名单、且白名单覆盖该 host 的外部链接：不报，也不改动。 */
function isIgnoredForeign(ignorePatterns, hostId, item) {
  if (item.category !== CATEGORY.FOREIGN_LINK) return false;
  return (ignorePatterns ?? []).some((entry) => entry.name === item.name
    && (entry.hosts === null || entry.hosts.includes(hostId)));
}

function ignoreForeign(ignorePatterns, hostId, item) {
  if (!isIgnoredForeign(ignorePatterns, hostId, item)) return item;
  return { ...item, category: CATEGORY.IGNORED, reason: 'foreign-link-ignored', action: null, ignorePattern: true };
}

/** 期望条目名在 host 侧的分类。 */
async function classifyDesired(hostReal, ssotReal, name, ledger, hostId) {
  const expected = path.join(ssotReal, name);
  const p = path.join(hostReal, name);
  const managed = managedCheck(ledger, hostId, name, expected);
  const { stat, error } = await lstatSafe(p);

  if (error) {
    if (error.code === 'ENOENT') return { name, category: CATEGORY.MISSING, action: 'create-link', managed };
    return { name, category: errorCategory(error), reason: error.code ?? 'lstat-failed' };
  }

  if (stat.isSymbolicLink()) {
    const link = await readlink(p).catch(() => null);
    const real = await realpathSafe(p);
    if (real === null) {
      return { name, category: CATEGORY.BROKEN, link, action: managed ? 'repair-link' : 'remove-link', managed };
    }
    if (real === expected) return { name, category: CATEGORY.OK };
    if (isInside(real, ssotReal)) {
      return {
        name,
        category: CATEGORY.TARGET_MISMATCH,
        link,
        target: real,
        detail: path.basename(real) === name ? 'wrong-target' : 'alias',
        action: managed ? 'repair-link' : 'report-only',
        managed,
      };
    }
    return { name, category: CATEGORY.FOREIGN_LINK, link, target: real, action: 'report-only' };
  }

  if (stat.isDirectory()) {
    return { name, category: CATEGORY.ENTITY_CONFLICT, action: 'resolve-conflict' };
  }

  return { name, category: CATEGORY.UNSUPPORTED_FILE, reason: 'host-file' };
}

/** host 侧存在、但不在期望投影里的条目。 */
async function classifyUnknown(hostReal, ssotReal, name, ledger, hostId) {
  const p = path.join(hostReal, name);
  const expected = path.join(ssotReal, name);
  const managed = isManaged(ledger, hostId, name, expected);
  const { stat, error } = await lstatSafe(p);
  if (error) {
    if (error.code === 'ENOENT') return { name, category: CATEGORY.SCAN_ERROR, reason: 'vanished' };
    return { name, category: errorCategory(error), reason: error.code ?? 'lstat-failed' };
  }

  if (stat.isSymbolicLink()) {
    const link = await readlink(p).catch(() => null);
    const real = await realpathSafe(p);
    if (real === null) {
      return { name, category: CATEGORY.BROKEN, link, action: 'remove-link', managed };
    }
    if (isInside(real, ssotReal)) {
      return {
        name,
        category: CATEGORY.TARGET_MISMATCH,
        link,
        target: real,
        detail: 'alias',
        action: managed ? 'remove-link' : 'report-only',
        managed,
      };
    }
    return { name, category: CATEGORY.FOREIGN_LINK, link, target: real, action: 'report-only', managed };
  }

  if (stat.isDirectory()) return { name, category: CATEGORY.ENTITY_ORPHAN, action: 'adopt' };
  return { name, category: CATEGORY.UNSUPPORTED_FILE, reason: 'host-file' };
}

function emptyCounts() {
  return Object.fromEntries(Object.values(CATEGORY).map((c) => [c, 0]));
}

function tally(items, counts) {
  for (const item of items) counts[item.category] = (counts[item.category] ?? 0) + 1;
}

/**
 * 只读扫描。不做任何写操作，也不联网。
 * config 必须是 validateConfig 产出的对象。
 */
export async function scan(config, { ledger = null } = {}) {
  const scannedAt = new Date().toISOString();
  const ssotReal = await realpathSafe(config.ssot.path);
  if (ssotReal === null) {
    return {
      scannedAt,
      ok: false,
      canWrite: false,
      ssot: { path: config.ssot.path, real: null, error: 'ssot-missing' },
      hosts: [],
      totals: { files: 0, links: 0, warnings: 0, high: 0 },
      problems: [{ scope: 'ssot', category: CATEGORY.SCAN_ERROR, reason: 'ssot-missing' }],
    };
  }

  const extraNames = [...new Set(config.hosts.flatMap((h) => h.extraEntries))];
  const ssot = await scanSsotRoot(ssotReal, config.ssot.protected, extraNames);
  const skillNames = ssot.skills.map((s) => s.name);
  const ssotNames = new Set([...skillNames, ...ssot.extras.map((e) => e.name)]);
  const resolvedLedger = ledger ?? (await readLedger(config.stateDir));

  const hosts = [];
  const problems = [];

  for (const entry of ssot.errors) {
    problems.push({ scope: 'ssot', ...entry });
  }
  for (const entry of ssot.unsupported) {
    problems.push({ scope: 'ssot', category: CATEGORY.UNSUPPORTED_FILE, ...entry });
  }

  for (const host of config.hosts) {
    const hostReal = await realpathSafe(host.path);
    const desired = [
      ...skillNames,
      ...host.extraEntries.filter((name) => ssotNames.has(name)),
    ];

    if (hostReal === null) {
      const items = desired.map((name) => ({
        name,
        category: CATEGORY.SCAN_ERROR,
        reason: 'host-missing',
      }));
      const counts = emptyCounts();
      tally(items, counts);
      hosts.push({
        id: host.id,
        label: host.label,
        path: host.path,
        real: null,
        desired: desired.length,
        counts,
        items,
        error: 'host-missing',
      });
      problems.push({ scope: host.id, category: CATEGORY.SCAN_ERROR, reason: 'host-missing' });
      continue;
    }

    const desiredSet = new Set(desired);
    const items = [];
    for (const name of desired) {
      const item = await classifyDesired(hostReal, ssotReal, name, resolvedLedger, host.id);
      items.push(ignoreForeign(config.foreignLinkIgnore, host.id, item));
    }

    let dirents = [];
    try {
      dirents = await readdir(hostReal, { withFileTypes: true });
    } catch (error) {
      const category = errorCategory(error);
      problems.push({ scope: host.id, category, reason: error.code ?? 'readdir-failed' });
      const counts = emptyCounts();
      tally(items, counts);
      counts[category] = (counts[category] ?? 0) + 1;
      hosts.push({
        id: host.id,
        label: host.label,
        path: host.path,
        real: hostReal,
        desired: desired.length,
        counts,
        items,
        error: error.code ?? 'readdir-failed',
      });
      continue;
    }

    for (const dirent of [...dirents].sort((a, b) => a.name.localeCompare(b.name))) {
      if (desiredSet.has(dirent.name)) continue;
      if (ssotNames.has(dirent.name)) {
        items.push({ name: dirent.name, category: CATEGORY.IGNORED, reason: 'not-in-host-projection' });
        continue;
      }
      if (dirent.name.startsWith('.') || dirent.name.startsWith('_')) {
        items.push({ name: dirent.name, category: CATEGORY.IGNORED, reason: 'special-entry' });
        continue;
      }
      const item = await classifyUnknown(hostReal, ssotReal, dirent.name, ledger, host.id);
      items.push(ignoreForeign(config.foreignLinkIgnore, host.id, item));
    }

    const counts = emptyCounts();
    tally(items, counts);
    for (const item of items) {
      if (severityOf(item.category) === HIGH) {
        problems.push({ scope: host.id, category: item.category, name: item.name, reason: item.reason ?? null });
      }
    }

    hosts.push({
      id: host.id,
      label: host.label,
      path: host.path,
      real: hostReal,
      desired: desired.length,
      counts,
      items,
      error: null,
    });
  }

  const totals = {
    files: ssot.skills.length,
    links: hosts.reduce((sum, h) => sum + (h.counts[CATEGORY.OK] ?? 0), 0),
    warnings: 0,
    high: 0,
  };
  for (const host of hosts) {
    for (const item of host.items) {
      const sev = severityOf(item.category);
      if (sev === 'warn') totals.warnings += 1;
      if (sev === HIGH) totals.high += 1;
    }
  }
  for (const entry of ssot.invalid) {
    totals.warnings += 1;
    problems.push({ scope: 'ssot', category: CATEGORY.INVALID_SKILL, name: entry.name });
  }

  const canWrite = ssot.errors.length === 0
    && ssot.unsupported.length === 0
    && problems.every((p) => p.category !== CATEGORY.PERMISSION_DENIED
      && p.category !== CATEGORY.SCAN_ERROR
      && p.category !== CATEGORY.UNSUPPORTED_FILE);

  return {
    scannedAt,
    ok: canWrite,
    canWrite,
    ssot: {
      path: config.ssot.path,
      real: ssotReal,
      skills: ssot.skills.length,
      extras: ssot.extras.map((e) => e.name),
      invalid: ssot.invalid.map((e) => e.name),
      ignored: ssot.ignored,
      unsupported: ssot.unsupported,
      errors: ssot.errors,
    },
    hosts,
    ledger: {
      path: resolvedLedger.file,
      present: resolvedLedger.present,
      error: resolvedLedger.error,
      managed: Object.values(resolvedLedger.links ?? {})
        .reduce((sum, perHost) => sum + Object.keys(perHost ?? {}).length, 0),
    },
    totals,
    problems,
  };
}
