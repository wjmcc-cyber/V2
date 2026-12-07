import { createHash } from 'node:crypto'

// Small synthetic PDFs, including a password-protected Standard Security R2 fixture.
// These contain no account or user documents and require no fixture-generation dependency.
export function fixturePdf(text = 'Synthetic PDF text', options: { encrypted?: boolean; pages?: number; blank?: boolean } = {}): Buffer {
  const md5 = (data: Buffer) => createHash('md5').update(data).digest()
  function rc4(key: Buffer, input: Buffer): Buffer {
    const state = Array.from({ length: 256 }, (_, index) => index)
    let j = 0
    for (let i = 0; i < 256; i++) { j = (j + state[i] + key[i % key.length]) % 256; [state[i], state[j]] = [state[j], state[i]] }
    let i = 0; j = 0
    return Buffer.from(Array.from(input, byte => { i = (i + 1) % 256; j = (j + state[i]) % 256; [state[i], state[j]] = [state[j], state[i]]; return byte ^ state[(state[i] + state[j]) % 256] }))
  }
  const padding = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex')
  const padded = (password: string) => Buffer.concat([Buffer.from(password), padding]).subarray(0, 32)
  const identifier = Buffer.from('00112233445566778899aabbccddeeff', 'hex')
  const owner = rc4(md5(padded('owner')).subarray(0, 5), padded('secret'))
  const key = md5(Buffer.concat([padded('secret'), owner, Buffer.from('fcffffff', 'hex'), identifier])).subarray(0, 5)
  let stream: Buffer = Buffer.from(options.blank ? '' : `BT /F1 12 Tf 40 160 Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET`, 'ascii')
  if (options.encrypted) stream = rc4(md5(Buffer.concat([key, Buffer.from([5, 0, 0, 0, 0])])).subarray(0, 10), stream)
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from(`<< /Type /Pages /Kids [${'3 0 R '.repeat(options.pages || 1)}] /Count ${options.pages || 1} >>`),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`), stream, Buffer.from('\nendstream')])
  ]
  if (options.encrypted) objects.push(Buffer.from(`<< /Filter /Standard /V 1 /R 2 /Length 40 /O <${owner.toString('hex')}> /U <${rc4(key, padding).toString('hex')}> /P -4 >>`))
  let pdf = Buffer.from('%PDF-1.7\n')
  const offsets = [0]
  for (let index = 0; index < objects.length; index++) { offsets.push(pdf.length); pdf = Buffer.concat([pdf, Buffer.from(`${index + 1} 0 obj\n`), objects[index], Buffer.from('\nendobj\n')]) }
  const xref = pdf.length
  return Buffer.concat([pdf, Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${options.encrypted ? `/Encrypt 6 0 R /ID [<${identifier.toString('hex')}><${identifier.toString('hex')}>]` : ''} >>\nstartxref\n${xref}\n%%EOF\n`)])
}

export const fixturePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
