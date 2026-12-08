import { SECURITY_HEADER_NAMES } from '@rfp-park/shared';
import { h } from '../dom.js';
import { createRequestCard } from '../widgets/request-card.js';
import { createTimeline } from '../widgets/timeline.js';
import type { StationModule } from './types.js';

export function createMainGate(): StationModule {
  let disposed = false;
  return {
    id: 'main-gate',
    links: [
      {
        labelKey: 'repoApi',
        href: 'https://github.com/newtonlomar/ready-for-production-nodejs/tree/main/showcase/api',
      },
      { labelKey: 'helmet', href: 'https://helmetjs.github.io/' },
      {
        labelKey: 'mdnHeaders',
        href: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Headers',
      },
      { labelKey: 'caddy', href: 'https://caddyserver.com/docs/automatic-https' },
    ],
    async render(container, { t, messages, api, complete, celebrate }) {
      const copy = messages.demo.gate;
      const card = createRequestCard(t);
      const timeline = createTimeline(copy.steps, t);
      const facts = h('dl', { class: 'facts' });
      const headers = h('div', { class: 'gate-headers' });
      const button = h('button', { class: 'btn btn-primary', type: 'button' }, copy.knock);
      let running = false;
      container.append(
        h('div', { class: 'demo-actions' }, button),
        timeline.el,
        card.el,
        facts,
        headers
      );

      const run = async (): Promise<void> => {
        if (running) return;
        running = true;
        button.disabled = true;
        timeline.reset();
        timeline.setState(0, 'active');
        card.setPending('GET', '/api/v1/gate');
        const result = await api.gate();
        if (disposed) return;
        card.setResult(result);
        timeline.setState(0, result.ok ? 'done' : 'error');
        facts.replaceChildren();
        headers.replaceChildren();
        if (result.ok) {
          timeline.setState(1, 'done');
          timeline.setState(2, 'done');
          const { data } = result;
          const fact = (label: string, value: string): void => {
            facts.append(h('div', { class: 'fact' }, h('dt', {}, label), h('dd', {}, value)));
          };
          fact(copy.protocol, data.protocol.toUpperCase());
          fact(copy.tls, data.tlsVersion ?? copy.noTls);
          fact(copy.http, `HTTP/${data.httpVersion}`);

          const present = SECURITY_HEADER_NAMES.filter((name) => data.headers[name] !== undefined);
          const list = h('ul', { class: 'header-list' });
          for (const name of present) {
            list.append(
              h(
                'li',
                {},
                h('code', { class: 'header-name' }, name),
                h('code', { class: 'header-value' }, data.headers[name] ?? ''),
                h('p', {}, copy.headers[name])
              )
            );
          }
          headers.append(
            h('h4', {}, copy.headersTitle),
            present.length === 0 ? h('p', { class: 'muted' }, copy.headersEmpty) : list,
            ...(data.protocol === 'http' ? [h('p', { class: 'note' }, copy.httpNote)] : [])
          );
          complete();
          celebrate('gate-open');
        }
        button.textContent = copy.knockAgain;
        button.disabled = false;
        running = false;
      };

      button.addEventListener('click', () => void run());
      await run();
    },
    dispose() {
      disposed = true;
    },
  };
}
