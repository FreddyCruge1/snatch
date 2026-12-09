const { app, BrowserWindow, ipcMain, shell, Notification, protocol } = require('electron')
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

// ── Bin paths ──
function getBin(name) {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bin', name)
    : path.join(__dirname, 'bin', name)
}

const YTDLP   = getBin('yt-dlp.exe')
const FFMPEG  = getBin('ffmpeg.exe')
const FFPROBE = getBin('ffprobe.exe')

// ── Settings ──
const SETTINGS_PATH = path.join(os.homedir(), '.snatch-settings.json')
const HISTORY_PATH  = path.join(os.homedir(), '.snatch-history.json')

function defaultSettings() {
  return {
    downloadPath: path.join(os.homedir(), 'Downloads'),
    theme: 'dark',
    autoSort: true,
    autoPaste: true,
    threads: 4,
    autoRetry: true,
    retryCount: 3
  }
}

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH))
      return { ...defaultSettings(), ...JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) }
  } catch (e) {}
  return defaultSettings()
}

function saveSettings(s) {
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(s, null, 2))
}

function loadHistory() {
  try {
    if (fs.existsSync(HISTORY_PATH))
      return JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8'))
  } catch (e) {}
  return []
}

function saveHistory(h) {
  fs.writeFileSync(HISTORY_PATH, JSON.stringify(h, null, 2))
}

function getSubfolder(url, isAudio) {
  try {
    const host = new URL(url).hostname.replace('www.', '')
    const siteMap = {
      'youtube.com': 'YouTube', 'youtu.be': 'YouTube',
      'twitter.com': 'Twitter', 'x.com': 'Twitter',
      'instagram.com': 'Instagram',
      'tiktok.com': 'TikTok',
      'twitch.tv': 'Twitch',
      'reddit.com': 'Reddit',
      'vk.com': 'VK',
      'bilibili.com': 'Bilibili',
      'facebook.com': 'Facebook',
    }
    const site = siteMap[host] || host
    return isAudio ? path.join('Music', site) : path.join('Videos', site)
  } catch { return isAudio ? 'Music' : 'Videos' }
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
  } catch { return false }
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
  const win = new BrowserWindow({
    width: 900, height: 700,
    minWidth: 720, minHeight: 560,
    frame: false,
    backgroundColor: '#0a0a0f',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  })
  win.loadFile('index.html')
}

// ── Register localfile:// protocol for video player (supports Unicode paths & Range seeking) ──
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
  createWindow()
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

ipcMain.handle('get-settings', () => loadSettings())
ipcMain.handle('save-settings', (_, s) => { saveSettings(s); return true })
ipcMain.handle('get-history',   () => loadHistory())
ipcMain.handle('save-history',  (_, h) => { saveHistory(h); return true })
ipcMain.handle('open-folder',   (_, p) => shell.openPath(p))
ipcMain.handle('open-file',     (_, p) => shell.openPath(p))

