import type { PopcornResponse } from '@rfp-park/shared';
import type { StationAnimationName } from '../../world/animations.js';
import type { ApiResult } from '../api.js';
import { format, h, icon } from '../dom.js';
import { CAR_COLORS } from '../hud.js';
import { createCodeBlock } from '../widgets/code-block.js';
import { createRequestCard } from '../widgets/request-card.js';
import type { StationModule } from './types.js';

type Animation = StationAnimationName<'popcorn'>;

const POPPING: Animation = 'popcorn-popping';
const READY: Animation = 'popcorn-ready';
const STALE: Animation = 'popcorn-stale';
/** Matches POPCORN_TTL_SECONDS in the API: only used to size the ring. */
const TTL_TOTAL_SECONDS = 30;
/** A reply slower than this can only be a MISS (a HIT takes milliseconds). */
const MISS_HINT_MS = 300;

const CACHE_ASIDE = `async function leaderboard() {
  const cached = await redis.get(KEY);          // 1. ask the cache first
  if (cached) return cached;                    //    HIT: milliseconds

  const batch = await postgres.heavyQuery();    // 2. MISS: slow, but only once
  await redis.set(KEY, batch, { EX: 30 });      // 3. keep it with a TTL
  return batch;
}

// The data changed? Invalidate: the next visitor pays for a fresh batch.
await redis.del(KEY);`;

