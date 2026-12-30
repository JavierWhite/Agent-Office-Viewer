import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deflateSync, gzipSync, zstdCompressSync } from 'node:zlib'
import { webPng } from '../server/webPng.ts'

const scanner = '../scripts/privacy-check.mjs'
type Inspect = (path: string, bytes: Buffer) => string[]
const { inspectBytes, inspectCommit }: { inspectBytes: Inspect; inspectCommit: Inspect } = await import(scanner)
const path = ['C:', 'Users', 'studio-fixture', 'file.blend'].join('\\')
const secret = ['sk-', 'z'.repeat(28)].join('')
test('a license filename cannot exempt private content from inspection', () => {
  assert.ok(inspectBytes('LICENSE', Buffer.from('MIT License\n' + secret)).includes('credential signature'))
  assert.ok(inspectBytes('LICENSE', Buffer.from(path)).includes('personal path'))
})

test('commit text accepts only the approved service addresses', () => {
  const commit = (author: string, body = '') => inspectCommit('[metadata]',
    Buffer.from('tree 0\nauthor Name <' + author + '> 1 +0000\ncommitter GitHub <' + service('github') + '> 1 +0000\n\n' + body))
  const service = (name: string) => ['noreply', name + '.com'].join('@')
  const person = ['someone', 'anthropic.com'].join('@')
  assert.deepEqual(commit(service('anthropic'), 'Co-Authored-By: Claude <' + service('anthropic') + '>'), [])
  assert.deepEqual(commit(person).sort(), ['commit or tag email', 'possible email'])
  assert.deepEqual(commit('x' + service('github')).sort(), ['commit or tag email', 'possible email'])
  assert.deepEqual(commit(service('github'), 'Thanks ' + person), ['possible email'])
  assert.ok(commit(service('github'), secret).includes('credential signature'))
  assert.ok(inspectBytes('notes.md', Buffer.from('<' + service('github') + '>')).includes('possible email'))
})

function chunk(kind: string, value: Buffer = Buffer.alloc(0)) {
  const data = Buffer.alloc(12 + value.length)
  data.writeUInt32BE(value.length)
  data.write(kind, 4)
  value.copy(data, 8)
  return data
}

test('web assets discard PNG metadata without modifying source, color or pixel data', () => {
  const head = Buffer.from('89504e470d0a1a0a', 'hex')
  const color = chunk('sRGB', Buffer.of(0))
  const pixels = chunk('IDAT', Buffer.of(1, 2, 3, 4))
  const end = chunk('IEND')
  const dirty = Buffer.concat([
    head, chunk('tEXt', Buffer.from('File\0' + path)), color,
    chunk('iTXt', Buffer.from('Title\0\0\0\0\0Test')), pixels,
    chunk('zTXt', Buffer.concat([Buffer.from('Notes\0\0'), deflateSync(secret)])),
    chunk('eXIf', Buffer.from('private')), end, Buffer.from('trailer'),
  ])
  const original = Buffer.from(dirty)
  assert.ok(inspectBytes('plate.png', dirty).includes('personal path'))
  assert.ok(inspectBytes('plate.png', dirty).includes('credential signature'))
  const result = webPng(dirty)
  assert.deepEqual(dirty, original)
  assert.deepEqual(result, Buffer.concat([head, color, pixels, end]))
  assert.deepEqual(inspectBytes('plate.png', result), [])
  assert.throws(() => webPng(dirty.subarray(0, 32)))
  assert.throws(() => webPng(Buffer.of(0)))
})

test('privacy review opens compressed Blender files and rejects unreadable inputs', () => {
  const file = Buffer.from('BLENDER-v500\0' + path + '\0ENDB')
  for (const blob of [file, zstdCompressSync(file), gzipSync(file)]) {
    assert.ok(inspectBytes('copy.blend', blob).includes('personal path'))
  }
  assert.ok(inspectBytes('copy.blend', Buffer.of(1)).includes('could not inspect'))
  assert.ok(inspectBytes('broken.glb', Buffer.of(1)).includes('could not inspect'))
})

test('credential and network alerts omit values and tolerate loopback examples', () => {
  const net = [192, 168, 1, 7].join('.')
  const host = ['office', 'lan'].join('.')
  const network = ['fd34', 'ab', '', '2'].join(':')
  const issues = inspectBytes('notes.txt', Buffer.from([secret, net, host, network].join('\n')))
  for (const issue of ['credential signature', 'private IPv4', 'private network name', 'IPv6'])
    assert.ok(issues.includes(issue), issue)
  assert.ok(!JSON.stringify(issues).includes(secret))
  assert.deepEqual(inspectBytes('notes.txt', Buffer.from('http://127.0.0.1:5180 [::1]')), [])
  assert.ok(inspectBytes('app/.mcp.json', Buffer.from('{}')).includes('private file type'))
  for (const path of ['AgentOffice/session-options.json', 'state/usage/2026-01-01.jsonl', 'AgentOffice/example.proposal.json'])
    assert.ok(inspectBytes(path, Buffer.from('{}')).includes('private file type'))
})

test('scan covers BOM-less text and quoted credentials with punctuation', () => {
  const value = ['pass', 'word', ' = ', '"!$% @? #^', '4!@-"'].join('')
  for (const bytes of [Buffer.from(value), Buffer.from(value, 'utf16le'), Buffer.from(value, 'utf16le').swap16()]) {
    assert.ok(inspectBytes('settings.txt', bytes).includes('credential assignment'))
  }
  assert.ok(inspectBytes('notes.txt', Buffer.from(secret, 'utf16le')).includes('credential signature'))
})
