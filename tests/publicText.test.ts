import { test } from 'node:test'
import assert from 'node:assert/strict'
import { containsPrivateText, publicText } from '../server/publicText.ts'
import { publicModel } from '../server/session.ts'
import { Dispatch } from '../server/dispatch.ts'
import { defaults } from '../src/data/crew.ts'
import { debrief } from '../src/engine/debrief.ts'

test('private output is withheld as one field, including repeats, quotes and folded values', () => {
  const sample = 'synthetic-only'
  for (const label of ['PASSWORD', 'secret_key', 'Authorization', 'api-key', 'accessToken', 'client_secret', 'Cookie']) {
    for (const field of [
      label + '=' + sample,
      JSON.stringify({ [label]: sample }),
      '**' + label + '**:\n  ' + sample,
    ]) {
      const text = 'Report\n' + field + '\nRepeated ' + sample
      assert.equal(containsPrivateText(text), true)
      assert.equal(publicText(text), '[redacted]')
    }
  }
  assert.equal(publicText('pass\u200bword' + '＝' + sample), '[redacted]')
  assert.equal(publicText('BLOCKED: ' + ['token', sample].join('=')), 'BLOCKED: [redacted]')
  assert.equal(publicText('BLOCKED: [redacted]'), 'BLOCKED: [redacted]')
})

test('model summaries cannot relay known credential shapes or internal payloads', () => {
  const sample = 'x'.repeat(40)
  for (const prefix of ['sk-', 'ghp_', 'github_pat_', 'glpat-', 'AKIA', 'ASIA', 'AIza', 'xoxb-', 'hf_', 'npm_']) {
    assert.equal(publicText('Details ' + prefix + sample), '[redacted]')
  }
  for (const input of [
    'Bearer ' + sample, 'Basic ' + sample, 'eyJ' + [sample, sample, sample].join('.'),
    'https://' + ['fixture', sample].join(':') + '@example.test',
    '-----BEGIN ' + 'PRIVATE KEY-----\n' + sample,
    '<think>hidden</think>Done', '"tool_calls": []', 'tool arguments: hidden', 'system_prompt: hidden',
    'C:' + ['','Users','fixture','demo'].join('\\'), ['','home','fixture','demo'].join('/'),
    ['10','7','8','9'].join('.'), ['fd00','','b'].join(':'), ['office','lan'].join('.'),
  ]) assert.equal(publicText(input), '[redacted]')
})

test('ordinary reports, explicit blockers and review scopes remain useful', () => {
  for (const text of [
    'Check the API key settings and rotate credentials.',
    'Corrected 2 errors. Tests passed.',
    'BLOCKED: Please select the input directory.',
    'Visit http://127.0.0.1:5180/ or localhost.',
    'Reviewed src/components/App.tsx with Node 24.1.0.',
    'Review cost per token and password policy.',
  ]) {
    assert.equal(containsPrivateText(text), false)
    assert.equal(publicText('  ' + text + '  '), text)
  }
  const task = 'Synthetic task instructions'
  assert.equal(publicText('  ' + task + '\n', task), '[request]')
  assert.equal(publicText(task + ' and ' + task, task), '[request] and [request]')
  assert.equal(publicText('short', 'short'), '[request]')
  assert.equal(publicText(''), '')
  assert.equal(publicText('a'.repeat(30000)), 'a'.repeat(24000))
})

test('a private worker reply never enters the published events, lead debrief or synthesis input', async () => {
  const marker = 'synthetic-worker-marker'
  const plan = (name: string) => JSON.stringify({ title: 'Review fit', assignments: [{ name, brief: 'Check the coat' }] })
  const replies = [plan('Pixel'), plan('Luna'), 'Which pose?', 'Check Sit.', ['password', marker].join('='), 'Reviewed.']
  const inputs: string[] = []
  const desk = new Dispatch(undefined, async (_, input) => {
    inputs.push(input)
    return replies.shift()!
  })
  const task = await desk.start('Inspect the trim', ['office:pixel'])
  assert.equal(task.status, 'done')
  assert.equal(replies.length, 0)
  assert.equal(inputs.some(s => s.includes(marker)), false)
  assert.equal(JSON.stringify(task).includes(marker), false)
  assert.equal(JSON.stringify(debrief(defaults, task)).includes(marker), false)
})

test('private URLs in model replies stay out of direct chat and staffing votes', async () => {
  const address = 'https://' + ['fixture', 'synthetic-marker'].join(':') + '@example.test'
  const office = new Dispatch(undefined, async () => JSON.stringify({ reply: address, nominee: 'Luna', reason: address }))
  await assert.rejects(office.chat('office:atlas', 'Hello'), /valid answer/)
  await office.vote('office:atlas', 'Test coverage')
  assert.equal(office.election.state?.status, 'failed')
  assert.equal(JSON.stringify(office.election.state).includes('synthetic-marker'), false)
})

test('a private network address is not a valid display model', () => {
  const address = ['10', '3', '4', '5'].join('.')
  assert.equal(publicModel(address), '')
  assert.equal(publicModel(address + ':latest'), '')
  assert.equal(publicModel('model-2.5:7b'), 'model-2.5:7b')
})
