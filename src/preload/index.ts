// The bridge: one object on `window.mail`, one ipcRenderer.invoke per method.
// Built into one self-contained CommonJS file: a sandboxed preload can require only `electron`.
import { contextBridge, ipcRenderer } from 'electron';
import { CHANNEL, DEV_BLOCKED, DEV_DROP, DEV_FLAG, DEV_HIDE, DEV_PICK, DEV_REMOTE_FETCHES, type MailApi, type MailEvent, type PaperEvent } from '../shared/ipc.ts';

const mail: MailApi = {
  accounts: () => ipcRenderer.invoke(CHANNEL.accounts),
  discover: (address, request) => ipcRenderer.invoke(CHANNEL.discover, address, request),
  signIn: (input, request) => ipcRenderer.invoke(CHANNEL.signIn, input, request),
  signInWithBrowser: (input, request) => ipcRenderer.invoke(CHANNEL.signInWithBrowser, input, request),
  reopenBrowser: (request) => ipcRenderer.invoke(CHANNEL.reopenBrowser, request),
  removeAccount: (id) => ipcRenderer.invoke(CHANNEL.removeAccount, id),
  inbox: (id, request) => ipcRenderer.invoke(CHANNEL.inbox, id, request),
  body: (id, ref, request) => ipcRenderer.invoke(CHANNEL.body, id, ref, request),
  markSeen: (id, ref) => ipcRenderer.invoke(CHANNEL.markSeen, id, ref),
  picture: (id, ref, part, request) => ipcRenderer.invoke(CHANNEL.picture, id, ref, part, request),
  remotePicture: (url, request) => ipcRenderer.invoke(CHANNEL.remotePicture, url, request),
  cancel: (request) => ipcRenderer.invoke(CHANNEL.cancel, request),
  openLink: (url) => ipcRenderer.invoke(CHANNEL.openLink, url),
  papers: () => ipcRenderer.invoke(CHANNEL.papers),
  savePaper: (input) => ipcRenderer.invoke(CHANNEL.savePaper, input),
  discardPaper: (id) => ipcRenderer.invoke(CHANNEL.discardPaper, id),
  seal: (id, leavesAt) => ipcRenderer.invoke(CHANNEL.seal, id, leavesAt),
  takeBack: (id) => ipcRenderer.invoke(CHANNEL.takeBack, id),
  send: (id) => ipcRenderer.invoke(CHANNEL.send, id),
  // the page gets the event only, never ipcRenderer's own event object
  onPaper: (listener) => void ipcRenderer.on(CHANNEL.onPaper, (_event, paper: PaperEvent) => listener(paper)),
  outgoing: (id) => ipcRenderer.invoke(CHANNEL.outgoing, id),
  saveOutgoing: (id, server, request) => ipcRenderer.invoke(CHANNEL.saveOutgoing, id, server, request),
  setName: (id, name) => ipcRenderer.invoke(CHANNEL.setName, id, name),
  onMail: (listener) => void ipcRenderer.on(CHANNEL.onMail, (_event, mail: MailEvent) => listener(mail)),
  announce: (id, letters) => ipcRenderer.invoke(CHANNEL.announce, id, letters),
  letters: (id, box, before, request) => ipcRenderer.invoke(CHANNEL.letters, id, box, before, request),
  move: (id, ref, to, request) => ipcRenderer.invoke(CHANNEL.move, id, ref, to, request),
  confirmFolder: (id, box, request) => ipcRenderer.invoke(CHANNEL.confirmFolder, id, box, request),
  saveAttachment: (id, ref, part, request) => ipcRenderer.invoke(CHANNEL.saveAttachment, id, ref, part, request),
  openSaved: (id) => ipcRenderer.invoke(CHANNEL.openSaved, id),
  showSaved: (id) => ipcRenderer.invoke(CHANNEL.showSaved, id),
  chooseEnclosures: (paper) => ipcRenderer.invoke(CHANNEL.chooseEnclosures, paper),
  encloseBytes: (paper, name, data) => ipcRenderer.invoke(CHANNEL.encloseBytes, paper, name, data),
  encloseParts: (paper, id, ref, parts, request) => ipcRenderer.invoke(CHANNEL.encloseParts, paper, id, ref, parts, request),
  unenclose: (paper, enclosure) => ipcRenderer.invoke(CHANNEL.unenclose, paper, enclosure),
};

contextBridge.exposeInMainWorld('mail', mail);

if (process.argv.includes(DEV_FLAG)) {
  contextBridge.exposeInMainWorld('scriptoriumDev', {
    blocked: (): Promise<number> => ipcRenderer.invoke(DEV_BLOCKED),
    remoteFetches: (): Promise<number> => ipcRenderer.invoke(DEV_REMOTE_FETCHES),
    hide: (seconds: number): Promise<void> => ipcRenderer.invoke(DEV_HIDE, seconds),
    pick: (paths: string[]): Promise<void> => ipcRenderer.invoke(DEV_PICK, paths),
    drop: (paths: string[]): Promise<void> => ipcRenderer.invoke(DEV_DROP, paths),
  });
}
