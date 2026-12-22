import { DestroyRef, effect, inject, untracked } from '@angular/core';

// While active() is true, calls tick() every `ms` (after the previous tick finishes).
// Pauses while the tab is hidden and stops when nothing is active. Must be called
// in an injection context (a component constructor or field initializer).
export function autoRefresh(active: () => boolean, tick: () => Promise<unknown>, ms = 8000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!untracked(active) || document.hidden) return;
    timer = setTimeout(async () => {
      timer = undefined;
      await tick();
      schedule();
    }, ms);
  };
  const onVisibility = () => (document.hidden ? clearTimeout(timer) : schedule());
  document.addEventListener('visibilitychange', onVisibility);
  // Re-plan whenever the data that decides "active" changes.
  effect(() => {
    active();
    untracked(schedule);
  });
  inject(DestroyRef).onDestroy(() => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
  });
}
