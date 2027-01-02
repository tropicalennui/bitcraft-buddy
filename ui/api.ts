import { createApp, type News } from '../src/app/app.ts';
import { createTabs } from '../src/app/tabs.ts';
import { createBuildings } from '../src/gamedata/buildings.ts';
import { createFacts } from '../src/gamedata/facts.ts';
import { createCatalogue } from '../src/gamedata/items.ts';
import { createBook } from '../src/gamedata/recipes.ts';
import { browserShelf } from '../src/gamedata/shelf.ts';
import { createRelay } from '../src/source/relay.ts';
import { writeBackup } from '../src/store/backup.ts';
import { openStore } from '../src/store/store.ts';

const shelf = browserShelf(), store = openStore(localStorage);
const items = createCatalogue(shelf), book = createBook(shelf);
const source = createRelay({ facts: createFacts(items, createBuildings(shelf), book) });
const app = createApp({ source, items, book, store, tabs: createTabs<News>(), reload: () => location.reload(), dev: 'dev' in document.documentElement.dataset });

export const MOST_SHOWN = 20;
export const findPlayers = async (name: string) => (await source.findPlayers(name)).slice(0, MOST_SHOWN);
export const findClaims = async (name: string) => source.findClaims(name);
export const findItems = async (name: string) => (await items()).search(name);
export const loadLocation = app.location;
export const { follow, choosePlayer, forget, prefs, savePrefs, addGoal, changeGoal, removeGoal, moveGoal, restore, waysToMake, findChoices, chosenRecipes } = app;

export function saveBackup() {
  const link = document.createElement('a'), now = new Date();
  link.href = URL.createObjectURL(new Blob([writeBackup(store, now)], { type: 'application/json' }));
  link.download = `crafting-backup-${now.toLocaleDateString('sv')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
