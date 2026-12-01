import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmod, copyFile, lstat, mkdir, open, readdir, readFile, readlink, rename, rm, stat, symlink, unlink,
} from 'node:fs/promises';

/** 噪音文件参与拷贝，但不进入摘要与 diff。 */
export const NOISE = new Set(['.DS_Store']);

export function sha256Text(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function randomId(bytes = 8) {
  return randomBytes(bytes).toString('hex');
}

export async function exists(p) {
  try {
    await lstat(p);
    return true;
  } catch {
    return false;
  }
}

async function sha256File(file) {
  const hash = createHash('sha256');
  hash.update(await readFile(file));
  return hash.digest('hex');
}

/**
 * 目录摘要。噪音文件被跳过，但记进 noise，
 * 让调用方能看见「有东西没参与校验」，而不是静默忽略。
 */
export async function manifest(dir) {
  const files = [];
  const noise = [];

  async function walk(current, prefix) {
    const dirents = await readdir(current, { withFileTypes: true });
    for (const dirent of dirents.sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(current, dirent.name);
      const rel = prefix === '' ? dirent.name : `${prefix}/${dirent.name}`;
      if (dirent.isSymbolicLink()) {
        noise.push(rel);
        continue;
      }
      if (dirent.isDirectory()) {
        await walk(abs, rel);
        continue;
      }
      if (!dirent.isFile()) {
        noise.push(rel);
        continue;
      }
      if (NOISE.has(dirent.name)) {
        noise.push(rel);
        continue;
      }
      const info = await stat(abs);
      files.push({ path: rel, size: info.size, sha256: await sha256File(abs) });
    }
  }

  await walk(dir, '');
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const digest = sha256Text(files.map((f) => `${f.path}\u0000${f.size}\u0000${f.sha256}`).join('\n'));
  return { fileCount: files.length, totalBytes, digest, files, noise };
}

export async function copyTree(src, dst) {
  const info = await stat(src);
  await mkdir(dst, { recursive: true, mode: info.mode & 0o7777 });
  const dirents = await readdir(src, { withFileTypes: true });
  for (const dirent of dirents) {
    const from = path.join(src, dirent.name);
    const to = path.join(dst, dirent.name);
    if (dirent.isDirectory()) {
      await copyTree(from, to);
      continue;
    }
    if (dirent.isSymbolicLink()) {
      await symlink(await readlink(from), to);
      continue;
    }
    await copyFile(from, to);
    const meta = await stat(from);
    await chmod(to, meta.mode & 0o7777);
  }
  await chmod(dst, info.mode & 0o7777);
}

/**
 * 同设备直接 rename；跨设备（EXDEV）走「复制 → 摘要复核 → rename → 删源」。
 * forceCopy 仅供测试覆盖跨设备分支。
 */
export async function moveDir(src, dst, { forceCopy = false } = {}) {
  await mkdir(path.dirname(dst), { recursive: true });
  if (!forceCopy) {
    try {
      await rename(src, dst);
      return { mode: 'rename', digest: null };
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
    }
  }

  const tmp = `${dst}.skill-sync-tmp-${randomId(4)}`;
  await copyTree(src, tmp);
  const before = await manifest(src);
  const after = await manifest(tmp);
  if (before.digest !== after.digest) {
    await rm(tmp, { recursive: true, force: true });
    throw Object.assign(new Error('复制后摘要不一致，已放弃'), { code: 'COPY_MISMATCH' });
  }
  await rename(tmp, dst);
  await rm(src, { recursive: true, force: true });
  return { mode: 'copy', digest: after.digest };
}

/** 原子写 JSON：同目录临时文件 → fsync → rename。 */
export async function writeJsonAtomic(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${randomId(4)}`;
  const body = `${JSON.stringify(value, null, 2)}\n`;
  const handle = await open(tmp, 'w', 0o600);
  try {
    await handle.writeFile(body, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, file);
}

export async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

/** 建软链；目标已存在时抛 EEXIST（调用方必须先判定状态）。 */
export async function createLink(target, linkPath) {
  await mkdir(path.dirname(linkPath), { recursive: true });
  await symlink(target, linkPath);
}

/** 原子替换软链：先在同目录建临时链，再 rename 覆盖。 */
export async function replaceLink(target, linkPath) {
  const tmp = path.join(path.dirname(linkPath), `.${path.basename(linkPath)}.skill-sync-tmp-${randomId(4)}`);
  await symlink(target, tmp);
  try {
    await rename(tmp, linkPath);
  } catch (error) {
    await unlink(tmp).catch(() => {});
    throw error;
  }
}

export async function removeLink(linkPath) {
  await unlink(linkPath);
}

export async function isSymlink(p) {
  try {
    return (await lstat(p)).isSymbolicLink();
  } catch {
    return false;
  }
}
