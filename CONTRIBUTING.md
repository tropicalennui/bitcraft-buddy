# Contributing

Thank you for helping! Set the app up first with the [Contributor's Setup Guide](SETUP.md).

You don't need to write code to help. Reporting a problem, or saying what confused you, is just as useful.

## Use AI

Please do! This whole project is developed using AI, and we'd encourage you to use it too, whether or not you've written code before.

- **The project is set up for it.** `AGENTS.md` tells AI tools how the code works and what to watch out for. Many tools read it by themselves, including Claude Code through `CLAUDE.md`. If yours doesn't, ask it to read `AGENTS.md` and this guide first.
- **Start by asking it questions,** such as "how does Grind decide what to gather?"
- **Try the result yourself in the app.** AI can sound sure and still be wrong, especially about how the game works.
- **Ask it to explain the change** until it makes sense to you, so you can answer questions about it.
- **Keep it to what you set out to do.** AI likes to tidy up other things along the way, and that makes a change harder to review.
- **Don't let it add packages or websites** without asking first. The rules below apply however the code was written.

## Making a change

1. **Start from the newest version.** In your copy:

   ```sh
   git fetch upstream
   git switch -c my-change upstream/main
   ```
2. **Make the change,** and add a test for it if it has any logic.
3. **Try it in the app,** then run the checks:

   ```sh
   scripts/dev.sh run npm test
   scripts/dev.sh run npm run check
   scripts/dev.sh start
   ```
4. **Commit and push it to your fork:**

   ```sh
   git add -A
   git commit -m "Say what changed"
   git push -u origin my-change
   ```
5. **Open a pull request.** Git prints a link for it. Keep it to one thing, because small ones get reviewed sooner.

### If ESLint finds something

`npm run check` includes [ESLint](https://eslint.org), which looks for likely mistakes. Each result ends with the name of its rule, which you can look up.

- **Fix it** if you can.
- **If the rule is wrong about that line,** ask for an exception in your pull request. It goes just above the line, with the reason after the two dashes:

  ```ts
  // eslint-disable-next-line no-control-regex -- say why it's needed here
  ```

  On a screen, outside the script, use `<!-- eslint-disable-next-line rule-name -- reason -->`. In CSS, use `/* eslint-disable-next-line rule-name -- reason */`.
- **If it says "a type that could not be resolved" on a screen,** ESLint usually just can't tell what a value is. Say what it is, as in `onclick={(e: MouseEvent) => …}` or `choose={(id: number) => …}`. `npm run check` also tells you if the label is wrong. Don't use `any`.
- **If you see more results than you caused,** the file has old ones too. ESLint shows them all when there's a new one, but only yours needs fixing.
- **If it says there are suppressions left,** you fixed an old one. Thank you! Run `scripts/dev.sh run npx eslint . --prune-suppressions` to take it off the list.
- **Don't add anything to `eslint-suppressions.json`.** It's only for problems from before ESLint was added.

For something big, you can open an issue first to see if it fits. You don't have to, but it could save you work.

## The pull request's title

Start the title with the kind of change it is:

| Label | For | Version |
| --- | --- | --- |
| `feat:` | Something new in the app | Goes up |
| `fix:` | Something in the app that was wrong | Goes up |
| `docs:` `test:` `ci:` `chore:` | Anything that doesn't change the app | Stays the same |

If it goes up, raise the last number: `scripts/dev.sh run npm version --no-git-tag-version patch`. A check tells you if it's wrong. If someone else's change gets in first, you may need to raise it again, or we'll do it for you.

## What happens next

1. **We read it,** then let the automatic checks run. They don't start by themselves for new contributors.
   - Besides the tests, GitHub checks that the app builds, and looks for package problems, mistakes in the code and leaked secrets.
   - The checks have to pass on top of the newest `main`, so you may need to update your branch first.
2. **We try it out** in a separate container.
3. **We merge it, ask for changes, or say why it doesn't fit.** Each merge that changes the app is released straight away.

We look for:

- It does one thing, and does what it says
- It works in the app, and what already worked still does
- It has tests, if it has any logic
- It follows the rules below

This is a hobby project, so a reply can take a while.

## Rules

- **Read-only.** The app never changes anything in the game, and never asks for a player's login or token.
- **Be kind to the relay.** It's a free community service. Don't make the app ask it for things more often, or for more things, without discussing it in an issue first.
- **No real player data** in code, tests, issues or screenshots. That includes names, IDs and inventories. Make some up.
- **No game files.** Don't add game data, pictures or sounds.
- **Ask before adding a package.** Say why it's needed, who makes it, and what its licence is.
- **No new websites** for the app to connect to, without discussing it first.
- **No raw HTML on the page,** such as `{@html}` or `innerHTML`. Names from the game could carry someone else's code. Only the app's own icons use it, and a test checks.
- **Never show missing data as "you have none".** If it isn't known, say so or leave it out.

## How the code fits together

[How Bitcraft Buddy is built](docs/Architecture.md) covers what each folder does, where the live data comes from, how Grind works out its steps, and how to test it. If you change how any of that works, update it in the same pull request.

## Adding a feature, step by step

Say you want Grind to show how long each craft takes.

1. **Find where it's shown.** The screen is `ui/Grind.svelte`. Each row is a `StepNow`, described in `src/shared/model.ts`.
2. **Find where the information comes from.** Crafting times are in the recipes, so look at `src/gamedata/recipes.ts` and `src/planner/book.ts`.
3. **Add it to the shape.** Give `StepNow` a new field, and say what it means when it isn't known. `npm run check` then lists each place that has to fill it in.
4. **Fill it in,** in `src/app/grind.ts`.
5. **Test it,** in `src/app/app.test.ts`. The Grind tests there show how, with a made-up recipe.
6. **Show it** on the screen, and look at it with bigger text and in a narrow window.

If it changes what `src/gamedata/recipes.ts` keeps, also raise the number in `recipes-6` at the bottom, so browsers don't use their old copy.

## Easy to get wrong

- **IDs are too big for normal numbers.** Player, claim and building IDs have to stay as text, or they change without warning.
- **Items and cargo are numbered separately,** so item 5 and cargo 5 are different things. Always keep the type with the number.
- **Starting a craft uses up all its ingredients straight away.** What it makes only appears once it's collected, so uncollected crafts count as on their way.
- **Only one tab refreshes and holds the live connection,** and shares what it hears with the others. `src/app/tabs.ts` decides which. Searches and your location are asked for by the tab you're using.

## Screens

Follow the [style guide](docs/Style.md). It covers how screens look and behave, and the accessibility standard they should meet.
