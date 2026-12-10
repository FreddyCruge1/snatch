const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  getSettings:      ()  => ipcRenderer.invoke('get-settings'),
  saveSettings:     s   => ipcRenderer.invoke('save-settings', s),
  getHistory:       ()  => ipcRenderer.invoke('get-history'),
  saveHistory:      h   => ipcRenderer.invoke('save-history', h),
  getAppVersion:    ()  => ipcRenderer.invoke('get-app-version'),
  checkAppUpdate:   ()  => ipcRenderer.invoke('check-app-update'),
  getInfo:          o   => ipcRenderer.invoke('get-info', o),
  getPlaylist:      o   => ipcRenderer.invoke('get-playlist', o),
  checkDuplicate:   o   => ipcRenderer.invoke('check-duplicate', o),
  download:         o   => ipcRenderer.invoke('download', o),
  cancelDownload:   id  => ipcRenderer.invoke('cancel-download', id),
  updateYtdlp:      o   => ipcRenderer.invoke('update-ytdlp', o),
  openFolder:       p   => ipcRenderer.invoke('open-folder', p),
  openFile:         p   => ipcRenderer.invoke('open-file', p),
  openExternal:     u   => ipcRenderer.invoke('open-external', u),
  showInFolder:     p   => ipcRenderer.invoke('show-in-folder', p),
  fileExists:       p   => ipcRenderer.invoke('file-exists', p),
  pickFolder:       p   => ipcRenderer.invoke('pick-folder', p),
  pickFile:         o   => ipcRenderer.invoke('pick-file', o),
  minimize:         ()  => ipcRenderer.send('minimize'),
  maximize:         ()  => ipcRenderer.send('maximize'),
  hideToTray:       ()  => ipcRenderer.send('hide-to-tray'),
  close:            ()  => ipcRenderer.send('close'),
  onProgress:       cb  => ipcRenderer.on('download-progress', (_, d) => cb(d)),
  onUpdateProgress: cb  => ipcRenderer.on('update-progress', (_, d) => cb(d)),
  getFileBase64:    p   => ipcRenderer.invoke('get-file-base64', p),
  offAll:           ()  => {
    ipcRenderer.removeAllListeners('download-progress')
    ipcRenderer.removeAllListeners('update-progress')
  }
})
