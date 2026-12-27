// Blender writes its source path into the PNG File field even without a visible stamp.
// Keep pixel, animation and color chunks byte-for-byte. Never rewrite source artwork.
export function webPng(bytes: Buffer) {
  if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    throw new Error('Invalid PNG signature.')
  const keep = [bytes.subarray(0, 8)]
  for (let start = 8; start + 12 <= bytes.length;) {
    const end = start + 12 + bytes.readUInt32BE(start)
    if (end > bytes.length) break
    const type = bytes.toString('ascii', start + 4, start + 8)
    if (!['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(type))
      keep.push(bytes.subarray(start, end))
    if (type === 'IEND') return Buffer.concat(keep)
    start = end
  }
  throw new Error('Incomplete PNG. Refusing to package unverified metadata.')
}
