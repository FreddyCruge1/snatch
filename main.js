const { app, BrowserWindow, ipcMain, shell, Notification, protocol, dialog, Tray, Menu, nativeImage, net } = require('electron')
const { spawn } = require('child_process')
const { Readable } = require('stream')
const path = require('path')
const fs = require('fs')
const os = require('os')

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'localfile',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true
    }
  }
])

// ── Single Instance Lock ──
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

// ── Paths ──
function getBin(name) {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bin', name)
    : path.join(__dirname, 'bin', name)
}

const YTDLP     = getBin('yt-dlp.exe')
const FFMPEG    = getBin('ffmpeg.exe')
const FFPROBE   = getBin('ffprobe.exe')
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png')

const SETTINGS_PATH = path.join(os.homedir(), '.snatch-settings.json')
const HISTORY_PATH  = path.join(os.homedir(), '.snatch-history.json')
const GITHUB_REPO   = 'FreddyCruge1/snatch'

let mainWin = null
let tray = null
let isQuitting = false
let trayNoticeShown = false

// Active download processes: downloadId -> { proc, cancelled, cleanup }
const activeDownloads = new Map()

// ── Settings & History ──
function defaultSettings() {
  return {
    downloadPath: path.join(os.homedir(), 'Downloads'),
    theme: 'dark',
    autoSort: true,
    autoPaste: true,
    threads: 4,
    maxConcurrent: 2,
    autoRetry: true,
    retryCount: 3,
    useCookies: false,
    cookiesBrowser: 'chrome',
    cookiesFile: '',
    proxy: '',
    minimizeToTray: true
  }
}

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      return { ...defaultSettings(), ...JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) }
    }
  } catch (e) {}
  return defaultSettings()
}

function saveSettings(s) {
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(s, null, 2))
}

function loadHistory() {
  try {
    if (fs.existsSync(HISTORY_PATH)) {
      return JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8'))
    }
  } catch (e) {}
  return []
}

function saveHistory(h) {
  fs.writeFileSync(HISTORY_PATH, JSON.stringify(h, null, 2))
}

function sanitizeFolderName(name) {
  return String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim()
    .slice(0, 80)
}

function getSubfolder(url, isAudio) {
  try {
    const host = new URL(url).hostname.replace('www.', '')
    const siteMap = {
      'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'music.youtube.com': 'YouTube',
      'twitter.com': 'Twitter', 'x.com': 'Twitter',
      'instagram.com': 'Instagram',
      'tiktok.com': 'TikTok',
      'twitch.tv': 'Twitch',
      'reddit.com': 'Reddit',
      'vk.com': 'VK', 'vkvideo.ru': 'VK',
      'bilibili.com': 'Bilibili',
      'facebook.com': 'Facebook',
      'soundcloud.com': 'SoundCloud'
    }
    const site = siteMap[host] || host
    return isAudio ? path.join('Music', site) : path.join('Videos', site)
  } catch {
    return isAudio ? 'Music' : 'Videos'
  }
}

function checkDuplicate(title, folder) {
  try {
    if (!title || !fs.existsSync(folder)) return false
    const clean = title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    if (!clean) return false
    const prefix = clean.slice(0, 20)
    const files = fs.readdirSync(folder)
    return files.some(f => {
      const base = path.parse(f).name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
      return base.includes(prefix)
    })
  } catch {
    return false
  }
}

function compareVersions(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0)
  const pb = String(b || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0
    const nb = pb[i] || 0
    if (na > nb) return 1
    if (na < nb) return -1
  }
  return 0
}

