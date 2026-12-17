const { app, BrowserWindow, shell, session, dialog } = require('electron')
const { autoUpdater } = require('electron-updater')
const path = require('node:path')
const fs = require('node:fs')
const { spawn, execFileSync } = require('node:child_process')

const APP_URL = process.env.VN_APP_URL || 'https://minin-smart.vercel.app'
const APP_ORIGIN = new URL(APP_URL).origin
const API_ORIGIN = 'https://visionary-nexus-api-dyky.onrender.com'
const APP_PROTOCOL = 'visionary-nexus'
const TRUSTED_AUTH_HOSTS = new Set([
  'accounts.google.com',
  'github.com',
  'login.microsoftonline.com',
  'appleid.apple.com'
])

let mainWindow
let pendingAuthUrl = null
let automationProcess = null
let automationStarting = false
let automationMonitorTimer = null
let automationRestartTimer = null
let automationRestartAttempt = 0
let legacyCompanionMigrationDone = false
let desktopUpdateCheckTimer = null
let startupScreenTimer = null

app.setName('Minin')
app.setAppUserModelId('com.visionarynexus.app')
app.setAsDefaultProtocolClient(APP_PROTOCOL)

function isHttpUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

function isTrustedAppNavigation(value) {
  try {
    const url = new URL(value)
    return url.origin === APP_ORIGIN ||
      url.origin === API_ORIGIN ||
      TRUSTED_AUTH_HOSTS.has(url.hostname)
  } catch {
    return false
  }
}

function openOAuthInSystemBrowser(value) {
  try {
    const url = new URL(value)
    const parts = url.pathname.split('/')
    const provider = parts[4]
    const providers = new Set(['google', 'facebook', 'apple', 'microsoft', 'github'])
    if (url.origin !== API_ORIGIN || parts.length !== 6 ||
        parts[1] !== 'api' || parts[2] !== 'auth' || parts[3] !== 'oauth' ||
        parts[5] !== 'start' || !providers.has(provider)) return false

    // Use the user's normal browser so Google security checks and 2-step
    // verification are handled outside the embedded Electron window.
    url.searchParams.set('frontend_origin', APP_PROTOCOL + '://auth')
    shell.openExternal(url.toString()).catch(error => {
      writeMainLog('Could not open system browser for OAuth: ' + error.message)
    })
    return true
  } catch {
    return false
  }
}

function deliverAuthCallback(rawUrl) {
  try {
    const callback = new URL(rawUrl)
    if (callback.protocol !== APP_PROTOCOL + ':' ||
        callback.hostname !== 'auth' ||
        !['/callback', '/auth/callback'].includes(callback.pathname)) return false

    const ticket = callback.searchParams.get('oauth_ticket')
    const error = callback.searchParams.get('oauth_error')
    if ((!ticket || ticket.length < 30) && !error) return false

    const target = new URL('/auth/callback', APP_URL)
    if (ticket) target.searchParams.set('oauth_ticket', ticket)
    if (error) target.searchParams.set('oauth_error', error)

    if (startupScreenTimer) {
      clearTimeout(startupScreenTimer)
      startupScreenTimer = null
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
      mainWindow.loadURL(target.toString())
    } else {
      pendingAuthUrl = target.toString()
    }
    return true
  } catch {
    return false
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine) => {
    // The NSIS installer requests a normal Electron shutdown before replacing files.
    // This lets before-quit stop the embedded automation runtime cleanly as well.
    if (commandLine.includes('--installer-shutdown')) {
      writeMainLog('Installer requested graceful Minin shutdown.')
      app.isQuitting = true
      app.quit()
      return
    }
    const callbackUrl = commandLine.find(value => value.startsWith(APP_PROTOCOL + '://'))
    if (callbackUrl) deliverAuthCallback(callbackUrl)
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.on('open-url', (event, url) => {
    event.preventDefault()
    deliverAuthCallback(url)
  })
}

function writeMainLog(message) {
  try {
    const base = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'VisionaryNexus')
    fs.mkdirSync(base, { recursive: true })
    fs.appendFileSync(path.join(base, 'desktop-main.log'), `[${new Date().toISOString()}] ${message}\n`, 'utf8')
  } catch { /* logging must never block startup */ }
}

function retireLegacyCompanion() {
  if (process.platform !== 'win32') return
  const legacyInstall = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Visionary Nexus Companion')
    : null
  const startupShortcut = process.env.APPDATA
    ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Visionary Nexus Companion.lnk')
    : null
  // Remove only the legacy Companion startup registration and executable.
  try {
    execFileSync('reg.exe', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'VisionaryNexusCompanion', '/f'], { windowsHide: true, stdio: 'ignore', timeout: 5000 })
  } catch { /* the value may already be absent */ }
  try {
    execFileSync('taskkill.exe', ['/F', '/T', '/IM', 'VisionaryNexusCompanion.exe'], { windowsHide: true, stdio: 'ignore', timeout: 8000 })
  } catch { /* the legacy process may already be stopped */ }
  if (startupShortcut) {
    try { fs.unlinkSync(startupShortcut) } catch { /* shortcut may be absent */ }
  }
  if (legacyInstall && fs.existsSync(legacyInstall)) {
    const uninstaller = path.join(legacyInstall, 'unins000.exe')
    if (fs.existsSync(uninstaller)) {
      try {
        execFileSync(uninstaller, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { windowsHide: true, stdio: 'ignore', timeout: 20000 })
      } catch (error) {
        writeMainLog('Legacy Companion uninstaller failed: ' + error.message)
      }
    } else {
      try { fs.rmSync(legacyInstall, { recursive: true, force: true }) } catch (error) {
        writeMainLog('Legacy Companion folder cleanup failed: ' + error.message)
      }
    }
  }
  writeMainLog('Legacy Companion process and startup migration completed.')
}

