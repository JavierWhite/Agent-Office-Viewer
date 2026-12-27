import { useRef, useState } from 'react'
import { ranges, type Range } from '../types/feed'
import type { useAgents } from '../hooks/useAgents'
import { Icon } from './Icon'

type State = ReturnType<typeof useAgents>['connection']

export function Connection({ state, reset, showDemo }: { state: State; reset: () => void; showDemo: () => void }) {
  const { live, range, loading, error, sources, connect } = state
  const dialog = useRef<HTMLDialogElement>(null)
  const [choice, choose] = useState(live)
  const [period, setPeriod] = useState(range)
  function apply() {
    if (live !== choice || period !== range) reset()
    if (choice) connect(true, period)
    else showDemo()
    dialog.current?.close()
  }
  return (
    <>
      <button
        className={'mode control' + (live ? ' connected' : '')}
        aria-haspopup="dialog"
        aria-label={live ? 'Live mode' : 'Demo mode'}
        title={live ? 'Live mode · ' + ranges[range] : 'Demo mode'}
        onClick={() => {
          choose(live)
          setPeriod(range)
          dialog.current?.showModal()
        }}
      >
        <Icon name={live ? 'live' : 'demo'} size={20} />
        {live ? range === 'realtime' ? 'Real-time' : 'Live mode' : 'Demo mode'}
        <Icon name="down" size={15} />
      </button>
      <dialog
        ref={dialog}
        className="panel connection"
        aria-labelledby="connection-title"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close()
        }}
      >
        <div>
          <div className="panel-head">
            <h2 id="connection-title">
              <Icon name="terminal" size={22} />
              Data sources
            </h2>
            <button
              className="icon-btn"
              aria-label="Close data sources"
              onClick={() => dialog.current?.close()}
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="p-5 space-y-5">
            <div className="flex gap-3">
              <button className="control flex-1" aria-pressed={!choice} onClick={() => choose(false)}>
                <Icon name="demo" />
                Demo
              </button>
              <button className="control flex-1" aria-pressed={choice} onClick={() => choose(true)}>
                <Icon name="live" />
                Live
              </button>
            </div>
            {choice ? (
              <div className="space-y-4">
                <p>
                  {period === 'realtime'
                    ? 'Keep Atlas and the team visible. Check every second for external sessions working or waiting with activity in the past 2 minutes.'
                    : 'Watch Atlas and local sessions together. External sessions update every 2 seconds. Activity is estimated from session events and timestamps.'}
                </p>
                <label className="flex items-center justify-between font-bold">
                  Session history
                  <select
                    className="chip"
                    value={period}
                    onChange={(e) => setPeriod(e.target.value as Range)}
                  >
                    {Object.entries(ranges).map(([value, label]) => (
                      <option value={value} key={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="sources">
                  {['Codex', 'Claude Code', 'OpenCode', 'Custom JSON'].map((name) => {
                    const src = sources.find((s) => s.name === name)
                    return (
                      <div key={name} className="flex gap-4 justify-between">
                        <strong>{name}</strong>
                        <span className="text-right">
                          {!state.enabled.some(s => s === name) ? 'Off' : period === range && live && !error
                            ? src?.coverage ? <>
                              {src.count} {range === 'realtime' ? 'active' : 'shown'} · {src.coverage}
                              {src.note && <span className="block">{src.note}</span>}
                            </> : (src?.note ?? (loading ? 'Checking…' : src?.count))
                            : 'Local'}
                        </span>
                      </div>
                    )
                  })}
                </div>
                {error && <p role="alert">{error}</p>}
                <p className="text-[13px]">
                  For any other harness, write snapshots to <code>.agent-office/</code> or use{' '}
                  <code>server/track.ts</code>. {period === 'realtime' ? 'Refresh active snapshots at least once a minute.' : 'Snapshots stay visible until their files are removed.'}
                </p>
              </div>
            ) : (
              <p>
                Explore a sample team. This closes the live view and clears any remembered launch mode.
              </p>
            )}
            <button className="control submit w-full" onClick={apply}>
              {choice ? (live ? 'Refresh live sessions' : 'Connect live sessions') : 'Use demo office'}
            </button>
          </div>
        </div>
      </dialog>
    </>
  )
}
