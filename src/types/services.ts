export const maxServices = 32
export const maxScanTargets = 8
export const maxServiceName = 60
export const maxServicePath = 256
export const serviceTimeout = 3000
export const serviceInterval = 30000
export const serviceStaleAfter = 65000

export type ServiceType = 'http' | 'https' | 'tcp'
// Stopped and terminated require independent, authoritative lifecycle evidence.
export type ServiceStatus = 'alive' | 'unreachable' | 'unknown' | 'stopped' | 'terminated'
export interface ServiceInput {
  name: string
  type: ServiceType
  host?: string
  port?: number
  url?: string
  path?: string
}
export interface ServiceTarget {
  id: string
  version: number
}
export type ServiceEndpoint = Required<Omit<ServiceInput, 'url'>>
export interface Service extends ServiceInput, ServiceTarget {
  host: string
  port: number
  path: string
  paused: boolean
  checking: boolean
  status: ServiceStatus
  reason: string
  checkedAt?: number
  lastSuccess?: number
  changedAt: number
  latency?: number
  stale: boolean
}
export interface ServiceSnapshot {
  revision: number
  services: Service[]
  problem?: string
}
export type ServiceAction =
  | { action: 'add'; input: ServiceInput }
  | ({ action: 'edit'; input: ServiceInput } & ServiceTarget)
  | ({ action: 'start'; confirmed: true } & ServiceTarget)
  | { action: 'scan'; targets: ServiceTarget[]; confirmed: true }
  | ({ action: 'pause' | 'delete' } & ServiceTarget)

// Match the original authority before any URL parsing could normalize shorthand,
// hexadecimal IPv4 or alternative spellings into a permitted address.
const urlPattern = /^(http|https|tcp):\/\/(127\.0\.0\.1|localhost|\[::1\])(?::([1-9]\d{0,4}))?(\/.*)?$/
const hosts = ['127.0.0.1', 'localhost', '[::1]']
const credential = /(?:-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-[\w-]{8,}|gh[pousr]_\w{8,}|github_pat_\w+|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[abprs]-[\w-]+|bearer\s+\S+)|(?:api[-_ ]?key|secret|password|token|authorization)["']?\s*[:=/]\s*\S|\S+:\S+@\S+|[a-z0-9]{32,})/i

export function validateService(input: unknown): ServiceEndpoint | string {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((key) => !['name', 'type', 'url', 'host', 'port', 'path'].includes(key)))
    return 'Supply only a name, type, local endpoint and health path.'
  const data = input as Record<string, unknown>
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  if (!name || name.length > maxServiceName || /\p{C}/u.test(name))
    return 'Enter a service name of up to ' + maxServiceName + ' characters.'
  if (credential.test(name)) return 'Remove credentials or opaque identifiers from the service name.'
  const { type, url } = data
  if (type !== 'http' && type !== 'https' && type !== 'tcp') return 'Choose HTTP, HTTPS or TCP.'
  let { host, port, path = '' } = data
  if (typeof path !== 'string') return 'Enter a valid health path.'
  if (url !== undefined) {
    if (host !== undefined || port !== undefined) return 'Use either a URL or a host and port.'
    const match = typeof url === 'string' && url.length <= maxServicePath + 40 && !/\s/.test(url)
      ? urlPattern.exec(url) : null
    if (!match || match[1] !== type)
      return 'Use a matching local URL without credentials, a query or a fragment.'
    host = match[2]
    port = match[3] ? Number(match[3]) : type === 'http' ? 80 : type === 'https' ? 443 : undefined
    const suffix = match[4]
    if (suffix && suffix !== '/' && path && path !== suffix) return 'Specify one health path.'
    if (!path && suffix) path = suffix
  }
  if (typeof host !== 'string' || !hosts.includes(host)) return 'Use 127.0.0.1, localhost or [::1].'
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535)
    return 'Use one port from 1 to 65535.'
  if (type === 'tcp') {
    if (path) return 'TCP checks use a port without a path.'
    return { name, type, host, port, path: '' }
  }
  if (typeof path !== 'string' || path.length > maxServicePath ||
      (path && (!/^\/[a-zA-Z0-9._~+/-]*$/.test(path) || path.includes('//') ||
        path.split('/').some((part) => part === '.' || part === '..'))))
    return 'Use a path beginning with /, up to ' + maxServicePath + ' characters, without a query or fragment.'
  if (credential.test(path)) return 'Remove credentials or opaque identifiers from the health path.'
  return { name, type, host, port, path: path || '/' }
}
