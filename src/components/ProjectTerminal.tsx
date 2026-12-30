import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { localRequest } from '../hooks/useAtlas'
import { terminalRisks, type TerminalEvent, type TerminalSession, type TerminalSettings } from '../types/terminal'
import { Icon } from './Icon'

const act = <T,>(params: Record<string, unknown>) => localRequest<T>('/api/terminal', params)
const theme = {
  background: '#111429', foreground: '#e6f2ff', cursor: '#89ffbd', cursorAccent: '#111429',
  selectionBackground: '#3f5b8c', brightBlack: '#8790ad',
}

// Send keys in order, one request at a time, and hold them while the shell starts.
function keyboard(id: string, failed: (error: unknown) => void) {
  let waiting = ''
  let sending = false
  let stopped = false
  async function flush() {
    if (sending) return
    sending = true
    try {
      while (waiting && !stopped) {
        // Do not split a character made of two code units.
        const size = /[\uD800-\uDBFF]/.test(waiting[4095] ?? '') ? 4095 : 4096
        const data = waiting.slice(0, size)
        const { ready } = await act<{ ready: boolean }>({ action: 'input', id, data })
        if (ready) waiting = waiting.slice(data.length)
        else await new Promise(resolve => setTimeout(resolve, 150))
      }
    } catch (error) {
      waiting = ''
      if (!stopped) failed(error)
    } finally { sending = false }
  }
  return {
    type(data: string) { waiting += data; void flush() },
    stop() { stopped = true },
  }
}

async function follow(id: string, signal: AbortSignal, receive: (event: TerminalEvent) => Promise<void>) {
  const res = await fetch('/api/terminal?id=' + encodeURIComponent(id), { headers: { 'X-Agent-Office': '1' }, signal })
  if (!res.ok || !res.body) throw new Error((await res.json())?.error || 'Could not connect to the terminal.')
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    const lines = (text + value).split('\n')
    text = lines.pop()!
    for (const line of lines) await receive(JSON.parse(line))
  }
}

export default function ProjectTerminal({ path }: { path: string }) {
  const screen = useRef<HTMLDivElement>(null)
  const [attempt, restart] = useState(0)
  const [session, setSession] = useState<TerminalSession>()
  const [ended, end] = useState('')
  const [settings, setSettings] = useState<TerminalSettings>()

  useEffect(() => {
    act<TerminalSettings>({ action: 'settings' }).then(setSettings).catch(() => {})
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    const { signal } = abort
    const terminal = new Terminal({
      theme, cursorBlink: true, scrollback: 5000, fontSize: 14,
      fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, 'DejaVu Sans Mono', monospace",
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(screen.current!)
    fit.fit()
    let cleanup = () => {}
    const failed = (error: unknown) => {
      if (signal.aborted) return
      end(error instanceof Error ? error.message : 'The terminal stopped responding.')
      setSession(undefined)
    }
    terminal.attachCustomKeyEventHandler(event => {
      const key = event.key.toLowerCase()
      if (event.type !== 'keydown' || !event.ctrlKey || event.altKey) return true
      // Let the browser paste. Ctrl+C copies a selection and otherwise interrupts.
      if (key === 'v') return false
      if (key === 'c' && (event.shiftKey || terminal.hasSelection())) {
        event.preventDefault()
        void navigator.clipboard.writeText(terminal.getSelection()).catch(() => {})
        terminal.clearSelection()
        return false
      }
      return true
    })
    async function start() {
      const opened = await act<TerminalSession>({ action: 'open', path, cols: terminal.cols, rows: terminal.rows })
      if (signal.aborted) return
      setSession(opened)
      const { id } = opened
      const keys = keyboard(id, failed)
      // Repeated output can contain questions to the terminal that were already answered.
      let muted = false
      terminal.onData(data => { if (!muted) keys.type(data) })
      const resize = () => void act({ action: 'resize', id, cols: terminal.cols, rows: terminal.rows }).catch(() => {})
      terminal.onResize(resize)
      const observer = new ResizeObserver(() => { if (screen.current?.clientWidth) fit.fit() })
      observer.observe(screen.current!)
      cleanup = () => { observer.disconnect(); keys.stop() }
      let finished = false
      await follow(id, signal, async event => {
        if (signal.aborted) return
        const text = 'replay' in event ? event.replay : 'output' in event ? event.output : ''
        if ('replay' in event) { muted = !event.fresh; resize() }
        // Waiting for the screen slows a noisy program instead of filling memory.
        if (text) await new Promise<void>(resolve => terminal.write(text, resolve))
        muted = false
        if ('exit' in event) {
          finished = true
          end(event.reason || 'The terminal has ended.')
          setSession(undefined)
        }
      })
      if (!finished) throw new Error('The connection to the terminal was lost.')
    }
    start().catch(failed)
    terminal.focus()
    return () => {
      abort.abort()
      cleanup()
      terminal.dispose()
    }
  }, [path, attempt])

  const allowed = terminalRisks.filter(risk => settings?.allow.includes(risk.id))
  return (
    <div className="hr-terminal">
      <div className="hr-terminal-bar">
        <span role="status">{ended || (session ? session.shell + ' · running as you' : 'Starting the terminal…')}</span>
        <div className="hr-actions">
          {session && <button type="button" className="hr-link" onClick={() => {
            void act({ action: 'close', id: session.id }).catch(() => {})
          }}>End terminal</button>}
          {ended && <button type="button" className="control hr-primary" onClick={() => {
            end('')
            restart(attempt + 1)
          }}><Icon name="terminal" size={16} />Start new terminal</button>}
        </div>
      </div>
      <div className="hr-screen" dir="ltr" ref={screen} />
      {settings && <p className="hr-muted">
        {!allowed.length ? 'Commands that can cause damage, such as rm -rf, are blocked. '
          : 'Allowed risky commands: ' + allowed.map(risk => risk.label.toLowerCase()).join(', ') + '. '}
        {settings.mode === 'history' && 'Commands you approved in chats run in the same folder. '}
        <Link className="underline" to="/settings#terminal">Terminal options</Link>
      </p>}
    </div>
  )
}
