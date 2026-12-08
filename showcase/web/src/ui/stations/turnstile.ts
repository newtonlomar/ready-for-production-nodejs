import {
  TURNSTILE_LIMIT,
  TURNSTILE_WINDOW_SECONDS,
  type TurnstilePassResponse,
} from '@rfp-park/shared';
import type { StationAnimationName } from '../../world/animations.js';
import type { ApiResult } from '../api.js';
import { format, h, icon } from '../dom.js';
import { createRequestCard } from '../widgets/request-card.js';
import type { StationModule } from './types.js';

type Animation = StationAnimationName<'turnstile'>;
const PASS: Animation = 'turnstile-pass';
const BLOCKED: Animation = 'turnstile-blocked';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function createTurnstile(): StationModule {
  let disposed = false;
  let ticker: ReturnType<typeof setInterval> | undefined;

  return {
    id: 'turnstile',
    links: [
      {
        labelKey: 'mdn429',
        href: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429',
      },
      { labelKey: 'redisIncr', href: 'https://redis.io/docs/latest/commands/incr/' },
      {
        labelKey: 'ratelimitHeaders',
        href: 'https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/',
      },
      {
        labelKey: 'repoRateLimit',
        href: 'https://github.com/newtonlomar/ready-for-production-nodejs/blob/main/showcase/api/src/redis/rate-limit.ts',
      },
    ],
    render(container, ctx) {
      const { t, messages, api, complete, celebrate } = ctx;
      const copy = messages.demo.turnstile;

      const push = h(
        'button',
        { class: 'turnstile-btn', type: 'button' },
        h('span', { class: 'turnstile-arms' }, icon('wheel', 56)),
        h('span', {}, copy.push)
      );
      const lamps = Array.from({ length: TURNSTILE_LIMIT }, () =>
        h('li', { class: 'lamp', 'data-on': 'true' })
      );
      const lampList = h('ol', { class: 'lamps', 'aria-label': copy.lamps }, ...lamps);
      const lampText = h('p', { class: 'note', role: 'status' });
      const paintLamps = (remaining: number, blocked = false): void => {
        lamps.forEach((lamp, index) => {
          lamp.dataset.on = String(index < remaining);
          lamp.dataset.blocked = String(blocked);
        });
        lampText.textContent = `${copy.lamps}: ${remaining}/${TURNSTILE_LIMIT}`;
      };
      paintLamps(TURNSTILE_LIMIT);

      const headerCells = {
        'ratelimit-limit': h('dd', {}, '-'),
        'ratelimit-remaining': h('dd', {}, '-'),
        'ratelimit-reset': h('dd', {}, '-'),
        'retry-after': h('dd', {}, '-'),
      };
      const headerLabels: [keyof typeof headerCells, string][] = [
        ['ratelimit-limit', copy.limit],
        ['ratelimit-remaining', copy.remaining],
        ['ratelimit-reset', copy.reset],
        ['retry-after', copy.retryAfter],
      ];
      const headerTable = h(
        'dl',
        { class: 'header-table' },
        ...headerLabels.map(([name, label]) =>
          h('div', { class: 'header-row' }, h('dt', {}, h('code', {}, label)), headerCells[name])
        )
      );

      const message = h('div', { class: 'outcome', 'aria-live': 'polite' });
      const cardSlot = createRequestCard(t);
      const showMe = h('button', { class: 'btn btn-ghost', type: 'button' }, copy.showMe);
      const blockedChip = h('li', { class: 'chip-check' }, copy.seenBlocked);
      const resetChip = h('li', { class: 'chip-check' }, copy.seenReset);

      container.append(
        h(
          'div',
          { class: 'turnstile-stage' },
          push,
          h(
            'p',
            { class: 'turnstile-hint' },
            icon('flag', 16),
            format(copy.hint, { limit: TURNSTILE_LIMIT, window: TURNSTILE_WINDOW_SECONDS })
          ),
          lampList,
          lampText
        ),
        h('ul', { class: 'check-chips' }, blockedChip, resetChip),
        message,
        h('div', { class: 'block' }, h('h4', {}, copy.headersTitle), headerTable),
        cardSlot.el,
        h(
          'div',
          { class: 'callout' },
          h('p', {}, h('strong', {}, `${copy.gameTitle}: `), copy.game),
          h('div', { class: 'demo-actions' }, showMe)
        ),
        h(
          'div',
          { class: 'callout' },
          h('p', {}, h('strong', {}, copy.whyTitle)),
          h('p', {}, copy.why)
        )
      );

      const seen = { blocked: false, reset: false };
      let blockedUntil: number | null = null;
      const mark = (chip: HTMLElement): void => {
        if (chip.dataset.done === 'true') return;
        chip.dataset.done = 'true';
        chip.prepend(icon('check', 14));
      };
      const blockedMessage = (seconds: number): HTMLElement =>
        h(
          'div',
          { class: 'refusal' },
          h('p', { class: 'refusal-title' }, copy.blockedTitle),
          h(
            'p',
            {},
            format(copy.blockedText, {
              limit: TURNSTILE_LIMIT,
              window: TURNSTILE_WINDOW_SECONDS,
              n: seconds,
            })
          )
        );

      const tick = (): void => {
        if (blockedUntil === null) return;
        const left = Math.max(0, Math.ceil((blockedUntil - performance.now()) / 1000));
        headerCells['retry-after'].textContent = format(copy.seconds, { n: left });
        if (left > 0) {
          message.replaceChildren(blockedMessage(left));
          return;
        }
        blockedUntil = null;
        seen.reset = true;
        mark(resetChip);
        paintLamps(TURNSTILE_LIMIT);
        message.replaceChildren(
          h('div', { class: 'banner' }, icon('check', 18), h('span', {}, copy.reopened))
        );
        if (seen.blocked) complete();
      };
      ticker = setInterval(tick, 250);

      const paintHeaders = (headers: Record<string, string>): void => {
        for (const [name, cell] of Object.entries(headerCells)) {
          cell.textContent = headers[name] ?? '-';
        }
      };

      /** One push. Returns true once the turnstile has answered 429. */
      const pushOnce = async (): Promise<boolean> => {
        push.disabled = true;
        push.classList.remove('spin');
        void push.offsetWidth;
        push.classList.add('spin');
        const res: ApiResult<TurnstilePassResponse> = await api.turnstilePass();
        if (disposed) return false;
        push.disabled = false;
        cardSlot.setResult(res);
        paintHeaders(res.headers);
        if (res.ok) {
          blockedUntil = null;
          paintLamps(res.data.remaining);
          celebrate(PASS);
          message.replaceChildren(
            h(
              'div',
              { class: 'banner' },
              icon('check', 18),
              h(
                'span',
                {},
                `${copy.passTitle}. ${format(copy.passText, { n: res.data.remaining, s: res.data.resetSeconds })}`
              )
            )
          );
          return false;
        }
        if (res.status === 429) {
          const seconds = Number(res.headers['retry-after'] ?? TURNSTILE_WINDOW_SECONDS);
          blockedUntil = performance.now() + seconds * 1000;
          seen.blocked = true;
          mark(blockedChip);
          paintLamps(0, true);
          celebrate(BLOCKED);
          message.replaceChildren(blockedMessage(seconds));
          return true;
        }
        message.replaceChildren(
          h('p', { class: 'error-text' }, res.status === 503 ? copy.closed : copy.unavailable)
        );
        return false;
      };

      push.addEventListener('click', () => void pushOnce());
      showMe.addEventListener('click', async () => {
        showMe.disabled = true;
        push.disabled = true;
        showMe.textContent = copy.showing;
        for (let attempt = 0; attempt < TURNSTILE_LIMIT + 3; attempt += 1) {
          if (await pushOnce()) break;
          if (disposed) return;
          push.disabled = true;
          await sleep(380);
        }
        if (disposed) return;
        showMe.disabled = false;
        push.disabled = false;
        showMe.textContent = copy.showMe;
        if (seen.blocked) complete();
      });
    },
    dispose() {
      disposed = true;
      clearInterval(ticker);
    },
  };
}
