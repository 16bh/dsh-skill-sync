/**
 * 面板里预填的提交信息：规则式拼接，不调模型。
 *
 * 用户点「查看改动」后拿到的是「改了什么」，而一条像样的提交信息需要「为什么」，
 * 那部分只有人知道。这里只负责把范围、动作和体量拼对，剩下的留给输入框里改。
 */

const MAX_SUBJECT_CHARS = 72;

function baseName(filePath) {
  const parts = filePath.split('/');
  return parts[parts.length - 1] ?? filePath;
}

/**
 * 所有改动都落在同一个 skill 目录下时用它当 scope（`_host/x` 取 x），
 * 跨多个目录就退成通用的 `skills`，不硬凑一个不准确的名字。
 */
function scopeOf(paths) {
  const scopes = new Set();
  for (const item of paths) {
    const parts = item.split('/');
    if (parts.length === 1) continue;
    scopes.add(parts[0] === '_host' && parts[1] ? parts[1] : parts[0]);
  }
  if (scopes.size === 0) return null;
  return scopes.size === 1 ? [...scopes][0] : 'skills';
}

/**
 * @param {Array<{ path: string, code?: string, insertions?: number, deletions?: number }>} files
 * @returns {string} 形如 `chore(dsh-prompt-history-lite): 更新 templates.json（+6/-4）`
 */
export function buildCommitMessage(files = []) {
  const list = (Array.isArray(files) ? files : [])
    .filter((file) => file !== null && typeof file === 'object' && typeof file.path === 'string' && file.path !== '');
  if (list.length === 0) return 'chore: 更新 skill 内容';

  const type = list.every((file) => file.path.endsWith('.md')) ? 'docs' : 'chore';
  const scope = scopeOf(list.map((file) => file.path));
  const allNew = list.every((file) => file.code === '??' || file.code === 'A');
  const verb = allNew ? '新增' : '更新';

  const primary = list.reduce((best, file) => {
    const size = (file.insertions ?? 0) + (file.deletions ?? 0);
    const bestSize = (best.insertions ?? 0) + (best.deletions ?? 0);
    return size > bestSize ? file : best;
  }, list[0]);
  const name = list.length === 1 ? baseName(primary.path) : `${baseName(primary.path)} 等 ${list.length} 个文件`;

  const insertions = list.reduce((sum, file) => sum + (file.insertions ?? 0), 0);
  const deletions = list.reduce((sum, file) => sum + (file.deletions ?? 0), 0);
  const delta = insertions + deletions > 0 ? `（+${insertions}/-${deletions}）` : '';

  let subject = `${verb} ${name}${delta}`;
  if (subject.length > MAX_SUBJECT_CHARS) subject = `${subject.slice(0, MAX_SUBJECT_CHARS - 1)}…`;

  return scope === null ? `${type}: ${subject}` : `${type}(${scope}): ${subject}`;
}
