# How Bitcraft Buddy is built

What each part does, where its data comes from, and how it works out what to do next. For how to make a change, see [Contributing](../CONTRIBUTING.md).

If you change how something here works, update this guide in the same pull request.

## The big picture

### While you play

```mermaid
flowchart LR
    game[BitCraft servers] --> relay[Community relay<br/>read-only]
    data[BitCraft_GameData<br/>on GitHub]
    subgraph browser[Your browser]
        source[Live data] --> planner[Planner]
        recipes[Recipes and items] --> planner
        saved[(Saved here<br/>To Do list, settings,<br/>last inventories)] <--> planner
        planner --> screens[Screens]
    end
    relay --> source
    data --> recipes
```

Everything happens in the browser. There's no server of ours, only a web host that hands out the page. The page can only connect to the relay and the game data site, which is set at the top of `ui/index.html`.

### While you change it

```mermaid
flowchart LR
    subgraph computer[Your computer]
        you[You, or your AI tool] -->|edit| code[Your copy of the code]
        browser[Your browser<br/>localhost:8420]
        subgraph container[Development container]
            tools[Build tools, tests<br/>and the page]
        end
        code <-->|shared| tools
        filter{{Network filter}}
        tools <--> filter
        filter --> browser
    end
    filter <--> sites[Allowed sites only]
    code -->|push| fork[Your fork on GitHub] -->|pull request| repo[This repo]
```

The development tools run in a container, because they include packages written by other people. This keeps them away from the rest of your computer as much as possible. They can only see your copy of the project, and can only reach the few sites listed in `scripts/dev.sh`.

`src/server/` hands out the page from inside the container, and marks it **Dev Environment**. You commit and push from outside the container.

## Parts of the code

```
relay ──► source ──► app ──► ui
                      │
        gamedata ──► planner
                      │
                    store (this browser)
```

| Folder | What it does |
| --- | --- |
| `src/source/` | Asks the relay for live data, and turns it into our own shapes |
| `src/gamedata/` | Downloads the game's recipes and items, and keeps the parts we need |
| `src/planner/` | Works out the steps. Only calculates: no network, storage or clock |
| `src/store/` | Saves the To Do list and settings in the browser, and reads backup files |
| `src/app/` | Joins it all together: refreshing, and sharing between tabs |
| `src/shared/` | The shapes everything uses, in `model.ts`, and helpers for inventories and for data that hasn't been checked yet |
| `src/server/` | Hands out the page while developing. The app never depends on it |
| `ui/` | The screens. They reach everything else through `ui/api.ts` |

The relay sits behind `GameSource` in `src/source/relay.ts`, so another source could replace it without changing the planner or the screens.

### Words the code uses

| Word | Means |
| --- | --- |
| **Goal** | One row on To Do: an item, and how many you want in total. The screens never say "goal" |
| **Snapshot** | Everything you own and have under way, all fetched together |
| **Place** | Somewhere you keep things, such as your pockets or a chest |
| **Pile** | What the planner sees of a place: its name, its contents, and whether it's on you |
| **Craft** | Something you've started at a station and haven't collected |
| **Passive craft** | One that runs by itself, such as in a Kiln |
| **Book** | All the recipes, and where things can be gathered |
| **Step** | One row on Grind: gather, collect, make or wait |
| **Patch** | One planted spot of a crop |
| **Field** | The patches behind one step, in `src/planner/field.ts` |

### Tools

