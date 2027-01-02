// The relay's live connection, for things its simple lookups leave out.
import type { Gear, LiveCraft, Planted, Stack } from '../shared/model.ts';
import { fields, isExact, isWhole, list } from '../shared/unchecked.ts';
import type { NameOf } from './shape.ts';

export type Row = Record<string, unknown>;
/** The only tables the app asks for. Anything else in an answer is ignored. */
const TABLES = ['equipment_state', 'equipment_preset_state', 'passive_craft_state', 'knowledge_secondary_state', 'placeable_state', 'placeable_growth_timer'] as const;
/** Rows by table name. */
export type Tables = Partial<Record<(typeof TABLES)[number], Row[]>>;
interface Sent { table_name: string; updates: { inserts: string[] }[] }
/** What the relay should send. Anything else fails while it's being read, and counts as a lost connection. */
interface Message { IdentityToken?: unknown; InitialSubscription?: { database_update: { tables: Sent[] } } }
/** Keeps answering until the returned function is called. */
export type Listen = (region: number, queries: string[], answer: (tables: Tables) => void) => () => void;

/** 64-bit numbers become text while parsing. As plain numbers they would be silently corrupted. */
export const parseRow = (text: string): Row => JSON.parse(text, ((_key: string, value: unknown, context: { source?: string }) =>
  typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value) ? context.source : value) as (key: string, value: unknown) => unknown) as Row;

type Socket = Pick<WebSocket, 'send' | 'close' | 'onmessage' | 'onerror' | 'onclose'>;
const connect = (url: string): Socket => new WebSocket(url, 'v1.json.spacetimedb');

/** Several changes often come at once, so wait a moment and ask about them together. */
const TOGETHER_MS = 300;
const ANSWER_MS = 8000;
/** A connection can die without saying so. Asking now and then finds out. */
const CHECK_MS = 5 * 60_000;
const RETRY_MS = 30_000;
const SLOWEST_MS = 5 * 60_000;

/**
 * Keeps one connection open, and asks again after every change. Changes themselves arrive as bare lists
 * without column names, but asking again always gives complete, labelled rows.
 * Follows https://relay.bitcraftsync.app/tutorial/connect.html: each region has its own port, and the relay speaks first.
 */
export const createListen = (open = connect, host = 'wss://relay.bitcraftsync.app'): Listen => (region, queries, answer) => {
  let ws: Socket | null = null, stopped = false, greeted = false, failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined, waiting: ReturnType<typeof setTimeout> | undefined;
  const again = (ms: number) => { clearTimeout(timer); timer = setTimeout(ask, ms); };
  const expect = () => { clearTimeout(waiting); waiting = setTimeout(() => lost('took too long'), ANSWER_MS); };
  function ask() {
    expect();
    ws?.send(JSON.stringify({ Subscribe: { query_strings: queries, request_id: 1 } }));
  }
  function lost(why: string) {
    if (stopped || !ws) return;
    console.warn(`Live connection ${why}`);
    hangUp();
    timer = setTimeout(start, Math.min(SLOWEST_MS, RETRY_MS * 2 ** failures++));
  }
  function hangUp() {
    const old = ws;
    ws = null;
    clearTimeout(timer);
    clearTimeout(waiting);
    old?.close();
  }
  function start() {
    greeted = false;
    const mine = ws = open(`${host}:${3000 + region}/v1/database/idc-${region}/subscribe?compression=None`);
    expect();
    mine.onerror = () => { if (ws === mine) lost('failed'); };
    mine.onclose = () => { if (ws === mine) lost('closed'); };
    mine.onmessage = (e) => {
      if (ws !== mine) return;
      try {
        const message = JSON.parse(String(e.data)) as Message;
        if (message.IdentityToken) {
          greeted = true;
          ask();
        } else if (message.InitialSubscription) {
          const sent = message.InitialSubscription.database_update.tables, found: Tables = {};
          // Names come from our own list, never from the answer: one like "__proto__" would clash with JavaScript's own.
          for (const name of TABLES) {
            const parts = sent.filter((t) => t.table_name === name);
            if (parts.length) found[name] = parts.flatMap((t) => t.updates.flatMap((u) => u.inserts.map(parseRow)));
          }
          clearTimeout(waiting);
          failures = 0;
          again(CHECK_MS);
          answer(found);
        } else if (greeted) again(TOGETHER_MS);
      } catch {
        lost('sent an unexpected answer');
      }
    };
  }
  start();
  return () => { stopped = true; hangUp(); };
};

/** Tools and charms on the Professions tab share a list with the equipment, from this slot on. They aren't part of a preset. */
const PROFESSIONS = 14;

