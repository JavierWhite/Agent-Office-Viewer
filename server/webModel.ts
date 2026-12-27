import { readFile } from 'node:fs/promises'

// Only called for content-hashed GLBs selected by the static asset allowlist.
export async function readWebModel(path: string, accept = '') {
  if (accept.split(',').some(value => /^gzip(?:\s*;\s*q=(?:1(?:\.0*)?|0\.\d*[1-9]\d*))?$/i.test(value.trim()))) {
    try {
      return { gzip: true, data: await readFile(path + '.gz') }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return { gzip: false, data: await readFile(path) }
}
