/**
 * Gentle focus cues for live demos: when a result lands (an aria-live region fills in, or a request card
 * settles) the element glows softly for ~1.2 s and is scrolled into view if it is off screen.
 * No shaking or flashing; with prefers-reduced-motion the glow is a still outline and the scroll is instant.
 */

const CUE_MS = 1200;
const MIN_GAP_MS = 700;
const SETTLE_MS = 500;
const TARGETS = '[aria-live], [role="status"], .request-card';

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function cue(el: HTMLElement): void {
  el.classList.remove('cue');
  void el.offsetWidth;
  el.classList.add('cue');
  el.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  setTimeout(() => el.classList.remove('cue'), CUE_MS);
}

/** Watches a demo body and cues whatever result area changes. Returns the stop function. */
export function watchCues(root: HTMLElement): () => void {
  const last = new WeakMap<Element, number>();
  const startedAt = performance.now();
  const consider = (node: Node | null): void => {
    const el = node instanceof Element ? node : (node?.parentElement ?? null);
    const target = el?.closest<HTMLElement>(TARGETS);
    if (!target || !root.contains(target) || target.classList.contains('note')) return;
    if (target.matches('.request-card') && target.dataset.state === 'pending') return;
    if (performance.now() - startedAt < SETTLE_MS) return;
    if (!target.hasChildNodes() || target.textContent?.trim() === '') return;
    const now = performance.now();
    if (now - (last.get(target) ?? -Infinity) < MIN_GAP_MS) return;
    last.set(target, now);
    cue(target);
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) consider(record.target);
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-state'],
  });
  return () => observer.disconnect();
}
