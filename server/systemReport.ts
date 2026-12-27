import { execFile } from 'node:child_process'
import { cpus, freemem, totalmem } from 'node:os'
import { join } from 'node:path'
import { systemInterval, systemWindow, type SystemSample } from '../src/types/systemReport.ts'

function percent(ratio: number) {
  return Number.isFinite(ratio) ? Math.round(Math.max(0, Math.min(1, ratio)) * 1000) / 10 : null
}

// GPU counters are per process per physical engine. Aggregate them locally.
// Never forward instance names, process IDs, host names or the raw CSV.
export function busiestEngine(csv: string) {
  const [header, row] = csv.split(/\r?\n/).map(s => s.trim()).filter(s => s.startsWith('"'))
  if (!header || !row) return null
  const columns = header.split('","')
  const data = row.split('","')
  if (columns.length !== data.length) return null
  const engines = new Map<string, number>()
  for (let i = 1; i < columns.length; i++) {
    const key = /_(luid_[\da-fx_]+_phys_\d+_eng_\d+)_engtype_/i.exec(columns[i])?.[1]
    const value = data[i].replace(/"$/, '').replace(',', '.')
    if (!key || !value.trim() || !Number.isFinite(Number(value)) || Number(value) < 0) continue
    engines.set(key, (engines.get(key) ?? 0) + Number(value))
  }
  return engines.size ? percent(Math.max(...engines.values()) / 100) : null
}

function gpuSample(signal: AbortSignal): Promise<number | null> {
  if (process.platform !== 'win32' || !process.env.SystemRoot) return Promise.resolve(null)
  const command = join(process.env.SystemRoot, 'System32', 'typeperf.exe')
  return new Promise(resolve => {
    execFile(command, ['\\GPU Engine(*)\\Utilization Percentage', '-sc', '1'],
      { windowsHide: true, timeout: 3700, signal, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
      (err, output) => resolve(err ? null : busiestEngine(output)))
  })
}

function snapshot() {
  const processors = cpus()
  let total = 0, idle = 0
  for (const { times } of processors) {
    total += times.user + times.nice + times.sys + times.idle + times.irq
    idle += times.idle
  }
  const ram = totalmem()
  return { total, idle, cores: processors.length, ram, free: freemem() }
}

export class SystemMonitor {
  private stop?: AbortController
  private timer?: NodeJS.Timeout
  private samples: SystemSample[] = []
  private memoryGiB: number | null = null
  private readonly read: typeof snapshot
  private readonly gpu: typeof gpuSample

  constructor(read = snapshot, gpu = gpuSample) {
    this.read = read
    this.gpu = gpu
  }

  // One sampler per office, shared by all Live windows. No saved measurements.
  setActive(active: boolean) {
    if (!active) {
      this.stop?.abort()
      this.stop = undefined
      clearInterval(this.timer)
      this.timer = undefined
      this.samples = []
      this.memoryGiB = null
      return
    }
    if (this.stop) return
    const controller = this.stop = new AbortController()
    let previous: ReturnType<typeof snapshot> | undefined
    let pending = false
    const sample = async () => {
      if (pending || controller.signal.aborted) return
      pending = true
      try {
        const now = this.read()
        const at = Date.now()
        const cpu = previous && previous.cores === now.cores && now.total > previous.total && now.idle >= previous.idle
          ? percent(1 - (now.idle - previous.idle) / (now.total - previous.total)) : null
        previous = now
        const memory = now.ram > 0 ? percent(1 - now.free / now.ram) : null
        const gpu = await this.gpu(controller.signal).catch(() => null)
        if (controller.signal.aborted) return
        this.memoryGiB = memory == null ? null : Math.round(now.ram / 2 ** 30 * 10) / 10
        this.samples.push({ at, cpu, memory, gpu })
        this.samples = this.samples.filter(s => s.at > at - systemWindow).slice(-systemWindow / systemInterval)
      } catch {
        previous = undefined // A failed sample must never look like 0% usage.
      } finally { pending = false }
    }
    void sample()
    this.timer = setInterval(sample, systemInterval).unref()
  }

  report() {
    return { memoryGiB: this.memoryGiB, samples: this.samples.filter(s => s.at > Date.now() - systemWindow) }
  }
}
