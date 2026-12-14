// Which folder a box means. Pure: from what the server listed and what the user agreed to.
import type { Box, FolderState } from '../shared/ipc.ts';
import type { AgreedFolders } from './accounts.ts';
import type { Folders } from './imap.ts';

const PLAIN_NAME = { kept: 'Archive', burned: 'Trash' } as const;

/**
 * The path of a box, or null while the user has not agreed to one. A folder the server flagged is
 * used at once; one found by its name, or none, waits for the user. A stored path the server no
 * longer lists does not count.
 */
export function folderPath(box: Box, found: Folders, agreed: AgreedFolders): string | null {
  if (box === 'inbox') return 'INBOX';
  const stored = agreed[box];
  if (stored !== undefined && found.paths.has(stored)) return stored;
  const candidate = found[box];
  return candidate?.byServer ? candidate.path : null;
}

/** What the page shows for a box: ready, or the folder to ask about. */
export function folderState(box: 'kept' | 'burned', found: Folders, agreed: AgreedFolders): FolderState {
  if (folderPath(box, found, agreed) !== null) return { state: 'ready' };
  const candidate = found[box];
  if (candidate) return { state: 'ask', path: candidate.path, exists: true };
  const path = PLAIN_NAME[box];
  return { state: 'ask', path, exists: found.paths.has(path) };
}
