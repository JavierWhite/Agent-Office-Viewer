// Disposable launcher fixture only. No real agent, credentials or external service.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import process from 'node:process'
import { setTimeout } from 'node:timers'

const role = process.argv[2] ?? 'S'
const address = '127.0.0.1'
const witness = Number(process.env.OFFICE_QA_WITNESS)
if (!witness || !['S', 'H', 'G'].includes(role)) throw Error('Missing QA fixture')
setTimeout(() => process.exit(2), 45000)
const socket = connect(witness, address, () => socket.write(role))
socket.on('error', () => process.exit(2))
socket.on('end', () => process.exit(0))

function helper(childRole) {
  spawn(process.execPath, [process.argv[1], childRole], { windowsHide: true, stdio: 'ignore' }).unref()
}
if (role === 'S') {
  const page = readFileSync('dist/index.html')
  let started = false
  createServer((req, res) => {
    if (!started) {
      started = true
      helper('H')
    }
    res.setHeader('Content-Security-Policy', "default-src 'none'")
    res.end(page)
  }).listen(Number(process.env.AGENT_OFFICE_PORT), address)
} else if (role === 'H') helper('G')
