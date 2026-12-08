import { nativeImage } from 'electron'

export function createTrayIcon(): Electron.NativeImage {
  const size = 32
  const bitmap = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - 15.5, y - 15.5)
      const glyph = distance >= 8 && distance <= 11 && !(x > 18 && y > 10 && y < 21)
      const offset = (y * size + x) * 4
      // NativeImage bitmap pixels are BGRA on Windows.
      bitmap[offset] = glyph ? 204 : 32
      bitmap[offset + 1] = glyph ? 222 : 24
      bitmap[offset + 2] = glyph ? 155 : 16
      bitmap[offset + 3] = distance <= 15.5 ? 255 : 0
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width: size, height: size })
}
