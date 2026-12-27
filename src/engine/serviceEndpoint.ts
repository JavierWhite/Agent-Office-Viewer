import type { ServiceEndpoint } from '../types/services.ts'

export function serviceEndpoint({ type, host, port, path }: ServiceEndpoint): string {
  return type + '://' + host + ':' + port + (type === 'tcp' ? '' : path || '/')
}