function cleanFilePath(p) {
  return String(p || '').trim().replace(/^["']|["']$/g, '')
}

let cachedJsRuntime = null
function detectJsRuntime() {
  if (cachedJsRuntime !== null) return cachedJsRuntime
  const candidates = []
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  for (const dir of pathDirs) {
    candidates.push({ name: 'deno', bin: path.join(dir, 'deno.exe') })
    candidates.push({ name: 'node', bin: path.join(dir, 'node.exe') })
  }
  candidates.push({ name: 'deno', bin: path.join(os.homedir(), '.deno', 'bin', 'deno.exe') })
  candidates.push({ name: 'node', bin: 'C:\\Program Files\\nodejs\\node.exe' })
  candidates.push({ name: 'node', bin: 'C:\\Program Files (x86)\\nodejs\\node.exe' })

  for (const c of candidates) {
    try {
      if (fs.existsSync(c.bin) && fs.statSync(c.bin).isFile()) {
        cachedJsRuntime = `${c.name}:${c.bin}`
        console.log('[Snatch] Detected JS runtime for yt-dlp:', cachedJsRuntime)
        return cachedJsRuntime
      }
    } catch {}
  }
  cachedJsRuntime = ''
  return ''
}

function isYoutubeUrl(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase()
    return host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')
  } catch {
    return false
  }
}

function isBotCheckError(stderr) {
  return /Sign in to confirm you.?re not a bot/i.test(stderr || '')
}

function formatYtdlpError(stderr, code) {
  const raw = String(stderr || '')
  if (/Sign in to confirm your age/i.test(raw)) {
    return 'Видео с возрастным ограничением (18+). Включите COOKIES в правом верхнем углу и укажите cookies.txt с YouTube в Настройках.'
  }
  if (isBotCheckError(raw)) {
    return 'YouTube запросил проверку на бота (часто бывает через VPN). Включите COOKIES с файлом cookies.txt или нажмите «Повтор» / смените сервер VPN.'
  }
  if (/Could not copy .* cookie database|Failed to decrypt with DPAPI|Could not find .* cookies/i.test(raw)) {
    return 'Не удалось прочитать cookies из браузера (Chrome/Edge блокирует базу на Windows). Используйте файл cookies.txt в Настройках — с ним браузер можно не закрывать.'
  }
  if (/Private video/i.test(raw)) {
    return 'Это приватное видео — доступ закрыт автором.'
  }
  if (/Video unavailable|This video is not available/i.test(raw)) {
    return 'Видео недоступно (удалено или ограничено по региону).'
  }
  if (/Unsupported URL/i.test(raw)) {
    return 'Этот сайт или формат ссылки не поддерживается.'
  }
  if (/Unable to download webpage|ProxyError|timed out|ConnectionError|getaddrinfo failed/i.test(raw)) {
    return 'Ошибка сети или прокси — проверьте интернет-соединение и настройки прокси.'
  }

  // Extract only ERROR: lines, filtering out noisy WARNING: lines
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const errLines = lines.filter(l => /^ERROR:/i.test(l))
  const picked = errLines.length ? errLines[errLines.length - 1] : (lines[lines.length - 1] || '')
  const cleaned = picked
    .replace(/^ERROR:\s*(\[[^\]]+\]\s*[^:]+:\s*)?/i, '')
    .replace(/\s*See https?:\/\/\S+.*$/i, '')
    .trim()

  if (cleaned) return cleaned.slice(0, 220)
  return code !== undefined ? `yt-dlp завершился с кодом ${code}` : 'Не удалось выполнить запрос'
}

function appendCommonArgs(args, { useCookies, cookiesBrowser, cookiesFile, proxy } = {}) {
  const jsRuntime = detectJsRuntime()
  if (jsRuntime) {
    args.push('--js-runtimes', jsRuntime)
  }

  const cleanCookies = cleanFilePath(cookiesFile)
  let usedCookies = false
  if (cleanCookies) {
    if (!fs.existsSync(cleanCookies)) {
      throw new Error(`Файл cookies.txt не найден: ${cleanCookies}. Проверьте путь в Настройках.`)
    }
    args.push('--cookies', cleanCookies)
    usedCookies = true
  } else if (useCookies && cookiesBrowser) {
    args.push('--cookies-from-browser', cookiesBrowser)
    usedCookies = true
  }

  if (proxy && String(proxy).trim()) {
    args.push('--proxy', String(proxy).trim())
  }
  return { usedCookies }
}

