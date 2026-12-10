// ── STATE ──
let cookiesEnabled = false
let settings = {}
let history = []
let currentVideoTitle = ''
let currentVideoThumb = ''
let currentPlayerFile = ''
let plyrInstance = null
let latestReleaseInfo = null

// Smart playlist state
let playlistData = null // { title, count, items: [{ index, title, url, duration, checked }] }
let playlistMode = 'single' // 'single' | 'playlist'

// Download queue state
let queue = [] // [{ id, url, title, thumb, status, percent, phase, speed, eta, size, statusText, options, file, displayName, downloadPath, error }]
let activeCount = 0

// ── INIT ──
async function init() {
  settings = await window.api.getSettings()
  history  = await window.api.getHistory()
  const ver = await window.api.getAppVersion()

  document.getElementById('appVersionBadge').textContent = 'v' + ver
  document.getElementById('settingsAppVer').textContent  = 'v' + ver

  applySettings()
  applyTheme(settings.theme || 'dark')
  onFormatChange()
  onAudioFormatChange()

  plyrInstance = new Plyr('#player', {
    controls: ['play-large', 'play', 'progress', 'current-time', 'mute', 'volume', 'fullscreen'],
    hideControls: false
  })

  // Auto paste from clipboard
  if (settings.autoPaste) {
    try {
      const text = (await navigator.clipboard.readText() || '').trim()
      const urls = extractUrls(text)
      if (urls.length === 1) {
        document.getElementById('urlInput').value = urls[0]
        fetchInfo()
      } else if (urls.length > 1) {
        document.getElementById('batchBox').classList.add('visible')
        document.getElementById('batchToggleBtn').classList.add('active')
        document.getElementById('batchTextarea').value = urls.join('\n')
        toast(`Найдено ссылок в буфере: ${urls.length}`, 'ok')
      }
    } catch {}
  }

  window.api.onProgress(onDownloadProgress)

  // Silent background check for Snatch app updates on GitHub
  checkAppUpdates(true)
}

function applySettings() {
  document.getElementById('s-dlpath').value        = settings.downloadPath || ''
  document.getElementById('s-autopaste').checked   = settings.autoPaste ?? true
  document.getElementById('s-autosort').checked    = settings.autoSort ?? true
  document.getElementById('s-autoretry').checked   = settings.autoRetry ?? true
  document.getElementById('s-tray').checked        = settings.minimizeToTray ?? true
  document.getElementById('s-threads').value       = settings.threads || 4
  document.getElementById('s-maxconcurrent').value = settings.maxConcurrent || 2
  document.getElementById('s-retrycount').value    = settings.retryCount || 3
  document.getElementById('s-usecookies').checked  = settings.useCookies ?? false
  document.getElementById('s-cookiesbrowser').value = settings.cookiesBrowser || 'chrome'
  document.getElementById('s-cookiesfile').value   = settings.cookiesFile || ''
  document.getElementById('s-proxy').value         = settings.proxy || ''
  document.getElementById('outputPath').value      = settings.downloadPath || ''

  document.getElementById('cookiesBrowserRow').style.display = settings.useCookies ? 'block' : 'none'
  document.getElementById('s-usecookies').onchange = function() {
    document.getElementById('cookiesBrowserRow').style.display = this.checked ? 'block' : 'none'
  }
  updateCookiesFileStatus()
}

// ── THEME ──
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t)
  document.getElementById('themeBtn').textContent = t === 'dark' ? '☀ Светлая' : '☾ Тёмная'
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme')
  const next = cur === 'dark' ? 'light' : 'dark'
  applyTheme(next)
  settings.theme = next
  window.api.saveSettings(settings)
}

// ── TABS ──
function tab(name) {
  const names = ['download', 'history', 'player', 'settings']
  document.querySelectorAll('.tab').forEach((t, i) => {
    t.classList.toggle('active', names[i] === name)
  })
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'))
  document.getElementById('tab-' + name).classList.add('active')
  if (name === 'history') renderHistory()
}

// ── COOKIES TOGGLE ──
function onCookiesToggle(el) {
  cookiesEnabled = el.checked
  const label = document.getElementById('cookiesToggleLabel')
  const hint = document.getElementById('cookiesHint')
  label.textContent = cookiesEnabled ? 'COOKIES: ВКЛ' : 'COOKIES: ВЫКЛ'
  label.style.color = cookiesEnabled ? 'var(--accent3)' : 'var(--text3)'
  hint.style.display = cookiesEnabled ? 'block' : 'none'
}

