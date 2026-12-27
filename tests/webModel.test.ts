import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import { readWebModel } from '../server/webModel.ts'

test('model transfers preserve bytes, respect gzip opt-out and allow older builds', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'office-model-'))
  t.after(() => rm(dir, { recursive: true }))
  const model = join(dir, 'atlas.glb')
  const bytes = Buffer.from('glTF test asset')
  await writeFile(model, bytes)
  assert.equal((await readWebModel(model, 'gzip')).gzip, false)
  await writeFile(model + '.gz', gzipSync(bytes))
  for (const value of [undefined, 'br, deflate', 'gzip;q=0', 'gzip;q=0.00, br']) {
    assert.deepEqual(await readWebModel(model, value), { gzip: false, data: bytes })
  }
  for (const value of ['gzip, deflate, br', 'GZip; q=1', 'gzip;q=0.8']) {
    const result = await readWebModel(model, value)
    assert.ok(result.gzip)
    assert.deepEqual(gunzipSync(result.data), bytes)
  }
})