function killProcessTree(proc) {
  if (!proc || proc.killed) return
  try {
    if (process.platform === 'win32' && proc.pid) {
      spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true })
    }
  } catch {}
  try {
    proc.kill('SIGTERM')
  } catch {}
}

function killAllDownloads() {
  for (const [, entry] of activeDownloads) {
    entry.cancelled = true
    killProcessTree(entry.proc)
    try { entry.cleanup && entry.cleanup() } catch {}
  }
  activeDownloads.clear()
  updateTrayTooltip()
}

function updateTrayTooltip() {
  if (!tray) return
  const count = activeDownloads.size
  tray.setToolTip(count > 0 ? `Snatch — активных загрузок: ${count}` : 'Snatch')
}

function showMainWindow() {
  if (!mainWin) return
  if (mainWin.isMinimized()) mainWin.restore()
  mainWin.show()
  mainWin.focus()
}

function hideToTray() {
  if (!mainWin) return
  mainWin.hide()
  if (!trayNoticeShown && Notification.isSupported()) {
    trayNoticeShown = true
    new Notification({
      title: 'Snatch',
      body: 'Приложение свёрнуто в трей. Загрузки продолжаются в фоне.'
    }).show()
  }
}

function createTray() {
  try {
    let icon = nativeImage.createFromPath(ICON_PATH)
    if (icon.isEmpty()) return
    icon = icon.resize({ width: 16, height: 16 })
    tray = new Tray(icon)
    tray.setToolTip('Snatch')
    const menu = Menu.buildFromTemplate([
      { label: 'Открыть Snatch', click: () => showMainWindow() },
      { type: 'separator' },
      {
        label: 'Выход',
        click: () => {
          isQuitting = true
          killAllDownloads()
          app.quit()
        }
      }
    ])
    tray.setContextMenu(menu)
    tray.on('click', () => {
      if (mainWin && mainWin.isVisible()) {
        mainWin.focus()
      } else {
        showMainWindow()
      }
    })
    tray.on('double-click', () => showMainWindow())
  } catch (e) {
    console.error('[Snatch] Tray init error:', e)
  }
}

const MIME_MAP = {
  '.mp4': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.avi': 'video/x-msvideo',
  '.mov': 'video/quicktime'
}

function createWindow() {
  mainWin = new BrowserWindow({
    width: 960,
    height: 760,
    minWidth: 760,
    minHeight: 580,
    frame: false,
    backgroundColor: '#0a0a0f',
    icon: ICON_PATH,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  })

  mainWin.loadFile('index.html')

  mainWin.on('close', (e) => {
    if (!isQuitting && loadSettings().minimizeToTray && tray) {
      e.preventDefault()
      hideToTray()
    }
  })

  mainWin.on('closed', () => {
    mainWin = null
  })
}

app.on('second-instance', () => {
  showMainWindow()
})

app.on('before-quit', () => {
  isQuitting = true
  killAllDownloads()
})

// ── Register localfile:// protocol for video/audio player (Unicode paths & Range seeking) ──
app.whenReady().then(() => {
  protocol.handle('localfile', async (request) => {
    try {
      const reqUrl = new URL(request.url)
      const filePath = reqUrl.searchParams.get('path') || decodeURIComponent(request.url.slice('localfile://'.length))
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('File not found', { status: 404 })
      }
      const stat = fs.statSync(filePath)
      if (!stat.isFile()) {
        return new Response('Not a file', { status: 400 })
      }
      const fileSize = stat.size
      const ext = path.extname(filePath).toLowerCase()
      const mime = MIME_MAP[ext] || 'application/octet-stream'
      const rangeHeader = request.headers.get('range')

      if (rangeHeader && fileSize > 0) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/)
        if (!match) {
          return new Response('Invalid Range', { status: 416, headers: { 'Content-Range': `bytes */${fileSize}` } })
        }
        let start, end
        if (match[1] === '' && match[2] !== '') {
          const suffix = parseInt(match[2], 10)
          start = Math.max(0, fileSize - suffix)
          end = fileSize - 1
        } else {
          start = parseInt(match[1], 10)
          end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1
        }
        if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= fileSize || start > end) {
          return new Response('Range Not Satisfiable', { status: 416, headers: { 'Content-Range': `bytes */${fileSize}` } })
        }
        const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end }))
        return new Response(stream, {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(end - start + 1),
            'Content-Type': mime
          }
        })
      }

      const stream = Readable.toWeb(fs.createReadStream(filePath))
      return new Response(stream, {
        status: 200,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(fileSize),
          'Content-Type': mime
        }
      })
    } catch (e) {
      return new Response('Error: ' + e.message, { status: 500 })
    }
  })

  createTray()
  createWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit()
  }
})

