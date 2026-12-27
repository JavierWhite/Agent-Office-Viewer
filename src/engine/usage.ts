import type { ModelUsage, Tokens } from '../types/usage.ts'

export type Rates = Partial<Record<'budget' | 'limit' | 'input' | 'cached' | 'written' | 'output', number>>
export function keyOf(row: Pick<ModelUsage, 'harness' | 'model' | 'local'>) {
  return JSON.stringify([row.harness, row.model, row.local])
}
export function total(row: Tokens) {
  return row.input + row.output
}
export function price(row: ModelUsage, rates: Rates = {}) {
  const t = row.unpriced
  const regular = t.input - t.cached - t.written
  // Require an explicit price for every category used. A missing rate is not free.
  const complete = (!regular || rates.input !== undefined) && (!t.output || rates.output !== undefined)
    && (!t.cached || rates.cached !== undefined) && (!t.written || rates.written !== undefined)
  const estimate = complete ? (regular * (rates.input ?? 0) + t.cached * (rates.cached ?? 0)
    + t.written * (rates.written ?? 0) + t.output * (rates.output ?? 0)) / 1e6 : undefined
  const amount = complete || row.priced ? row.cost + (estimate ?? 0) : undefined
  return { amount, complete, estimated: complete && row.priced < row.records }
}
export function remaining(row: ModelUsage, rates: Rates = {}) {
  const { amount, complete } = price(row, rates)
  return {
    tokens: rates.limit !== undefined ? rates.limit - total(row) : undefined,
    usd: rates.budget !== undefined && complete && amount !== undefined ? rates.budget - amount : undefined,
  }
}
