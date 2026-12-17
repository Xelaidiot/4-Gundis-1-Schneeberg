/** Schmale, sichere Brücke zwischen Spiel (Renderer) und Desktop-App. */
const { contextBridge, ipcRenderer } = require('electron');

const info = ipcRenderer.sendSync('desktop:info');

contextBridge.exposeInMainWorld('scheebergDesktop', {
  version: info.version,
  platform: info.platform,
  defaultServer: info.defaultServer,
  port: info.port,
  onInvite: (cb) => ipcRenderer.on('desktop:invite', (_e, code) => cb(code)),
  pendingInvite: () => ipcRenderer.invoke('desktop:pendingInvite'),
  serverStatus: () => ipcRenderer.invoke('desktop:serverStatus'),
  findServer: (code) => ipcRenderer.invoke('desktop:findServer', code),
  checkUpdate: () => ipcRenderer.invoke('desktop:checkUpdate'),
  installUpdate: () => ipcRenderer.invoke('desktop:installUpdate'),
  onUpdate: (cb) => ipcRenderer.on('desktop:update', (_e, u) => cb(u)),
  onUpdateProgress: (cb) => ipcRenderer.on('desktop:updateProgress', (_e, p) => cb(p)),
  openExternal: (url) => ipcRenderer.send('desktop:openExternal', url),
  quit: () => ipcRenderer.send('desktop:quit'),
});
