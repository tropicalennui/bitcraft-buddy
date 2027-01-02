// Follows one player on the live connection: which region they're in, then everything of theirs there.
import type { Claim, Live, Player, Snapshot } from '../shared/model.ts';
import { isWhole } from '../shared/unchecked.ts';
import { liveQueries, toGearSets, toLearned, toLiveCrafts, toPlanted, toProfessions } from './live.ts';
import { GLOBAL, type Tables, type Watch } from './mirror.ts';
import { toBanks, toCarried, rowsOf, toClaimStores, toHouse, toLevels, toStarted, type Facts } from './rows.ts';

/** However much is happening, the screens never change more often than this. */
export const SHOW_MS = 1000;

export interface News { snapshot: Snapshot; live: Live }
interface House { region: number; network: string }

/** The player's ID is checked when it's saved and when it's read, so it's always only digits. */
export const whereQueries = (id: string) => [
  `SELECT r.* FROM user_region_state r JOIN user_state u ON r.identity = u.identity WHERE u.entity_id = ${id}`,
  `SELECT * FROM player_housing_state WHERE entity_id = ${id}`,
];
const bankQueries = (id: string) => [`SELECT * FROM inventory_state WHERE player_owner_entity_id = ${id}`];
const carriedQueries = (id: string) => [
  ...liveQueries(id),
  `SELECT * FROM signed_in_player_state WHERE entity_id = ${id}`,
  `SELECT * FROM experience_state WHERE entity_id = ${id}`,
  `SELECT * FROM inventory_state WHERE owner_entity_id = ${id}`,
  `SELECT * FROM deployable_collectible_state WHERE owner_entity_id = ${id}`,
  `SELECT * FROM deployable_state_v2 WHERE owner_id = ${id}`,
  `SELECT i.* FROM inventory_state i JOIN deployable_collectible_state c ON i.owner_entity_id = c.deployable_entity_id WHERE c.owner_entity_id = ${id}`,
  `SELECT * FROM progressive_action_state WHERE owner_entity_id = ${id}`,
  ...['passive_craft_state', 'progressive_action_state'].map((t) => `SELECT b.* FROM building_state b JOIN ${t} c ON b.entity_id = c.building_entity_id WHERE c.owner_entity_id = ${id}`),
];
/** Members' own stashes are in the claim's buildings too. They're private, so they're never asked for. */
const claimQueries = (id: string) => [
  `SELECT * FROM claim_state WHERE entity_id = ${id}`,
  `SELECT * FROM building_state WHERE claim_entity_id = ${id}`,
  `SELECT i.* FROM inventory_state i JOIN building_state b ON i.owner_entity_id = b.entity_id WHERE b.claim_entity_id = ${id} AND i.player_owner_entity_id = 0`,
  `SELECT n.* FROM building_nickname_state n JOIN building_state b ON n.entity_id = b.entity_id WHERE b.claim_entity_id = ${id}`,
];
/** A house's rooms have to be known before what's in them can be asked for. */
function houseQueries({ network }: House, known: Tables): string[] {
  const rooms = (known.dimension_description_state ?? []).map((d) => d.dimension_id).filter(isWhole).sort((a, b) => a - b);
  return [
    `SELECT * FROM dimension_description_state WHERE dimension_network_entity_id = ${network}`,
    ...rooms.flatMap((room) => [['building_state', 'entity_id'], ['inventory_state', 'owner_entity_id'], ['building_nickname_state', 'entity_id']]
      .map(([table, key]) => `SELECT x.* FROM ${table} x JOIN location_state l ON x.${key} = l.entity_id WHERE l.dimension = ${room}`)),
  ];
}

/** Trying again after something failed, when nothing else changes. */
const AGAIN_MS = 30_000;

const digits = (x: unknown): string | null => (/^\d{1,20}$/.test(String(x)) ? String(x) : null);
/** `last` is the region they were last in, for when the relay doesn't say. `house` is null when there isn't one. */
function toWhere(tables: Tables, last: number | null): { region: number | null; house: House | null } {
  const region = tables.user_region_state?.[0]?.region_id, [home] = rowsOf(tables, 'player_housing_state');
  if (!home) return { region: isWhole(region) ? region : last, house: null };
  const network = digits(home.network_entity_id);
  if (!network || !isWhole(home.region_index)) throw new Error('Live connection sent an unexpected house');
  return { region: isWhole(region) ? region : last, house: { region: home.region_index, network } };
}

