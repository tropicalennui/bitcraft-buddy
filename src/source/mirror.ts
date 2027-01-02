// The relay's live connection. It keeps a copy of the rows we ask for, and keeps that up to date with each change.
import { fields, list } from '../shared/unchecked.ts';

export type Row = Record<string, unknown>;
/** The only tables the app asks for, and what tells their rows apart. Anything else in an answer is ignored. */
const TABLES = {
  equipment_state: 'entity_id', experience_state: 'entity_id', equipment_preset_state: 'entity_id', passive_craft_state: 'entity_id', progressive_action_state: 'entity_id',
  knowledge_secondary_state: 'entity_id', placeable_state: 'entity_id', placeable_growth_timer: 'entity_id', signed_in_player_state: 'entity_id',
  inventory_state: 'entity_id', deployable_collectible_state: 'deployable_entity_id', deployable_state_v2: 'entity_id',
  claim_state: 'entity_id', building_state: 'entity_id', building_nickname_state: 'entity_id', dimension_description_state: 'entity_id',
  user_region_state: 'identity', player_housing_state: 'entity_id',
} as const;
type Name = keyof typeof TABLES;
const NAMES = Object.keys(TABLES) as Name[];
/** Rows by table name. */
export type Tables = Partial<Record<Name, Row[]>>;
interface Sent { table_name: string; updates: { deletes?: string[]; inserts?: string[] }[] }
/** What the relay should send. Anything else fails while it's being read, and counts as a lost connection. */
interface Message {
  IdentityToken?: unknown; InitialSubscription?: { database_update: { tables: Sent[] } };
  TransactionUpdate?: { status?: { Committed?: { tables: Sent[] } } };
}
/**
 * Keeps one connection open until the returned function is called. `ask` gets what's known so far, because some questions depend on earlier answers.
 * `report` hears about every change once all the questions are answered, and null when the connection is lost.
 */
export type Watch = (region: number, ask: (known: Tables) => string[], report: (tables: Tables | null) => void) => () => void;
/** The relay's database for things that aren't in any one region. */
export const GLOBAL = 0;

/** 64-bit numbers become text while parsing. As plain numbers they would be silently corrupted. */
export const parseRow = (text: string): unknown => JSON.parse(text, ((_key: string, value: unknown, context: { source?: string }) =>
  typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value) ? context.source : value) as (key: string, value: unknown) => unknown);
/** Some values come wrapped, as `{ name: value }` in an answer and `[value]` in a change. */
export const unwrap = (x: unknown): unknown => (typeof x === 'object' && x !== null ? Object.values(x)[0] : x);

/** One table's rows. Two questions can find the same row, so each is counted, and goes when nothing finds it any more. */
function createTable(key: string) {
  const rows = new Map<string, { row: Row; count: number }>();
  let columns: string[] | null = null;
  const put = (row: Row) => {
    const id = String(unwrap(row[key]));
    rows.set(id, { row, count: (rows.get(id)?.count ?? 0) + 1 });
  };
  /** A change has no column names, but its values are in the same order as in an answer. */
  function named(text: string): Row {
    const values = list(parseRow(text));
    if (!columns || values.length !== columns.length) throw new Error('unknown columns');
    return Object.fromEntries(columns.map((name, i) => [name, values[i]]));
  }
  return {
    rows: () => [...rows.values()].map((r) => r.row),
    answer(texts: string[]) {
      rows.clear();
      for (const text of texts) {
        const row = fields(parseRow(text));
        if (!(key in row)) throw new Error('missing key');
        columns = Object.keys(row);
        put(row);
      }
    },
    /** What's gone first, then what's new, because a changed row is sent as both. */
    change(gone: string[], fresh: string[]) {
      for (const text of gone) {
        const id = String(unwrap(named(text)[key])), old = rows.get(id);
        if (!old) throw new Error('unknown row');
        if (old.count > 1) old.count--;
        else rows.delete(id);
      }
      for (const text of fresh) put(named(text));
    },
  };
}

/** Keeps every table together. */
function createCopy() {
  const all = new Map(NAMES.map((name) => [name, createTable(TABLES[name])]));
  let sentNames = new Set<Name>();
  const each = (sent: Sent[], use: (table: ReturnType<typeof createTable>, parts: Sent['updates'], name: Name) => void) => {
    // Names come from our own list, never from the answer: one like "__proto__" would clash with JavaScript's own.
    for (const [name, table] of all) {
      const parts = sent.filter((t) => t.table_name === name);
      if (parts.length) use(table, parts.flatMap((t) => t.updates), name);
    }
  };
  return {
    answer(sent: Sent[]) {
      sentNames = new Set();
      for (const table of all.values()) table.answer([]);
      each(sent, (table, parts, name) => { sentNames.add(name); table.answer(parts.flatMap((u) => u.inserts ?? [])); });
    },
    /** False when it couldn't be read, such as the first row of a table that was empty. Then the only way to know is to ask again. */
    change(sent: Sent[]): boolean {
      try {
        each(sent, (table, parts, name) => { sentNames.add(name); table.change(parts.flatMap((u) => u.deletes ?? []), parts.flatMap((u) => u.inserts ?? [])); });
        return true;
      } catch {
        return false;
      }
    },
    /** A table that wasn't sent is left out, which isn't the same as empty. */
    tables: (): Tables => Object.fromEntries([...sentNames].map((name) => [name, all.get(name)!.rows()])),
  };
}