// ── Basic IPC ──
ipcMain.handle('get-settings', () => loadSettings())
ipcMain.handle('save-settings', (_, s) => { saveSettings(s); return true })
ipcMain.handle('get-history',   () => loadHistory())
ipcMain.handle('save-history',  (_, h) => { saveHistory(h); return true })
ipcMain.handle('get-app-version', () => app.getVersion())

ipcMain.handle('open-folder', (_, p) => shell.openPath(p))
ipcMain.handle('open-file',   (_, p) => shell.openPath(p))
ipcMain.handle('open-external', (_, url) => shell.openExternal(url))
ipcMain.handle('show-in-folder', (_, filePath) => {
  if (filePath && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath)
    return true
  }
  return false
})
ipcMain.handle('file-exists', (_, filePath) => {
  const clean = cleanFilePath(filePath)
  try {
    return Boolean(clean && fs.existsSync(clean) && fs.statSync(clean).isFile())
  } catch {
    return false
  }
})

ipcMain.handle('pick-folder', async (_, defaultPath) => {
  const res = await dialog.showOpenDialog(mainWin, {
    title: 'Выберите папку для загрузки',
    defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : undefined,
    properties: ['openDirectory', 'createDirectory']
  })
  return res.canceled || !res.filePaths.length ? null : res.filePaths[0]
})

ipcMain.handle('pick-file', async (_, options = {}) => {
  const res = await dialog.showOpenDialog(mainWin, {
    title: options.title || 'Выберите файл',
    defaultPath: options.defaultPath && fs.existsSync(options.defaultPath) ? options.defaultPath : undefined,
    filters: options.filters || [{ name: 'Текстовые файлы', extensions: ['txt'] }, { name: 'Все файлы', extensions: ['*'] }],
    properties: ['openFile']
  })
  return res.canceled || !res.filePaths.length ? null : res.filePaths[0]
})

// Kept for backward compatibility
ipcMain.handle('get-file-base64', (_, filePath) => {
  try {
    const data = fs.readFileSync(filePath)
    const ext = path.extname(filePath).toLowerCase()
    const mime = MIME_MAP[ext] || 'video/mp4'
    return { base64: data.toString('base64'), mime }
  } catch (e) {
    throw new Error('Cannot read file: ' + e.message)
  }
})

ipcMain.on('minimize', e => BrowserWindow.fromWebContents(e.sender)?.minimize())
ipcMain.on('maximize', e => {
  const w = BrowserWindow.fromWebContents(e.sender)
  if (!w) return
  w.isMaximized() ? w.unmaximize() : w.maximize()
})
ipcMain.on('hide-to-tray', () => hideToTray())
ipcMain.on('close', e => {
  const w = BrowserWindow.fromWebContents(e.sender)
  if (!w) return
  if (loadSettings().minimizeToTray && tray) {
    hideToTray()
  } else {
    isQuitting = true
    killAllDownloads()
    w.close()
  }
})

