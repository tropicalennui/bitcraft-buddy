# How screens look and behave

Follow this when you add or change a screen, so everything feels like one app. The colours are at the top of `ui/app.css`, and the icons are in `ui/icons.ts`.

The app doesn't match all of this yet. If you spot something that doesn't, an issue or a fix is welcome.

## Accessibility

Every screen should meet [WCAG 2.2](https://www.w3.org/TR/WCAG22/), level AA. In short:

- Text and controls stand out enough from what's behind them, including grey text.
- Everything works with only the keyboard, and you can always see where you are.
- Nothing is lost when you zoom in, up to 400%, or make the text bigger in Settings. Use `rem` for text sizes.
- Screen readers can name every button and box. A name that says more than the button shows includes what it shows, so it also works by voice.
- Screen readers hear a message once, when it appears. Put `use:aloud` on it, or call `say` for something that only changes the page, like adding to To Do. Both are in `ui/say.svelte.ts`.
- Nothing else that changes by itself is read out, such as countdowns. The exception is when a wait finishes.
- When a button or box goes away while you're on it, `ui/place.ts` moves the keyboard to the same one somewhere else, or the closest one left. After a text box it goes beside that instead, so typing never presses anything. Nothing moves for someone using a mouse. If somewhere else makes more sense, put it there yourself.
- Each page has its own title, like "Grind - Bitcraft Buddy".
- What's picked also shows in contrast themes, which take the colours away. Those styles are under `forced-colors` in `ui/app.css`.
- Nothing is shown by colour alone. Add an icon or a word.

## Searching

Anything you look up by name gets a drop-down that suggests as you type, with no Search button. `ui/NameSearch.svelte` does most of this for you.

- Clicking a row picks it. There's no separate Add button on each row.
- The first row is highlighted, and the rest of its name shows in grey. The right arrow fills it in, the up and down arrows move, Enter picks, and Escape closes. The down arrow opens it again.
- It closes when you leave the box, and the highlighted row is always in sight.
- Names that start with what you typed come first, then the ones that only contain it. Players are the exception: only names that start with it are shown.
- The name is on the left. What tells it apart, such as its region or tier, is on the right.
- When there's a lot to search, start with what's most likely, such as the player's own region. The last row in the list shows the rest.
- When nothing matches, it says so, and whether that's because some are hidden.
- The box is only as wide as what goes in it needs.
- After you pick something that goes in a list, the box empties, and the new row shows under it.
- Ask the relay for as little as possible. Wait for a pause in typing, and reuse the last answer when it already covers what was typed.
- In a list to choose from, what you can use now comes first.
- A long list to choose from, such as recipes, gets its own search box once it needs more than about two screens of scrolling.

A box that filters what's already on the page, like the one in My Inventory, has no drop-down.

## Buttons

| Kind | Looks like | Used for |
| --- | --- | --- |
| Main | Solid yellow, dark text | The one thing you came to do, such as **Add** or **Done**. One at most in each place |
| Other | Thin outline, with words | Anything else that needs words, such as **Save to a file** |
| On a row | Small outlined square, icon only | Things you do to that row, such as remove or move. Always on the right, with ✕ last |
| Show or hide | Small outlined square with an eye | Leaving some things out of a list. It goes to the right of the list's name |
| On or off | Tick box | Any other setting that switches something |

- Use a small icon instead of a word when its meaning is obvious and it repeats on every row.
- Every icon button shows what it does when you point at it.
- Touch screens can't do that. When pressing an icon only changes something you can't see straight away, a few words beside it say what happened, then go away after 5 seconds.
- Buttons say what will happen: **Save to a file**, not **OK**.
- Ask first when something can't be undone, like **Forget me**, and always offer **Cancel**. Removing one row doesn't ask, because it's easy to add again.
- Buttons are 44 pixels high, even when the icon is small. In a tight spot they can be a bit smaller, but never under 24.

## Icons

One simple outline style, all drawn for this app. Never use the game's own. Each keeps one meaning everywhere:

| Icon | Means |
| --- | --- |
| ✕ | Remove, or forget a choice |
| Two arrows, left and right | Choose a different recipe |
| Up and down arrows | Move up or down the list |
| Funnel | Sort or filter |
| Small arrowhead | Open or fold away. It turns when open |
| Tick | Finished, or what you're wearing |
| Yellow triangle | Warning |
| Padlock | You can't do this yet |
| Plus | Add it to To Do |
| Eye | Everything is shown. With a line through it, some things are hidden |
| Clock | Waiting |

Each skill has its own icon too. A star stands in for one that's new to the game.

Filters that would wrap onto a second line switch to icons only. Names have no icon, so they wrap.

## Colours

- Dark only, with violet panels on a nearly black page.
- Yellow is only for highlights, never for text. It marks where you are, what's picked and the main button.
- Never put bright colours right next to each other. It's hard on the eyes.
- Each kind of place and step has its own icon and colour, the same everywhere:

| Colour | Places | Steps |
| --- | --- | --- |
| Lime | On you | Gather |
| Lilac | Banks | |
| Pink | Player Housing | Make |
| Cyan | Claim storage | Collect |
| Orange | Deployables | Wait, and "needs" |

## Layout

- Left-aligned, with short lines. Only the first page and the version number are centred.
- Keep pages uncluttered. Put longer explanations behind a small link.
- Warnings go on one line, with their icon.
- Side remarks, like how many are hidden, are small, on the right, and close to what they're about.
- Nothing breaks with bigger text or in a narrow window.
- What wraps onto a second line lines up with the text above it, not with the icon or tick beside it.
- In Settings, each subject has its own panel: its name, then its search box, then its list.
- Nothing jumps around while it's loading.

## Words

- As few as possible, and plain.
- Say "To Do", never "goals". Only the code calls them goals.
- Amounts read "4 of 4", even when you have them all.
- When something goes wrong, say what happened and what to do: "Can't search right now. Try again in a moment."
- Never show missing information as "you have none". Say it isn't known, or leave it out.
