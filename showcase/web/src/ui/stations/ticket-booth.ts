import type { TicketResponse } from '@rfp-park/shared';
import { format, h, icon } from '../dom.js';
import type { ApiErrorBody, ApiResult } from '../api.js';
import { createCodeBlock } from '../widgets/code-block.js';
import { createRequestCard } from '../widgets/request-card.js';
import type { StationModule } from './types.js';

const SCHEMA_SNIPPET = `const ticketRequestSchema = z.object({
  visitorName: z.string().trim().normalize('NFC')
    .min(2).max(24)
    .regex(/^[\\p{L}\\p{M}][\\p{L}\\p{M} '.-]*$/u),
  rideCount: z.number().int().min(1).max(10),
});`;

const BROKEN_TICKET = { visitorName: 'X', rideCount: 99 };
const VALID_EXAMPLE = { visitorName: 'Ada Lovelace', rideCount: 3 };

export function createTicketBooth(): StationModule {
  let disposed = false;
  let autofillTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    id: 'ticket-booth',
    links: [
      { labelKey: 'zod', href: 'https://zod.dev/' },
      {
        labelKey: 'mdnStatus',
        href: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status',
      },
      {
        labelKey: 'repoApi',
        href: 'https://github.com/newtonlomar/ready-for-production-nodejs/tree/main/showcase/api',
      },
    ],
    render(container, { t, messages, api, complete, celebrate }) {
      const copy = messages.demo.ticket;
      const card = createRequestCard(t);
      const nameInput = h('input', {
        id: `ticket-name-${Math.random().toString(36).slice(2, 8)}`,
        class: 'field-input',
        type: 'text',
        name: 'visitorName',
        autocomplete: 'off',
        placeholder: copy.namePlaceholder,
      });
      const ridesInput = h('input', {
        id: `ticket-rides-${Math.random().toString(36).slice(2, 8)}`,
        class: 'field-input',
        type: 'number',
        name: 'rideCount',
        value: '3',
        inputmode: 'numeric',
      });
      const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, copy.submit);
      const broken = h('button', { class: 'btn btn-ghost', type: 'button' }, copy.broken);
      const form = h(
        'form',
        { class: 'ticket-form', novalidate: true },
        h('label', { class: 'field', for: nameInput.id }, h('span', {}, copy.name), nameInput),
        h('label', { class: 'field', for: ridesInput.id }, h('span', {}, copy.rides), ridesInput),
        h('div', { class: 'demo-actions' }, submit, broken),
        h('p', { class: 'note' }, copy.note)
      );
      const outcome = h('div', { class: 'outcome', 'aria-live': 'polite' });
      const seen = { ok: false, bad: false };
      const okChip = h('li', { class: 'chip-check' }, copy.seenOk);
      const badChip = h('li', { class: 'chip-check' }, copy.seenBad);
      const chips = h('ul', { class: 'check-chips' }, okChip, badChip);
      container.append(
        form,
        chips,
        outcome,
        card.el,
        createCodeBlock(SCHEMA_SNIPPET, copy.codeTitle)
      );

      const mark = (chip: HTMLElement): void => {
        chip.dataset.done = 'true';
        chip.prepend(icon('check', 14));
      };
      const checkDone = (): void => {
        if (seen.ok && seen.bad) complete();
      };

      const showTicket = (ticket: TicketResponse): void => {
        outcome.replaceChildren(
          h(
            'div',
            { class: 'ticket-wrap' },
            h(
              'div',
              { class: 'ticket' },
              h('p', { class: 'ticket-title' }, copy.goodTitle),
              h('p', { class: 'ticket-name' }, ticket.visitorName),
              h('p', { class: 'ticket-meta' }, format(copy.ticketRides, { n: ticket.rideCount })),
              h('code', { class: 'ticket-id' }, ticket.id)
            )
          )
        );
      };

      const showError = (error: ApiErrorBody, why: string): void => {
        const details = 'details' in error ? error.details : undefined;
        outcome.replaceChildren(
          h(
            'div',
            { class: 'refusal' },
            h('p', { class: 'refusal-title' }, copy.badTitle),
            h('p', {}, why),
            details && details.length > 0
              ? h(
                  'ul',
                  { class: 'detail-list', 'aria-label': copy.detailsTitle },
                  ...details.map((detail) =>
                    h(
                      'li',
                      {},
                      h('code', {}, detail.path || '(body)'),
                      h('span', {}, detail.message)
                    )
                  )
                )
              : null,
            h('p', { class: 'lesson' }, h('strong', {}, `${copy.lessonTitle} `), copy.lesson)
          )
        );
      };

      const send = async (body: unknown, origin: 'broken' | 'own' | 'example'): Promise<void> => {
        submit.disabled = true;
        broken.disabled = true;
        card.setPending('POST', '/api/v1/tickets');
        const result: ApiResult<TicketResponse> = await api.createTicket(body);
        if (disposed) return;
        card.setResult(result);
        submit.disabled = false;
        broken.disabled = false;
        if (result.ok) {
          showTicket(result.data);
          seen.ok = true;
          mark(okChip);
          celebrate('ticket-printed');
        } else if (result.status === 400) {
          showError(result.error, origin === 'broken' ? copy.brokenWhy : copy.ownWhy);
          seen.bad = true;
          mark(badChip);
          if (origin === 'own') {
            outcome.append(h('p', { class: 'note' }, copy.autofill));
            autofillTimer = setTimeout(() => {
              nameInput.value = VALID_EXAMPLE.visitorName;
              ridesInput.value = String(VALID_EXAMPLE.rideCount);
              void send(VALID_EXAMPLE, 'example');
            }, 2600);
          }
        } else {
          outcome.replaceChildren(h('p', { class: 'error-text' }, copy.networkBad));
        }
        checkDone();
      };

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        clearTimeout(autofillTimer);
        void send({ visitorName: nameInput.value, rideCount: Number(ridesInput.value) }, 'own');
      });
      broken.addEventListener('click', () => {
        clearTimeout(autofillTimer);
        void send(BROKEN_TICKET, 'broken');
      });
    },
    dispose() {
      disposed = true;
      clearTimeout(autofillTimer);
    },
  };
}
