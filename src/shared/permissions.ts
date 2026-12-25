/**
 * Electron permission policy for the renderer (teacher camera, row 21).
 *
 * Pure and shared so the main process and unit tests use the same rule:
 * only our own origin (the packaged app:// bundle, or the dev server) may
 * use the camera/microphone, the clipboard the paste command needs, and
 * fullscreen for presentation. Everything else — geolocation,
 * notifications, MIDI, sensors… — is denied, and any other origin gets
 * nothing at all.
 */

export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
  'media',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen'
])

export function isPermissionAllowed(
  permission: string,
  requestingUrl: string | undefined,
  appOrigin: string,
  devUrl?: string
): boolean {
  if (!ALLOWED_PERMISSIONS.has(permission)) return false
  if (!requestingUrl) return false
  if (requestingUrl === appOrigin || requestingUrl.startsWith(`${appOrigin}/`)) return true
  if (devUrl && (requestingUrl === devUrl || requestingUrl.startsWith(devUrl.endsWith('/') ? devUrl : `${devUrl}/`))) return true
  return false
}
