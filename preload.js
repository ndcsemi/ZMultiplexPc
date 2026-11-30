const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  info: () => ipcRenderer.invoke('info'),
  list: () => ipcRenderer.invoke('list'),
  status: () => ipcRenderer.invoke('status'),
  add: (name) => ipcRenderer.invoke('add', name),
  importOld: (list) => ipcRenderer.invoke('import-old', list),
  open: (id) => ipcRenderer.invoke('open', id),
  openMain: () => ipcRenderer.invoke('open-main'),
  rename: (id, name) => ipcRenderer.invoke('rename', id, name),
  reorder: (ids) => ipcRenderer.invoke('reorder', ids),
  repair: (id) => ipcRenderer.invoke('repair', id),
  remove: (id) => ipcRenderer.invoke('remove', id),
  updateZalo: () => ipcRenderer.invoke('update-zalo'),
  pickAvatar: (id) => ipcRenderer.invoke('pick-avatar', id),
  setAvatarFile: (id, file) => ipcRenderer.invoke('set-avatar-file', id, file),
  clearAvatar: (id) => ipcRenderer.invoke('clear-avatar', id),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  openExternal: (url) => ipcRenderer.invoke('open-external', url)
});
