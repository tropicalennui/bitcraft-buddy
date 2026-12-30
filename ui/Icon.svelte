<script lang="ts" module>
  const sinking = '<path d="M18 4v16M14.5 16.5L18 20l3.5-3.5"/>';
  const rising = '<path d="M18 20V4M14.5 7.5L18 4l3.5 3.5"/>';
  const letters = (a: string, b: string, arrow: string) => `<g fill="currentColor" stroke="none" font-size="11" font-weight="700" text-anchor="middle"><text x="7" y="10.5">${a}</text><text x="7" y="22">${b}</text></g>${arrow}`;
  const pictures = {
    you: '<circle cx="12" cy="7" r="4"/><path d="M4 21c0-5 3.5-8 8-8s8 3 8 8"/>',
    bank: '<path d="M3 9l9-6 9 6zM5 9v9M10 9v9M14 9v9M19 9v9M3 21h18"/>',
    house: '<path d="M3 11l9-8 9 8M5 10v11h14V10M10 21v-6h4v6"/>',
    claim: '<path d="M3 10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10H3zM3 13h18M12 11v5"/>',
    ride: '<path d="M2 5h3l3 11h10l3-8H6"/><circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    az: letters('A', 'Z', sinking), za: letters('Z', 'A', rising),
    most: `<path d="M3 5h10M3 12h7M3 19h3"/>${sinking}`, least: `<path d="M3 5h3M3 12h7M3 19h10"/>${rising}`,
    settings: '<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    tick: '<path d="M5 12.5l5 5L19 7"/>',
    up: '<path d="M12 20V5M5 12l7-7 7 7"/>',
    down: '<path d="M12 4v15M5 12l7 7 7-7"/>',
    shut: '<path d="M6 6l12 12M18 6L6 18"/>',
    fold: '<path d="M9 5l7 7-7 7"/>',
    gather: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/>',
    collect: '<path d="M3 8l9-5 9 5v9l-9 5-9-5zM3 8l9 5 9-5M12 13v9"/>',
    make: '<path d="M14 4l6 6-3 3-6-6zM12 9l-9 9 3 3 9-9"/>',
    wait: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    lock: '<path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4"/>',
    warn: '<path d="M12 3L2 21h20zM12 10v5M12 18v.01"/>',
    swap: '<path d="M4 8h15l-4-4M20 16H5l4 4"/>',
    shown: '<path d="M2.5 12c4-6.7 15-6.7 19 0-4 6.7-15 6.7-19 0z"/><circle cx="12" cy="12" r="2.7"/>',
    hidden: '<path d="M2.5 12c4-6.7 15-6.7 19 0-4 6.7-15 6.7-19 0z"/><circle cx="12" cy="12" r="2.7"/><path d="M4.5 3.5l15 17" stroke="var(--side)" stroke-width="5"/><path d="M4.5 3.5l15 17"/>',
    leave: '<path d="M14 4H5v16h9M10 12h11M17 8l4 4-4 4"/>',
    // Skills, by the names the game gives them.
    Carpentry: '<path d="M3 17L17 3l4 4L10 18zM3 17v4h4M12 8l2 2M9 11l2 2"/>',
    Construction: '<path d="M3 21V10l9-7 9 7v11zM9 21v-7h6v7"/>',
    Cooking: '<path d="M4 10h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM2 10h20M9 6V3M15 6V3"/>',
    Farming: '<path d="M12 22V3M12 9L8 5M12 9l4-4M12 14l-5-4M12 14l5-4M12 19l-5-4M12 19l5-4"/>',
    Fishing: '<path d="M3 12c4-7 11-7 14 0-3 7-10 7-14 0zM17 12l4-4v8zM8 11v.1"/>',
    Foraging: '<path d="M5 19C5 9 10 4 20 4c0 10-5 15-15 15zM5 19l8-8"/>',
    Forestry: '<path d="M12 2l7 9h-4l5 7H4l5-7H5zM12 18v4"/>',
    Hunting: '<path d="M6 3c9 2 13 6 15 15M6 3l15 15M3 21L15 9M3 21v-5M3 21h5"/>',
    Leatherworking: '<path d="M7 3l2 3h6l2-3 3 4-2 4 2 6-4 4-4-2-4 2-4-4 2-6-2-4z"/>',
    Masonry: '<path d="M3 5h18v14H3zM3 12h18M12 5v7M8 12v7M16 12v7"/>',
    Merchanting: '<path d="M12 3v18M7 21h10M4 7h16M4 7l-2.5 6h5zM20 7l-2.5 6h5z"/>',
    Mining: '<path d="M3 9c5-6 13-6 18 0M12 5v17"/>',
    Sailing: '<path d="M3 17h18l-3 4H6zM12 17V3l7 11h-7M9 7v7H5z"/>',
    Scholar: '<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14"/>',
    Smithing: '<path d="M3 7h18c0 4-3 6-7 6v3l3 4H7l3-4v-3C6 13 4 11 3 7z"/>',
    Tailoring: '<path d="M20 4L9 15M20 4c1 3-1 5-3 6M9 15c-3 0-6 2-5 5 3 1 5-2 5-5z"/>',
    Taming: '<path d="M12 12c-3 0-6 4-5 7 1 2 3 1 5 1s4 1 5-1c1-3-2-7-5-7zM5 10v1M9 5v2M15 5v2M19 10v1"/>',
    skill: '<path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3-5.6-3.1-5.6 3.1 1.2-6.3L3 9.6l6.3-.8z"/>',
  };
  export type IconName = keyof typeof pictures;
  /** A star stands in for a skill that's new to the game. */
  export const skillIcon = (name: string): IconName => (Object.hasOwn(pictures, name) ? name as IconName : 'skill');
</script>
<script lang="ts">
  let { name }: { name: IconName } = $props();
</script>

<!-- Only the fixed pictures above are ever drawn this way. -->
<svg viewBox="0 0 24 24" aria-hidden="true">{@html pictures[name]}</svg>
