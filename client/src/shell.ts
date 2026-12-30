/**
 * The shell markers the page runs under. `?shell=win` is the P7a Windows Electron desktop shell: a desktop window
 * loading the app from the `app://billiards/...` protocol (the HUD stays on, the Android Compose markers stay off).
 * `?native=1` is the Android Compose shell (the HUD is covered by native UI).
 */

/** True when the page is running inside the Windows Electron shell. */
export function isWindowsShell(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return new URLSearchParams(window.location.search).get('shell') === 'win'
  } catch {
    return false
  }
}
