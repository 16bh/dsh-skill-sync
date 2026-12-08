#!/usr/bin/env node
/**
 * 本地 UI 冒烟检查。
 *
 * 起一个临时 dsh web 实例（独立 profile、随机端口），用 Playwright 走一遍：
 * 首页 → 进入会话 → 点会话头 chip → 右侧栏渲染 → 切设置视图 → 截图。
 *
 * 用法：
 *   node scripts/ui-check.mjs            # 自动起临时实例
 *   node scripts/ui-check.mjs <baseUrl>  # 复用一个已启动的实例
 *
 * 依赖：playwright（本机 npx 缓存或全局安装均可，路径见 resolvePlaywright）。
 */
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const TIMEOUT = 90_000
const OUT_DIR = process.env.UI_SHOT_DIR || path.join(tmpdir(), 'dsh-skill-sync-ui')

/** playwright 可能在全局或 npx 缓存里，逐个候选找可用的。 */
async function resolvePlaywright() {
  const candidates = [
    'playwright',
    '/opt/homebrew/lib/node_modules/playwright/index.mjs',
    ...(await npxCandidates()),
  ]
  for (const candidate of candidates) {
    try {
      const mod = await import(candidate)
      if (mod.chromium) return mod
    } catch {
      // 下一个
    }
  }
  throw new Error('找不到 playwright，先执行 npm i -D playwright 或 npx playwright@latest install')
}

async function npxCandidates() {
  const { readdir } = await import('node:fs/promises')
  const root = path.join(process.env.HOME || '', '.npm', '_npx')
  const found = []
  try {
    for (const dir of await readdir(root)) {
      found.push(path.join(root, dir, 'node_modules', 'playwright', 'index.mjs'))
    }
  } catch {
    // 没有 npx 缓存
  }
  return found
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

/** 起临时 dsh web，等到打印出带 token 的 URL。 */
async function startInstance() {
  const child = spawn('dsh', ['--profile', 'web', '--no-open', '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  })
  let buffer = ''
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error(`dsh web 启动超时\n${buffer}`)) }, TIMEOUT)
    const onData = (chunk) => {
      buffer += String(chunk)
      const match = buffer.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
      if (match) {
        clearTimeout(timer)
        resolve(match[0])
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`dsh web 提前退出（${code}）\n${buffer}`))
    })
  })
  return { child, url }
}

function stopInstance(child) {
  if (child === null || child.killed) return
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
}

/** 把面板内出现过的文案记到 checklist，便于对照。 */
async function run({ chromium, baseUrl, shots }) {
  const results = []
  const record = (name, ok, detail = '') => {
    results.push({ name, ok, detail })
    console.log(`${ok ? '  ok' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
  }

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.UI_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(`pageerror: ${error.message}`))
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(`console: ${message.text()}`)
    })

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: TIMEOUT })
    await page.waitForTimeout(3000)
    record('GUI 加载', true, await page.title())

    // 首启的「预览版说明」会遮住全页，先关掉
    const continueBtn = page.getByRole('button', { name: '继续' })
    if (await continueBtn.count() > 0) {
      await continueBtn.first().click()
      await page.waitForTimeout(1200)
    }

    // 进入第一个真实会话。侧栏里 ["默认工作区","新会话",<会话名>...] 都带 _title，
    // 前两个是分组名和入口，真正可点的是第 3 个起。
    const sessionTitles = page.locator('[class*="_title"]')
    const count = await sessionTitles.count()
    let entered = false
    for (let index = 0; index < count; index += 1) {
      const item = sessionTitles.nth(index)
      const label = (await item.innerText()).trim()
      if (label === '' || label === '新会话' || label === '默认工作区') continue
      await item.click()
      await page.waitForTimeout(3500)
      entered = true
      record('进入会话', true, label)
      break
    }
    if (!entered) record('进入会话', false, '侧栏没有会话条目')

    const chip = page.locator('.skss-chip').first()
    await chip.waitFor({ state: 'visible', timeout: 20_000 })
    record('会话头入口出现', true, await chip.innerText())

    await chip.click()
    const root = page.locator('.skss-root').first()
    await root.waitFor({ state: 'visible', timeout: 20_000 })
    await page.waitForTimeout(1500)
    record('右侧栏渲染', true)
    if (shots) await page.screenshot({ path: path.join(OUT_DIR, '01-panel.png') })

    const panelText = await root.innerText()
    record('面板有内容', panelText.length > 10, `${panelText.length} 字`)
    record('无页面异常', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))

    for (const [name, heading, shot] of [
      [/^Git (仓库|repository)$/, /分支状态|Branch status|未检测到 Git|No Git repository/, '02-git.png'],
      [/^设置$|^Settings$/, /同步设置|Sync settings/, '03-settings.png'],
    ]) {
      await root.getByRole('tab', { name }).click()
      await root.getByText(heading).first().waitFor({ state: 'visible' })
      record('切到页签', true, await root.getByRole('tab', { selected: true }).innerText())
      if (shots) await page.screenshot({ path: path.join(OUT_DIR, shot) })
    }
  } finally {
    await browser.close()
  }

  const failed = results.filter((item) => !item.ok)
  console.log(`\n${results.length - failed.length}/${results.length} 通过`)
  if (shots) console.log(`截图：${OUT_DIR}`)
  if (failed.length > 0) process.exitCode = 1
}

async function main() {
  const playwright = await resolvePlaywright()
  const shots = !process.argv.includes('--no-shot')

  let child = null
  let baseUrl = process.argv[2]
  if (!baseUrl) {
    console.log('启动临时 dsh web 实例…')
    const started = await startInstance()
    child = started.child
    baseUrl = started.url
    console.log(`实例就绪：${baseUrl.split('?')[0]}`)
    await sleep(2000)
  }

  try {
    await run({ chromium: playwright.chromium, baseUrl, shots })
  } finally {
    stopInstance(child)
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