type Socket = Pick<WebSocket, 'send' | 'close' | 'onmessage' | 'onerror' | 'onclose'>;
const connect = (url: string): Socket => new WebSocket(url, 'v1.json.spacetimedb');

/** When a change can't be read, several often come at once, so wait a moment and ask about them together. */
const TOGETHER_MS = 300;
/** After this long without one, the next starts from the shortest wait again. */
const CALM_MS = 60_000;
const ANSWER_MS = 15_000;
/** A connection can die without saying so. Asking now and then finds out, and catches anything missed. */
const CHECK_MS = 5 * 60_000;
const RETRY_MS = 30_000;
const SLOWEST_MS = 5 * 60_000;
/** Each answer can lead to more questions, such as which rooms a house has. It never takes more than this. */
const MOST_ROUNDS = 5;

/** Follows https://relay.bitcraftsync.app/tutorial/connect.html: each region has its own port, and the relay speaks first. */
export const createWatch = (open = connect, host = 'wss://relay.bitcraftsync.app'): Watch => (region, ask, report) => {
  let ws: Socket | null = null, stopped = false, failures = 0, rounds = 0, asked = '', settled = false, odd = 0, oddAt = 0;
  let copy = createCopy();
  let timer: ReturnType<typeof setTimeout> | undefined, waiting: ReturnType<typeof setTimeout> | undefined;
  const again = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => send(ask(copy.tables())), ms); };
  function send(questions: string[]) {
    clearTimeout(waiting);
    waiting = setTimeout(() => lost('took too long'), ANSWER_MS);
    asked = questions.join('\n');
    settled = false;
    ws?.send(JSON.stringify({ Subscribe: { query_strings: questions, request_id: 1 } }));
  }
  function lost(why: string) {
    if (stopped || !ws) return;
    console.warn(`Live connection ${why}`);
    hangUp();
    timer = setTimeout(start, Math.min(SLOWEST_MS, RETRY_MS * 2 ** failures++));
    report(null);
  }
  function hangUp() {
    const old = ws;
    ws = null;
    clearTimeout(timer);
    clearTimeout(waiting);
    old?.close();
  }
  function answered(sent: Sent[]) {
    clearTimeout(waiting);
    copy.answer(sent);
    const known = copy.tables(), questions = ask(known);
    if (questions.join('\n') !== asked) {
      if (++rounds > MOST_ROUNDS) throw new Error('too many questions');
      send(questions);
      return;
    }
    rounds = failures = 0;
    settled = true;
    again(CHECK_MS);
    report(known);
  }
  function changed(sent: Sent[]) {
    if (!sent.length) return;
    const read = copy.change(sent);
    // While a question is out, or about to be, its answer will have this change in it too.
    if (!settled) return;
    const known = copy.tables();
    if (read && ask(known).join('\n') === asked) { report(known); return; }
    settled = false;
    again(read ? TOGETHER_MS : oddWait());
  }
  /** Changes that can't be read should be rare. If they keep coming, each wait is twice as long, so the relay isn't asked for everything over and over. */
  function oddWait() {
    odd = Date.now() - oddAt > CALM_MS ? 0 : odd + 1;
    oddAt = Date.now();
    return Math.min(RETRY_MS, TOGETHER_MS * 2 ** odd);
  }
  function start() {
    copy = createCopy();
    rounds = 0;
    settled = false;
    const mine = ws = open(`${host}:${3000 + region}/v1/database/idc-${region === GLOBAL ? 'global' : region}/subscribe?compression=None`);
    waiting = setTimeout(() => lost('took too long'), ANSWER_MS);
    mine.onerror = () => { if (ws === mine) lost('failed'); };
    mine.onclose = () => { if (ws === mine) lost('closed'); };
    mine.onmessage = (e) => {
      if (ws !== mine) return;
      try {
        const message = JSON.parse(String(e.data)) as Message;
        if (message.IdentityToken) send(ask({}));
        else if (message.InitialSubscription) answered(message.InitialSubscription.database_update.tables);
        else if (message.TransactionUpdate) changed(message.TransactionUpdate.status?.Committed?.tables ?? []);
      } catch {
        lost('sent an unexpected answer');
      }
    };
  }
  start();
  return () => { stopped = true; hangUp(); };
};
