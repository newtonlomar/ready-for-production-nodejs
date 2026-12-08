import { format, h, icon } from '../dom.js';
import type { OpenApiDocument } from '../api.js';
import type { StationModule } from './types.js';

export function createParkMap(): StationModule {
  let disposed = false;
  return {
    id: 'park-map',
    links: [
      { labelKey: 'openapi', href: 'https://spec.openapis.org/oas/latest.html' },
      { labelKey: 'swagger', href: 'https://swagger.io/tools/swagger-ui/' },
      {
        labelKey: 'repoApi',
        href: 'https://github.com/newtonlomar/ready-for-production-nodejs/tree/main/showcase/api',
      },
    ],
    async render(container, { t, messages, api, complete, celebrate }) {
      const copy = messages.demo.map;
      const open = h(
        'a',
        { class: 'btn btn-primary', href: '/docs', target: '_blank', rel: 'noopener' },
        copy.open,
        icon('external', 18)
      );
      const reload = h('button', { class: 'btn btn-ghost', type: 'button' }, copy.reload);
      const list = h('ul', { class: 'route-list' });
      const status = h('p', { class: 'muted', role: 'status' }, copy.loading);
      container.append(
        h('div', { class: 'demo-actions' }, open, reload),
        h('h4', {}, copy.routes),
        status,
        list
      );

      const show = (doc: OpenApiDocument): void => {
        list.replaceChildren();
        const used = api.used();
        let count = 0;
        for (const [path, methods] of Object.entries(doc.paths)) {
          for (const [method, operation] of Object.entries(methods)) {
            count += 1;
            const wasUsed = used.has(`${method.toUpperCase()} ${path}`);
            list.append(
              h(
                'li',
                { class: 'route', 'data-used': wasUsed ? 'true' : undefined },
                h('span', { class: `method method-${method}` }, method.toUpperCase()),
                h('code', {}, path),
                operation.summary === undefined
                  ? null
                  : h('span', { class: 'route-summary' }, operation.summary),
                wasUsed
                  ? h(
                      'span',
                      { class: 'route-used', title: copy.used },
                      icon('check', 14),
                      h('span', { class: 'sr-only' }, copy.used)
                    )
                  : null
              )
            );
          }
        }
        status.textContent = count === 0 ? copy.empty : format(copy.count, { n: count });
      };

      const load = async (): Promise<void> => {
        status.textContent = copy.loading;
        const result = await api.openapi();
        if (disposed) return;
        if (!result.ok) {
          status.textContent = t(
            result.error.code === 'timeout' ? 'card.timeout' : 'card.networkError'
          );
          status.className = 'error-text';
          return;
        }
        status.className = 'muted';
        show(result.data);
        complete();
        celebrate('map-unfolded');
      };

      open.addEventListener('click', () => {
        complete();
        celebrate('map-unfolded');
      });
      reload.addEventListener('click', () => void load());
      await load();
    },
    dispose() {
      disposed = true;
    },
  };
}
