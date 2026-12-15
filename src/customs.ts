// What the user chose (the rounds, the notification, the candle, the important senders) and what the
// courier must remember (the delivery mark per account). Parsed at the boundary: a missing or
// malformed value gives the defaults. The storage is passed in, so node --test runs this file.
import type { Delivered, Schedule } from './courier.ts'; // .ts: node --test reads this file too

export type RoundsChoice = 'half-minute' | 'four' | 'two' | 'as-they-come';
export const ROUNDS: Record<RoundsChoice, Schedule | null> = {
  'half-minute': { every: 30_000 },
  four: [8, 12, 16, 20],
  two: [9, 17],
  'as-they-come': null,
};
export const CANDLE_MINUTES = [15, 25, 45, 60, 90] as const;
export type CandleMinutes = (typeof CANDLE_MINUTES)[number];
export const IMPORTANT_MAX = 200;
const EARLY_MAX = 200;
export interface Customs {
  rounds: RoundsChoice;
  notify: boolean;
  candleMinutes: CandleMinutes;
  /** Lower-case addresses. */
  important: string[];
}
export const DEFAULT_CUSTOMS: Customs = { rounds: 'half-minute', notify: true, candleMinutes: 25, important: [] };

export type Store = Pick<Storage, 'getItem' | 'setItem'>;
const CUSTOMS_KEY = 'scriptorium.customs';
const COURIER_KEY = 'scriptorium.courier';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isUid = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

function parse(store: Store, key: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(store.getItem(key) ?? 'null');
    return isRecord(value) && value['v'] === 1 ? value : null;
  } catch {
    return null;
  }
}

/** Each field on its own: one bad field falls back alone. */
export function readCustoms(store: Store): Customs {
  const v = parse(store, CUSTOMS_KEY);
  if (!v) return { ...DEFAULT_CUSTOMS, important: [] };
  const rounds = typeof v['rounds'] === 'string' && v['rounds'] in ROUNDS ? (v['rounds'] as RoundsChoice) : DEFAULT_CUSTOMS.rounds;
  const minutes = CANDLE_MINUTES.find((m) => m === v['candleMinutes']) ?? DEFAULT_CUSTOMS.candleMinutes;
  const important = Array.isArray(v['important']) ? cleanAddresses(v['important']) : [];
  return { rounds, notify: typeof v['notify'] === 'boolean' ? v['notify'] : DEFAULT_CUSTOMS.notify, candleMinutes: minutes, important };
}

function cleanAddresses(list: readonly unknown[]): string[] {
  const found = list.filter((a): a is string => typeof a === 'string' && a.includes('@') && a.length <= 254).map((a) => a.trim().toLowerCase());
  return [...new Set(found)].slice(0, IMPORTANT_MAX);
}

export function writeCustoms(store: Store, customs: Customs): void {
  store.setItem(CUSTOMS_KEY, JSON.stringify({ v: 1, ...customs }));
}

/** One more important sender, or one fewer. A full list takes no more. */
export function withImportant(customs: Customs, address: string, on: boolean): Customs {
  const a = address.trim().toLowerCase();
  const rest = customs.important.filter((x) => x !== a);
  return { ...customs, important: on ? cleanAddresses([...customs.important, a]) : rest };
}

function readMarks(store: Store): Record<string, Delivered> {
  const v = parse(store, COURIER_KEY);
  const accounts = v && isRecord(v['accounts']) ? v['accounts'] : {};
  const marks: Record<string, Delivered> = {};
  for (const [id, m] of Object.entries(accounts)) {
    if (!isRecord(m) || typeof m['uidValidity'] !== 'string' || !isUid(m['next']) || typeof m['roundDone'] !== 'number') continue;
    const early = Array.isArray(m['early']) ? m['early'].filter(isUid).slice(-EARLY_MAX) : [];
    marks[id] = { uidValidity: m['uidValidity'], next: m['next'], early, roundDone: m['roundDone'] };
  }
  return marks;
}

export function readDelivered(store: Store, account: string): Delivered | null {
  return readMarks(store)[account] ?? null;
}

/** Stores the account's mark, or removes it with null. */
export function writeDelivered(store: Store, account: string, mark: Delivered | null): void {
  const { [account]: _gone, ...others } = readMarks(store);
  store.setItem(COURIER_KEY, JSON.stringify({ v: 1, accounts: mark ? { ...others, [account]: mark } : others }));
}

/** The settings in use: read once, saved on every change, and told to whoever listens. */
export interface CustomsHolder {
  readonly get: () => Customs;
  readonly set: (next: Customs) => void;
  readonly onChange: (listener: () => void) => void;
}

export function holdCustoms(store: Store): CustomsHolder {
  let customs = readCustoms(store);
  const listeners: (() => void)[] = [];
  return {
    get: () => customs,
    set: (next) => {
      customs = next;
      writeCustoms(store, next);
      for (const l of listeners) l();
    },
    onChange: (listener) => void listeners.push(listener),
  };
}