function automationExecutablePath() {
  const executable = 'VisionaryNexusAutomation.exe'
  if (app.isPackaged) return path.join(process.resourcesPath, 'automation', executable)
  return path.resolve(__dirname, '..', 'desktop-companion', 'dist-embedded-next', 'VisionaryNexusAutomation', executable)
}

async function waitForAutomationReady(child, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('The bundled automation runtime exited during startup.')
    try {
      const response = await fetch('http://127.0.0.1:8765/health', { headers: { Origin: APP_ORIGIN }, signal: AbortSignal.timeout(900) })
      if (response.ok) {
        const health = await response.json()
        if (health && health.success && health.embedded === true && health.pid === child.pid) return health
      }
    } catch { /* the local service is still starting */ }
    await new Promise(resolve => setTimeout(resolve, 350))
  }
  throw new Error('The bundled automation runtime did not become ready as the spawned Minin process within 25 seconds.')
}

function scheduleAutomationMonitor(delayMs = 15000) {
  if (automationMonitorTimer) clearTimeout(automationMonitorTimer)
  if (app.isQuitting) return
  automationMonitorTimer = setTimeout(() => {
    automationMonitorTimer = null
    void monitorAutomationRuntime()
  }, delayMs)
}

function scheduleAutomationRestart() {
  if (app.isQuitting || automationRestartTimer) return
  const delayMs = Math.min(30000, 2000 * (2 ** Math.min(automationRestartAttempt, 4)))
  automationRestartAttempt += 1
  writeMainLog('Scheduling embedded automation restart in ' + delayMs + 'ms.')
  automationRestartTimer = setTimeout(() => {
    automationRestartTimer = null
    void startAutomationRuntime()
  }, delayMs)
}

async function monitorAutomationRuntime() {
  const child = automationProcess
  if (!child || child.exitCode !== null) {
    scheduleAutomationRestart()
    return
  }
  try {
    const response = await fetch('http://127.0.0.1:8765/health', {
      headers: { Origin: APP_ORIGIN },
      signal: AbortSignal.timeout(1500)
    })
    const health = response.ok ? await response.json() : null
    if (!health || !health.success || health.embedded !== true || health.pid !== child.pid) {
      throw new Error('The health endpoint did not identify the spawned Minin automation process.')
    }
    automationRestartAttempt = 0
    scheduleAutomationMonitor()
  } catch (error) {
    writeMainLog('Embedded automation health check failed: ' + error.message)
    if (automationProcess === child) automationProcess = null
    if (child.exitCode === null) child.kill()
    scheduleAutomationRestart()
  }
}

async function startAutomationRuntime() {
  if (process.platform !== 'win32' || automationStarting || app.isQuitting) return
  automationStarting = true
  if (!legacyCompanionMigrationDone) {
    retireLegacyCompanion()
    legacyCompanionMigrationDone = true
  }
  const executable = automationExecutablePath()
  if (!fs.existsSync(executable)) {
    writeMainLog('Bundled automation runtime is missing: ' + executable)
    console.warn('Bundled automation runtime is missing:', executable, 'Run npm run build:automation in the desktop folder.')
    automationStarting = false
    scheduleAutomationRestart()
    return
  }
  let child
  try {
    child = spawn(executable, [], {
      cwd: path.dirname(executable),
      env: { ...process.env, VN_EMBEDDED: '1', VN_DISABLE_STARTUP: '1', VN_COMPANION_PORT: '8765' },
      windowsHide: true,
      stdio: 'ignore'
    })
  } catch (error) {
    automationStarting = false
    writeMainLog('Could not spawn bundled automation runtime: ' + error.message)
    scheduleAutomationRestart()
    return
  }
  automationProcess = child
  writeMainLog('Started bundled automation runtime PID ' + child.pid)
  child.on('error', error => {
    writeMainLog('Bundled automation runtime error: ' + error.message)
    console.error('Bundled automation runtime error:', error)
    if (automationProcess === child) automationProcess = null
    scheduleAutomationRestart()
  })
  child.on('exit', (code, signal) => {
    if (automationProcess === child) automationProcess = null
    if (automationMonitorTimer) {
      clearTimeout(automationMonitorTimer)
      automationMonitorTimer = null
    }
    writeMainLog('Bundled automation runtime exited: ' + code + ' ' + signal)
    if (!app.isQuitting) {
      console.warn('Bundled automation runtime exited:', code, signal)
      scheduleAutomationRestart()
    }
  })
  try {
    const health = await waitForAutomationReady(child)
    writeMainLog('Desktop automation ready: ' + health.version + ' pid=' + health.pid)
    console.log('Minin desktop automation ready:', health.version)
    automationRestartAttempt = 0
    scheduleAutomationMonitor()
  } catch (error) {
    writeMainLog('Desktop automation failed to start: ' + error.message)
    console.error('Minin desktop automation failed to start:', error.message)
    if (automationProcess === child) automationProcess = null
    if (child.exitCode === null) child.kill()
    scheduleAutomationRestart()
  } finally {
    automationStarting = false
  }
}