function toGear(slots: unknown, nameOf: NameOf, professions = false): Stack[] {
  if (!Array.isArray(slots)) throw new Error('Live connection sent unexpected equipment');
  // Each slot is [item, [slot number, []]], and an item is [0, [id, amount, ...]] or [1, []] when empty.
  return slots.flatMap((entry) => {
    const [item, slot] = list(entry), [at] = list(slot), [kind, stack] = list(item);
    if (!isWhole(at)) throw new Error('Live connection sent unexpected equipment');
    if (at >= PROFESSIONS !== professions) return [];
    if (kind === 1) return [];
    const [id, quantity] = list(stack);
    if (kind !== 0 || !isExact(id) || !isExact(quantity)) throw new Error('Live connection sent unexpected equipment');
    return [{ type: 'Item' as const, id, name: nameOf('Item', id), quantity }];
  });
}

/** The first set is what the game keeps outside its presets. You're wearing it when no preset is active. */
export function toGearSets(tables: Tables, nameOf: NameOf): Gear[] {
  const [base] = tables.equipment_state ?? [];
  if (!base) throw new Error('Live connection sent no equipment');
  const presets = [...(tables.equipment_preset_state ?? [])].sort((a, b) => Number(a.index) - Number(b.index));
  return [
    { wearing: !presets.some((p) => p.active === true), items: toGear(base.equipment_slots, nameOf) },
    ...presets.map((p) => ({ wearing: p.active === true, items: toGear(p.equipment_slots, nameOf) })),
  ];
}

/** These stay on whichever preset you're wearing. */
export const toProfessions = (tables: Tables, nameOf: NameOf): Stack[] => toGear(tables.equipment_state?.[0]?.equipment_slots, nameOf, true);

const STATES = ['queued', 'going', 'done'] as const;
/** Crafts that run by themselves, by ID. The simple lookup doesn't say when they started. */
export const toLiveCrafts = (rows: Row[]): Record<string, LiveCraft> => Object.fromEntries(rows.map((r) => {
  const state = STATES[(r.status as [number])?.[0]], micros = Number((r.timestamp as Record<string, unknown>)?.__timestamp_micros_since_unix_epoch__);
  if (!state || !Number.isFinite(micros)) throw new Error('Live connection sent an unexpected craft');
  return [String(r.entity_id), { state, at: Math.round(micros / 1000) }];
}));

const LEARNED = 2;
/** What the player has learned, by number. Null when that isn't known, which never means they've learned nothing. */
export function toLearned([row]: Row[] = []): number[] | null {
  // Each entry is [number, [state, []]]. Things that have only been found have a lower state.
  const entries = row?.entries as [number, [number, unknown]][] | undefined;
  if (!Array.isArray(entries) || !entries.every((e) => Number.isInteger(e?.[0]) && Number.isInteger(e[1]?.[0]))) return null;
  return entries.filter(([, [state]]) => state === LEARNED).map(([id]) => id);
}

/** A time arrives as [1, {…}], where 1 means it's a moment and not a length of time. */
function momentOf(x: unknown): number | null {
  const [kind, at] = list(x), micros = Number(fields(at).__timestamp_micros_since_unix_epoch__ ?? NaN);
  return kind === 1 && Number.isFinite(micros) ? Math.round(micros / 1000) : null;
}
/** Everything you've put down in the world. Only what's still growing has a timer. Null when it isn't known, which never means there's nothing. */
export function toPlanted({ placeable_state: placed, placeable_growth_timer: timers = [] }: Tables): Planted[] | null {
  if (!placed) return null;
  const until = new Map(timers.map((t) => [String(t.entity_id), momentOf(t.scheduled_at)]));
  return placed.flatMap((p) => (isExact(p.placeable_id) ? [{ id: String(p.entity_id), what: p.placeable_id, until: until.get(String(p.entity_id)) ?? null }] : []));
}

export const liveQueries = (playerId: string) => [
  `SELECT * FROM equipment_state WHERE entity_id = ${playerId}`,
  `SELECT * FROM equipment_preset_state WHERE player_entity_id = ${playerId}`,
  `SELECT * FROM passive_craft_state WHERE owner_entity_id = ${playerId}`,
  `SELECT * FROM knowledge_secondary_state WHERE entity_id = ${playerId}`,
  `SELECT * FROM placeable_state WHERE owner_entity_id = ${playerId}`,
  `SELECT t.* FROM placeable_growth_timer t JOIN placeable_state p ON t.entity_id = p.entity_id WHERE p.owner_entity_id = ${playerId}`,
];
