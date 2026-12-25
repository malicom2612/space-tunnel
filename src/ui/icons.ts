const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  pause: svg('<path d="M8 5v14M16 5v14"/>'),
  view: svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.2"/>'),
  centre: svg(
    '<rect x="4" y="7.5" width="16" height="9" rx="2"/><path d="M12 2.5v2M12 19.5v2M10.5 12h3"/>',
  ),
  up: svg('<path d="M5 14l7-7 7 7M12 7v12"/>'),
  down: svg('<path d="M5 10l7 7 7-7M12 17V5"/>'),
  rollLeft: svg('<path d="M4 5v5h5M4.6 10A8 8 0 1 1 5 16"/>'),
  rollRight: svg('<path d="M20 5v5h-5M19.4 10A8 8 0 1 0 19 16"/>'),
  fire: svg('<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/>'),
  homing: svg('<path d="M7 17c0-7 3-11 10-12-1 7-5 10-12 10M9 12l-4 1-2 3h5M12 15l-1 4-3 2"/>'),
  rocket: svg(
    '<path d="M12 2c3 3 4 6 4 10v4H8v-4c0-4 1-7 4-10zM8 13l-3 3v3l3-1M16 13l3 3v3l-3-1M12 19v3"/>',
  ),
  scatter: svg('<path d="M12 20V9M12 20L5 11M12 20l7-9M12 5v.1M4 7v.1M20 7v.1"/>'),
  health: svg('<path d="M12 5v14M5 12h14"/>'),
  energy: svg('<path d="M13 2L5 13h6l-1 9 9-12h-6z"/>'),
  key: svg('<circle cx="8" cy="8" r="4.5"/><path d="M11.5 11.5L20 20M16 16l2.5-2.5"/>'),
};
