// YB Dashboard desktop: the only thing the web page gets from the app.
// signIn() asks the main process to do Google sign-in in the user's normal
// browser (Google blocks sign-in inside app windows) and returns the tokens.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ybDesktop', {
  isDesktop: true,
  signIn: () => ipcRenderer.invoke('yb-signin')
});