// ── App Update Check via GitHub Releases API ──
ipcMain.handle('check-app-update', async () => {
  const currentVersion = app.getVersion()
  try {
    const response = await net.fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: {
        'User-Agent': `Snatch/${currentVersion}`,
        'Accept': 'application/vnd.github+json'
      }
    })
    if (response.status === 404) {
      return { currentVersion, latestVersion: currentVersion, hasUpdate: false, noReleases: true }
    }
    if (!response.ok) {
      return { currentVersion, hasUpdate: false, error: `GitHub API: ${response.status}` }
    }
    const data = await response.json()
    const latestVersion = String(data.tag_name || data.name || '').replace(/^v/i, '').trim()
    const hasUpdate = latestVersion ? compareVersions(latestVersion, currentVersion) > 0 : false
    const exeAsset = Array.isArray(data.assets)
      ? data.assets.find(a => /\.exe$/i.test(a.name || ''))
      : null
    return {
      currentVersion,
      latestVersion: latestVersion || currentVersion,
      hasUpdate,
      releaseUrl: data.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`,
      downloadUrl: exeAsset?.browser_download_url || data.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`,
      releaseName: data.name || data.tag_name || '',
      releaseNotes: String(data.body || '').slice(0, 600),
      publishedAt: data.published_at || ''
    }
  } catch (e) {
    return { currentVersion, hasUpdate: false, error: e.message }
  }
})

// ── Video Info ──
ipcMain.handle('get-info', (_, { url, useCookies, cookiesBrowser, cookiesFile, proxy }) => new Promise((resolve, reject) => {
  const baseArgs = ['--dump-json', '--no-playlist']
  let usedCookies = false
  try {
    usedCookies = appendCommonArgs(baseArgs, { useCookies, cookiesBrowser, cookiesFile, proxy }).usedCookies
  } catch (e) {
    reject(e)
    return
  }

  const runAttempt = (extraArgs, canRetryBot) => {
    const infoArgs = [...baseArgs, ...extraArgs, url]
    const proc = spawn(YTDLP, infoArgs, {
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
    })
    let out = '', err = ''
    proc.stdout.on('data', d => out += d.toString('utf8'))
    proc.stderr.on('data', d => err += d.toString('utf8'))
    proc.on('close', code => {
      if (code === 0 && out) {
        try {
          const i = JSON.parse(out)
          resolve({ title: i.title, duration: i.duration, thumbnail: i.thumbnail, uploader: i.uploader })
        } catch {
          reject(new Error('Ошибка разбора ответа yt-dlp'))
        }
      } else if (canRetryBot && !usedCookies && isYoutubeUrl(url) && isBotCheckError(err)) {
        runAttempt(['--extractor-args', 'youtube:player_client=tv,android_vr,ios,web'], false)
      } else {
        reject(new Error(formatYtdlpError(err, code)))
      }
    })
    proc.on('error', e => reject(new Error('Не удалось запустить yt-dlp: ' + e.message)))
  }

  runAttempt([], true)
}))

// ── Playlist Info (returns full selectable item list + playlist title) ──
ipcMain.handle('get-playlist', (_, { url, useCookies, cookiesBrowser, cookiesFile, proxy }) => new Promise((resolve, reject) => {
  const plArgs = ['--flat-playlist', '--dump-single-json']
  try {
    appendCommonArgs(plArgs, { useCookies, cookiesBrowser, cookiesFile, proxy })
  } catch (e) {
    reject(e)
    return
  }
  plArgs.push(url)

  const proc = spawn(YTDLP, plArgs, {
    windowsHide: true,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
  })
  let out = '', err = ''
  proc.stdout.on('data', d => out += d.toString('utf8'))
  proc.stderr.on('data', d => err += d.toString('utf8'))
  proc.on('close', code => {
    if (code === 0 && out) {
      try {
        const data = JSON.parse(out)
        const entries = Array.isArray(data.entries) ? data.entries : []
        const items = entries
          .filter(Boolean)
          .map((item, idx) => {
            let itemUrl = item.webpage_url || item.url || ''
            if (itemUrl && !/^https?:\/\//i.test(itemUrl) && item.id) {
              itemUrl = `https://www.youtube.com/watch?v=${item.id}`
            }
            return {
              index: idx + 1,
              id: item.id || String(idx + 1),
              title: item.title || `Видео #${idx + 1}`,
              url: itemUrl,
              duration: item.duration || 0
            }
          })
          .filter(it => it.url)
        resolve({
          title: data.title || 'Плейлист',
          count: items.length,
          items
        })
      } catch {
        reject(new Error('Не удалось получить плейлист'))
      }
    } else {
      reject(new Error(formatYtdlpError(err, code)))
    }
  })
  proc.on('error', e => reject(new Error(e.message)))
}))

