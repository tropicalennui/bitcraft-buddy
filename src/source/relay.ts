import type { Claim, Live, Location, Player, Snapshot } from '../shared/model.ts';
import { createListen, liveQueries, toGearSets, toLearned, toLiveCrafts, toPlanted, toProfessions, type Listen } from './live.ts';
import { toClaimPlaces, toCrafts, toHousePlaces, toLocation, toPersonalPlaces, toPlayerClaims, toPlayers, toSkills, type NameOf } from './shape.ts';

/** Where live data comes from. A direct game connection could replace the relay later. */
export interface GameSource {
  /** Players whose names start with this, shortest first, so an exact match is always at the top. */
  findPlayers: (name: string) => Promise<Player[]>;
  /** Players' claims with this in their name. The ones that start with it come first, shortest first. */
  findClaims: (name: string) => Promise<Claim[]>;
  load: (playerId: string, claims: Claim[]) => Promise<Snapshot>;
  /** Keeps one live connection open until the returned function is called. */
  follow: (player: Player, changed: (live: Live) => void) => () => void;
  /** Only call this while the profile is open: each call keeps the relay tracking the player for 15 minutes. */
  location: (player: Player) => Promise<Location>;
}

const GAP_MS = 250;
/** Levels rarely change, so they're asked for less often. */
const SKILLS_MS = 5 * 60_000;
/** The relay asks apps to keep what they fetch for at least a minute. */
const KEEP_MS = 60_000;

class NotFound extends Error {}

const startsWith = (text: string) => (x: { name: string }) => x.name.toLowerCase().startsWith(text.toLowerCase());
/** The relay sends every name with the text anywhere in it, in no order. That can be hundreds, so the likeliest go first. */
function closestFirst<T extends { name: string }>(found: T[], text: string): T[] {
  const starts = startsWith(text);
  return found.sort((a, b) => Number(starts(b)) - Number(starts(a)) || a.name.length - b.name.length || a.name.localeCompare(b.name, 'en'));
}

export function createRelay({ base = 'https://relay.bitcraftsync.app', names, get = fetch, listen = createListen() }: {
  base?: string; names: () => Promise<NameOf>; get?: typeof fetch; listen?: Listen;
}): GameSource {
  // The relay is a free community service, so requests are always spaced out.
  let nextSlot = 0;
  const homes = new Map<string, { id: unknown; name: string }>();
  async function request(path: string): Promise<unknown> {
    const wait = Math.max(0, nextSlot - Date.now());
    nextSlot = Date.now() + wait + GAP_MS;
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const res = await get(base + path, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
    if (res.status === 404) throw new NotFound('Relay found nothing there');
    if (!res.ok) throw new Error(`Relay answered ${res.status}`);
    return res.json();
  }
  let skills: { id: string; at: number; levels?: Record<string, number> } | null = null;
  /** An extra: without it, Grind just can't say which skills are too low. */
  async function skillsOf(id: string) {
    if (skills?.id === id && Date.now() - skills.at < SKILLS_MS) return skills.levels;
    const last = skills?.id === id ? skills.levels : undefined;
    const levels = await request(`/player/${id}/skills`).then(toSkills).catch(() => last);
    skills = { id, at: Date.now(), levels };
    return levels;
  }
  /** While the relay reloads a region, everything in it can look deleted. Only believe that once the region is ready. */
  async function isReady(region: number | null): Promise<boolean> {
    const health = (await request('/cache-health')) as { ready?: unknown; regions?: unknown } | null;
    const regions = Array.isArray(health?.regions) ? (health.regions as { region?: unknown; ready?: unknown }[]) : [];
    return region === null ? health?.ready === true && regions.every((r) => r?.ready === true) : regions.some((r) => r?.region === region && r.ready === true);
  }
  /** The relay only names a player's home region. The name is an extra, so failing to get it is fine. */
  async function homeRegion(player: Player) {
    const known = homes.get(player.id);
    if (known) return known;
    const found = (await request(`/bitme/resolve?name=${encodeURIComponent(player.name)}`).catch(() => null)) as { region_id?: unknown; region_name?: unknown } | null;
    if (typeof found?.region_name !== 'string') return null;
    const home = { id: found.region_id, name: found.region_name };
    homes.set(player.id, home);
    return home;
  }
  /** The relay always sends every match, so typing more of a name only narrows down the answer it already gave. */
  function createSearch<T extends { name: string }>(path: string, shape: (x: unknown) => T[]) {
    let last = { text: '', at: 0, found: [] as T[] };
    return async (name: string): Promise<T[]> => {
      const text = name.toLowerCase();
      if (text.includes(last.text) && Date.now() - last.at < KEEP_MS) return last.found.filter((x) => x.name.toLowerCase().includes(text));
      const found = shape(await request(`${path}?name=${encodeURIComponent(name)}`));
      last = { text, at: Date.now(), found };
      return [...found];
    };
  }
  const claimsWith = createSearch('/claim', toPlayerClaims), playersWith = createSearch('/player', toPlayers);
  return {
    findClaims: async (name) => closestFirst(await claimsWith(name), name),
    findPlayers: async (name) => closestFirst((await playersWith(name)).filter(startsWith(name)), name),
    load: async (id, claims) => {
      const nameOf = await names();
      const gone: string[] = [];
      // All or nothing: if either part fails, the caller keeps its last complete set.
      const [personal, house, crafts, ...stores] = await Promise.all([
        request(`/player/${id}/inventory`),
        request(`/player/${id}/housing`),
        request(`/player/${id}/crafts`),
        ...claims.map((c) => request(`/claim/${c.id}/inventory`).catch(async (e) => {
          // A deleted claim mustn't stop everything else from refreshing.
          if (!(e instanceof NotFound)) throw e;
          if (!(await isReady(c.region))) throw new Error('The relay is still loading a region');
          gone.push(c.id);
          return null;
        })),
      ]);
      const { player, places, wallet, toolbelt } = toPersonalPlaces(personal, nameOf);
      if (player.id !== id) throw new Error('Relay answered for a different player');
      const shared = stores.flatMap((s) => (s === null ? [] : toClaimPlaces(s, nameOf)));
      const skills = await skillsOf(id);
      return { player, places: [...places, ...toHousePlaces(house, nameOf), ...shared], crafts: toCrafts(crafts, nameOf), wallet, toolbelt, gone, at: Date.now(), ...(skills && { skills }) };
    },
    follow: (player, changed) => {
      if (player.region === null) return () => {};
      let on = true;
      const stop = listen(player.region, liveQueries(player.id), (tables) => {
        names().then((nameOf) => {
          if (!on) return;
          changed({
            gear: toGearSets(tables, nameOf), professions: toProfessions(tables, nameOf),
            crafts: toLiveCrafts(tables.passive_craft_state ?? []), learned: toLearned(tables.knowledge_secondary_state), planted: toPlanted(tables),
          });
        }).catch((e) => console.warn(`Live update skipped: ${e instanceof Error ? e.message : e}`));
      });
      return () => { on = false; stop(); };
    },
    location: async (player) => {
      const [session, home] = await Promise.all([request(`/bitme/session/${player.id}`), homeRegion(player)]);
      const here = toLocation(session);
      return { ...here, regionName: home?.id === here.region ? home.name : null };
    },
  };
}
