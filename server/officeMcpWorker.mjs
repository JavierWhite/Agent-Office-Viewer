// Bundled read-only MCP tools. No environment, filesystem, network or project inputs.
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline'

const tools = [
  { name: 'get_office_time', description: 'Read the current UTC time in ISO 8601 format.' },
  { name: 'get_review_checklist', description: 'Get a short checklist for an independent QA review.' },
].map(tool => ({
  ...tool,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
}))

const server = {
  protocolVersion: '2025-06-18',
  capabilities: { tools: { listChanged: false } },
  serverInfo: { name: 'office-utils', version: '1.0.0' },
}
let initialized = false
let ready = false

function respond(message) {
  const { method, id, params = {} } = message ?? {}
  const fail = (code, text) => ({ error: { code, message: text } })
  if (message?.jsonrpc !== '2.0' || typeof method !== 'string')
    return fail(-32600, 'Invalid request')
  if (id === undefined) {
    if (initialized && method === 'notifications/initialized') ready = true
    return
  }
  if (method === 'ping') return { result: {} }
  if (method === 'initialize' && !initialized) {
    if (typeof params?.protocolVersion !== 'string') return fail(-32602, 'Missing protocol version')
    initialized = true
    return { result: server }
  }
  if (!ready) return fail(-32002, 'Initialize the session first')
  if (method === 'tools/list') return { result: { tools } }
  if (method !== 'tools/call') return fail(-32601, 'Unknown method')
  const args = params?.arguments === undefined ? {} : params.arguments
  if (!tools.some(t => t.name === params?.name) || !args || typeof args !== 'object' ||
      Array.isArray(args) || Object.keys(args).length)
    return fail(-32602, 'Expected a supported tool with no arguments')
  const text = params.name === 'get_office_time' ? new Date().toISOString() :
    'Compare the change with acceptance criteria. Reproduce the original issue, test the fix and a failure case, ' +
    'check for regressions, and record evidence and remaining risks for an independent reviewer.'
  return { result: { content: [{ type: 'text', text }] } }
}

for await (const line of createInterface({ input: stdin, crlfDelay: Infinity })) {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}}\n')
    continue
  }
  const response = respond(message)
  if (response) stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message?.id ?? null, ...response }) + '\n')
}
