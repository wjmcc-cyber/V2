import type { DesktopInfo } from '../../shared/desktop'

declare global {
  interface Window {
    contextOverlay: DesktopInfo
  }
}