export interface Extras {
  /** What's known from the game data. It calls back once there's more. */
  facts: (fresh?: () => void) => Promise<Facts>;
  /** Says which of these claims are really gone. Fails when that can't be told. */
  gone: (claims: string[], region: number) => Promise<string[]>;
}

/** `heard` gets everything whenever something changes, and null when the live connection can't say. */
export function createFollow(watch: Watch, { facts, gone }: Extras) {
  return (player: Player, claims: Claim[], heard: (news: News | null) => void): (() => void) => {
    let on = true, where: ReturnType<typeof toWhere> | null = null, here: Tables | null = null, away: Tables | null = null;
    const stops: (() => void)[] = [];
    let following = '', shown = 0, timer: ReturnType<typeof setTimeout> | undefined, retry: ReturnType<typeof setTimeout> | undefined;
    let busy = false, more = false;

    function tune() {
      const { region, house } = where!, want = JSON.stringify(where);
      if (want === following) return;
      following = want;
      for (const stop of stops.splice(0)) stop();
      here = away = null;
      if (region === null) { heard(null); return; }
      const near = claims.filter((c) => c.region === null || c.region === region), home = house?.region === region ? house : null;
      stops.push(watch(region, (known) => [...carriedQueries(player.id), ...bankQueries(player.id), ...near.flatMap((c) => claimQueries(c.id)), ...(home ? houseQueries(home, known) : [])], (tables) => {
        here = tables;
        hear(tables);
      }));
      if (house && !home) {
        stops.push(watch(house.region, (known) => [...bankQueries(player.id), ...houseQueries(house, known)], (tables) => {
          away = tables;
          hear(tables);
        }));
      }
    }
    /** A connection that's lost says so. Still waiting for its first answer isn't the same. */
    const hear = (tables: Tables | null) => { if (tables) show(); else heard(null); };
    const complete = () => !!here && (!where?.house || where.house.region === where.region || !!away);

    async function build(): Promise<News | null> {
      const all = await facts(show), { region, house } = where!, mine = here, theirs = away;
      if (!on || region === null || !mine || !complete()) return null;
      const near = claims.filter((c) => c.region === null || c.region === region);
      const { places, wallet, toolbelt } = toCarried(mine, player, region, all), stores = toClaimStores(mine, near, region, all);
      const homes = !house ? [] : house.region === region ? toHouse(mine, region, all) : [...toBanks(theirs!, player.id, house.region, all), ...toHouse(theirs!, house.region, all)];
      const levels = toLevels(mine, all), lost = stores.missing.length ? await gone(stores.missing, region) : [];
      return {
        snapshot: {
          player: { ...player, region, online: mine.signed_in_player_state ? mine.signed_in_player_state.length > 0 : null },
          places: [...places, ...toBanks(mine, player.id, region, all), ...homes, ...stores.places], crafts: toStarted(mine, all), wallet, toolbelt, gone: lost, at: Date.now(), ...(levels && { skills: levels }),
        },
        live: {
          gear: toGearSets(mine, all.nameOf), professions: toProfessions(mine, all.nameOf),
          crafts: toLiveCrafts(mine.passive_craft_state ?? []), learned: toLearned(mine.knowledge_secondary_state), planted: toPlanted(mine),
        },
      };
    }
    /** Several things often change together, so they're shown together. */
    function show() {
      if (!on || !complete()) return;
      if (busy) { more = true; return; }
      timer ??= setTimeout(() => void tell(), Math.min(SHOW_MS, Math.max(0, shown + SHOW_MS - Date.now())));
    }
    async function tell() {
      timer = undefined;
      if (!complete()) return;
      busy = true;
      clearTimeout(retry);
      const about = following, news = await build().catch((e) => {
        console.warn(`Live update skipped: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      });
      busy = false;
      if (!on) return;
      // Something may have been lost, or moved, while this was being put together.
      if (complete() && following === about) {
        shown = Date.now();
        heard(news);
        if (!news) retry = setTimeout(show, AGAIN_MS);
      }
      if (more) { more = false; show(); }
    }

    const stopWhere = watch(GLOBAL, () => whereQueries(player.id), (tables) => {
      // Losing this one only means not hearing about travelling for a while.
      try {
        if (tables) where = toWhere(tables, where?.region ?? player.region);
      } catch (e) {
        console.warn(`Live update skipped: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (where) tune();
      else heard(null);
    });
    return () => {
      on = false;
      clearTimeout(timer);
      clearTimeout(retry);
      stopWhere();
      for (const stop of stops) stop();
    };
  };
}