function stopAutomationRuntime() {
  if (automationMonitorTimer) clearTimeout(automationMonitorTimer)
  if (automationRestartTimer) clearTimeout(automationRestartTimer)
  automationMonitorTimer = null
  automationRestartTimer = null
  if (automationProcess && automationProcess.exitCode === null) {
    automationProcess.kill()
    automationProcess = null
  }
}


function checkForDesktopUpdates() {
  if (!app.isPackaged || app.isQuitting) return
  autoUpdater.checkForUpdates().catch(error => {
    writeMainLog('Desktop update check failed: ' + error.message)
  })
}

function configureAutoUpdates() {
  if (!app.isPackaged) return
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false
  autoUpdater.on('checking-for-update', () => writeMainLog('Checking for Minin updates.'))
  autoUpdater.on('update-available', info => writeMainLog('Minin update available: ' + info.version))
  autoUpdater.on('update-not-available', info => writeMainLog('Minin is up to date: ' + info.version))
  autoUpdater.on('download-progress', progress => writeMainLog('Desktop update download progress: ' + Math.round(progress.percent) + '%'))
  autoUpdater.on('update-downloaded', async info => {
    writeMainLog('Desktop update downloaded: ' + info.version)
    const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
    const result = await dialog.showMessageBox(owner, {
      type: 'info',
      title: 'Minin update ready',
      message: 'Version ' + info.version + ' has been downloaded.',
      detail: 'Restart now to install it, or choose Later. The update will install automatically when you next close Minin.',
      buttons: ['Restart and install', 'Later'],
      defaultId: 0,
      cancelId: 1
    })
    if (result.response === 0) {
      app.isQuitting = true
      autoUpdater.quitAndInstall()
    }
  })
  autoUpdater.on('error', error => writeMainLog('Desktop auto-update error: ' + error.message))
  setTimeout(checkForDesktopUpdates, 15000)
  desktopUpdateCheckTimer = setInterval(checkForDesktopUpdates, 6 * 60 * 60 * 1000)
}
function configurePermissions() {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(['media', 'notifications'].includes(permission))
  })
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return ['media', 'notifications'].includes(permission)
  })
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 620,
    show: false,
    icon: path.join(__dirname, 'assets', 'minin.ico'),
    title: 'Minin',
    backgroundColor: '#050505',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (openOAuthInSystemBrowser(url)) return { action: 'deny' }
    if (isTrustedAppNavigation(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      }
    }
    if (isHttpUrl(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (openOAuthInSystemBrowser(targetUrl)) {
      event.preventDefault()
      return
    }
    if (isTrustedAppNavigation(targetUrl)) return
    event.preventDefault()
    if (isHttpUrl(targetUrl)) shell.openExternal(targetUrl)
  })

  try {
    if (pendingAuthUrl) {
      const callbackTarget = pendingAuthUrl
      pendingAuthUrl = null
      await mainWindow.loadURL(callbackTarget)
    } else {
      // Show the supplied full-window animated Minin identity screen first.
      await mainWindow.loadFile(path.join(__dirname, 'splash.html'))
      startupScreenTimer = setTimeout(() => {
        startupScreenTimer = null
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(APP_URL).catch(error => {
            writeMainLog('Could not open Minin after startup screen: ' + error.message)
          })
        }
      }, 3200)
    }
  } catch (error) {
    await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'Minin is offline',
      message: 'The desktop app could not reach Minin.',
      detail: 'Check your internet connection and reopen the app.\n\n' + error.message,
      buttons: ['Close']
    })
    app.quit()
  }

  mainWindow.on('closed', () => { mainWindow = null })
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') {
    const callbackUrl = process.argv.find(value => value.startsWith(APP_PROTOCOL + '://'))
    if (callbackUrl) deliverAuthCallback(callbackUrl)
  }
  configurePermissions()
  void startAutomationRuntime()
  await createWindow()
  configureAutoUpdates()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

app.on('before-quit', () => {
  app.isQuitting = true
  if (desktopUpdateCheckTimer) clearInterval(desktopUpdateCheckTimer)
  desktopUpdateCheckTimer = null
  if (startupScreenTimer) clearTimeout(startupScreenTimer)
  startupScreenTimer = null
  stopAutomationRuntime()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})