| Tool | Used for |
| --- | --- |
| [Podman](https://podman.io) | The development container |
| [Node](https://nodejs.org) | Running the tests and build tools, and handing out the page while developing |
| [Svelte](https://svelte.dev/docs/svelte/overview) | The screens |
| [Vite](https://vite.dev) | Turning the code into files a browser can use |
| [TypeScript](https://www.typescriptlang.org) and svelte-check | Finding mistakes before the code runs |
| [ESLint](https://eslint.org) | Finding code that works, but is risky or hard to follow |

The versions are in `package.json` and `.devcontainer/Containerfile`. Only Svelte, and the few packages it uses itself, end up in the app.

## Live data

It comes from the relay at `relay.bitcraftsync.app`, in two ways, and only while the app is open:

- **The refresh** asks for everything you own, once a minute.
- **The live connection** stays open, and the relay says when something changes. It only covers the few things we ask about.

| What you see | Where it comes from | How soon it changes |
| --- | --- | --- |
| Pockets, bank, deployables, wallet and toolbelt | Refresh: `/player/:id/inventory` | Up to a minute |
| House storage | Refresh: `/player/:id/housing` | Up to a minute |
| Claim storage | Refresh: `/claim/:id/inventory`, for each claim you follow | Up to a minute |
| Crafts you have in stations, and how far along they are | Refresh: `/player/:id/crafts` | Up to a minute |
| Skill levels | `/player/:id/skills`, during a refresh | Every 5 minutes |
| When a passive craft started, and whether it's queued, going or done | Live connection: `passive_craft_state` | Within seconds |
| Equipment, presets and Professions items | Live connection: `equipment_state` and `equipment_preset_state` | Within seconds |
| Recipes you've learned | Live connection: `knowledge_secondary_state` | Within seconds |
| Crops you've planted, and when they're ready | Live connection: `placeable_state` and `placeable_growth_timer` | Within seconds |
| The countdown while you wait | Worked out from the start time and the recipe | Every second |
| Location | `/bitme/session/:id`, only while your profile is open | Every 15 seconds |
| Players and claims you search for | `/player?name=` and `/claim?name=` | When you pause typing |

### The refresh

Inventories, house, crafts and claims are fetched as one set, and nothing changes on screen until all of it has arrived. Otherwise, something you move from your bank to your pockets could be counted twice, or not at all.

When the live connection reports a change to your passive crafts, or to what you've planted, the next refresh is brought forward. Other changes on it show up without one.

For example, making bricks in the Kiln:

1. **You start it.** The live connection says so, and the app refreshes early. The clay is gone and the craft is listed, so Grind says **Wait**.
2. **It counts down.** This doesn't ask the relay for anything.
3. **It finishes.** The live connection says so, and Grind says **Collect**.
4. **You collect it.** The craft is gone, so the app refreshes early. The bricks can take a moment to arrive, so until they do, Grind keeps the craft for up to 30 seconds. `src/app/late.ts` does this.

### The live connection

There's one, to the player's region. Each region has its own port. `src/source/live.ts` looks after it.

What you've planted is saved with each refresh, so it still counts while the page reloads. The live connection is ahead of your inventory, so planting and harvesting only count from the next refresh, which is brought forward. If a harvest is gone but hasn't reached your inventory yet, it's kept for up to 30 seconds, like a craft. Both are in `src/app/late.ts`. Everything you've put down in the world is listed, such as nets, but only crops are used so far.

Changes arrive without column names, so the app doesn't read them. It asks for everything again on the same connection, which gives complete rows.

### Several tabs

- **One tab leads.** It does the refresh and holds the live connection, and tells the others what it hears. More tabs never mean more refreshes.
- **The one you're looking at takes over** after 2 seconds, because browsers slow down hidden tabs.
- **Searches and location are separate.** The tab you're using asks for those itself.

The tabs agree on a leader with a browser lock, in `src/app/tabs.ts`.

### Being kind to the relay

The relay is a free community service, and its [guide for tools](https://relay.bitcraftsync.app/llms.txt) says what it expects. Talk to us in an issue before changing any of these:

| Limit | Now | Where |
| --- | --- | --- |
| Time between refreshes | 1 minute | `EVERY_MS` in `src/app/poller.ts` |
| Shortest time between early refreshes | 5 seconds | `SOONEST_MS` in `src/app/poller.ts` |
| Wait after a failed refresh | 30 seconds, doubling up to 5 minutes | `RETRY_MS` and `SLOWEST_MS` in `src/app/poller.ts` |
| Wait after losing the live connection | The same | `RETRY_MS` and `SLOWEST_MS` in `src/source/live.ts` |
| Checking the live connection still works | Every 5 minutes | `CHECK_MS` in `src/source/live.ts` |
| Space between one tab's requests | A quarter of a second | `GAP_MS` in `src/source/relay.ts` |
| Time between asking for skill levels | 5 minutes | `SKILLS_MS` in `src/source/relay.ts` |
| Reusing a search's answer when you type more | 1 minute | `KEEP_MS` in `src/source/relay.ts` |
| Time between asking for your location | 15 seconds | `ui/every.ts` |
| Claims you can follow | 10 | `MOST_CLAIMS` in `src/shared/inventory.ts` |

There's no refresh button.

### When things go wrong

| Problem | What the app does |
| --- | --- |
| Part of a refresh fails, or the answer isn't what we expect | Keeps the last complete set, says how old it is, and tries again later |
| Only the skill levels fail | Keeps the last ones it had. If there aren't any, Grind can't say which skills are too low |
| A claim was deleted | Leaves it out and carries on. A region that's still loading can make claims look deleted, so it checks with `/cache-health` first |
| The live connection drops | Reconnects later. The refresh carries on |
| Showing a refresh or your location goes wrong | Leaves a message in the browser's console, and carries on refreshing |
| You reload the page | Reconnects, but waits until the next refresh was due |
| Recipes don't download | Grind says so, and it tries again after the next refresh |
| The browser runs out of room | Keeps the last complete set, and says the data isn't live |
| The browser is too old, or won't save anything | Says so instead of starting |

Missing data is never shown as "you have none".

## Recipes and items

They come from the community [BitCraft_GameData](https://github.com/BitCraftToolBox/BitCraft_GameData) project. Each browser downloads them on the first visit, keeps only the parts we need, and doesn't ask again until we change something. They're never copied into this repo.

| Kept as | Made from | In |
| --- | --- | --- |
| Items: names, tiers and rarities | `item_desc`, `cargo_desc` | `src/gamedata/items.ts` |
| Recipes, and where things are gathered | Those two, and `crafting_recipe_desc`, `extraction_recipe_desc`, `resource_desc`, `item_list_desc`, `skill_desc`, `building_type_desc`, `secondary_knowledge_desc`, and for crops `placeable_placement_desc`, `placeable_interaction_desc`, `placeable_growth_desc` | `src/gamedata/recipes.ts`, `src/gamedata/crops.ts` |

Some things in there are easy to trip over:

- **Random results** are in `item_list_desc`, sometimes with one inside another. `src/gamedata/rewards.ts` works out the average, and we mark the step as an estimate.
- **Better rarities:** a craft that might give a better one counts it as the plain one too.
- **Repairs** use up the item they make, so they're left out.
- **The developers' own recipes** need something players can't learn. They're only used when there's no other way, and never offered as a choice.
- **Bait and chum** aren't part of catching a fish. The game has one place that turns into another when it's baited, so we follow that back. Trophy fish in pods take several rounds of chum, so nothing is said about those.
- **Planting isn't a recipe.** It's several tables: what you can put down, what you do to it, and what it turns into. `src/gamedata/crops.ts` follows those from seed to harvest, and makes one recipe for each crop, where one craft is one patch. A crop is anything that's planted, fertilised, watered and harvested. That leaves out rice, which works differently. These recipes have negative numbers, so they can't clash with a craft's.
- **Whole plants** can't be got by players, so recipes that make or husk them are left out, and so are the developers' own recipes for anything a harvest gives.
- **Wild seeds** grow into the normal crop. Some only come once the whole wild plant is gone, which is in `resource_desc` and not with the rest of the gathering.

### After a game update

The data is fixed to one version, so a game update changes nothing until we move to a newer one:

1. Change `COMMIT` in `src/gamedata/download.ts` to a newer commit from that project. Every browser then downloads the new version.
2. Run the tests, then open the app. If the shape of the items has changed, it refuses the download instead of guessing. Recipes aren't checked as closely, so look at a few on Grind.
3. If you also changed what we keep, raise the number in `recipes-9` in `src/gamedata/recipes.ts`. The items don't have a number yet, so add one to their name in `items.ts`.

## How it plans

The planner takes your To Do list, what you own, what's under way and the recipes, and gives back the steps. It's in `src/planner/plan.ts`, and `src/app/grind.ts` prepares what goes in and adds the names afterwards.

1. **Take the goals in order.** The top one gets first pick of what you own.
2. **Use what's there.** What's on you comes first, including in your cart, raft or mount, wherever it is. Then comes the biggest pile, so there are fewer places to visit. Each thing is only promised once, so two crafts can't count on the same 50 planks. What finished goals made stays aside until they're removed.
3. **Use what's on its way.** Ready to collect first, then what finishes soonest, then what you still have to work on.
4. **Use what's left over** from crafts already in the plan.
5. **Make or gather the rest,** in whole crafts, and do the same for each ingredient. Bait and chum count as an ingredient of the fish, but only enough for one school. How many schools it takes is down to luck.
6. **Join steps** that are the same for several goals, and sort them into stages.

Places you've told it not to count, in Settings, are left out from the start.

### Crafts under way

The game takes all the ingredients when a craft starts, and gives nothing until you collect it. In between, they're in nobody's inventory. So a craft counts as **what it will make**. Without that, clay in the Kiln would look like no clay and no bricks, and you'd be sent for more.

### Crops

Planting is a Make underneath, and one craft is one patch. What's different is that a harvest gives seeds back, more than it took:

- **The crop's own seeds are planted first.** If there aren't enough, and it can start from wild seeds, those are gathered for the rest at the same time.
- **Without wild seeds,** the harvest is planted again until there's enough. That's one step, which says about how many rounds it takes. With no seeds at all, only enough for one patch are made.
- **Fertiliser and water are for every round,** so it can all be carried from the start.
- **Seeds for the next tier** are grown the same way, when a patch gives back at least one more than it took. Otherwise making them is quicker.
- **Two goals that need the same crop** share its seeds, so it's one field. A goal for the seeds themselves stays separate, because those are being saved.
- **Patches in the ground** count as the crop and its seeds, by their average. One that still needs something is a Make with only what's left to do. Extras, like straw, are down to luck, so they don't count until you have them.

The averages stay as they are until the whole plan is added up, and are made whole in `inFull`. Each round is worked out in `src/planner/field.ts`. The app can't tell if the ground is ready, so that's only named.

### Choosing a recipe

When there's more than one way to get something, the first of these that fits is used:

1. **The recipe you chose,** on Grind or in Recipe Defaults.
2. **The one already used** for that item in this plan, so it doesn't switch halfway.
3. **One you have all the ingredients for.** Things on your To Do list don't count, because you're saving them. With hiding on, it also has to be one you can make, unless there's no other way.
4. **Gathering,** if there's a place where it's the main thing you get.
5. **The simplest recipe.**

**Simplest** is a rough score in `src/planner/book.ts`. It works up from what can be gathered: higher tiers, unlikely finds and tokens score worse, and every extra craft adds a little. So does gathering that uses up something the game data can't say how to get, like the thread for Uncharted Silk Cloth. Recipes you haven't learned score much worse. If we don't know what you've learned, that's every recipe that needs learning.

**Recipes you can't make** are ones that need a higher skill, or something you haven't learned. The step is marked with what's missing, but never left out. When we don't know your skills or what you've learned, nothing is marked.

- **With hiding off,** they can still be used. Too low a skill doesn't count against a recipe at all.
- **With hiding on,** they're only used when there's no other way, or when you chose one yourself.

**Opening packages** only counts when you have enough of them.

**Going round in circles:** seeds grow into plants, and plants give back seeds. A recipe is never used if it needs something further up the same chain.

### Stages

Everything in a stage can be done before the next one starts.

- **Collect** and **Wait** are always in stage 1, because nothing has to happen before them. So is a craft you've started but still have to work on.
- **Make** goes in the stage after its last ingredient is ready.
- **Gather** goes in the stage just before the craft that needs it. Seeds are the exception: they're gathered as early as possible, because that's how growing something starts. When several crafts need the same thing, it's all gathered in the first of those stages.
- Fish that need **bait or chum** go in the stage after it's ready.

Within a stage, what's under way comes first, then gathering, harvesting, collecting one place at a time, and making.

### What each step says

Underneath, there are only four kinds of step: gather, make, collect and wait. They decide the colour, icon, order and filter. What you read is a more exact word, from a fixed list in `src/shared/model.ts`. `src/gamedata/words.ts` picks it, so a new word in the game never shows up by itself.

| Kind | Says |
| --- | --- |
| Gather | Chop, Mine, Dig, Fish or Catch, when that's the game's word for it. Hunt for animals, Buy for things from merchants, and Gather for everything else. Filling a bucket at a Well is a craft to the game, but it says Fill and counts as gathering |
| Make, by hand | Cook at a Cooking Station, Unpack for packages, and Craft for everything else |
| Make, by planting a crop | Plant |
| Make, in a station that runs by itself | One word for each station, like Smelt for a Smelter. One we don't know says Craft |
| Collect | Collect for something you started, Harvest for crops, and Fetch for storage |
| Wait | Wait |

### Filtering

Grind can be narrowed down by To Do item, action and skill. `src/shared/filter.ts` does it with the steps that are already there, so nothing is planned again and the relay isn't asked.

- **By To Do item,** each step shows only as much as that item needs. The planner keeps this in `shares`, because one step can be for several goals.
- **Leftovers count for both.** When one goal uses what's left over from another's craft, the steps behind that craft show for both. The second one shows one craft's worth, because leftovers are never more than that. So shares can add up to more than the step.
- **By skill,** steps that don't improve one are hidden: Collect, Wait, and crafts that run by themselves. Crops are the exception, so Farming shows the whole field.
- **It's never saved.** It stays while you visit other pages, and goes when the page is closed or refreshed.
- What was picked goes by itself once there's none of it left, so it can't keep hiding steps.

## What's saved in the browser

`src/store/store.ts` keeps these in local storage, under names starting with `crafting.`:

| Name | Holds | In a backup? |
| --- | --- | --- |
| `crafting.player` | Which player you follow | No |
| `crafting.goals.` and the player's ID | Their To Do list. Each player has their own | Yes, for the player you follow |
| `crafting.prefs` | Settings, including claims you follow and recipes you chose | Yes |
| `crafting.snapshot` | The last complete set, so there's something to show straight away | No |
| `crafting.next` | When the next refresh is due | No |

Recipes and items are too big for that, so they're in the browser's cache, as `crafting-game-data`. Losing them only means downloading them again.

- **Forget me** clears everything in the table, for every player. Recipes and items stay, because they're the same for everyone.
- **Importing a backup** replaces that player's To Do list and all the settings. A file with anything wrong in its To Do list is refused.

**When you change what's saved,** people already have the old version in their browser. Anything read back is checked first, and a setting we don't recognise is dropped, so give each new setting a safe starting value. If an older app couldn't read a new backup, raise `VERSION` in `src/store/backup.ts`, and keep reading the old ones.

## How it's tested

`npm test` runs every file ending in `.test.ts` or `.test.mjs`. Each is beside the code it tests.

| To test | Start from |
| --- | --- |
| Which steps you get, and in what order | `src/planner/plan.test.ts` |
| Which recipe is the simplest | `src/planner/book.test.ts` |
| Filtering Grind | `src/shared/filter.test.ts` |
| Reading the relay's answers | `src/source/shape.test.ts`, `relay.test.ts` and `live.test.ts` |
| Reading the game's recipes and crops | `src/gamedata/recipes.test.ts` |
| Timing of refreshes | `src/app/poller.test.ts` |
| Several parts together, or several tabs | `src/app/app.test.ts`, which has a pretend browser and relay |
| Saving, backups and running out of room | `src/store/store.test.ts` |

**The screens don't have tests.** `npm run check` finds some mistakes in them, but you have to look at the rest yourself: a wide and a narrow window, bigger text, and only the keyboard. The [style guide](Style.md) says what to look for.

**`npm run check` looks for mistakes without running the code.** svelte-check finds things that don't fit together, and code nothing uses. It runs again without the tests, with `tsconfig.app.json`, to find where the app takes something out of a list that might be empty. Then ESLint checks the code, screens, styles and tools for likely mistakes, and for functions with a complexity over 15.

- Its rules are in `eslint.config.js`, with the reason beside each one we changed
- `eslint-suppressions.json` was for problems from before ESLint was added. They're all fixed, so it's empty and should stay that way
- [Contributing](../CONTRIBUTING.md#if-eslint-finds-something) says what to do when it finds something

**Use demo data,** never a real player's. Invent the names, and give players and claims long IDs, like `9007199254740993001`. Those are too big for normal numbers, so the test also catches an ID that gets changed by accident.

No test asks the real relay for anything. They pass in a pretend one instead.
