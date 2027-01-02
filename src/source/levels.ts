/** The highest level there is. */
const TOP = 125;
/** The game works this out with smaller numbers than JavaScript does, so it's rounded the same way. */
const GROWTH = Math.fround(2 ** Math.fround(0.158));

/** Points needed for a level. From `ExperienceStack.cs` in the game's own code: https://github.com/clockworklabs/BitCraftPublic */
const pointsFor = (level: number) => Math.floor(52 * ((GROWTH ** level - GROWTH) / (GROWTH * GROWTH - GROWTH))) * 10;
const LEVELS = Array.from({ length: TOP }, (_, i) => pointsFor(i + 1));

/** The live connection only says how many points someone has in a skill. */
export const levelOf = (points: number): number => Math.max(1, LEVELS.findLastIndex((needed) => points >= needed) + 1);