// ── FORMAT / AUDIO / TRIM / SUBTITLES TOGGLES ──
function onFormatChange() {
  const isAudio = document.getElementById('formatSelect').value === 'audio'
  document.getElementById('audioOpts').style.display = isAudio ? 'block' : 'none'
  document.getElementById('subRow').style.display    = isAudio ? 'none'  : 'flex'
}

function onAudioFormatChange() {
  const aFmt = document.getElementById('audioFormatSelect').value
  const bitrateEl = document.getElementById('audioBitrateSelect')
  const metaLabel = document.getElementById('embedMetaLabel')
  const isLossless = aFmt === 'flac' || aFmt === 'wav'
  bitrateEl.disabled = isLossless
  bitrateEl.style.opacity = isLossless ? '0.45' : '1'
  metaLabel.textContent = aFmt === 'wav' ? 'Метаданные (WAV без обложки)' : 'Обложка и метаданные'
}

function onTrimToggle() {
  const on = document.getElementById('trimToggle').checked
  document.getElementById('trimInputs').classList.toggle('visible', on)
}

function onSubToggle() {
  const on = document.getElementById('subToggle').checked
  document.getElementById('subInputs').classList.toggle('visible', on)
}

// ── NATIVE FILE / FOLDER PICKERS ──
async function pickDownloadFolder(fromSettings = false) {
  const chosen = await window.api.pickFolder(settings.downloadPath)
  if (!chosen) return
  settings.downloadPath = chosen
  document.getElementById('s-dlpath').value = chosen
  document.getElementById('outputPath').value = chosen
  if (!fromSettings) {
    await window.api.saveSettings(settings)
    toast('Папка сохранения обновлена', 'ok')
  }
}

async function pickCookiesFile() {
  const chosen = await window.api.pickFile({
    title: 'Выберите файл cookies.txt',
    defaultPath: settings.cookiesFile || settings.downloadPath,
    filters: [{ name: 'Cookies (*.txt)', extensions: ['txt'] }, { name: 'Все файлы', extensions: ['*'] }]
  })
  if (!chosen) return
  document.getElementById('s-cookiesfile').value = chosen
  settings.cookiesFile = chosen
  await window.api.saveSettings(settings)
  await updateCookiesFileStatus()
  toast('Файл cookies.txt выбран и сохранён', 'ok')
}

