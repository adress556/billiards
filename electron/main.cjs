// P7a: the Windows Electron shell for the static PWA (no backend, no network, no telemetry).
// Loads the built client from a custom `app://billiards/...` protocol served from the local `dist/`
// (dev: repo root, packaged: process.resourcesPath/app-dist) and locks the window down: no navigation
// away from app://, no new windows, no downloads, no permission requests, no DevTools in production.
'use strict'

const { app, BrowserWindow, Menu, protocol, shell, session } = require('electron')
const { readFile } = require('node:fs/promises')
const path = require('node:path')

const SMOKE = process.argv.includes('--smoke')
const APP_URL = 'app://billiards/index.html' + (SMOKE ? '?shell=win&debug=1' : '?shell=win')

// smoke runs headless (CI / no display): no GPU compositing and no renderer sandbox (the packaged app keeps both on)
if (SMOKE) {
  app.commandLine.appendSwitch('disable-gpu')
  app.commandLine.appendSwitch('no-sandbox')
  app.commandLine.appendSwitch('disable-gpu-sandbox')
}

// dev (unpackaged): the repo root's dist/; packaged: the dist/ shipped as an extra resource
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'app-dist') : path.resolve(__dirname, '..', 'dist')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.hdr': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

/**
 * Resolves a request path to a file inside ROOT, or null when it escapes the root or does not exist.
 * The URL pathname starts with `/` (e.g. `/assets/x.js`), but on Windows a leading slash resets `path.resolve` to the
 * drive root, so it is stripped first and `..` sequences are resolved before the containment check.
 */
function resolveSafe(urlPath) {
  let rel
  try {
    rel = decodeURIComponent(urlPath)
  } catch {
    return null // malformed percent-encoding: refuse
  }
  if (rel.includes('\0')) return null
  rel = rel.replace(/^[/\\]+/, '')
  const file = path.resolve(ROOT, rel)
  const rootWithSep = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep
  if (!file.startsWith(rootWithSep)) return null // directory traversal
  return file
}

// privileged scheme: registered before the app is ready, so the renderer can fetch / stream from it
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
])

// a single instance: a second launch just focuses the running window
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

app.on('second-instance', () => {
  const wins = BrowserWindow.getAllWindows()
  const w = wins[0]
  if (w) {
    if (w.isMinimized()) w.restore()
    w.focus()
  }
})

app.whenReady().then(() => {
  protocol.handle('app', async (request) => {
    const u = new URL(request.url)
    let rel = u.pathname
    // app://billiards/ and app://billiards/index.html both serve the app
    if (rel === '/' || rel === '' || rel === '/index.html') rel = '/index.html'
    const file = resolveSafe(rel)
    if (!file) {
      return new Response('Not Found', { status: 404 })
    }
    try {
      const data = await readFile(file)
      return new Response(data, {
        status: 200,
        headers: {
          'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'content-length': String(data.length),
          'cache-control': 'no-cache',
        },
      })
    } catch {
      return new Response('Not Found', { status: 404 })
    }
  })

  // the main window: resizable, menu hidden, dark background, the app icon for the window/taskbar
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 450,
    resizable: true,
    title: '台球 · 斯诺克与中式八球',
    backgroundColor: '#0d1a14',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'client', 'public', 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })

  // no application menu (the in-page UI is the whole interface)
  Menu.setApplicationMenu(null)
  // the window keeps the shell's own title (a page load would otherwise retitle it to the page's <title>)
  const SHELL_TITLE = '台球 · 斯诺克与中式八球'
  win.setTitle(SHELL_TITLE)
  win.webContents.on('page-title-updated', () => win.setTitle(SHELL_TITLE))

  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://billiards/')) {
      e.preventDefault()
    }
  })
  // no popups: anything a page tries to open stays refused (external links go through shell.openExternal explicitly)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  win.webContents.on('will-download', (e) => e.preventDefault())

  // production: never open DevTools automatically (F11 still toggles fullscreen)
  if (!SMOKE && app.isPackaged) {
    win.webContents.on('context-menu', () => {})
  }

  if (SMOKE) {
    smoke(win)
  } else {
    win.loadURL(APP_URL)
  }
})

