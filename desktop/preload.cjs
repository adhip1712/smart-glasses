const { contextBridge } = require('electron')

const desktopBridge = Object.freeze({
  isDesktop: true,
  platform: process.platform,
})

// Keep the legacy bridge for the current frontend while exposing the Minin name.
contextBridge.exposeInMainWorld('visionaryNexusDesktop', desktopBridge)
contextBridge.exposeInMainWorld('mininDesktop', desktopBridge)
