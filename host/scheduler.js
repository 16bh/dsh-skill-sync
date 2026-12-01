/**
 * 进程内定时拉取。只在插件宿主存活时运行：DSH 关闭就不再同步（用户已确认接受）。
 *
 * 用 ctx.effect 托管定时器，插件停用/热重载时随 effect 一起 clear，不会累积。
 * 除了定时器，还有两个补检触发点：插件启动时、以及可选的「窗口重新可见」回调
 * （由 Client 半边的轮询上报，见 index.js 的 visibility 路由）。
 */
import { isDue, readSyncState, syncOnce } from '../src/core/sync.js';

export const TICK_MS = 60_000;

export function startSyncScheduler(ctx, { getConfig, logger }) {
  const state = { lastRun: null, running: false, timer: null };

  const run = async (config, trigger) => {
    const result = await syncOnce(config, { trigger });
    state.lastRun = result;
    if (result.ok === false && result.code !== 'LOCKED') {
      logger?.warn?.(`[dsh-skill-sync] 拉取失败 ${result.code}: ${result.message ?? ''}`);
    }
    return result;
  };

  const runNow = async (trigger) => {
    if (state.running) return state.lastRun;
    const config = getConfig();
    if (config === null || config.git.autoPullEnabled !== true) return null;
    state.running = true;
    try {
      return await run(config, trigger);
    } catch (error) {
      logger?.warn?.(`[dsh-skill-sync] 拉取异常: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    } finally {
      state.running = false;
    }
  };

  /**
   * 手动同步：人类在面板里点的按钮，不受 autoPullEnabled 影响 ——
   * 那个开关只决定「定时器会不会自己拉」，不是「能不能拉」。
   * 配置由调用方给（面板侧已校验过），这里只保留进程内并发互斥。
   */
  const runManual = async (config) => {
    if (state.running) {
      return { trigger: 'manual', ok: false, code: 'BUSY', message: '上一次同步还没结束，稍后再试', changed: false };
    }
    state.running = true;
    try {
      return await run(config, 'manual');
    } finally {
      state.running = false;
    }
  };

  const tick = async () => {
    const config = getConfig();
    if (config === null || config.git.autoPullEnabled !== true) return;
    const snapshot = await readSyncState(config.stateDir);
    if (!isDue(snapshot, { intervalMinutes: config.git.intervalMinutes })) return;
    await runNow('timer');
  };

  ctx.effect(() => {
    const boot = setTimeout(() => { void tick(); }, 5_000);
    const interval = setInterval(() => { void tick(); }, TICK_MS);
    if (typeof interval.unref === 'function') interval.unref();
    if (typeof boot.unref === 'function') boot.unref();
    state.timer = interval;
    return () => {
      clearTimeout(boot);
      clearInterval(interval);
      state.timer = null;
    };
  }, 'dsh-skill-sync: pull scheduler');

  return {
    runNow,
    runManual,
    tick,
    get running() {
      return state.running;
    },
  };
}
