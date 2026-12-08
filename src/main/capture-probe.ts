import { BrowserWindow, desktopCapturer, screen } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { release, version } from 'node:os'
import type { OverlayWindow } from './overlay.ts'

// Explicit, synthetic-only local probe; never run against a signed-in user profile.
export async function captureProbe(overlay: OverlayWindow): Promise<void> {
  const display = screen.getPrimaryDisplay()
  const area = display.workArea
  const directory = join(process.cwd(), '.runtime', 'capture-privacy')
  await mkdir(directory, { recursive: true })
  const background = new BrowserWindow({ ...area, frame: false, show: false, backgroundColor: '#202020',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
  const observations: unknown[] = []
  const pause = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 700))
  try {
    await background.loadURL('data:text/html,<body style="margin:0;background:%23202020;color:white">Synthetic capture-test backdrop</body>')
    background.setAlwaysOnTop(true, 'pop-up-menu')
    background.show()
    if (overlay.window.isMaximized()) overlay.window.unmaximize()
    overlay.window.setBounds({ x: area.x + 50, y: area.y + 50, width: Math.min(1000, area.width - 100), height: Math.min(560, area.height - 100) })
    overlay.window.setAlwaysOnTop(true, 'pop-up-menu')
    overlay.setSettingsOpen(true)
    overlay.show()
    overlay.window.moveTop()
    await overlay.provider.view.webContents.executeJavaScript("document.body.textContent='SYNTHETIC EMBEDDED PROVIDER'")
    for (const opacity of [0.2, 0.5, 1]) {
      overlay.setOpacity(opacity)
      for (const enabled of [false, true]) {
        await overlay.setCaptureProtection(enabled)
        await pause()
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: {
          width: Math.round(display.bounds.width * display.scaleFactor), height: Math.round(display.bounds.height * display.scaleFactor)
        } })
        const source = sources.find(item => item.display_id === String(display.id))
        if (!source || source.thumbnail.isEmpty()) throw new Error('Screen capture is unavailable in this desktop session.')
        const size = source.thumbnail.getSize()
        const sx = size.width / display.bounds.width
        const sy = size.height / display.bounds.height
        const bounds = overlay.window.getContentBounds()
        // Keep only the synthetic window interior, discarding the rest of the desktop.
        const crop = source.thumbnail.crop({ x: Math.round((bounds.x + 4 - display.bounds.x) * sx),
          y: Math.round((bounds.y + 4 - display.bounds.y) * sy),
          width: Math.round((bounds.width - 8) * sx), height: Math.round((bounds.height - 8) * sy) })
        const filename = `${Math.round(opacity * 100)}-${enabled ? 'on' : 'off'}.png`
        let providerPixels = 0, settingsPixels = 0, cogPixels = 0
        const pixels = crop.toBitmap()
        const cropWidth = crop.getSize().width
        const provider = overlay.provider.view.getBounds()
        const cog = overlay.cog.view.getBounds()
        for (let offset = 0; offset < pixels.length; offset += 4) {
          const b = pixels[offset], g = pixels[offset + 1], r = pixels[offset + 2]
          if (Math.max(Math.abs(r - 32), Math.abs(g - 32), Math.abs(b - 32)) <= 8) continue
          const x = ((offset / 4) % cropWidth) / sx + 4
          const y = Math.floor(offset / 4 / cropWidth) / sy + 4
          if (x >= cog.x && x < cog.x + cog.width && y >= cog.y && y < cog.y + cog.height) cogPixels++
          else if (x >= provider.x && x < provider.x + provider.width) providerPixels++
          else settingsPixels++
        }
        const nonBackdropPixels = providerPixels + settingsPixels + cogPixels
        // Never save an enabled-mode frame that unexpectedly reveals another app.
        // Inspect no such image; leave the comparison explicitly inconclusive.
        const safeToSave = !enabled || nonBackdropPixels === 0
        if (safeToSave) await writeFile(join(directory, filename), crop.toPNG())
        observations.push({ opacity, requested: enabled, electronFlag: overlay.window.isContentProtected(),
          visibleLocally: overlay.window.isVisible(), providerViewVisible: overlay.provider.view.getVisible(),
          providerPixels, settingsPixels, cogPixels, filename: safeToSave ? filename : null,
          observation: enabled ? (safeToSave ? 'only synthetic backdrop captured' : 'inconclusive: frame not saved') : 'synthetic overlay visible' })
      }
    }
    await writeFile(join(directory, 'results.json'), JSON.stringify({ windows: version(), release: release(),
      electron: process.versions.electron, chromium: process.versions.chrome, tool: 'Electron desktopCapturer.getSources',
      mode: 'primary full-screen thumbnail, cropped to synthetic window interior', displayScaleFactor: display.scaleFactor,
      pixelMetric: 'pixels differing from synthetic grey backdrop by more than 8 per channel, classified by native view bounds', observations }, null, 2))
    console.log('Synthetic screen-capture comparison recorded in ignored .runtime/capture-privacy; inspect images before making compatibility claims.')
  } finally {
    background.destroy()
  }
}