ipcMain.handle('check-duplicate', (_, { title, downloadPath, url, isAudio, autoSort }) => {
  const folder = autoSort
    ? path.join(downloadPath, getSubfolder(url, isAudio))
    : downloadPath
  return checkDuplicate(title, folder)
})

ipcMain.handle('update-ytdlp', (event, opts = {}) => new Promise((resolve, reject) => {
  const args = ['-U']
  const proxy = opts?.proxy ?? loadSettings().proxy
  if (proxy && String(proxy).trim()) args.push('--proxy', String(proxy).trim())
  const proc = spawn(YTDLP, args, {
    windowsHide: true,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
  })
  proc.stdout.on('data', d => event.sender.send('update-progress', d.toString('utf8')))
  proc.stderr.on('data', d => event.sender.send('update-progress', d.toString('utf8')))
  proc.on('close', code => code === 0 ? resolve(true) : reject(new Error('Обновление не удалось')))
  proc.on('error', e => reject(new Error(e.message)))
}))

// ── Cancel Download ──
ipcMain.handle('cancel-download', (_, downloadId) => {
  const entry = activeDownloads.get(downloadId)
  if (!entry) return false
  entry.cancelled = true
  killProcessTree(entry.proc)
  return true
})

function findDownloadedFile(outFolder, existingFiles) {
  try {
    const entries = fs.readdirSync(outFolder)
      .filter(f => !f.endsWith('.part') && !f.endsWith('.ytdl'))
      .map(f => {
        const fullPath = path.join(outFolder, f)
        const stat = fs.statSync(fullPath)
        return { name: f, fullPath, isFile: stat.isFile(), time: Math.max(stat.ctimeMs, stat.mtimeMs) }
      })
      .filter(e => e.isFile)

    const newFiles = entries.filter(e => !existingFiles.has(e.name)).sort((a, b) => b.time - a.time)
    if (newFiles.length > 0) return newFiles[0].fullPath

    entries.sort((a, b) => b.time - a.time)
    return entries.length > 0 ? entries[0].fullPath : ''
  } catch {
    return ''
  }
}

function parseProgressLine(line) {
  const dlMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+~?(\S+))?(?:\s+at\s+(\S+))?(?:\s+ETA\s+(\S+))?/)
  if (dlMatch) {
    return {
      percent: parseFloat(dlMatch[1]),
      size: dlMatch[2] || '',
      speed: dlMatch[3] || '',
      eta: dlMatch[4] || '',
      phase: 'Скачивание...',
      status: line.trim()
    }
  }
  if (/\[Merger\]/i.test(line)) return { percent: 99, phase: 'Склейка видео и аудио...', status: line.trim() }
  if (/\[ExtractAudio\]/i.test(line)) return { percent: 99, phase: 'Конвертация аудио...', status: line.trim() }
  if (/\[EmbedThumbnail\]|\[Metadata\]/i.test(line)) return { percent: 99, phase: 'Добавление обложки и метаданных...', status: line.trim() }
  if (/\[EmbedSubtitle\]|\[SubtitlesConvertor\]/i.test(line)) return { percent: 99, phase: 'Обработка субтитров...', status: line.trim() }
  return null
}

