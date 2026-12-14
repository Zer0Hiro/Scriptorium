// The bridge: one object on `window.mail`, one ipcRenderer.invoke per method.
// Built into one self-contained CommonJS file: a sandboxed preload can require only `electron`.
import { contextBridge, ipcRenderer } from 'electron';
import { CHANNEL, DEV_BLOCKED, DEV_FLAG, type MailApi } from '../shared/ipc.ts';

const mail: MailApi = {
  accounts: () => ipcRenderer.invoke(CHANNEL.accounts),
  discover: (address, request) => ipcRenderer.invoke(CHANNEL.discover, address, request),
  signIn: (input, request) => ipcRenderer.invoke(CHANNEL.signIn, input, request),
  removeAccount: (id) => ipcRenderer.invoke(CHANNEL.removeAccount, id),
  inbox: (id, request) => ipcRenderer.invoke(CHANNEL.inbox, id, request),
  body: (id, ref, request) => ipcRenderer.invoke(CHANNEL.body, id, ref, request),
  markSeen: (id, ref) => ipcRenderer.invoke(CHANNEL.markSeen, id, ref),
  cancel: (request) => ipcRenderer.invoke(CHANNEL.cancel, request),
  openLink: (url) => ipcRenderer.invoke(CHANNEL.openLink, url),
};

contextBridge.exposeInMainWorld('mail', mail);

if (process.argv.includes(DEV_FLAG)) {
  contextBridge.exposeInMainWorld('scriptoriumDev', {
    blocked: (): Promise<number> => ipcRenderer.invoke(DEV_BLOCKED),
  });
}
