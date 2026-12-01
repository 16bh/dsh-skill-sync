import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { writeJsonAtomic } from './fsutil.js';

export const LEDGER_FILE = 'managed.json';
export const LEDGER_VERSION = 1;

export function emptyLedger() {
  return { version: LEDGER_VERSION, links: {} };
}

/** 台账只记录「本插件建过/认领过」的链接，决定它能不能被自动修复或清理。 */
export async function readLedger(stateDir) {
  const file = path.join(stateDir, LEDGER_FILE);
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    return {
      file,
      present: true,
      links: parsed?.links ?? {},
      version: parsed?.version ?? LEDGER_VERSION,
      error: null,
    };
  } catch (error) {
    if (error.code === 'ENOENT') return { file, present: false, links: {}, version: LEDGER_VERSION, error: null };
    return { file, present: false, links: {}, version: LEDGER_VERSION, error: error.code ?? 'read-failed' };
  }
}

export async function writeLedger(stateDir, ledger) {
  await writeJsonAtomic(path.join(stateDir, LEDGER_FILE), {
    version: LEDGER_VERSION,
    links: ledger.links ?? {},
  });
}

export function managedTarget(ledger, hostId, name) {
  return ledger?.links?.[hostId]?.[name]?.target ?? null;
}

export function isManaged(ledger, hostId, name, expected) {
  const target = managedTarget(ledger, hostId, name);
  return typeof target === 'string' && target === expected;
}

export function countManaged(ledger) {
  return Object.values(ledger?.links ?? {})
    .reduce((sum, perHost) => sum + Object.keys(perHost ?? {}).length, 0);
}

export function setManaged(ledger, hostId, name, target, { createdAt, updatedAt } = {}) {
  const now = new Date().toISOString();
  const links = ledger.links ?? (ledger.links = {});
  const perHost = links[hostId] ?? (links[hostId] = {});
  const prev = perHost[name];
  perHost[name] = {
    target,
    createdAt: prev?.createdAt ?? createdAt ?? now,
    updatedAt: updatedAt ?? now,
  };
  return ledger;
}

export function dropManaged(ledger, hostId, name) {
  const perHost = ledger?.links?.[hostId];
  if (!perHost) return ledger;
  delete perHost[name];
  if (Object.keys(perHost).length === 0) delete ledger.links[hostId];
  return ledger;
}
