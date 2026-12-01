import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readlink, writeFile } from 'node:fs/promises';
import { buildWriteFixture } from './fixture.js';
import { runCli } from '../src/cli.js';

function capture() {
  const out = { text: '', write(chunk) { this.text += chunk; return true; } };
  const err = { text: '', write(chunk) { this.text += chunk; return true; } };
  return { out, err };
}

async function withConfig(fixture) {
  const { config } = fixture;
  const file = path.join(config.ssot.path, '..', 'config.json');
  await writeFile(file, JSON.stringify({
    ssot: config.ssot,
    hosts: config.hosts,
    stateDir: config.stateDir,
    git: config.git,
  }, null, 2));
  return file;
}

async function run(fixture, argv) {
  const configFile = await withConfig(fixture);
  const { out, err } = capture();
  const code = await runCli(argv.map((arg) => (arg === '@config' ? configFile : arg)), { stdout: out, stderr: err });
  return { code, out: out.text, err: err.text };
}

test('plan 打印令牌，apply 用它建立链接', async () => {
  const fixture = await buildWriteFixture();
  const planned = await run(fixture, ['plan', '--kind', 'links', '--config', '@config']);
  assert.equal(planned.code, 0, planned.err);
  assert.match(planned.out, /计划 {2}links-/);
  assert.match(planned.out, /操作 5/);

  const token = planned.out.match(/批准令牌（只显示这一次）: ([0-9a-f]{32})/)?.[1];
  const planId = planned.out.match(/计划 {2}(links-[0-9a-f]+)/)?.[1];
  assert.ok(token && planId, planned.out);

  const applied = await run(fixture, ['apply', '--config', '@config', '--plan', planId, '--token', token]);
  assert.equal(applied.code, 0, applied.err);
  assert.match(applied.out, /已执行 5 项/);
  assert.equal(
    await readlink(path.join(fixture.codex, 'beta')),
    path.join(fixture.ssot, 'beta'),
  );
});

test('plan --json 输出计划与令牌', async () => {
  const fixture = await buildWriteFixture();
  const planned = await run(fixture, ['plan', '--kind', 'links', '--config', '@config', '--json']);
  assert.equal(planned.code, 0);
  const data = JSON.parse(planned.out);
  assert.equal(data.kind, 'links');
  assert.equal(data.ops.length, 5);
  assert.match(data.approvalToken, /^[0-9a-f]{32}$/);
});

test('apply 的参数缺失、令牌错误、计划不存在分别返回 2/1/2', async () => {
  const fixture = await buildWriteFixture();

  const missing = await run(fixture, ['apply', '--config', '@config', '--plan', 'links-x']);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /--plan/);

  const planned = await run(fixture, ['plan', '--kind', 'links', '--config', '@config', '--json']);
  const planId = JSON.parse(planned.out).planId;

  const wrong = await run(fixture, ['apply', '--config', '@config', '--plan', planId, '--token', 'f'.repeat(32)]);
  assert.equal(wrong.code, 1);
  assert.match(wrong.err, /APPROVAL_MISMATCH/);

  const absent = await run(fixture, ['apply', '--config', '@config', '--plan', 'links-nope', '--token', 'x'.repeat(32)]);
  assert.equal(absent.code, 2);
  assert.match(absent.err, /找不到计划/);
});

test('plan --kind 非法取值返回 2，ledger 读出纳管条数', async () => {
  const fixture = await buildWriteFixture();
  const bad = await run(fixture, ['plan', '--kind', 'nope', '--config', '@config']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /--kind 只支持/);

  const planned = await run(fixture, ['plan', '--kind', 'links', '--config', '@config', '--json']);
  const data = JSON.parse(planned.out);
  await run(fixture, ['apply', '--config', '@config', '--plan', data.planId, '--token', data.approvalToken]);

  const ledger = await run(fixture, ['ledger', '--config', '@config']);
  assert.equal(ledger.code, 0);
  assert.match(ledger.out, /纳管 5 条/);

  const json = await run(fixture, ['ledger', '--config', '@config', '--json']);
  assert.deepEqual(JSON.parse(json.out).managed, 5);
});

test('scan 在带实体目录的夹具上仍允许写入，但 adopt 会被要求单独确认', async () => {
  const fixture = await buildWriteFixture();
  const scanned = await run(fixture, ['scan', '--config', '@config', '--json']);
  assert.equal(scanned.code, 1, '实体目录是高危项，退出码应为 1');
  const data = JSON.parse(scanned.out);
  assert.equal(data.canWrite, true);
  assert.ok(data.totals.high >= 1);

  const plan = await run(fixture, ['plan', '--kind', 'adopt', '--name', 'orphan-skill', '--host', 'claude', '--config', '@config', '--json']);
  assert.equal(plan.code, 0);
  assert.equal(JSON.parse(plan.out).ops.length, 4);
});