// ── Download ──
ipcMain.handle('download', (event, opts) => {
  const {
    downloadId = 'dl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    url,
    format = 'bestvideo+bestaudio',
    downloadPath,
    autoSort = true,
    threads = 4,
    autoRetry = true,
    retryCount = 3,
    title = '',
    useCookies = false,
    cookiesBrowser = '',
    cookiesFile = '',
    proxy = '',
    // Playlist options
    noPlaylist = true,
    playlistFolder = '',
    playlistIndex = 0,
    playlistTotal = 0,
    // Timecode trim
    trimStart = '',
    trimEnd = '',
    // Audio options
    audioFormat = 'mp3',
    audioBitrate = '320K',
    embedMeta = true,
    // Subtitles options
    subtitles = false,
    subLang = 'ru,en',
    subMode = 'embed'
  } = opts

  return new Promise((resolve, reject) => {
    const isAudio = format === 'audio'
    const baseSubfolder = autoSort ? getSubfolder(url, isAudio) : ''
    const cleanPlaylistDir = playlistFolder ? sanitizeFolderName(playlistFolder) : ''
    const subfolder = cleanPlaylistDir
      ? (baseSubfolder ? path.join(baseSubfolder, cleanPlaylistDir) : cleanPlaylistDir)
      : baseSubfolder
    const outFolder = subfolder ? path.join(downloadPath, subfolder) : downloadPath

    if (!fs.existsSync(outFolder)) fs.mkdirSync(outFolder, { recursive: true })

    const existingFiles = new Set(fs.readdirSync(outFolder))
    const printFile = path.join(os.tmpdir(), `snatch-out-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`)
    const cleanupPrintFile = () => {
      try { if (fs.existsSync(printFile)) fs.unlinkSync(printFile) } catch {}
    }

    let nameTemplate = '%(title)s.%(ext)s'
    if (playlistIndex > 0) {
      const padLen = Math.max(2, String(playlistTotal || playlistIndex).length)
      const numPrefix = String(playlistIndex).padStart(padLen, '0')
      nameTemplate = `${numPrefix} - %(title)s.%(ext)s`
    }

    const outputTemplate = path.join(outFolder, nameTemplate)
    const args = [
      '-o', outputTemplate,
      '--trim-filenames', '180',
      '--ffmpeg-location', path.dirname(FFMPEG),
      '--no-simulate',
      '--print-to-file', 'after_move:filepath', printFile
    ]

    if (noPlaylist) args.push('--no-playlist')
    let usedCookies = false
    try {
      usedCookies = appendCommonArgs(args, { useCookies, cookiesBrowser, cookiesFile, proxy }).usedCookies
    } catch (e) {
      cleanupPrintFile()
      reject(e)
      return
    }

    if (threads > 1) args.push('--concurrent-fragments', String(threads))
    if (autoRetry) args.push('--retries', String(retryCount))

    // Timecode trim
    const tStart = String(trimStart || '').trim()
    const tEnd = String(trimEnd || '').trim()
    if (tStart || tEnd) {
      const section = `*${tStart || '0:00'}-${tEnd || 'inf'}`
      args.push('--download-sections', section, '--force-keyframes-at-cuts')
    }

    // Format & Audio / Subtitles
    if (isAudio) {
      const allowedAudio = new Set(['mp3', 'm4a', 'flac', 'wav'])
      const aFmt = allowedAudio.has(audioFormat) ? audioFormat : 'mp3'
      args.push('-x', '--audio-format', aFmt)
      if (aFmt === 'mp3' || aFmt === 'm4a') {
        args.push('--audio-quality', audioBitrate || '320K')
      } else {
        args.push('--audio-quality', '0')
      }
      if (embedMeta) {
        args.push('--add-metadata')
        if (aFmt !== 'wav') {
          args.push('--embed-thumbnail', '--convert-thumbnails', 'jpg')
        }
      }
    } else {
      if (format === 'bestvideo+bestaudio') {
        args.push('-f', 'bestvideo+bestaudio/b', '--merge-output-format', 'mp4')
      } else {
        const res = format.replace('p', '')
        args.push('-f', `bestvideo[height<=${res}]+bestaudio/best[height<=${res}]/b`, '--merge-output-format', 'mp4')
      }
      if (subtitles) {
        args.push('--write-subs', '--write-auto-subs', '--sub-langs', subLang || 'ru,en')
        if (subMode === 'srt') {
          args.push('--convert-subs', 'srt')
        } else {
          args.push('--embed-subs')
        }
      }
    }

    const sendProgress = payload => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('download-progress', { downloadId, ...payload })
      }
    }

    const runDownloadAttempt = (extraArgs, canRetryBot) => {
      const finalArgs = [...args, ...extraArgs, '--newline', '--progress', url]
      console.log(`[Snatch][${downloadId}] yt-dlp args:`, finalArgs.join(' '))

      const proc = spawn(YTDLP, finalArgs, {
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
      })

      const entry = { proc, cancelled: false, cleanup: cleanupPrintFile }
      activeDownloads.set(downloadId, entry)
      updateTrayTooltip()

      let stderrAll = ''

      proc.stdout.on('data', data => {
        const lines = data.toString('utf8').split(/\r?\n/).filter(Boolean)
        for (const line of lines) {
          const parsed = parseProgressLine(line)
          if (parsed) sendProgress(parsed)
        }
      })

      proc.stderr.on('data', d => {
        const text = d.toString('utf8')
        if (text) {
          stderrAll = (stderrAll + text).slice(-6000)
          const lastLine = text.trim().split(/\r?\n/).pop() || ''
          if (lastLine && !/^WARNING:\s*\[youtube\]\s*No supported JavaScript runtime/i.test(lastLine)) {
            sendProgress({ percent: -1, status: lastLine })
          }
        }
      })

      proc.on('close', code => {
        const wasCancelled = entry.cancelled
        if (wasCancelled) {
          activeDownloads.delete(downloadId)
          updateTrayTooltip()
          cleanupPrintFile()
          resolve({ success: false, cancelled: true, downloadId })
          return
        }

        if (code !== 0 && canRetryBot && !usedCookies && isYoutubeUrl(url) && isBotCheckError(stderrAll)) {
          sendProgress({
            percent: 0,
            phase: 'Повтор (альтернативный клиент YouTube)...',
            status: 'YouTube запросил проверку на бота — пробую альтернативный клиент...'
          })
          runDownloadAttempt(['--extractor-args', 'youtube:player_client=tv,android_vr,ios,web'], false)
          return
        }

        activeDownloads.delete(downloadId)
        updateTrayTooltip()

        let finalPath = ''
        try {
          if (code === 0 && fs.existsSync(printFile)) {
            const lines = fs.readFileSync(printFile, 'utf8')
              .split(/\r?\n/)
              .map(l => l.trim())
              .filter(Boolean)
            for (let i = lines.length - 1; i >= 0; i--) {
              if (fs.existsSync(lines[i])) {
                finalPath = lines[i]
                break
              }
            }
          }
        } catch {} finally {
          cleanupPrintFile()
        }

        if (code === 0) {
          if (!finalPath) {
            finalPath = findDownloadedFile(outFolder, existingFiles)
          }
          const displayName = finalPath ? path.basename(finalPath) : ''
          if (Notification.isSupported()) {
            new Notification({ title: 'Snatch', body: `✓ ${title || displayName || 'Файл'} скачано!` }).show()
          }
          resolve({ success: true, downloadId, file: finalPath, displayName, downloadPath: outFolder, subfolder })
        } else {
          reject(new Error(formatYtdlpError(stderrAll, code)))
        }
      })

      proc.on('error', e => {
        activeDownloads.delete(downloadId)
        updateTrayTooltip()
        cleanupPrintFile()
        reject(new Error('Не удалось запустить yt-dlp: ' + e.message))
      })
    }

    runDownloadAttempt([], true)
  })
})
