/** Stop the browser from scrolling, zooming or opening menus over the game. */
export function lockDownGestures(): void {
  const block = (e: Event) => e.preventDefault();
  for (const type of ['contextmenu', 'dblclick', 'gesturestart', 'gesturechange', 'selectstart']) {
    document.addEventListener(type, block, { passive: false });
  }
  document.addEventListener(
    'touchmove',
    (e) => {
      // Menus may need to scroll on small screens; everything else must not.
      const inMenu = e.target instanceof Element && e.target.closest('.screen');
      if (!inMenu || e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
}

/** Best effort: iPhone Safari has no element fullscreen, and orientation lock is Android-only. */
export async function tryImmersive(): Promise<void> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (o: string) => Promise<void>;
    };
    await orientation?.lock?.('landscape');
  } catch {
    // Not supported or refused; the game works without it.
  }
}
