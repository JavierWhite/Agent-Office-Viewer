// Browser monotonic clock only. These are completed draw calls, not GPU timings.
// Keep sampling out of React. Compute percentiles only when the panel reads them.
export class FrameStats {
  private samples: number[] = []
  private start = 0
  private previous?: number
  private first?: number
  private firstAgent?: number
  private pageAgent?: number
  private mode = ''
  private paused = false
  private requested?: { mode: string; at: number }
  private selection?: number

  select(mode: string, at: number) {
    this.requested = { mode, at }
  }

  cancelSelection() {
    this.requested = undefined
  }

  begin(mode: string, at: number) {
    this.mode = mode
    this.paused = false
    this.start = at
    this.selection = this.requested?.mode === mode ? this.requested.at : undefined
    this.cancelSelection()
    this.first = this.firstAgent = undefined
    this.suspend()
  }

  suspend() {
    this.previous = undefined
    this.samples = []
  }

  draw(at: number, hasAgent: boolean, paused: boolean, hidden: boolean) {
    this.paused = paused
    if (hidden) return this.suspend()
    this.first ??= at
    if (hasAgent) {
      this.firstAgent ??= at
      this.pageAgent ??= at
    }
    if (paused) return this.suspend()
    if (this.previous !== undefined && at <= this.previous) return
    this.previous = at
    this.samples.push(at)
    while (this.samples[0] < at - 5000 || this.samples.length > 600) this.samples.shift()
  }

  read(at: number) {
    const times = this.samples
    const elapsed = times.at(-1)! - times[0]
    const steady = elapsed >= 1000 && this.previous !== undefined && at - this.previous < 1500
    const gaps = steady ? times.slice(1).map((t,i) => t - times[i]).sort((a,b) => a-b) : []
    return {
      mode: this.mode,
      paused: this.paused,
      switchMs: this.selection === undefined || this.first === undefined ? undefined : Math.round(this.first - this.selection),
      firstMs: this.first === undefined ? undefined : Math.round(this.first - this.start),
      agentMs: this.firstAgent === undefined ? undefined : Math.round(this.firstAgent - this.start),
      navigationMs: this.pageAgent === undefined ? undefined : Math.round(this.pageAgent),
      fps: steady ? Math.round(1000 * gaps.length / elapsed) : undefined,
      p95: steady ? Math.round(gaps[Math.ceil(gaps.length * .95)-1] * 10) / 10 : undefined,
      frames: gaps.length,
    }
  }
}
export const officeFrames = new FrameStats()
