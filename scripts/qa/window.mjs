// No browser extension or external automation package. CDP and both local
// app modes run only against a fresh synthetic profile in the QA workspace.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import console from 'node:console'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { clearTimeout, setTimeout } from 'node:timers'
import { setTimeout as sleep } from 'node:timers/promises'
import { URL } from 'node:url'

const { AbortSignal, fetch, WebSocket } = globalThis

async function until(check, message) {
  const end = Date.now() + 20000
  do {
    const result = await check()
    if (result) return result
    await sleep(100)
  } while (Date.now() < end)
  throw Error(message)
}

export async function testBrowser(edge, origin, mode, label, windows = {}) {
  const profile = join(process.cwd(), label)
  mkdirSync(profile)
  const child = spawn(edge, [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-extensions', '--no-proxy-server',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    mode === 'desktop' ? '--app=about:blank' : 'about:blank',
  ], { env: { ...process.env, ...windows }, stdio: 'ignore', windowsHide: true })

  const pending = new Map()
  let socket, next = 0, setups = 0, blocked = 0, failures = 0
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++next
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Error('Browser did not answer ' + method))
      }, 15000)
      pending.set(id, message => {
        clearTimeout(timer)
        if (message.error) reject(Error('Browser failed ' + method))
        else resolve(message.result)
      })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }

  try {
    const file = join(profile, 'DevToolsActivePort')
    const port = await until(() => {
      if (child.exitCode !== null) throw Error('Edge exited with code ' + child.exitCode)
      return existsSync(file) && Number(readFileSync(file, 'utf8').split('\n')[0])
    },
      'Edge did not open a debugging port')
    const tab = await until(async () => {
      const res = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(5000) })
      return (await res.json()).find(page => page.type === 'page')
    }, 'No test window')
    const url = new URL(tab.webSocketDebuggerUrl)
    assert.equal(url.origin, 'ws://127.0.0.1:' + port)
    socket = new WebSocket(url)
    await once(socket, 'open', { signal: AbortSignal.timeout(10000) })
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data)
      if (message.id) {
        pending.get(message.id)?.(message)
        pending.delete(message.id)
      } else if (message.method === 'Runtime.exceptionThrown') failures++
      else if (message.method === 'Fetch.requestPaused') {
        const { requestId, request } = message.params
        const target = new URL(request.url)
        const setup = target.pathname === '/api/setup'
        const presence = target.pathname === '/api/window' && request.method === 'POST'
        const allow = target.origin === origin && (presence || (request.method === 'GET' &&
          (!target.pathname.startsWith('/api/') || setup)))
        if (!allow) blocked++
        else if (setup) setups++
        call(allow ? 'Fetch.continueRequest' : 'Fetch.failRequest',
          allow ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(() => { failures++ })
      }
    }
    await call('Runtime.enable')
    await call('Page.enable')
    // Keep the test computer's time zone out of documentation captures.
    await call('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await call('Fetch.enable', { patterns: [{ urlPattern: 'http://*' }, { urlPattern: 'https://*' }] })
    const read = async expression => {
      const output = await call('Runtime.evaluate', { expression, returnByValue: true })
      if (output.exceptionDetails) throw Error('Browser assertion failed')
      return output.result.value
    }
    const present = selector => until(() => read('!!document.querySelector(' + JSON.stringify(selector) + ')'),
      'Missing ' + selector)
    async function click(selector) {
      await present(selector)
      const point = await until(() => read('(() => {const el=document.querySelector(' + JSON.stringify(selector) + ');if(!el)return null;' +
        'el.scrollIntoView({block:"center"});const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;' +
        'return !el.disabled && b.width && b.height && el.contains(document.elementFromPoint(x,y)) ? {x,y} : null})()'),
      'Unreachable ' + selector)
      for (const type of ['mousePressed', 'mouseReleased']) {
        await call('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 })
      }
    }
    async function layout(stage, width) {
      await call('Emulation.setDeviceMetricsOverride', {
        width, height: width < 500 ? 844 : 900, mobile: false, deviceScaleFactor: 1,
      })
      await sleep(250)
      assert(await read('document.documentElement.scrollWidth<=document.documentElement.clientWidth && ' +
        '[...document.querySelectorAll(".office-rail,.setup-screen")].every(el=>el.scrollWidth<=el.clientWidth)'),
      stage + ' overflow at ' + width)
      if (stage === 'wide') {
        assert(await read(`(() => {
          const view = document.querySelector('.viewport')
          const panel = view.parentElement.getBoundingClientRect()
          const canvas = view.querySelector('canvas').getBoundingClientRect()
          return canvas.left >= panel.left - 1 && canvas.right <= panel.right + 1 &&
            canvas.width > 0 && canvas.height > 0
        })()`), 'Clipped wing at ' + width)
      }
      const shot = await call('Page.captureScreenshot', { format: 'png' })
      writeFileSync(label + '-' + stage + '-' + width + '.png', Buffer.from(shot.data, 'base64'))
    }
    await call('Page.navigate', { url: origin + '/' })
    await present('.setup-screen')
    await present('#setup-live')
    await present('#setup-detect')
    await present('#setup-remember')
    await present('#setup-updates')
    assert(await read('!document.querySelector("#setup-remember").checked && !document.querySelector("#setup-updates").checked'))
    await layout('welcome', 390)
    await layout('welcome', 1366)
    await click('#setup-demo')
    await present('.viewport canvas')
    await present('.agent-row')
    assert(await read('document.querySelector(".header-actions .mode").textContent.toLowerCase().includes("demo")'))
    const count = await read('document.querySelectorAll(".agent-row").length')
    assert(count > 1)
    await layout('office', 1366)
    await click('.teams button:nth-child(2)')
    await until(async () => {
      const shown = await read('document.querySelectorAll(".agent-row").length')
      return shown > 0 && shown < count
    }, 'Team filter did not narrow the demo roster')
    await click('.agent-row')
    await until(() => read('!document.querySelector(".roster")'), 'Profile did not open')
    await layout('profile', 1366)
    for (const type of ['keyDown', 'keyUp']) {
      await call('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    }
    await present('.roster')
    await layout('office', 390)
    await layout('office', 820)
    await layout('office', 1101)
    await click('nav a[href="/settings"]')
    await present('#setup-check')
    await layout('settings', 1366)
    await click('a[href="/settings#building"]')
    const capacity = () => read('document.querySelector(".capacity-counts")?.textContent ?? ""')
    const initial = await until(capacity, 'Missing original capacity')
    for (const [side, count] of [['left', 3], ['right', 4], ['left', 5]]) {
      await click('[aria-label="Add ' + side + ' column"]')
      await until(async () => (await capacity()).includes(count + ' rooms across'), 'Width did not reach ' + count)
    }
    const beforeReservation = await capacity()
    await click('[aria-label="Add a room for Dev"]')
    const reserved = await until(async () => {
      const text = await capacity()
      return text !== beforeReservation && text
    }, 'Dev reservation did not add capacity')
    for (const width of [390,820,1366]) await layout('building', width)
    await click('nav a[href="/"]')
    await present('.viewport canvas')
    await until(async () => await read('document.querySelector(".viewport canvas")?.width') === 720 + 3 * 312,
      'Office did not adopt the requested width')
    for (const width of [390,820,1366]) await layout('wide', width)
    await click('button[aria-label="Zoom in"]')
    await click('button[aria-label="Reset zoom"]')
    await click('nav a[href="/settings"]')
    await click('a[href="/settings#building"]')
    await until(async () => (await capacity()) === reserved, 'Dev reservation lost after navigating')
    await click('.wing-title button')
    await until(async () => (await capacity()).includes('2 rooms across'), 'Width did not reset')
    assert.notEqual(await capacity(), initial, 'Width reset also erased the team reservation')
    await click('.capacity-summary:last-child button')
    await until(async () => (await capacity()) === initial, 'Full reset did not restore original capacity')
    await click('a[href="/settings#session"]')
    await click('#setup-open')
    await present('.setup-screen')
    assert(setups > 0, 'Missing version request')
    assert.equal(blocked, 0, 'Demo attempted a live, update or external request')
    assert.equal(failures, 0, 'Browser errors')
    console.log(label, 'first run, demo, keyboard, settings and layout passed. No live or update requests.')
  } finally {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ id: ++next, method: 'Browser.close' }))
      await Promise.race([once(child, 'exit'), sleep(1500)])
      socket.close()
    }
    if (child.exitCode === null) child.kill()
  }
}