async function updateCookiesFileStatus() {
  const el = document.getElementById('cookiesFileStatus')
  if (!el) return
  const val = document.getElementById('s-cookiesfile').value.trim().replace(/^["']|["']$/g, '')
  if (!val) {
    el.textContent = ''
    return
  }
  const exists = await window.api.fileExists(val)
  if (exists) {
    el.style.color = 'var(--green)'
    el.textContent = '✓ Файл cookies.txt найден и готов к работе'
  } else {
    el.style.color = 'var(--red)'
    el.textContent = '✕ Файл по этому пути не найден — проверьте путь'
  }
}

// ── URL HELPERS ──
function isUrl(s) {
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

function extractUrls(text) {
  if (!text) return []
  return text
    .split(/[\r\n\s]+/)
    .map(s => s.trim())
    .filter(isUrl)
}

function isPurePlaylistUrl(url) {
  return /[/?]playlist\b/i.test(url) && !/[?&]v=/i.test(url)
}

function hasPlaylistParam(url) {
  return /playlist/i.test(url) || /[?&]list=/i.test(url)
}

async function pasteUrl() {
  try {
    const text = (await navigator.clipboard.readText() || '').trim()
    const urls = extractUrls(text)
    if (urls.length > 1) {
      document.getElementById('batchBox').classList.add('visible')
      document.getElementById('batchToggleBtn').classList.add('active')
      document.getElementById('batchTextarea').value = urls.join('\n')
      toast(`Вставлено ${urls.length} ссылок в пакетный список`, 'ok')
      return
    }
    document.getElementById('urlInput').value = text
    if (isUrl(text)) fetchInfo()
  } catch {
    toast('Разрешите доступ к буферу обмена', 'err')
  }
}

function toggleBatchBox() {
  const box = document.getElementById('batchBox')
  const btn = document.getElementById('batchToggleBtn')
  const open = box.classList.toggle('visible')
  btn.classList.toggle('active', open)
}

async function pasteBatchClipboard() {
  try {
    const text = (await navigator.clipboard.readText() || '').trim()
    const urls = extractUrls(text)
    if (!urls.length) {
      toast('В буфере не найдено ссылок', 'warn')
      return
    }
    const ta = document.getElementById('batchTextarea')
    ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + urls.join('\n')
    toast(`Добавлено ссылок: ${urls.length}`, 'ok')
  } catch {
    toast('Разрешите доступ к буферу обмена', 'err')
  }
}

// ── COMMON YT-DLP AUTH / PROXY OPTIONS ──
function getCommonNetOpts() {
  return {
    useCookies: cookiesEnabled && settings.useCookies,
    cookiesBrowser: settings.cookiesBrowser,
    cookiesFile: cookiesEnabled ? settings.cookiesFile : '',
    proxy: settings.proxy || ''
  }
}

// ── FETCH INFO & SMART PLAYLIST ──
async function fetchInfo() {
  const url = document.getElementById('urlInput').value.trim()
  if (!url || !isUrl(url)) {
    toast('Введите корректную ссылку', 'err')
    return
  }

  const info = document.getElementById('videoInfo')
  const meta = document.getElementById('videoMeta')
  const thumb = document.getElementById('videoThumb')
  const plPanel = document.getElementById('playlistPanel')

  currentVideoTitle = ''
  currentVideoThumb = ''
  playlistData = null
  plPanel.classList.remove('visible')
  document.getElementById('dupWarning').classList.remove('visible')

  const netOpts = getCommonNetOpts()
  const purePl = isPurePlaylistUrl(url)

  if (!purePl) {
    info.classList.add('visible')
    meta.innerHTML = '<div class="vloading"><div class="spinner"></div><span>Загрузка информации...</span></div>'
    thumb.innerHTML = '▶'
  } else {
    info.classList.remove('visible')
  }

  // Fetch playlist entries if URL has playlist / list=
  if (hasPlaylistParam(url)) {
    plPanel.classList.add('visible')
    document.getElementById('plTitle').textContent = '📋 Загрузка списка плейлиста...'
    document.getElementById('plList').innerHTML = '<div class="vloading" style="padding:10px;"><div class="spinner"></div><span>Получение видео из плейлиста...</span></div>'
    setPlaylistMode(purePl ? 'playlist' : 'single')
    document.getElementById('plModeSingle').style.display = purePl ? 'none' : 'inline-block'

    window.api.getPlaylist({ url, ...netOpts })
      .then(pl => {
        if (!pl.items || !pl.items.length) {
          plPanel.classList.remove('visible')
          return
        }
        playlistData = {
          title: pl.title || 'Плейлист',
          count: pl.count,
          items: pl.items.map(it => ({ ...it, checked: true }))
        }
        document.getElementById('plTitle').textContent = `📋 ${playlistData.title} (${playlistData.count} видео)`
        document.getElementById('plModeAll').textContent = `Весь плейлист (${playlistData.count})`
        renderPlaylistItems()
      })
      .catch(() => {
        plPanel.classList.remove('visible')
      })
  }

  if (purePl) return

  try {
    const data = await window.api.getInfo({ url, ...netOpts })
    currentVideoTitle = data.title || ''

    const ytMatch = url.match(/(?:v=|youtu\.be\/)([^&\n?#]+)/)
    if (ytMatch) {
      currentVideoThumb = `https://img.youtube.com/vi/${ytMatch[1]}/mqdefault.jpg`
    } else if (data.thumbnail) {
      currentVideoThumb = data.thumbnail
    }

    if (currentVideoThumb) {
      thumb.innerHTML = `<img src="${esc(currentVideoThumb)}" onerror="this.parentElement.innerHTML='▶'">`
    } else {
      thumb.innerHTML = '▶'
    }

    const dur = data.duration ? fmtDur(data.duration) : ''
    meta.innerHTML = `<div class="vtitle">${esc(data.title)}</div><div class="vsub">${esc(data.uploader || '')}${dur ? ' · ' + dur : ''}</div>`

    const isAudio = document.getElementById('formatSelect').value === 'audio'
    const isDup = await window.api.checkDuplicate({
      title: data.title,
      downloadPath: settings.downloadPath,
      url,
      isAudio,
      autoSort: settings.autoSort
    })
    if (isDup) document.getElementById('dupWarning').classList.add('visible')
  } catch (e) {
    meta.innerHTML = `<div class="vsub" style="color:var(--red);line-height:1.45;">${esc(cleanError(e))}</div>`
  }
}

function setPlaylistMode(mode) {
  playlistMode = mode
  document.getElementById('plModeSingle').classList.toggle('active', mode === 'single')
  document.getElementById('plModeAll').classList.toggle('active', mode === 'playlist')
  document.getElementById('plControls').classList.toggle('visible', mode === 'playlist')
}

function renderPlaylistItems() {
  if (!playlistData) return
  const listEl = document.getElementById('plList')
  listEl.innerHTML = playlistData.items.map((it, idx) => `
    <label class="pl-item">
      <input type="checkbox" ${it.checked ? 'checked' : ''} onchange="togglePlaylistItem(${idx}, this.checked)">
      <span class="pl-idx">${it.index}.</span>
      <span class="pl-name" title="${esc(it.title)}">${esc(it.title)}</span>
      <span class="pl-dur">${it.duration ? fmtDur(it.duration) : ''}</span>
    </label>
  `).join('')
  updatePlaylistCount()
}

function togglePlaylistItem(idx, checked) {
  if (!playlistData || !playlistData.items[idx]) return
  playlistData.items[idx].checked = checked
  updatePlaylistCount()
}

function selectAllPlaylist(val) {
  if (!playlistData) return
  playlistData.items.forEach(it => { it.checked = val })
  renderPlaylistItems()
}

function updatePlaylistCount() {
  if (!playlistData) return
  const selected = playlistData.items.filter(it => it.checked).length
  document.getElementById('plCountText').textContent = `Выбрано: ${selected} из ${playlistData.count}`
}

// ── GATHER CURRENT DOWNLOAD OPTIONS ──
function buildBaseDownloadOptions() {
  const format = document.getElementById('formatSelect').value
  const isAudio = format === 'audio'
  const trimOn = document.getElementById('trimToggle').checked
  const subOn = !isAudio && document.getElementById('subToggle').checked

  const trimStart = trimOn ? document.getElementById('trimStart').value.trim() : ''
  const trimEnd   = trimOn ? document.getElementById('trimEnd').value.trim() : ''

  return {
    format,
    downloadPath: settings.downloadPath,
    autoSort:     settings.autoSort,
    threads:      settings.threads || 4,
    autoRetry:    settings.autoRetry,
    retryCount:   settings.retryCount || 3,
    ...getCommonNetOpts(),
    // Audio options
    audioFormat:  document.getElementById('audioFormatSelect').value,
    audioBitrate: document.getElementById('audioBitrateSelect').value,
    embedMeta:    document.getElementById('embedMetaCheck').checked,
    // Trim options
    trimStart,
    trimEnd,
    // Subtitles options
    subtitles:    subOn,
    subLang:      document.getElementById('subLangSelect').value,
    subMode:      document.getElementById('subModeSelect').value
  }
}

function validateTrimInputs(trimStart, trimEnd) {
  const re = /^\d{1,2}(:\d{2}){0,2}$/
  if (trimStart && !re.test(trimStart)) return 'Некорректный таймкод «От» (пример: 01:15 или 1:02:30)'
  if (trimEnd && !re.test(trimEnd)) return 'Некорректный таймкод «До» (пример: 02:40)'
  return ''
}

// ── QUEUE MANAGEMENT ──
function makeQueueId() {
  return 'q_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)
}

function enqueueCurrent() {
  const url = document.getElementById('urlInput').value.trim()
  if (!url || !isUrl(url)) {
    toast('Введите корректную ссылку', 'err')
    return
  }

  const baseOpts = buildBaseDownloadOptions()
  const trimErr = validateTrimInputs(baseOpts.trimStart, baseOpts.trimEnd)
  if (trimErr) {
    toast(trimErr, 'err')
    return
  }

  // Smart playlist enqueueing
  if (playlistData && playlistMode === 'playlist') {
    const selected = playlistData.items.filter(it => it.checked)
    if (!selected.length) {
      toast('Выберите хотя бы одно видео из плейлиста', 'warn')
      return
    }
    const useFolder = document.getElementById('plFolderToggle').checked
    for (const it of selected) {
      addQueueItem({
        url: it.url,
        title: it.title,
        thumb: it.id ? `https://img.youtube.com/vi/${it.id}/mqdefault.jpg` : '',
        options: {
          ...baseOpts,
          noPlaylist: true,
          playlistFolder: useFolder ? playlistData.title : '',
          playlistIndex: useFolder ? it.index : 0,
          playlistTotal: playlistData.count
        }
      })
    }
    toast(`Добавлено в очередь из плейлиста: ${selected.length}`, 'ok')
    processQueue()
    return
  }

  // Single video enqueue
  addQueueItem({
    url,
    title: currentVideoTitle || url,
    thumb: currentVideoThumb || '',
    options: {
      ...baseOpts,
      noPlaylist: true
    }
  })
  toast('Добавлено в очередь загрузки', 'ok')
  processQueue()
}

function enqueueBatchUrls() {
  const raw = document.getElementById('batchTextarea').value
  const urls = extractUrls(raw)
  if (!urls.length) {
    toast('Не найдено корректных ссылок', 'err')
    return
  }

  const baseOpts = buildBaseDownloadOptions()
  const trimErr = validateTrimInputs(baseOpts.trimStart, baseOpts.trimEnd)
  if (trimErr) {
    toast(trimErr, 'err')
    return
  }

  for (const url of urls) {
    const ytMatch = url.match(/(?:v=|youtu\.be\/)([^&\n?#]+)/)
    addQueueItem({
      url,
      title: url,
      thumb: ytMatch ? `https://img.youtube.com/vi/${ytMatch[1]}/mqdefault.jpg` : '',
      options: { ...baseOpts, noPlaylist: true }
    })
  }
  document.getElementById('batchTextarea').value = ''
  document.getElementById('batchBox').classList.remove('visible')
  document.getElementById('batchToggleBtn').classList.remove('active')
  toast(`Добавлено в очередь: ${urls.length}`, 'ok')
  processQueue()
}

function addQueueItem({ url, title, thumb, options }) {
  const id = makeQueueId()
  queue.unshift({
    id,
    url,
    title: title || url,
    thumb: thumb || '',
    status: 'queued',
    percent: 0,
    phase: 'В очереди',
    speed: '',
    eta: '',
    size: '',
    statusText: 'Ожидает запуска...',
    options,
    file: '',
    displayName: '',
    downloadPath: options.downloadPath,
    error: ''
  })
  renderQueue()
}

function processQueue() {
  const maxConcurrent = Math.max(1, Math.min(4, parseInt(settings.maxConcurrent, 10) || 2))
  // Pick oldest queued items first (FIFO)
  const pending = [...queue].reverse().filter(it => it.status === 'queued')
  for (const item of pending) {
    if (activeCount >= maxConcurrent) break
    runQueueItem(item)
  }
  renderQueue()
}

async function runQueueItem(item) {
  item.status = 'downloading'
  item.percent = 0
  item.phase = 'Подготовка...'
  item.statusText = 'Запуск yt-dlp...'
  item.error = ''
  activeCount++
  renderQueue()

  try {
    const result = await window.api.download({
      downloadId: item.id,
      url: item.url,
      title: item.title !== item.url ? item.title : '',
      ...item.options
    })

    if (result && result.cancelled) {
      item.status = 'cancelled'
      item.phase = 'Отменено'
      item.statusText = 'Загрузка отменена пользователем'
      return
    }

    item.status = 'done'
    item.percent = 100
    item.phase = 'Готово'
    item.file = result.file || ''
    item.displayName = result.displayName || ''
    item.downloadPath = result.downloadPath || item.downloadPath
    if (item.displayName && (item.title === item.url || !item.title)) {
      item.title = item.displayName.replace(/\.[^.]+$/, '')
    }
    item.statusText = item.displayName || item.downloadPath

    addHistory({
      url: item.url,
      title: item.title || item.displayName || item.url,
      file: item.file,
      downloadPath: item.downloadPath,
      thumb: item.thumb || '',
      status: 'done',
      time: new Date().toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
    })
  } catch (e) {
    item.status = 'error'
    item.phase = 'Ошибка'
    item.error = cleanError(e) || 'Ошибка загрузки'
    item.statusText = item.error
    addHistory({
      url: item.url,
      title: item.title || item.url,
      file: '',
      thumb: item.thumb || '',
      status: 'error',
      time: new Date().toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
    })
  } finally {
    activeCount = Math.max(0, activeCount - 1)
    renderQueue()
    processQueue()
  }
}

function onDownloadProgress(data) {
  const item = queue.find(q => q.id === data.downloadId)
  if (!item || item.status !== 'downloading') return
  if (typeof data.percent === 'number' && data.percent >= 0) {
    item.percent = Math.min(100, data.percent)
  }
  if (data.phase) item.phase = data.phase
  if (data.speed !== undefined) item.speed = data.speed
  if (data.eta !== undefined) item.eta = data.eta
  if (data.size !== undefined) item.size = data.size
  if (data.status) item.statusText = data.status
  updateQueueItemDom(item)
}

async function cancelQueueItem(id) {
  const item = queue.find(q => q.id === id)
  if (!item) return
  if (item.status === 'queued') {
    item.status = 'cancelled'
    item.phase = 'Отменено'
    item.statusText = 'Удалено из очереди'
    renderQueue()
    return
  }
  if (item.status === 'downloading') {
    item.phase = 'Отмена...'
    item.statusText = 'Остановка процесса...'
    renderQueue()
    await window.api.cancelDownload(id)
  }
}

function retryQueueItem(id) {
  const item = queue.find(q => q.id === id)
  if (!item) return
  item.status = 'queued'
  item.percent = 0
  item.phase = 'В очереди'
  item.speed = ''
  item.eta = ''
  item.size = ''
  item.statusText = 'Повторная попытка...'
  item.error = ''
  renderQueue()
  processQueue()
}

function removeQueueItem(id) {
  queue = queue.filter(q => q.id !== id)
  renderQueue()
}

function clearFinishedQueue() {
  queue = queue.filter(q => q.status === 'queued' || q.status === 'downloading')
  renderQueue()
}

async function cancelAllQueue() {
  for (const item of queue) {
    if (item.status === 'queued') {
      item.status = 'cancelled'
      item.phase = 'Отменено'
      item.statusText = 'Отменено'
    } else if (item.status === 'downloading') {
      window.api.cancelDownload(item.id)
    }
  }
  renderQueue()
}

function buildQueueTags(item) {
  const o = item.options
  const tags = []
  if (o.format === 'audio') {
    const fmt = (o.audioFormat || 'mp3').toUpperCase()
    const br = (o.audioFormat === 'mp3' || o.audioFormat === 'm4a') ? ' ' + (o.audioBitrate || '320K') : ''
    tags.push(fmt + br)
    if (o.embedMeta) tags.push('ТЕГИ')
  } else {
    tags.push(o.format === 'bestvideo+bestaudio' ? 'BEST MP4' : o.format)
    if (o.subtitles) tags.push(`SUB ${o.subLang}`)
  }
  if (o.trimStart || o.trimEnd) {
    tags.push(`✂ ${o.trimStart || '0:00'}–${o.trimEnd || '∞'}`)
  }
  if (o.playlistIndex > 0) {
    tags.push(`📋 #${o.playlistIndex}`)
  }
  if (o.proxy) tags.push('PROXY')
  return tags.map(t => `<span class="q-tag">${esc(t)}</span>`).join('')
}

function statusPillLabel(item) {
  if (item.status === 'queued') return 'В очереди'
  if (item.status === 'downloading') return `${Math.round(item.percent)}%`
  if (item.status === 'done') return '✓ Готово'
  if (item.status === 'cancelled') return 'Отменено'
  return '✕ Ошибка'
}

function formatQueueMetrics(item) {
  if (item.status !== 'downloading') return item.phase
  const parts = []
  if (item.speed) parts.push(item.speed)
  if (item.size) parts.push(item.size)
  if (item.eta) parts.push('ETA ' + item.eta)
  return parts.length ? parts.join(' · ') : item.phase
}

function updateQueueItemDom(item) {
  const el = document.getElementById('qitem-' + item.id)
  if (!el) { renderQueue(); return }
  const fill = el.querySelector('.progress-fill')
  const pill = el.querySelector('.q-status-pill')
  const footL = el.querySelector('.q-foot-left')
  const footR = el.querySelector('.q-foot-right')
  if (fill) fill.style.width = item.percent + '%'
  if (pill) pill.textContent = statusPillLabel(item)
  if (footL) footL.textContent = item.statusText || item.phase
  if (footR) footR.textContent = formatQueueMetrics(item)
}

function renderQueue() {
  const card = document.getElementById('queueCard')
  const list = document.getElementById('queueList')
  const badge = document.getElementById('queueBadge')
  const summary = document.getElementById('queueSummary')

  const pendingCount = queue.filter(q => q.status === 'queued' || q.status === 'downloading').length
  badge.textContent = String(pendingCount)
  badge.classList.toggle('visible', pendingCount > 0)

  if (!queue.length) {
    card.classList.remove('visible')
    return
  }

  card.classList.add('visible')
  const active = queue.filter(q => q.status === 'downloading').length
  const waiting = queue.filter(q => q.status === 'queued').length
  const done = queue.filter(q => q.status === 'done').length
  summary.textContent = `Активно: ${active} · В очереди: ${waiting} · Готово: ${done}`

  list.innerHTML = queue.map(item => {
    let actions = ''
    if (item.status === 'downloading' || item.status === 'queued') {
      actions = `<button class="icon-btn sm danger" onclick="cancelQueueItem('${item.id}')">✕ Отмена</button>`
    } else if (item.status === 'done') {
      actions = `
        ${item.file ? `<button class="icon-btn sm" onclick="playQueueItem('${item.id}')" title="Воспроизвести">▶</button>` : ''}
        ${item.file ? `<button class="icon-btn sm" onclick="revealQueueItem('${item.id}')" title="Показать файл в Проводнике">🔍</button>` : ''}
        <button class="icon-btn sm" onclick="openQueueFolder('${item.id}')" title="Открыть папку">📁</button>
        <button class="icon-btn sm" onclick="removeQueueItem('${item.id}')" title="Убрать из списка">✕</button>
      `
    } else {
      actions = `
        <button class="icon-btn sm" onclick="retryQueueItem('${item.id}')">↻ Повтор</button>
        <button class="icon-btn sm" onclick="removeQueueItem('${item.id}')">✕</button>
      `
    }

    return `
      <div class="q-item ${item.status}" id="qitem-${item.id}">
        <div class="q-top">
          <div class="q-main">
            <div class="q-title" title="${esc(item.title)}">${esc(item.title)}</div>
            <div class="q-tags">
              <span class="q-status-pill ${item.status}">${statusPillLabel(item)}</span>
              ${buildQueueTags(item)}
            </div>
          </div>
          <div class="q-actions">${actions}</div>
        </div>
        <div class="progress-bg"><div class="progress-fill" style="width:${item.percent}%"></div></div>
        <div class="q-foot">
          <span class="q-foot-left" title="${esc(item.statusText)}">${esc(item.statusText)}</span>
          <span class="q-foot-right">${esc(formatQueueMetrics(item))}</span>
        </div>
      </div>
    `
  }).join('')
}

function playQueueItem(id) {
  const item = queue.find(q => q.id === id)
  if (item && item.file) playFile(item.file, item.title)
}

async function revealQueueItem(id) {
  const item = queue.find(q => q.id === id)
  if (!item || !item.file) return
  const ok = await window.api.showInFolder(item.file)
  if (!ok) {
    toast('Файл не найден на диске, открываю папку', 'warn')
    window.api.openFolder(item.downloadPath)
  }
}

function openQueueFolder(id) {
  const item = queue.find(q => q.id === id)
  if (item && item.downloadPath) window.api.openFolder(item.downloadPath)
}

// ── PLAYER ──
async function playFile(filePath, title) {
  if (!filePath) return
  currentPlayerFile = filePath
  tab('player')
  const wrap = document.getElementById('playerWrap')
  const empty = document.getElementById('playerEmpty')
  const video = document.getElementById('player')
  const titleEl = document.getElementById('playerTitle')

  wrap.classList.add('visible')
  empty.style.display = 'none'
  titleEl.textContent = title || 'Медиафайл'

  try {
    video.src = 'localfile://media?path=' + encodeURIComponent(filePath)
    video.load()
    const playPromise = plyrInstance.play()
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {})
    }
  } catch (e) {
    toast('Не удалось открыть файл: ' + e.message, 'err')
  }
}

async function revealCurrentPlayerFile() {
  if (!currentPlayerFile) return
  const ok = await window.api.showInFolder(currentPlayerFile)
  if (!ok) toast('Файл не найден на диске', 'err')
}

// ── HISTORY ──
function addHistory(item) {
  history.unshift(item)
  if (history.length > 150) history.pop()
  window.api.saveHistory(history)
}

function clearHistory() {
  history = []
  window.api.saveHistory(history)
  renderHistory()
}

function removeHistoryItem(i) {
  history.splice(i, 1)
  window.api.saveHistory(history)
  renderHistory()
}

function renderHistory() {
  const grid = document.getElementById('historyGrid')
  if (!history.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1">Загрузок пока нет</div>'
    return
  }
  grid.innerHTML = history.map((h, i) => `
    <div class="h-card">
      <div class="h-thumb" onclick="historyClick(${i})">
        ${h.thumb ? `<img src="${esc(h.thumb)}" onerror="this.style.display='none'">` : '▶'}
        <div class="h-dot-overlay ${h.status}"></div>
      </div>
      <div class="h-info" onclick="historyClick(${i})">
        <div class="h-title" title="${esc(h.title || h.url)}">${esc(h.title || h.url)}</div>
        <div class="h-meta">${esc(h.time || '')}</div>
      </div>
      <div class="h-actions">
        ${h.file && h.status === 'done'
          ? `<button class="h-act-btn" onclick="playFileHistory(${i})" title="Играть">▶</button>
             <button class="h-act-btn" onclick="revealHistoryFile(${i})" title="Показать в Проводнике">🔍 Файл</button>`
          : `<button class="h-act-btn" onclick="historyClick(${i})">↺ Вставить</button>`}
        <button class="h-act-btn del" onclick="removeHistoryItem(${i})" title="Удалить из истории">✕</button>
      </div>
    </div>
  `).join('')
}

function historyClick(i) {
  const h = history[i]
  if (!h) return
  if (h.file && h.status === 'done') {
    playFile(h.file, h.title)
  } else if (h.url) {
    document.getElementById('urlInput').value = h.url
    tab('download')
    fetchInfo()
  }
}

function playFileHistory(i) {
  const h = history[i]
  if (h && h.file) playFile(h.file, h.title)
}

async function revealHistoryFile(i) {
  const h = history[i]
  if (!h || !h.file) return
  const ok = await window.api.showInFolder(h.file)
  if (!ok) toast('Файл не найден (возможно, перемещён или удалён)', 'warn')
}

// ── APP UPDATES (GITHUB RELEASES) ──
async function checkAppUpdates(silent = false) {
  const btn = document.getElementById('checkAppUpdateBtn')
  const box = document.getElementById('appUpdateBox')
  const textEl = document.getElementById('appUpdateText')
  const dlBtn = document.getElementById('appUpdateDownloadBtn')
  const pill = document.getElementById('updatePill')

  if (!silent && btn) {
    btn.disabled = true
    btn.textContent = '↻ Проверка...'
  }

  try {
    const info = await window.api.checkAppUpdate()
    latestReleaseInfo = info

    if (info.hasUpdate) {
      pill.textContent = `↑ v${info.latestVersion}`
      pill.classList.add('visible')
      box.className = 'app-update-box visible has-update'
      textEl.innerHTML = `<strong style="color:var(--green)">Доступна новая версия Snatch v${esc(info.latestVersion)}</strong> (установлена v${esc(info.currentVersion)})`
      dlBtn.style.display = 'inline-flex'
      if (!silent) toast(`Доступна новая версия v${info.latestVersion}!`, 'ok')
    } else if (!silent) {
      box.className = 'app-update-box visible'
      dlBtn.style.display = 'none'
      if (info.error) {
        textEl.textContent = 'Не удалось проверить обновления: ' + info.error
        toast('Ошибка проверки обновлений', 'warn')
      } else {
        textEl.textContent = `Установлена актуальная версия Snatch v${info.currentVersion}`
        toast('У вас последняя версия Snatch', 'ok')
      }
    }
  } catch (e) {
    if (!silent) toast('Не удалось проверить обновления', 'err')
  } finally {
    if (!silent && btn) {
      btn.disabled = false
      btn.textContent = '↻ Проверить обновления Snatch на GitHub'
    }
  }
}

function openAppRelease() {
  const url = latestReleaseInfo?.releaseUrl || 'https://github.com/FreddyCruge1/snatch/releases/latest'
  window.api.openExternal(url)
}

// ── UPDATE YT-DLP ──
async function updateYtdlp() {
  const btn = document.getElementById('updateBtn')
  const out = document.getElementById('updateOutput')
  btn.disabled = true
  btn.textContent = '↻ Обновление...'
  out.classList.add('visible')
  out.textContent = ''

  window.api.offAll()
  window.api.onProgress(onDownloadProgress)
  window.api.onUpdateProgress(text => {
    out.textContent += text
    out.scrollTop = out.scrollHeight
  })

  try {
    await window.api.updateYtdlp({ proxy: settings.proxy || '' })
    toast('yt-dlp обновлён!', 'ok')
  } catch (e) {
    toast('Уже последняя версия или ошибка', 'warn')
  } finally {
    btn.disabled = false
    btn.textContent = '↑ Обновить yt-dlp до последней версии'
  }
}

// ── SETTINGS ──
async function saveSettings() {
  const maxConc = Math.max(1, Math.min(4, parseInt(document.getElementById('s-maxconcurrent').value, 10) || 2))
  const threads = Math.max(1, Math.min(16, parseInt(document.getElementById('s-threads').value, 10) || 4))
  const retries = Math.max(1, Math.min(10, parseInt(document.getElementById('s-retrycount').value, 10) || 3))

  settings = {
    ...settings,
    downloadPath:   document.getElementById('s-dlpath').value.trim() || settings.downloadPath,
    autoPaste:      document.getElementById('s-autopaste').checked,
    autoSort:       document.getElementById('s-autosort').checked,
    autoRetry:      document.getElementById('s-autoretry').checked,
    minimizeToTray: document.getElementById('s-tray').checked,
    maxConcurrent:  maxConc,
    threads,
    retryCount:     retries,
    useCookies:     document.getElementById('s-usecookies').checked,
    cookiesBrowser: document.getElementById('s-cookiesbrowser').value,
    cookiesFile:    document.getElementById('s-cookiesfile').value.trim().replace(/^["']|["']$/g, ''),
    proxy:          document.getElementById('s-proxy').value.trim()
  }
  await window.api.saveSettings(settings)
  applySettings()
  toast('Настройки сохранены', 'ok')
}

// ── UTILS ──
function cleanError(e) {
  const msg = typeof e === 'string' ? e : (e && e.message ? e.message : String(e || ''))
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim()
}
function fmtDur(s) {
  const total = Math.round(Number(s) || 0)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const sec = total % 60
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}
function pad(n) { return String(n).padStart(2, '0') }
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// ── TOAST ──
let toastTimer = null
function toast(msg, type = 'ok') {
  const t = document.getElementById('toast')
  t.textContent = msg
  t.className = 'toast ' + type + ' show'
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000)
}

init()
