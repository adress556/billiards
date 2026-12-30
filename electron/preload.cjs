// P7a preload: contextIsolation is on, so the page gets nothing but a non-sensitive version read-out.
// No Node API, no ipc, no filesystem access is exposed to the renderer.
'use strict'

const { contextBridge } = require('electron')

contextBridge.exposeInMainWorld('billiardsShell', {
  /** The Electron shell version, for diagnostics only (never any privileged capability). */
  version: process.versions.electron,
})
