import type { LockerResponse } from '@rfp-park/shared';
import type { ApiResult } from '../api.js';
import { h, icon } from '../dom.js';
import { createCodeBlock } from '../widgets/code-block.js';
import { createRequestCard } from '../widgets/request-card.js';
import type { StationModule } from './types.js';

/** Looks like an attack, fits the 24 character limit. The API stores it as plain text. */
const INJECTION = "x'); DROP TABLE x;--";

type Kind = 'save' | 'check' | 'inject';

export function createLockers(): StationModule {
  let disposed = false;
  const cleanups: (() => void)[] = [];

  return {
    id: 'lockers',
    links: [
      { labelKey: 'pgUpsert', href: 'https://www.postgresql.org/docs/17/sql-insert.html' },
      {
        labelKey: 'owaspSql',
        href: 'https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html',
      },
      { labelKey: 'nodePg', href: 'https://node-postgres.com/features/queries' },
      {
        labelKey: 'repoMigrations',
        href: 'https://github.com/newtonlomar/ready-for-production-nodejs/tree/main/showcase/api/migrations',
      },
    ],
    render(container, ctx) {
      const { t, messages, api, services, complete, celebrate } = ctx;
      const copy = messages.demo.lockers;
      const uid = Math.random().toString(36).slice(2, 8);
      const existing = services.locker();

      const welcomeText = h(
        'span',
        {},
        existing ? copy.welcomeBack.replace('{name}', existing.nickname) : ''
      );
      const welcome = h(
        'p',
        { class: 'banner', hidden: existing === null },
        icon('check', 18),
        welcomeText
      );

      const nickname = h('input', {
        id: `nick-${uid}`,
        class: 'field-input',
        type: 'text',
        autocomplete: 'off',
        maxlength: '40',
        placeholder: copy.nicknamePlaceholder,
        value: existing?.nickname ?? '',
      });
      const dot = h('span', { class: 'color-dot' });
      const colorText = h('code', {});
      const paintColor = (hex: string): void => {
        dot.style.setProperty('--swatch', hex);
        colorText.textContent = hex;
      };
      paintColor(services.carColor());
      cleanups.push(services.onColor(paintColor));

      const save = h('button', { class: 'btn btn-primary', type: 'submit' }, copy.save);
      const check = h('button', { class: 'btn btn-ghost', type: 'button' }, copy.check);
      const inject = h('button', { class: 'btn btn-quiet', type: 'button' }, copy.inject);
      const form = h(
        'form',
        { class: 'ticket-form', novalidate: true },
        h('label', { class: 'field', for: nickname.id }, h('span', {}, copy.nickname), nickname),
        h('div', { class: 'color-row' }, dot, h('span', {}, copy.colorLabel), colorText),
        h('div', { class: 'demo-actions' }, save, check, inject),
        h('p', { class: 'note' }, copy.note)
      );

      const okChip = h('li', { class: 'chip-check' }, copy.seenSave);
      const reloadChip = h('li', { class: 'chip-check' }, copy.seenReload);
      const outcome = h('div', { class: 'outcome', 'aria-live': 'polite' });
      container.append(
        welcome,
        form,
        h('ul', { class: 'check-chips' }, okChip, reloadChip),
        outcome
      );

      let saved = existing !== null;
      let proven = false;
      const mark = (chip: HTMLElement): void => {
        if (chip.dataset.done === 'true') return;
        chip.dataset.done = 'true';
        chip.prepend(icon('check', 14));
      };
      if (saved) mark(okChip);

      const busy = (on: boolean): void => {
        for (const button of [save, check, inject]) button.disabled = on;
      };

      const failure = (result: ApiResult<LockerResponse>, card: HTMLElement): void => {
        if (result.ok) return;
        const text =
          result.status === 404
            ? copy.empty
            : result.status === 503 || result.status === 0
              ? copy.unavailable
              : `${result.error.code}: ${result.error.message}`;
        outcome.replaceChildren(h('p', { class: 'error-text' }, text), card);
      };

      const show = (
        result: ApiResult<LockerResponse>,
        kind: Kind,
        storedNickname?: string
      ): void => {
        const card = createRequestCard(t);
        card.setResult(result);
        if (!result.ok) return failure(result, card.el);
        const { data } = result;
        const db = data.demo.dbMs;
        const other = Math.max(0, result.ms - db);
        const tile = (label: string, value: number, tone: string): HTMLElement =>
          h(
            'div',
            { class: `fact tone-${tone}` },
            h('dt', {}, label),
            h('dd', {}, `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`)
          );
        const lockerDot = h('span', { class: 'color-dot big' });
        lockerDot.style.setProperty('--swatch', data.carColor);
        const params = h(
          'ol',
          { class: 'param-list' },
          ...data.demo.params.map((value, index) =>
            h('li', {}, h('code', { class: 'param-key' }, `$${index + 1}`), h('code', {}, value))
          )
        );
        outcome.replaceChildren(
          h(
            'div',
            { class: 'locker-card' },
            lockerDot,
            h(
              'div',
              {},
              h('p', { class: 'locker-name' }, data.nickname),
              h(
                'p',
                { class: 'note' },
                kind === 'check' ? copy.found : copy.saved,
                ' · ',
                data.carColor
              )
            )
          ),
          ...(kind === 'inject'
            ? [
                h(
                  'div',
                  { class: 'callout' },
                  h('p', {}, copy.injectWhy),
                  h(
                    'p',
                    {},
                    h('strong', {}, `${copy.injectStored} `),
                    h('code', {}, storedNickname ?? data.nickname)
                  ),
                  h('p', {}, copy.tableAlive),
                  h('p', { class: 'note' }, copy.injectNote)
                ),
              ]
            : []),
          h(
            'div',
            { class: 'block' },
            h('h4', {}, copy.timingTitle),
            h(
              'dl',
              { class: 'facts' },
              tile(copy.dbTime, db, 'butter'),
              tile(copy.otherTime, other, 'mint'),
              tile(copy.roundTrip, result.ms, 'sky')
            )
          ),
          h(
            'div',
            { class: 'block' },
            h('h4', {}, copy.sqlTitle),
            createCodeBlock(
              data.demo.sql,
              result.method === 'PUT' ? 'INSERT … ON CONFLICT' : 'SELECT'
            ),
            h('h4', {}, copy.paramsTitle),
            params,
            h('p', { class: 'note' }, copy.paramsNote)
          ),
          card.el
        );
        if (!proven) {
          outcome.append(
            h(
              'div',
              { class: 'demo-actions' },
              h('p', { class: 'note' }, copy.reloadHint),
              h(
                'button',
                { class: 'btn btn-ghost', type: 'button', onclick: () => location.reload() },
                copy.reload
              )
            )
          );
        }
      };

      const put = async (name: string, kind: Kind): Promise<void> => {
        busy(true);
        const result = await api.putLocker({ nickname: name, carColor: services.carColor() });
        if (disposed) return;
        let stored: string | undefined;
        if (result.ok) {
          services.setLocker({ nickname: result.data.nickname, carColor: result.data.carColor });
          saved = true;
          mark(okChip);
          celebrate('locker-saved');
          if (kind === 'inject') {
            const readback = await api.getLocker();
            if (disposed) return;
            if (readback.ok) stored = readback.data.nickname;
          }
        }
        show(result, kind, stored);
        busy(false);
      };

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        void put(nickname.value, 'save');
      });
      inject.addEventListener('click', () => void put(INJECTION, 'inject'));
      check.addEventListener('click', async () => {
        busy(true);
        const result = await api.getLocker();
        if (disposed) return;
        if (result.ok) {
          services.setLocker({ nickname: result.data.nickname, carColor: result.data.carColor });
          if (services.lockerExistedAtLoad()) {
            proven = true;
            saved = true;
            mark(okChip);
            mark(reloadChip);
            welcomeText.textContent = copy.welcomeBack.replace('{name}', result.data.nickname);
            welcome.hidden = false;
            celebrate('locker-opened');
          }
        }
        show(result, 'check');
        if (saved && proven) complete();
        busy(false);
      });
    },
    dispose() {
      disposed = true;
      for (const off of cleanups) off();
    },
  };
}