export function createPopcorn(): StationModule {
  let disposed = false;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let missTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    id: 'popcorn',
    links: [
      {
        labelKey: 'redisCache',
        href: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside',
      },
      {
        labelKey: 'repoPopcorn',
        href: 'https://github.com/newtonlomar/ready-for-production-nodejs/blob/main/showcase/api/src/popcorn.ts',
      },
    ],
    render(container, ctx) {
      const { t, messages, api, services, complete, celebrate } = ctx;
      const copy = messages.demo.popcorn;

      const buy = h('button', { class: 'btn btn-primary', type: 'button' }, copy.buy);
      const discard = h('button', { class: 'btn btn-ghost', type: 'button' }, copy.discard);
      const status = h('p', { class: 'muted', role: 'status', hidden: true });
      const barFill = h('div', { class: 'bar-fill' });
      const bar = h('div', { class: 'bar-track popping', hidden: true }, barFill);

      // TTL ring
      const ringValue = h('span', { class: 'ring-value' }, copy.ttlNone);
      const ring = h(
        'div',
        { class: 'ring', role: 'img', 'aria-label': copy.ttlTitle },
        h('div', { class: 'ring-inner' }, ringValue)
      );
      const paintRing = (remaining: number | null): void => {
        if (remaining === null) {
          ring.style.setProperty('--p', '0');
          ringValue.textContent = copy.ttlNone;
          ring.dataset.state = 'none';
          return;
        }
        ring.style.setProperty('--p', String((remaining / TTL_TOTAL_SECONDS) * 100));
        ringValue.textContent = `${remaining}s`;
        ring.dataset.state = remaining <= 5 ? 'low' : 'fresh';
      };
      paintRing(null);

      const result = h('div', { class: 'outcome' });
      const more = h('div', { class: 'outcome' });
      const notice = h('div', { class: 'outcome', 'aria-live': 'polite' });
      const chartMissValue = h('strong', {}, copy.chartWaiting);
      const chartHitValue = h('strong', {}, copy.chartWaiting);
      const missFill = h('div', { class: 'bar-fill miss' });
      const hitFill = h('div', { class: 'bar-fill hit' });
      const chart = h(
        'div',
        { class: 'block' },
        h('h4', {}, copy.chartTitle),
        h(
          'div',
          { class: 'bar-row' },
          h('span', {}, copy.chartMiss),
          chartMissValue,
          h('div', { class: 'bar-track' }, missFill)
        ),
        h(
          'div',
          { class: 'bar-row' },
          h('span', {}, copy.chartHit),
          chartHitValue,
          h('div', { class: 'bar-track' }, hitFill)
        )
      );
      const okChip = h('li', { class: 'chip-check' }, copy.seenMiss);
      const hitChip = h('li', { class: 'chip-check' }, copy.seenHit);

      container.append(
        h('div', { class: 'demo-actions' }, buy, discard),
        status,
        bar,
        h('ul', { class: 'check-chips' }, okChip, hitChip),
        h(
          'div',
          { class: 'batch-row' },
          h('div', { class: 'ring-box' }, ring, h('p', { class: 'note' }, copy.ttlTitle)),
          result
        ),
        more,
        notice,
        chart,
        h(
          'div',
          { class: 'block' },
          h('h4', {}, copy.codeTitle),
          createCodeBlock(CACHE_ASIDE, 'TypeScript')
        )
      );

      const seen = { miss: false, hit: false };
      let missMs = 0;
      let hitMs = 0;
      let endsAt: number | null = null;
      let staleFired = false;

      const mark = (chip: HTMLElement): void => {
        if (chip.dataset.done === 'true') return;
        chip.dataset.done = 'true';
        chip.prepend(icon('check', 14));
      };
      const paintChart = (): void => {
        const max = Math.max(missMs, hitMs, 1);
        if (missMs > 0) {
          chartMissValue.textContent = `${Math.round(missMs)} ms`;
          missFill.style.width = `${Math.max(3, (missMs / max) * 100)}%`;
        }
        if (hitMs > 0) {
          chartHitValue.textContent = `${hitMs < 10 ? hitMs.toFixed(1) : Math.round(hitMs)} ms`;
          hitFill.style.width = `${Math.max(3, (hitMs / max) * 100)}%`;
        }
      };
      const callout = (title: string, text: string): HTMLElement =>
        h('div', { class: 'callout' }, h('p', {}, h('strong', {}, title)), h('p', {}, text));

      const tick = (): void => {
        if (endsAt === null) return;
        const remaining = Math.max(0, Math.ceil((endsAt - performance.now()) / 1000));
        paintRing(remaining);
        if (remaining === 0 && !staleFired) {
          staleFired = true;
          endsAt = null;
          paintRing(null);
          celebrate(STALE);
          notice.replaceChildren(callout(copy.staleTitle, copy.staleText));
        }
      };
      ticker = setInterval(tick, 250);

      const setBusy = (on: boolean): void => {
        buy.disabled = on;
        discard.disabled = on;
      };

      const showFailure = (res: ApiResult<PopcornResponse>): void => {
        if (res.ok) return;
        let text = copy.unavailable;
        if (res.status === 429) {
          text = format(copy.coolingText, { n: res.headers['retry-after'] ?? '?' });
          notice.replaceChildren(callout(copy.coolingTitle, text));
          return;
        }
        if (res.status === 503 && res.error.code === 'POPCORN_BUSY') text = copy.busyText;
        notice.replaceChildren(h('p', { class: 'error-text' }, text));
      };

      const showBatch = (res: ApiResult<PopcornResponse> & { ok: true }): void => {
        const { data: body } = res;
        const { demo } = body;
        const card = createRequestCard(t);
        card.setResult(res);
        const big = demo.cache === 'MISS' ? demo.sourceMs : res.ms;
        const title =
          demo.cache === 'MISS'
            ? copy.missTitle
            : demo.cache === 'HIT'
              ? copy.hitTitle
              : copy.bypassTitle;
        const text =
          demo.cache === 'MISS'
            ? copy.missText
            : demo.cache === 'HIT'
              ? copy.hitText
              : copy.bypassText;
        const rows = body.data.slice(0, 6);
        const maxLockers = Math.max(1, ...rows.map((row) => row.lockers));
        const list = h(
          'ul',
          { class: 'color-bars', 'aria-label': copy.leaderboard },
          ...rows.map((row) => {
            const dot = h('span', { class: 'color-dot' });
            dot.style.setProperty('--swatch', row.carColor);
            const fill = h('i');
            fill.style.width = `${(row.lockers / maxLockers) * 100}%`;
            return h(
              'li',
              {},
              dot,
              h('code', {}, row.carColor),
              h('span', { class: 'bar-mini' }, fill),
              h('b', {}, String(row.lockers))
            );
          })
        );
        result.replaceChildren(
          h(
            'div',
            { class: `cache-card cache-${demo.cache.toLowerCase()}` },
            h(
              'span',
              { class: 'cache-pill' },
              copy[demo.cache.toLowerCase() as 'miss' | 'hit' | 'bypass']
            ),
            h(
              'p',
              { class: 'big-number' },
              `${big < 10 ? big.toFixed(1) : Math.round(big)}`,
              h('small', {}, ' ms')
            ),
            h('p', { class: 'note' }, demo.cache === 'MISS' ? copy.heavyQuery : copy.roundTrip),
            h('p', { class: 'cache-title' }, title),
            h('p', {}, text)
          )
        );
        more.replaceChildren(
          h('p', { class: 'note' }, `${copy.key}: `, h('code', {}, demo.key)),
          ...(rows.length > 0
            ? [h('div', { class: 'block' }, h('h4', {}, copy.leaderboard), list)]
            : []),
          card.el
        );
        notice.replaceChildren();
      };

      buy.addEventListener('click', async () => {
        setBusy(true);
        notice.replaceChildren();
        status.hidden = false;
        status.textContent = copy.asking;
        bar.hidden = true;
        bar.classList.remove('popping');
        missTimer = setTimeout(() => {
          status.textContent = copy.popping;
          bar.hidden = false;
          void bar.offsetWidth;
          bar.classList.add('popping');
          celebrate(POPPING);
        }, MISS_HINT_MS);
        const res = await api.popcornLeaderboard();
        clearTimeout(missTimer);
        if (disposed) return;
        status.hidden = true;
        bar.hidden = true;
        setBusy(false);
        buy.textContent = copy.buyAgain;
        if (!res.ok) return showFailure(res);

        const { demo } = res.data;
        celebrate(READY);
        if (demo.cache === 'MISS') {
          missMs = res.ms;
          seen.miss = true;
          mark(okChip);
        } else if (demo.cache === 'HIT') {
          hitMs = res.ms;
          seen.hit = true;
          mark(hitChip);
        }
        staleFired = false;
        endsAt =
          demo.ttlRemainingSeconds === null
            ? null
            : performance.now() + demo.ttlRemainingSeconds * 1000;
        paintRing(demo.ttlRemainingSeconds);
        paintChart();
        showBatch(res);
        if (seen.miss && seen.hit) complete();
      });

      discard.addEventListener('click', async () => {
        setBusy(true);
        const current = services.carColor();
        const index = CAR_COLORS.findIndex((entry) => entry.hex === current);
        const next = CAR_COLORS[(index + 1) % CAR_COLORS.length]?.hex ?? CAR_COLORS[0].hex;
        const nickname = services.locker()?.nickname ?? 'Popcorn fan';
        const res = await api.putLocker({ nickname, carColor: next });
        if (disposed) return;
        setBusy(false);
        if (!res.ok) {
          notice.replaceChildren(h('p', { class: 'error-text' }, copy.unavailable));
          return;
        }
        services.setLocker({ nickname: res.data.nickname, carColor: res.data.carColor });
        services.setCarColor(res.data.carColor);
        if (res.data.popcornBatchDiscarded === true) {
          endsAt = null;
          paintRing(null);
          notice.replaceChildren(callout(copy.discardedTitle, copy.discardedText));
        } else {
          notice.replaceChildren(h('p', { class: 'note' }, copy.notCached));
        }
      });
    },
    dispose() {
      disposed = true;
      clearInterval(ticker);
      clearTimeout(missTimer);
    },
  };
}
