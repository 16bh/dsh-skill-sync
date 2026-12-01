import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { existsSync } from 'node:fs';

import { apply } from '../index.js';
import { registerRoute, ROUTE } from '../host/routes.js';
import { buildCleanFixture, buildMixedFixture } from './fixture.js';

/** 最小 ctx 替身：只实现 tools.register 与 effect。 */
function fakeCtx() {
  const tools = [];
  const ctx = {
    tools: {
      register(tool) {
        tools.push(tool);
        return () => {};
      },
    },
    effect(fn) {
      return fn();
    },
  };
  return { ctx, tools };
}

test('Host：注册两个只读工具', async () => {
  const { config } = await buildCleanFixture();
  const { ctx, tools } = fakeCtx();
  apply(ctx, { config });
  assert.deepEqual(tools.map((tool) => tool.name), ['skill_sync_status', 'skill_sync_plan_preview']);
});

test('Host：status 报出实体数与三端差异', async () => {
  const { config } = await buildMixedFixture();
  const { ctx, tools } = fakeCtx();
  apply(ctx, { config });
  const value = await tools[0].execute({});
  assert.equal(value.ssot.skills, 5);
  assert.equal(value.hosts.length, 3);
  assert.equal(typeof value.page, 'string');
  assert.match(value.page, /SSOT .*：实体 5 个/);
  assert.match(value.page, /合计：实体 5/);
  assert.ok(value.problemsTotal > 0);
  assert.ok(value.problems.length <= 20);
});

test('Host：plan 预览列出操作但不落盘、不发令牌', async () => {
  const { config } = await buildMixedFixture();
  const { ctx, tools } = fakeCtx();
  apply(ctx, { config });
  const value = await tools[1].execute({ kind: 'links' });
  assert.equal(value.kind, 'links');
  assert.ok(value.summary.ops > 0);
  assert.ok(value.ops.some((op) => op.type === 'create-link'));
  assert.equal(value.approvalToken, undefined);
  assert.match(value.page, /只读预览/);
  assert.equal(existsSync(path.join(config.stateDir, 'plans')), false);
});

test('Host：adopt 预览需要 name 与 host', async () => {
  const { config } = await buildMixedFixture();
  const { ctx, tools } = fakeCtx();
  apply(ctx, { config });
  const missing = await tools[1].execute({ kind: 'adopt' });
  assert.ok(missing.summary.blocked > 0);
  assert.match(missing.page, /阻塞/);
});

test('Host：POST /sync 走手动同步，GET /sync 仍提示用 POST', async () => {
  let handler = null;
  const ctx = {
    get: (name) => (name === 'webServer'
      ? { register: (route) => { handler = route.handler; return () => {}; } }
      : undefined),
    effect: (fn) => fn(),
  };
  const calls = [];
  const registered = registerRoute(ctx, {
    sync: async () => {
      calls.push('sync');
      return { ok: true, changed: true, trigger: 'manual' };
    },
  });
  assert.equal(registered, true);

  const capture = () => {
    const out = { status: 0, body: '' };
    return { out, res: { writeHead: (status) => { out.status = status; }, end: (body) => { out.body = body; } } };
  };

  const posted = capture();
  await handler({ method: 'POST', url: `${ROUTE}/sync` }, posted.res);
  assert.equal(posted.out.status, 200);
  assert.deepEqual(JSON.parse(posted.out.body), { ok: true, changed: true, trigger: 'manual' });

  const got = capture();
  await handler({ method: 'GET', url: `${ROUTE}/sync` }, got.res);
  assert.deepEqual(JSON.parse(got.out.body), { error: 'use-post' });
  assert.deepEqual(calls, ['sync']);
});

test('Host：配置无效时工具报错而不是静默', async () => {
  const { ctx, tools } = fakeCtx();
  apply(ctx, { config: { ssot: { path: 'relative/path' }, hosts: [] } });
  await assert.rejects(() => tools[0].execute({}), /配置无效/);
});
