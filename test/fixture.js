import path from 'node:path';
import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

/** mkdtemp 在 macOS 落在 /var → /private/var，统一 realpath，避免断言比错路径。 */
export async function tempRoot() {
  const raw = await mkdtemp(path.join(tmpdir(), 'dsh-skill-sync-'));
  return realpath(raw);
}

export async function makeDirs(root, ...rels) {
  for (const rel of rels) await mkdir(path.join(root, rel), { recursive: true });
}

export async function makeFiles(root, map) {
  for (const [rel, content] of Object.entries(map)) {
    const abs = path.join(root, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content);
  }
}

export async function makeLinks(root, map) {
  for (const [rel, target] of Object.entries(map)) {
    const abs = path.join(root, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await symlink(target, abs);
  }
}

export async function makeSkill(root, rel) {
  await makeFiles(root, { [`${rel}/SKILL.md`]: `---\nname: ${path.basename(rel)}\n---\n` });
}

export function categoriesOf(host) {
  return Object.fromEntries(host.items.map((item) => [item.name, item.category]));
}

export function itemOf(host, name) {
  return host.items.find((item) => item.name === name);
}

/**
 * 覆盖全部扫描状态的夹具：
 * ok / missing / target-mismatch / foreign-link / broken /
 * entity-orphan / entity-conflict / invalid-skill / ignored / unsupported-file
 */
export async function buildMixedFixture() {
  const root = await tempRoot();
  const ssot = path.join(root, 'ssot');
  const elsewhere = path.join(root, 'elsewhere');
  const codex = path.join(root, 'hosts/codex');
  const claude = path.join(root, 'hosts/claude');
  const dsh = path.join(root, 'hosts/dsh');

  await makeSkill(ssot, 'ok-skill');
  await makeSkill(ssot, 'missing-skill');
  await makeSkill(ssot, 'mismatch-skill');
  await makeSkill(ssot, 'broken-skill');
  await makeSkill(ssot, 'conflict-skill');
  await makeDirs(ssot, 'invalid-noskill', '_config', '_host');
  await makeFiles(ssot, {
    'invalid-noskill/README.md': 'no skill file\n',
    '_config/config.json': '{}\n',
    '_host/AGENTS.md': 'host rules\n',
    'AGENTS.md': 'root rules\n',
    'plain.txt': 'loose file\n',
  });
  await makeDirs(elsewhere, 'shared');

  await makeDirs(codex, 'conflict-skill', 'orphan-skill');
  await makeFiles(codex, { 'stray.txt': 'stray\n' });
  await makeLinks(codex, {
    'ok-skill': path.join(ssot, 'ok-skill'),
    'mismatch-skill': path.join(ssot, 'ok-skill'),
    'broken-skill': path.join(ssot, 'gone-skill'),
    '_config': path.join(ssot, '_config'),
    foreign: path.join(elsewhere, 'shared'),
  });

  await makeDirs(claude);
  await makeLinks(claude, { 'ok-skill': path.join(ssot, 'ok-skill') });

  await makeDirs(dsh);
  await makeLinks(dsh, {
    'ok-skill': path.join(ssot, 'ok-skill'),
    '_config': path.join(ssot, '_config'),
  });

  const config = {
    ssot: { path: ssot, protected: ['.git', '.DS_Store', 'AGENTS.md', '.gitignore'] },
    hosts: [
      { id: 'codex', label: 'Codex', path: codex, extraEntries: ['_config'] },
      { id: 'claude', label: 'Claude Code', path: claude, extraEntries: [] },
      { id: 'dsh', label: 'DSH', path: dsh, extraEntries: [] },
    ],
    stateDir: path.join(root, 'state'),
  };

  return { root, ssot, elsewhere, codex, claude, dsh, config };
}

/** 全部一致的最小夹具。 */
export async function buildCleanFixture() {
  const root = await tempRoot();
  const ssot = path.join(root, 'ssot');
  const codex = path.join(root, 'hosts/codex');

  await makeSkill(ssot, 'alpha');
  await makeSkill(ssot, 'beta');
  await makeFiles(ssot, { 'AGENTS.md': 'rules\n' });
  await makeDirs(codex);
  await makeLinks(codex, {
    alpha: path.join(ssot, 'alpha'),
    beta: path.join(ssot, 'beta'),
  });

  const config = {
    ssot: { path: ssot, protected: ['AGENTS.md'] },
    hosts: [{ id: 'codex', label: 'Codex', path: codex, extraEntries: [] }],
    stateDir: path.join(root, 'state'),
  };

  return { root, ssot, codex, config };
}

export async function initGitRepo(dir) {
  const { execFileSync } = await import('node:child_process');
  const run = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
  run('init', '-q');
  run('add', '-A');
  run('-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '-q', '-m', 'init');
  return dir;
}

/**
 * P1a 夹具：SSOT 是干净的 git 仓库，三端同时存在
 * missing / entity-orphan / entity-conflict 三种待处理状态。
 */
export async function buildWriteFixture() {
  const root = await tempRoot();
  const ssot = path.join(root, 'ssot');
  const codex = path.join(root, 'hosts/codex');
  const claude = path.join(root, 'hosts/claude');
  const dsh = path.join(root, 'hosts/dsh');

  await makeSkill(ssot, 'alpha');
  await makeSkill(ssot, 'beta');
  await makeSkill(ssot, 'conflict-skill');
  await makeFiles(ssot, { 'AGENTS.md': 'rules\n', '.gitignore': '.DS_Store\n' });
  await initGitRepo(ssot);

  await makeDirs(codex, 'conflict-skill');
  await makeFiles(codex, { 'conflict-skill/SKILL.md': '---\nname: conflict-skill\n---\n' });
  await makeLinks(codex, { alpha: path.join(ssot, 'alpha') });

  await makeDirs(claude, 'orphan-skill');
  await makeFiles(claude, { 'orphan-skill/SKILL.md': '---\nname: orphan-skill\n---\n' });

  await makeDirs(dsh);
  await makeLinks(dsh, {
    alpha: path.join(ssot, 'alpha'),
    beta: path.join(ssot, 'beta'),
  });

  const config = {
    ssot: { path: ssot, protected: ['.git', '.DS_Store', 'AGENTS.md', '.gitignore'] },
    hosts: [
      { id: 'codex', label: 'Codex', path: codex, extraEntries: [] },
      { id: 'claude', label: 'Claude Code', path: claude, extraEntries: [] },
      { id: 'dsh', label: 'DSH', path: dsh, extraEntries: [] },
    ],
    stateDir: path.join(root, 'state'),
    git: { remote: 'origin' },
  };

  return { root, ssot, codex, claude, dsh, config };
}
