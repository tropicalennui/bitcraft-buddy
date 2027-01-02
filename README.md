# Bitcraft Buddy

A crafting planner for [BitCraft Online](https://bitcraftonline.com). Tell it what you want to make, and it works out every step: what to gather, what to collect and from where, what to make, and what's already under way.

It runs entirely in your browser. There's no account and no server, and it can't change anything in your game.

**Status:** early development. There's no public website yet, so for now you run it yourself: see the [Contributor's Setup Guide](SETUP.md).

## What it does

- **To Do:** a list of what you want to make, in order of importance
- **Grind:** every step to get there, split into stages, using what you already have. Crafts you've started and crops you've planted count too. Where there's more than one recipe, you choose, and it remembers. It marks what you haven't learned or can't make yet, and you can hide those recipes. You can filter it by To Do item, action and skill
- **My Inventory:** your pockets, bank, house, vehicles, and any claims you follow, in one place

## Your data

- Your To Do list and settings are kept by your browser, for the address you opened. Clearing its site data deletes them. **Settings** can save them to a file and bring them back.
- Your browser asks the community relay about your player, so the relay sees your internet address and which player you follow.
- It never asks for your BitCraft login.

## Helping out

Found a problem or have an idea? [Open an issue](https://github.com/tropicalennui/bitcraft-buddy/issues/new/choose). To change the code, start with the [Contributor's Setup Guide](SETUP.md), then read [Contributing](CONTRIBUTING.md). Report security problems [privately](SECURITY.md).

This project is developed using Claude, and we encourage contributors to use AI as well. [Contributing](CONTRIBUTING.md#use-ai) has some tips.

## Thanks

- Live data comes from the community relay at [relay.bitcraftsync.app](https://relay.bitcraftsync.app/), built and run by [ekscrypto](https://github.com/ekscrypto). Bitcraft Buddy wouldn't be possible without it. Thank you! If you find this useful, you can [support the relay on Ko-fi](https://ko-fi.com/ekscrypto).
- Recipes and item details come from the [BitCraft_GameData](https://github.com/BitCraftToolBox/BitCraft_GameData) project by [wizjany](https://github.com/wizjany), who also makes [Brico's Toolbox](https://brico.app), a great place to look things up. Thank you! Your browser downloads the data from there, and it isn't part of this repo.

This is a fan project. Clockwork Labs didn't make, approve or sponsor it, and BitCraft is their trademark. The code is under the [MIT licence](LICENSE), which doesn't cover anything belonging to the game.
