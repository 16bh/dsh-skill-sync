import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { homedir } from 'node:os';

import { canonical, expandHome, isInside, isSingleSegment, validateConfig } from '../src/core/config.js';

const base = () => ({
  ssot: { path: '/srv/skills', protected: ['AGENTS.md'] },
  hosts: [
    { id: 'codex', label: 'Codex', path: '/fake/.codex/skills', extraEntries: ['_config'] },
    { id: 'claude', label: 'Claude', path: '/fake/.claude/skills', extraEntries: [] },
  ],
  stateDir: '/fake/.local/state/x',
});

test('合法配置通过校验', () => {
  const result = validateConfig(base());
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.equal(result.config.hosts.length, 2);
  assert.equal(result.config.git.autoPullEnabled, false);
  assert.equal(result.config.git.intervalMinutes, 60);
});

test('宿主 id 与路径不得重复', () => {
  const config = base();
  config.hosts.push({ id: 'codex', label: 'dup', path: '/other/skills' });
  config.hosts.push({ id: 'dsh', label: 'dup path', path: '/fake/.claude/skills' });
  const { errors } = validateConfig(config);
  assert.ok(errors.some((e) => e.includes('id 重复')));
  assert.ok(errors.some((e) => e.includes('path 与其他 host 相同')));
});

test('相对路径被拒绝', () => {
  const config = base();
  config.hosts[0].path = 'skills';
  const { ok, errors } = validateConfig(config);
  assert.equal(ok, false);
  assert.ok(errors.some((e) => e.includes('绝对路径')));
});

test('SSOT 与 host 不得互相包含', () => {
  const nested = base();
  nested.hosts[0].path = '/srv/skills/codex';
  const inside = validateConfig(nested);
  assert.equal(inside.ok, false);
  assert.ok(inside.errors.some((e) => e.includes('互相包含')));

  const reversed = base();
  reversed.hosts[0].path = '/srv';
  const outside = validateConfig(reversed);
  assert.equal(outside.ok, false);
  assert.ok(outside.errors.some((e) => e.includes('互相包含')));
});

test('extraEntries 只接受单层名字', () => {
  const config = base();
  config.hosts[0].extraEntries = ['_config', 'a/b', '..'];
  const { errors } = validateConfig(config);
  assert.equal(errors.filter((e) => e.includes('extraEntries')).length, 2);
});

test('protected 只接受单层名字', () => {
  const config = base();
  config.ssot.protected = ['AGENTS.md', '.git/hooks'];
  const { errors } = validateConfig(config);
  assert.ok(errors.some((e) => e.includes('protected')));
});

test('定时同步间隔有上下界', () => {
  const tooSmall = base();
  tooSmall.git = { intervalMinutes: 5 };
  assert.ok(validateConfig(tooSmall).errors.some((e) => e.includes('intervalMinutes')));

  const ok = base();
  ok.git = { intervalMinutes: 240 };
  assert.deepEqual(validateConfig(ok).errors, []);
});

test('path 支持 ~ 前缀', () => {
  assert.equal(expandHome('~'), homedir());
  assert.equal(expandHome('~/a/b'), path.join(homedir(), 'a/b'));
  assert.equal(expandHome('/abs/path'), '/abs/path');

  const config = base();
  config.ssot.path = '~/my-skills';
  const { ok } = validateConfig(config);
  assert.equal(ok, true);
});

test('isInside 的边界', () => {
  assert.equal(isInside('/a/b', '/a'), true);
  assert.equal(isInside('/a', '/a'), true);
  assert.equal(isInside('/a/bc', '/a/b'), false);
  assert.equal(isInside('/a', '/a/b'), false);
  assert.equal(isInside('/a/../b', '/a'), false);
});

test('isSingleSegment 的边界', () => {
  assert.equal(isSingleSegment('skill'), true);
  assert.equal(isSingleSegment('_config'), true);
  assert.equal(isSingleSegment('.git'), true);
  assert.equal(isSingleSegment(''), false);
  assert.equal(isSingleSegment('.'), false);
  assert.equal(isSingleSegment('..'), false);
  assert.equal(isSingleSegment('a/b'), false);
  assert.equal(isSingleSegment('a\0b'), false);
});

test('canonical 对不存在的路径退回词法解析', () => {
  assert.equal(canonical('/definitely/not/here/x'), '/definitely/not/here/x');
});

test('foreignLinkIgnore 只接受单层名字与已声明的 host', () => {
  const config = base();
  config.foreignLinkIgnore = [
    { name: 'agent-autoloop', hosts: ['codex', 'claude'] },
    { name: 'plain-name' },
  ];
  const { ok, errors, config: parsed } = validateConfig(config);
  assert.equal(ok, true);
  assert.deepEqual(errors, []);
  assert.deepEqual(parsed.foreignLinkIgnore, [
    { name: 'agent-autoloop', hosts: ['codex', 'claude'] },
    { name: 'plain-name', hosts: null },
  ]);
});

test('foreignLinkIgnore 非法项被拒绝', () => {
  const config = base();
  config.foreignLinkIgnore = [
    { name: 'a/b' },
    { hosts: ['codex'] },
    { name: 'ok', hosts: 'codex' },
    { name: 'ok', hosts: ['nope'] },
  ];
  const { ok, errors } = validateConfig(config);
  assert.equal(ok, false);
  assert.ok(errors.some((e) => e.includes('foreignLinkIgnore[0].name')));
  assert.ok(errors.some((e) => e.includes('foreignLinkIgnore[1].name')));
  assert.ok(errors.some((e) => e.includes('foreignLinkIgnore[2].hosts')));
  assert.ok(errors.some((e) => e.includes('foreignLinkIgnore[3].hosts 含未声明的 host')));

  const notArray = base();
  notArray.foreignLinkIgnore = { name: 'x' };
  assert.ok(validateConfig(notArray).errors.some((e) => e.includes('foreignLinkIgnore 必须是数组')));
});

test('默认配置不带白名单，缺省时按空数组处理', () => {
  assert.deepEqual(validateConfig(base()).config.foreignLinkIgnore, []);
});