// Return file as base64 for player (avoids encoding issues with cyrillic paths)
ipcMain.handle('get-file-base64', (_, filePath) => {
  try {
    const fs2 = require('fs')
    const data = fs2.readFileSync(filePath)
    const ext = filePath.split('.').pop().toLowerCase()
    const mimeMap = { mp4: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', avi: 'video/x-msvideo', mov: 'video/quicktime' }
    const mime = mimeMap[ext] || 'video/mp4'
    return { base64: data.toString('base64'), mime }
  } catch(e) {
    throw new Error('Cannot read file: ' + e.message)
  }
})
ipcMain.on('minimize', e => BrowserWindow.fromWebContents(e.sender).minimize())
ipcMain.on('maximize', e => {
  const w = BrowserWindow.fromWebContents(e.sender)
  w.isMaximized() ? w.unmaximize() : w.maximize()
})
ipcMain.on('close', e => BrowserWindow.fromWebContents(e.sender).close())

ipcMain.handle('get-info', (_, { url, useCookies, cookiesBrowser, cookiesFile }) => new Promise((resolve, reject) => {
  const infoArgs = ['--dump-json', '--no-playlist']
  const cookiesFilePath2 = cookiesFile ? cookiesFile.replace(/\\/g, '/') : ''
  if (cookiesFilePath2 && fs.existsSync(cookiesFilePath2)) {
    infoArgs.push('--cookies', cookiesFilePath2)
  } else if (useCookies && cookiesBrowser) {
    infoArgs.push('--cookies-from-browser', cookiesBrowser)
  }
  infoArgs.push(url)
  const proc = spawn(YTDLP, infoArgs)
  let out = '', err = ''
  proc.stdout.on('data', d => out += d)
  proc.stderr.on('data', d => err += d)
  proc.on('close', code => {
    if (code === 0 && out) {
      try {
        const i = JSON.parse(out)
        resolve({ title: i.title, duration: i.duration, thumbnail: i.thumbnail, uploader: i.uploader })
      } catch { reject(new Error('Ошибка парсинга')) }
    } else reject(new Error(err || 'Видео не найдено'))
  })
  proc.on('error', e => reject(new Error('Не удалось запустить yt-dlp: ' + e.message)))
}))

ipcMain.handle('get-playlist', (_, { url }) => new Promise((resolve, reject) => {
  const proc = spawn(YTDLP, ['--flat-playlist', '--dump-json', url])
  let out = '', err = ''
  proc.stdout.on('data', d => out += d)
  proc.stderr.on('data', d => err += d)
  proc.on('close', code => {
    if (code === 0 && out) {
      try {
        const items = out.trim().split('\n').map(l => JSON.parse(l))
        resolve({ count: items.length, items: items.slice(0, 3).map(i => i.title) })
      } catch { reject(new Error('Не удалось получить плейлист')) }
    } else reject(new Error(err || 'Плейлист не найден'))
  })
  proc.on('error', e => reject(new Error(e.message)))
}))

ipcMain.handle('check-duplicate', (_, { title, downloadPath, url, isAudio, autoSort }) => {
  const folder = autoSort
    ? path.join(downloadPath, getSubfolder(url, isAudio))
    : downloadPath
  return checkDuplicate(title, folder)
})

ipcMain.handle('update-ytdlp', event => new Promise((resolve, reject) => {
  const proc = spawn(YTDLP, ['-U'])
  proc.stdout.on('data', d => event.sender.send('update-progress', d.toString()))
  proc.stderr.on('data', d => event.sender.send('update-progress', d.toString()))
  proc.on('close', code => code === 0 ? resolve(true) : reject(new Error('Обновление не удалось')))
  proc.on('error', e => reject(new Error(e.message)))
}))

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

ipcMain.handle('download', (event, { url, format, downloadPath, autoSort, threads, autoRetry, retryCount, title, useCookies, cookiesBrowser, cookiesFile }) => {
  return new Promise((resolve, reject) => {
    const isAudio = format === 'audio'
    const subfolder = autoSort ? getSubfolder(url, isAudio) : ''
    const outFolder = autoSort ? path.join(downloadPath, subfolder) : downloadPath

    if (!fs.existsSync(outFolder)) fs.mkdirSync(outFolder, { recursive: true })

    const existingFiles = new Set(fs.readdirSync(outFolder))
    const printFile = path.join(os.tmpdir(), `snatch-out-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`)
    const cleanupPrintFile = () => {
      try { if (fs.existsSync(printFile)) fs.unlinkSync(printFile) } catch {}
    }

    const outputTemplate = path.join(outFolder, '%(title)s.%(ext)s')
    const args = [
      '-o', outputTemplate,
      '--trim-filenames', '180',
      '--ffmpeg-location', path.dirname(FFMPEG),
      '--no-simulate',
      '--print-to-file', 'after_move:filepath', printFile
    ]

    // Cookies: file takes priority over browser
    const cookiesFilePath = cookiesFile ? cookiesFile.replace(/\\/g, '/') : ''
    if (cookiesFilePath && fs.existsSync(cookiesFilePath)) {
      args.push('--cookies', cookiesFilePath)
    } else if (useCookies && cookiesBrowser) {
      args.push('--cookies-from-browser', cookiesBrowser)
    }

    if (threads > 1) args.push('--concurrent-fragments', String(threads))
    if (autoRetry) args.push('--retries', String(retryCount))

    if (isAudio) {
      args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0')
    } else if (format === 'bestvideo+bestaudio') {
      // Try bestvideo+bestaudio first, fall back to 'b' for sites like VK
      args.push('-f', 'bestvideo+bestaudio/b', '--merge-output-format', 'mp4')
    } else {
      const res = format.replace('p', '')
      args.push('-f', `bestvideo[height<=${res}]+bestaudio/best[height<=${res}]/b`, '--merge-output-format', 'mp4')
    }

    args.push('--newline', '--progress', url)
    console.log('[Snatch] yt-dlp args:', args.join(' '))

    const proc = spawn(YTDLP, args, {
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
    })

    proc.stdout.on('data', data => {
      const text = data.toString('utf8')
      const match = text.match(/\[download\]\s+(\d+\.?\d*)%/)
      if (match) event.sender.send('download-progress', { percent: parseFloat(match[1]), status: text.trim() })
    })

    proc.stderr.on('data', d => event.sender.send('download-progress', { percent: -1, status: d.toString('utf8').trim() }))

    proc.on('close', code => {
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
          new Notification({ title: 'Snatch', body: `✓ ${title || displayName || 'Видео'} скачано!` }).show()
        }
        resolve({ success: true, file: finalPath, displayName, downloadPath: outFolder, subfolder })
      } else {
        reject(new Error(`yt-dlp завершился с кодом ${code}`))
      }
    })

    proc.on('error', e => {
      cleanupPrintFile()
      reject(new Error('Не удалось запустить yt-dlp: ' + e.message))
    })
  })
})
