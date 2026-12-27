import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { get as httpGet } from 'node:http'
import { get as httpsGet } from 'node:https'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import {
  maxScanTargets, maxServices, serviceInterval, serviceStaleAfter, serviceTimeout, validateService,
  type Service, type ServiceEndpoint, type ServiceSnapshot,
} from '../src/types/services.ts'
import { LocalTaskError } from './runner.ts'
import { object } from './session.ts'

const concurrency = 4
const notChecked = 'Not checked yet.'
const connected = 'TCP connection accepted.'
const timeout = 'Timed out after 3 seconds.'
const refused = 'Connection refused.'
const unavailable = 'Local address unreachable.'
const unexpected = 'No valid response.'
const tlsError = 'TLS verification or handshake failed.'
const reasons = [notChecked, connected, timeout, refused, unavailable, unexpected, tlsError]
type Result = { status: 'unknown' | 'alive' | 'unreachable'; reason: string }

// Only validated literals reach the socket. No DNS, proxy agent, forwarded headers,
// redirect handling, response text or TLS verification exceptions.
function check(service: Service, cancel: AbortSignal): Promise<Result> {
  const { port, host, type, path } = service
  const address = host === '[::1]' ? '::1' : '127.0.0.1'
  const deadline = AbortSignal.timeout(serviceTimeout)
  const signal = AbortSignal.any([deadline, cancel])
  return new Promise((resolve) => {
    function failed(error: NodeJS.ErrnoException) {
      const code = error.code ?? ''
      if (deadline.aborted || code === 'ETIMEDOUT') resolve({ status: 'unreachable', reason: timeout })
      else if (code === 'ECONNREFUSED') resolve({ status: 'unreachable', reason: refused })
      else if (['ENETUNREACH', 'EHOSTUNREACH', 'EADDRNOTAVAIL'].includes(code))
        resolve({ status: 'unreachable', reason: unavailable })
      else resolve({ status: 'unknown', reason: type === 'https' ? tlsError : unexpected })
    }
    if (type === 'tcp') {
      const socket = createConnection({ host: address, port, signal })
      socket.once('error', failed)
      socket.once('connect', () => {
        socket.destroy()
        resolve({ status: 'alive', reason: connected })
      })
      return
    }
    const get = type === 'https' ? httpsGet : httpGet
    const request = get({
      host: address, port, path, signal, agent: false, maxHeaderSize: 8192,
      headers: { Host: host + ':' + port, Connection: 'close' },
      rejectUnauthorized: true,
      servername: host === 'localhost' ? 'localhost' : '',
    })
    request.once('error', failed)
    request.once('upgrade', (response, socket) => {
      socket.destroy()
      resolve({ status: 'unknown', reason: 'HTTP ' + response.statusCode })
    })
    request.once('response', (response) => {
      const status = response.statusCode ?? 0
      response.destroy()
      resolve({
        status: status >= 200 && status < 300 ? 'alive' : 'unknown',
        reason: status >= 100 && status <= 999 ? 'HTTP ' + status : unexpected,
      })
    })
  })
}

function endpoint(input: unknown) {
  const normalized = validateService(input)
  if (typeof normalized === 'string') throw new LocalTaskError(normalized)
  return normalized
}

function initial(input: ServiceEndpoint): Service {
  return {
    ...input, id: randomUUID(), version: 1, paused: true, checking: false,
    status: 'unknown', reason: notChecked, changedAt: Date.now(), stale: false,
  }
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function restore(value: unknown): Service {
  const { id, version, name, type, host, port, path, changedAt, status, reason, checkedAt, lastSuccess, latency } =
    object(value)
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || !integer(version) || !version ||
      !integer(changedAt) || (checkedAt !== undefined && !integer(checkedAt)) ||
      (lastSuccess !== undefined && !integer(lastSuccess)) || (latency !== undefined && !integer(latency)) ||
      (status !== 'alive' && status !== 'unknown' && status !== 'unreachable') ||
      typeof reason !== 'string' || (!reasons.includes(reason) && !/^HTTP [1-9]\d\d$/.test(reason)))
    throw new Error()
  return {
    ...endpoint({ name, type, host, port, path }), id, version: version + 1,
    status, reason, checkedAt, lastSuccess, changedAt, latency, paused: true, checking: false,
    stale: checkedAt !== undefined && Date.now() - checkedAt >= serviceStaleAfter,
  }
}

type Subscriber = (snapshot: ServiceSnapshot) => void

export class ServiceRegistry {
  private services: Service[] = []
  private revision = 0
  private subscribers = new Set<Subscriber>()
  private running = new Map<string, AbortController>()
  private timer?: NodeJS.Timeout
  private file?: string
  private problem?: string
  private closed = false

  constructor(directory?: string) {
    if (!directory) return
    this.file = join(directory, 'services.json')
    try {
      mkdirSync(directory, { recursive: true })
      if (!existsSync(this.file)) return
      if (statSync(this.file).size > 128 * 1024) throw new Error()
      const saved = object(JSON.parse(readFileSync(this.file, 'utf8')))
      if (!integer(saved.revision) || !Array.isArray(saved.services) || saved.services.length > maxServices)
        throw new Error()
      const services = saved.services.map(restore)
      if (new Set(services.map((s) => s.id)).size !== services.length) throw new Error()
      this.services = services
      this.revision = saved.revision + 1
      this.schedule()
    } catch {
      this.problem = 'Could not read the local service registry. Check services.json and restart the office.'
    }
  }

