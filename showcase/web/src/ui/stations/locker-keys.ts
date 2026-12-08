import { h, icon, softBreaks } from '../dom.js';
import { createCodeBlock } from '../widgets/code-block.js';
import { createRequestCard } from '../widgets/request-card.js';
import { MASCOT_VISITOR_ID } from './mascot.js';
import type { StationModule } from './types.js';

const POLICY_SQL = `CREATE POLICY visitor_isolation ON lockers
  USING (visitor_id = NULLIF(current_setting('app.visitor_id', true), '')::uuid);`;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function createLockerKeys(): StationModule {
  let disposed = false;
  return {
    id: 'locker-keys',
    links: [
      { labelKey: 'pgRls', href: 'https://www.postgresql.org/docs/17/ddl-rowsecurity.html' },
      {
        labelKey: 'repoMigrations',
        href: 'https://github.com/newtonlomar/ready-for-production-nodejs/tree/main/showcase/api/migrations',
      },
    ],
    render(container, { t, messages, api, complete, celebrate }) {
      const copy = messages.demo.keys;
      const door = h(
        'div',
        { class: 'locker-door', 'data-state': 'idle' },
        h('span', { class: 'locker-vents', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('span', { class: 'locker-lock' }, icon('lock', 30)),
        h('span', { class: 'locker-owner' }, copy.parky),
        h('span', { class: 'locker-state' }, copy.parkyNote)
      );
      const button = h('button', { class: 'btn btn-primary', type: 'button' }, copy.try);
      const outcome = h('div', { class: 'outcome', 'aria-live': 'polite' });
      const own = h(
        'div',
        { class: 'callout' },
        h('p', {}, h('strong', {}, `${copy.ownTitle} `), copy.own)
      );
      container.append(
        h('div', { class: 'locker-stage' }, door, h('div', { class: 'demo-actions' }, button)),
        outcome,
        own
      );

      button.addEventListener('click', async () => {
        button.disabled = true;
        door.dataset.state = 'trying';
        const [result] = await Promise.all([api.peekLocker(MASCOT_VISITOR_ID), sleep(550)]);
        if (disposed) return;
        button.disabled = false;
        button.textContent = copy.tryAgain;
        const card = createRequestCard(t);
        card.setResult(result);
        if (!result.ok) {
          door.dataset.state = 'idle';
          const text =
            result.status === 503 || result.status === 0
              ? copy.unavailable
              : `${result.error.code}: ${result.error.message}`;
          outcome.replaceChildren(h('p', { class: 'error-text' }, text), card.el);
          return;
        }
        door.dataset.state = 'locked';
        const { data } = result;
        const fact = (label: string, value: string, tone: string): HTMLElement =>
          h(
            'div',
            { class: `fact tone-${tone}` },
            h('dt', {}, label),
            h('dd', {}, ...softBreaks(value))
          );
        outcome.replaceChildren(
          h(
            'div',
            { class: 'block' },
            h('h4', {}, copy.result),
            h(
              'dl',
              { class: 'facts' },
              fact(copy.rows, String(data.rowsReturned), 'butter'),
              fact(copy.found, String(data.found), 'mint'),
              fact(copy.code, data.code, 'sky')
            ),
            h('p', { class: 'note' }, `${copy.serverSays}: ${data.explanation}`)
          ),
          h(
            'div',
            { class: 'callout' },
            h('p', {}, h('strong', {}, copy.existsTitle)),
            h('p', {}, copy.exists)
          ),
          h(
            'div',
            { class: 'block' },
            h('h4', {}, copy.sqlTitle),
            createCodeBlock(data.demo.sql, `$1 = ${data.demo.params[0] ?? ''}`),
            h('h4', {}, copy.policyTitle),
            createCodeBlock(`${copy.policyNote}\n${POLICY_SQL}`, 'RLS policy')
          ),
          card.el
        );
        complete();
        celebrate('locker-locked');
      });
    },
    dispose() {
      disposed = true;
    },
  };
}
