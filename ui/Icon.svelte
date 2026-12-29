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
  };
  export type IconName = keyof typeof pictures;
</script>
<script lang="ts">
  let { name }: { name: IconName } = $props();
</script>

<!-- Only the fixed pictures above are ever drawn this way. -->
<svg viewBox="0 0 24 24" aria-hidden="true">{@html pictures[name]}</svg>
