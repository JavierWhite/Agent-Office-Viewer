import { useEffect, useRef } from 'react'
import type { Rates } from '../engine/usage'
import type { ModelUsage } from '../types/usage'
import { Icon } from './Icon'

const fields = [
  ['limit', 'Token budget'], ['budget', 'Spend budget ($)'],
  ['input', 'Uncached input'], ['output', 'Output'],
  ['cached', 'Cache reads'], ['written', 'Cache writes'],
] as const

export function ModelRates({ row, rates, save, close }: {
  row: ModelUsage
  rates?: Rates
  save: (rates: Rates) => void
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog className="panel usage-editor" ref={ref} aria-label="Model budget and prices" onCancel={close}>
      <div className="panel-head">
        <h2>Budget &amp; rates</h2>
        <button type="button" className="icon-btn" aria-label="Close budget" onClick={close}><Icon name="close" /></button>
      </div>
      <form onSubmit={event => {
        event.preventDefault()
        const entries = new FormData(event.currentTarget)
        const next: Rates = {}
        for (const [name] of fields) {
          const value = entries.get(name)
          if (value !== null && value !== '') next[name] = Number(value)
        }
        save(next)
      }}>
        <strong>{row.harness} · {row.model}</strong>
        <p>Personal targets for the last 30 days. These are reminders and won’t stop work or change your plan.</p>
        {[0, 2].map(index => (
          <fieldset key={index}>
            <legend>{index ? 'Your USD prices per million tokens' : 'Rolling 30-day budget'}</legend>
            <div>
              {fields.slice(index, index ? 6 : 2).map(([name, label]) => (
                <label key={name}>{label}
                  <input type="number" name={name} step={name === 'limit' ? 1 : 'any'}
                    min={0} max={1e12} placeholder="Unset" defaultValue={rates?.[name]} />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <p>Saved in this browser. Prices estimate missing costs only. Enter 0 for an included category. Leave unknown rates blank.</p>
        <footer>
          <button type="button" className="control" onClick={() => save({})}>Clear settings</button>
          <button type="submit" className="control">Save</button>
        </footer>
      </form>
    </dialog>
  )
}