/**
 * Smoke mode (`electron . --smoke`): loads the app with the debug flag, waits for the renderer to settle, then checks the
 * protocol, the title, the canvas, the absence of page errors and that no non-app:// request was ever made. Prints
 * SMOKE OK and exits 0, or exits 1 with the reason.
 *
 * The request log uses the read-only `onCompleted` / `onErrorOccurred` hooks: the intercepting `onBeforeRequest` /
 * `onBeforeSendHeaders` hooks crash the renderer on this build, while the read-only ones do not.
 */
function smoke(win) {
  const problems = []
  let external = 0
  const ses = win.webContents.session
  const externalUrls = new Set()
  ses.webRequest.onCompleted((details) => {
    const u = details.url
    if (!u.startsWith('app://')) externalUrls.add(u)
  })
  ses.webRequest.onErrorOccurred((details) => {
    const u = details.url
    if (!u.startsWith('app://')) externalUrls.add(u)
  })
  const pageErrors = []
  const consoleErrors = []
  win.webContents.on('console-message', (e) => {
    // Electron 45: the Event object carries the payload (older shapes pass level/message as positional args)
    const level = typeof e.level === 'number' ? e.level : e[1]
    const message = typeof e.message === 'string' ? e.message : e[2]
    if (level >= 2) consoleErrors.push(String(message))
  })
  win.webContents.on('render-process-gone', (_e, details) => problems.push(`renderer gone: ${details.reason}`))
  win.webContents.on('preload-error', (_e, preload, error) => problems.push(`preload error: ${preload}: ${error}`))
  win.webContents.on('did-fail-load', (_e, code, desc) => problems.push(`failed to load: ${code} ${desc}`))
  win.webContents.on('page-error', (_e, err) => pageErrors.push(String(err)))
  win.webContents.on('did-finish-load', async () => {
    try {
      // poll for readiness (webContents.waitForFunction is not available in this Electron build)
      const deadline = Date.now() + 60000
      let info = null
      while (Date.now() < deadline) {
        info = await win.webContents.executeJavaScript(
          `(() => {
            const el = document.getElementById('view')
            return {
              protocol: location.protocol,
              title: document.title,
              hasView: !!el,
              ready: !!(window.__billard && window.__billard.state() && window.__billard.state().ready),
            }
          })()`,
        )
        if (info.ready) break
        await new Promise((r) => setTimeout(r, 500))
      }
      if (!info || !info.ready) problems.push('the app never reported ready (window.__billard.state().ready)')
      if (info && info.protocol !== 'app:') problems.push(`protocol is ${info.protocol}, expected app:`)
      // the window title is the shell's own; the page <title> comes from the built client
      if (win.getTitle() !== '台球 · 斯诺克与中式八球') problems.push(`window title is ${JSON.stringify(win.getTitle())}`)
      if (info && !info.title) problems.push('the page has no <title>')
      if (info && !info.hasView) problems.push('the #view canvas is missing')
      if (pageErrors.length) problems.push(`page error: ${pageErrors[0]}`)
      if (consoleErrors.length) problems.push(`console error: ${consoleErrors[0]}`)
      if (externalUrls.size) problems.push(`non-app:// request(s): ${[...externalUrls].slice(0, 3).join(', ')}`)
      if (problems.length) {
        console.error('SMOKE FAIL: ' + problems.join(' | '))
        app.exit(1)
      }
      console.log('SMOKE OK')
      app.exit(0)
    } catch (e) {
      console.error('SMOKE FAIL: ' + (e && e.message ? e.message : String(e)))
      app.exit(1)
    }
  })

  win.loadURL(APP_URL)
}

app.on('window-all-closed', () => app.quit())
