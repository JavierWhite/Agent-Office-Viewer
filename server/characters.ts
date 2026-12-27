import { readFile } from 'node:fs/promises'
import { stages, characterSummary, type CharacterRecord } from '../src/engine/workflow.ts'

function path(input:unknown) {
  if (typeof input !== 'string' || !/^(?:src\/assets|art\/Cast)\/[\w./-]+$/.test(input) || input.includes('..'))
    throw Error('Invalid asset path')
  return input
}

// Only a fixed manifest and its public fields. Never follow paths supplied by the client.
export async function readCharacters() {
  const registry = JSON.parse(await readFile('src/data/registry.json','utf8'))
  if (registry.schema !== 1 || !Array.isArray(registry.characters)) throw Error('Invalid registry')
  const records:CharacterRecord[] = []
  const ids = new Set<string>()
  for (const row of registry.characters) {
    if (row.kind==='example' || row.kind==='placeholder') continue
    const slot = row.portrait?.slot
    if (slot!==null && (!Number.isInteger(slot) || slot<0 || slot>=24)) throw Error('Invalid portrait cell')
    if (row.kind!=='character' || typeof row.id!=='string' || !/^[a-z0-9:_-]{1,80}$/i.test(row.id) || ids.has(row.id) ||
        !stages.includes(row.status) || typeof row.name!=='string' || !row.name.trim() ||
        typeof row.owner!=='string' || !row.owner.trim() || row.owner.length>80 || row.name.length>80 || Array.from(String(row.name)+String(row.owner)).some(c=>c.charCodeAt(0)<32) ||
        !Number.isSafeInteger(row.updatedAt) || !Number.isFinite(new Date(row.updatedAt).valueOf()))
      throw Error('Inconsistent registry')
    ids.add(row.id)
    const version = row.candidate || row
    const slug = row.id.replace(/^office:/, '')
    const base = 'art/Office/v028'
    const officeExport = /^[a-z0-9_-]+$/.test(slug) &&
      version.glb === base + '/models/' + slug + '.glb' &&
      version.blend === base + '/scenes/' + slug + '.blend'
    let blend = officeExport ? version.blend : path(version.blend)
    let glb = officeExport ? version.glb : path(version.glb)
    if (row.native !== undefined) {
      const folder = 'art/Office/v028/pilot33'
      if (!/^[a-z0-9_-]+$/.test(slug) || row.native?.blend !== folder + '/scenes/' + slug + '.blend' ||
          row.native?.glb !== folder + '/models/' + slug + '.glb') throw Error('Invalid native asset path')
      blend = row.native.blend
      glb = row.native.glb
    }
    records.push({id:row.id,name:row.name,status:row.status,owner:row.owner,
      portrait:path(row.portrait.path),slot,blend,glb,
      updatedAt:row.updatedAt,candidate:!!row.candidate && !row.native})
  }
  return {...characterSummary(records),at:Date.now()}
}
