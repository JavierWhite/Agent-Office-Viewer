import { useLayoutEffect, useRef, useState } from 'react'
import { sampleAgents } from '../data/agents'
import { Activity } from '../engine/activity'
import { daylight } from '../engine/daylight'
import { layout, W } from '../engine/layout'
import { backdrop } from '../engine/office'
import { painter } from '../engine/pixels'
import { render } from '../engine/renderer'
import { setupRequest, type LocalTools, type SetupState } from '../hooks/useSetup'
import { Brand } from './Brand'
import { Icon } from './Icon'
import './setup.css'

// A single frame of the sample office, without the live dashboard or an animation loop.
function preview(canvas: HTMLCanvasElement) {
  const office = layout(sampleAgents)
  const background = document.createElement('canvas')
  background.width = canvas.width = W
  background.height = canvas.height = office.height
  const ctx = canvas.getContext('2d')
  const bg = background.getContext('2d')
  if (!ctx || !bg) return
  backdrop(painter(bg), office, daylight(1200))
  render(ctx, background, office, new Activity().sync(office), 0, {
    dark: true, matches: new Set(sampleAgents.map(agent => agent.id)),
  })
}

export function Setup({ setup }: { setup: SetupState }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [checking, setChecking] = useState(false)
  const [notice, setNotice] = useState('')
  const [result, setResult] = useState<LocalTools>()
  const [updates, setUpdates] = useState(setup.updates)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('office.theme') === 'light' ? 'light' : 'dark'
    preview(canvas.current!)
  }, [])

  async function detect() {
    setChecking(true)
    setNotice('')
    setResult(undefined)
    try {
      const report = await setupRequest('detect')
      if (!Array.isArray(report.tools) || !Array.isArray(report.models) || typeof report.ollama !== 'boolean'
        || report.tools.some(tool => typeof tool.name !== 'string' || typeof tool.available !== 'boolean')
        || report.models.some(name => typeof name !== 'string')) throw Error()
      setResult(report)
    } catch {
      setNotice('Tool detection needs the local Agent Office server. You can still try the demo.')
    } finally {
      setChecking(false)
    }
  }

  function launch(mode: 'demo' | 'live') {
    if (updates !== setup.updates) {
      setup.notify(updates)
      if (updates) void setup.checkUpdates()
    }
    void setup.enter(mode)
  }

  return (
    <main className="setup-screen">
      <div className="setup-wrap">
        <div className="setup-brand">
          <Brand />
          {setup.version && <span>v{setup.version}</span>}
        </div>
        <div className="setup-body">
          <canvas ref={canvas} className="setup-scene" aria-hidden="true" />
          <section className="setup-actions" aria-labelledby="setup-heading">
            <h2 id="setup-heading">Open your office</h2>
            <div className="setup-option">
              <button type="button" id="setup-demo" className="control" disabled={setup.busy}
                aria-describedby="setup-sample" onClick={() => launch('demo')}>
                <Icon name="demo" /> Try demo
              </button>
              <p id="setup-sample">Explore a sample team offline. No accounts, models or local sessions needed.</p>
            </div>
            <div className="setup-option">
              <button type="button" id="setup-live" className="control" disabled={setup.busy}
                aria-describedby="setup-consent" onClick={() => launch('live')}>
                <Icon name="live" /> Connect live
              </button>
              <p id="setup-consent">Read local session activity and restore saved settings. Usage reports can include all supported tools, even those hidden from the feed.</p>
            </div>
            {setup.busy && <p role="status">Connecting to your local office…</p>}
            {setup.error && <p className="setup-error" role="alert">{setup.error}</p>}
            <div className="setup-tools">
              <button type="button" id="setup-detect" disabled={checking || setup.busy}
                aria-describedby="setup-detection" onClick={detect}>
                <Icon name="search" size={17} /> {checking ? 'Checking local tools…' : 'Detect local tools'}
              </button>
              <p id="setup-detection">Check installed tools and local Ollama models. Nothing is installed or downloaded.</p>
              <div role="status">
                {notice && <p className="setup-error">{notice}</p>}
                {result && <>
                  <dl>
                    {result.tools.map(tool => <div key={tool.name}>
                      <dt>{tool.name}</dt>
                      <dd>{tool.available ? 'Found' : 'Not found'}</dd>
                    </div>)}
                  </dl>
                  <p>{!result.ollama ? 'Ollama is not responding.' : result.models.length
                    ? 'Available models · ' + result.models.join(', ') : 'No supported local models found.'}</p>
                </>}
              </div>
            </div>
            <div className="setup-prefs">
              <label><input id="setup-remember" type="checkbox" checked={setup.remember} disabled={setup.busy}
                onChange={e => setup.setRemember(e.target.checked)} />Remember this mode for future launches</label>
              <label><input id="setup-updates" type="checkbox" checked={updates} disabled={setup.busy}
                onChange={e => setUpdates(e.target.checked)} />Check GitHub for updates at launch</label>
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}
