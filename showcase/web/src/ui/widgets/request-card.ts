import type { ApiResult } from '../api.js';
import type { Translate } from '../i18n.js';
import { clear, h } from '../dom.js';
import { createJsonView } from './json-view.js';

export interface RequestCard {
  el: HTMLElement;
  setPending(method: string, path: string): void;
  setResult(result: ApiResult<unknown>): void;
}

function statusTone(status: number): 'ok' | 'warn' | 'bad' | 'idle' {
  if (status === 0) return 'bad';
  if (status < 300) return 'ok';
  if (status < 500) return 'warn';
  return 'bad';
}

/** Latency on a log scale: 1 ms is a sliver, 1000 ms fills the track. */
function barPercent(ms: number): number {
  return Math.max(4, Math.min(100, (Math.log10(Math.max(ms, 1)) / 3) * 100));
}

function formatMs(ms: number): string {
  return ms < 10 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`;
}

export function createRequestCard(t: Translate): RequestCard {
  const el = h('article', { class: 'request-card', 'aria-live': 'polite' });
  const body = h('div', { class: 'request-body' });
  el.append(body);

  function head(method: string, path: string, pill?: HTMLElement): HTMLElement {
    return h(
      'header',
      { class: 'request-head' },
      h('span', { class: `method method-${method.toLowerCase()}` }, method),
      h('code', { class: 'request-path' }, path),
      pill
    );
  }

  function setPending(method: string, path: string): void {
    el.dataset.state = 'pending';
    clear(body);
    body.append(
      head(method, path, h('span', { class: 'pill pill-idle' }, h('span', { class: 'spinner' }))),
      h('p', { class: 'muted' }, t('card.pending'))
    );
  }

  function setResult(result: ApiResult<unknown>): void {
    el.dataset.state = result.ok ? 'ok' : 'error';
    clear(body);
    const tone = statusTone(result.status);
    const pill = h(
      'span',
      { class: `pill pill-${tone}`, role: 'status' },
      result.status === 0 ? t('card.none') : String(result.status)
    );
    body.append(head(result.method, result.path, pill));

    if (result.status === 0 && !result.ok) {
      const key = result.error.code === 'timeout' ? 'card.timeout' : 'card.networkError';
      body.append(h('p', { class: 'error-text' }, t(key)));
    }

    const serverMs = result.serverMs;
    const serverShare =
      serverMs === null ? 0 : Math.min(100, (serverMs / Math.max(result.ms, serverMs)) * 100);
    const fill = h('div', { class: 'latency-fill' });
    fill.style.width = `${barPercent(result.ms).toFixed(1)}%`;
    if (serverMs !== null) {
      const serverFill = h('div', { class: 'latency-server' });
      serverFill.style.width = `${serverShare.toFixed(1)}%`;
      fill.append(serverFill);
    }
    body.append(
      h(
        'div',
        { class: 'latency' },
        h(
          'div',
          { class: 'latency-label' },
          h('span', {}, t('card.latency')),
          h(
            'strong',
            {},
            `${formatMs(result.ms)} ${t('card.total')}`,
            serverMs === null ? null : ` · ${formatMs(serverMs)} ${t('card.server')}`
          )
        ),
        h('div', { class: 'latency-track', role: 'img', 'aria-label': formatMs(result.ms) }, fill)
      ),
      h(
        'p',
        { class: 'request-id' },
        h('span', {}, t('card.requestId')),
        h('code', {}, result.requestId ?? t('card.none'))
      )
    );

    const details = h('details', { class: 'json-details' });
    details.append(h('summary', {}, t('card.show')));
    if (result.sent !== null) {
      details.append(
        h('p', { class: 'json-label' }, t('card.sentBody')),
        createJsonView(result.sent)
      );
    }
    if (result.body !== null) {
      details.append(h('p', { class: 'json-label' }, t('card.body')), createJsonView(result.body));
    }
    body.append(details);
  }

  return { el, setPending, setResult };
}