  snapshot(): ServiceSnapshot {
    return { revision: this.revision, services: structuredClone(this.services), problem: this.problem }
  }

  subscribe(fn: Subscriber) {
    this.subscribers.add(fn)
    return () => { this.subscribers.delete(fn) }
  }

  private persist(services: Service[]) {
    if (!this.file) return
    const records = services.map((s) => ({ ...s, paused: true, checking: false }))
    const contents = JSON.stringify({ revision: this.revision + 1, services: records })
    const temporary = this.file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temporary, contents, { flag: 'wx', mode: 0o600 })
      try {
        renameSync(temporary, this.file)
      } catch (error) {
        unlinkSync(temporary)
        throw error
      }
    } catch {
      throw new LocalTaskError('Could not save the local service registry.')
    }
  }

  private publish() {
    this.revision++
    this.schedule()
    for (const fn of this.subscribers) {
      try {
        fn(this.snapshot())
      } catch {
        this.subscribers.delete(fn)
      }
    }
    this.pump()
  }

  change(value: unknown): ServiceSnapshot {
    if (this.closed || this.problem) throw new LocalTaskError(this.problem ?? 'The service registry is closed.')
    const data = object(value)
    const next = structuredClone(this.services)
    function target(value: unknown) {
      const { id, version } = object(value)
      const service = next.find((s) => s.id === id && s.version === version)
      if (!service) throw new LocalTaskError('This service changed. Refresh and confirm the current endpoint.')
      return service
    }
    const { action, confirmed, targets } = data
    if (action === 'add') {
      if (next.length >= maxServices) throw new LocalTaskError('The service registry is full.')
      next.push(initial(endpoint(data.input)))
    } else if (action === 'scan') {
      if (confirmed !== true || !Array.isArray(targets) || !targets.length || targets.length > maxScanTargets)
        throw new LocalTaskError('Confirm between one and ' + maxScanTargets + ' selected services.')
      const selected = targets.map(target)
      if (new Set(selected).size !== selected.length || selected.some((s) => s.checking))
        throw new LocalTaskError('Select distinct services that are not already being checked.')
      for (const s of selected) {
        s.version++
        s.checking = true
      }
    } else {
      const service = target(data)
      if (action === 'delete') next.splice(next.indexOf(service), 1)
      else if (action === 'edit') {
        const input = endpoint(data.input)
        const same = input.type === service.type && input.host === service.host &&
          input.port === service.port && input.path === service.path
        next[next.indexOf(service)] = {
          ...(same ? service : initial(input)), ...input, id: service.id,
          version: service.version + 1, paused: true, checking: false,
        }
      } else if (action === 'start' || action === 'pause') {
        if (action === 'start' && (confirmed !== true || !service.paused || service.checking))
          throw new LocalTaskError('Confirm a paused service before starting monitoring.')
        service.version++
        service.paused = action === 'pause'
        service.checking = !service.paused
      } else throw new LocalTaskError('Unknown service action.')
    }
    // Nothing is scheduled until the entire action has validated and committed.
    this.persist(next)
    this.services = next
    for (const [id, controller] of this.running) {
      if (!next.some((s) => s.id === id && s.checking)) controller.abort()
    }
    this.publish()
    return this.snapshot()
  }

  private schedule() {
    clearTimeout(this.timer)
    if (this.closed) return
    let next = Infinity
    for (const s of this.services) {
      if (s.checkedAt === undefined) continue
      if (!s.stale) next = Math.min(next, s.checkedAt + serviceStaleAfter)
      if (!s.paused && !s.checking) next = Math.min(next, s.checkedAt + serviceInterval)
    }
    if (!Number.isFinite(next)) return
    this.timer = setTimeout(() => {
      const now = Date.now()
      for (const s of this.services) {
        if (s.checkedAt === undefined) continue
        const age = now - s.checkedAt
        if (age >= serviceStaleAfter) s.stale = true
        if (!s.paused && age >= serviceInterval) s.checking = true
      }
      this.publish()
    }, Math.min(2147483647, Math.max(1, next - Date.now()))).unref()
  }

  private pump() {
    for (const service of this.services) {
      if (this.closed || this.running.size >= concurrency) return
      if (!service.checking || this.running.has(service.id)) continue
      const controller = new AbortController()
      this.running.set(service.id, controller)
      void this.run(service, controller.signal)
    }
  }

  private async run(service: Service, signal: AbortSignal) {
    const start = performance.now()
    const result = await check(service, signal).catch((): Result => ({ status: 'unknown', reason: unexpected }))
    this.running.delete(service.id)
    const current = this.services.find((s) => s.id === service.id && s.version === service.version)
    if (this.closed || signal.aborted || !current?.checking) return this.pump()
    const now = Date.now()
    if (current.status !== result.status) current.changedAt = now
    if (result.status === 'alive') current.lastSuccess = now
    Object.assign(current, result, {
      checkedAt: now, checking: false, stale: false, latency: Math.round(performance.now() - start),
    })
    try {
      this.persist(this.services)
    } catch {
      this.problem = 'Monitoring paused because the registry could not be saved. Check storage and restart the office.'
      this.stopAll()
    }
    this.publish()
  }

  private stopAll() {
    for (const service of this.services) {
      service.paused = true
      service.checking = false
    }
    for (const controller of this.running.values()) controller.abort()
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.stopAll()
    this.subscribers.clear()
  }
}
