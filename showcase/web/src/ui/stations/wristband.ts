import type { WristbandResponse } from '@rfp-park/shared';
import type { StationAnimationName } from '../../world/animations.js';
import type { ApiResult } from '../api.js';
import { format, h, icon } from '../dom.js';
import { createRequestCard } from '../widgets/request-card.js';
import type { StationModule } from './types.js';

type Animation = StationAnimationName<'wristband'>;
const ISSUED: Animation = 'wristband-issued';
const VIP_OPEN: Animation = 'vip-open';
const VIP_DENIED: Animation = 'vip-denied';

/** Unknown to the API on purpose: the guessing mini-game never touches the visitor's real account. */
const DECOY_USERNAME = 'parky_fan';
const MADE_UP_USERNAME = 'nobody_here_42';
const WRONG_GUESS = 'not-the-password';
const ATTEMPTS_ALLOWED = 5;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Role = 'guest' | 'vip';

export function createWristband(): StationModule {
  let disposed = false;

  return {
    id: 'wristband',
    links: [
      {
        labelKey: 'owaspPassword',
        href: 'https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html',
      },
      {
        labelKey: 'owaspSession',
        href: 'https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html',
      },
      {
        labelKey: 'mdnCookies',
        href: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies',
      },
      {
        labelKey: 'mdn401',
        href: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/401',
      },
      {
        labelKey: 'mdn403',
        href: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/403',
      },
      {
        labelKey: 'repoAuth',
        href: 'https://github.com/newtonlomar/ready-for-production-nodejs/tree/main/showcase/api/src/auth',
      },
    ],
    render(container, ctx) {
      const { t, messages, api, complete, celebrate } = ctx;
      const copy = messages.demo.wristband;
      const uid = Math.random().toString(36).slice(2, 8);
      const seen = { 401: false, 403: false, 200: false };
      let account: { username: string; role: Role } | null = null;

      const mark = (chip: HTMLElement): void => {
        if (chip.dataset.done === 'true') return;
        chip.dataset.done = 'true';
        chip.prepend(icon('check', 14));
      };
      const chips = {
        401: h('li', { class: 'chip-check' }, copy.seen401),
        403: h('li', { class: 'chip-check' }, copy.seen403),
        200: h('li', { class: 'chip-check' }, copy.seen200),
      };
      const sawStatus = (status: 401 | 403 | 200): void => {
        seen[status] = true;
        mark(chips[status]);
        if (seen[401] && seen[403] && seen[200]) complete();
      };
      const failureText = (res: ApiResult<unknown>): string => {
        if (res.ok) return '';
        if (res.status === 0 || res.error.code === 'AUTH_UNAVAILABLE') return copy.unavailable;
        if (res.error.code === 'SERVER_BUSY') return copy.busy;
        return `${res.error.code}: ${res.error.message}`;
      };
      const section = (title: string, ...children: (Node | null)[]): HTMLElement =>
        h(
          'section',
          { class: 'step-card' },
          h('h4', {}, title),
          ...children.filter((child): child is Node => child !== null)
        );
      const callout = (title: string, text: string): HTMLElement =>
        h('div', { class: 'callout' }, h('p', {}, h('strong', {}, title)), h('p', {}, text));
      const field = (id: string, label: string, input: HTMLInputElement): HTMLElement =>
        h('label', { class: 'field', for: id }, h('span', {}, label), input);

      // ---- status bar
      const statusText = h('span', {}, copy.statusNone);
      const logout = h(
        'button',
        { class: 'btn btn-quiet', type: 'button', hidden: true },
        copy.logout
      );
      const statusBar = h(
        'div',
        { class: 'wristband-status' },
        icon('lock', 18),
        statusText,
        logout
      );
      const paintAccount = (next: typeof account): void => {
        account = next;
        statusBar.dataset.role = next?.role ?? 'none';
        statusText.textContent = !next
          ? copy.statusNone
          : format(next.role === 'vip' ? copy.statusVip : copy.statusGuest, {
              name: next.username,
            });
        logout.hidden = next === null;
        if (next) realName.textContent = next.username;
      };
      const realName = h('code', {}, '-');

      // ---- 1 lounge
      const loungeBtn = h('button', { class: 'btn btn-primary', type: 'button' }, copy.lounge);
      const loungeOut = h('div', { class: 'outcome', 'aria-live': 'polite' });
      const loungeCard = createRequestCard(t);
      const tryLounge = async (): Promise<void> => {
        loungeBtn.disabled = true;
        const res = await api.vipLounge();
        if (disposed) return;
        loungeBtn.disabled = false;
        loungeCard.setResult(res);
        if (res.ok) {
          celebrate(VIP_OPEN);
          sawStatus(200);
          loungeOut.replaceChildren(
            h('div', { class: 'banner' }, icon('check', 18), h('span', {}, res.data.message)),
            loungeCard.el
          );
        } else if (res.status === 401 || res.status === 403) {
          celebrate(VIP_DENIED);
          sawStatus(res.status);
          loungeOut.replaceChildren(
            res.status === 401
              ? callout(copy.r401Title, copy.r401Text)
              : callout(copy.r403Title, copy.r403Text),
            loungeCard.el
          );
        } else {
          loungeOut.replaceChildren(
            h('p', { class: 'error-text' }, failureText(res)),
            loungeCard.el
          );
        }
      };
      loungeBtn.addEventListener('click', () => void tryLounge());

      // ---- 2 register
      const username = h('input', {
        id: `wb-user-${uid}`,
        class: 'field-input',
        type: 'text',
        autocomplete: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
        placeholder: copy.usernamePlaceholder,
      });
      const password = h('input', {
        id: `wb-pass-${uid}`,
        class: 'field-input',
        type: 'password',
        autocomplete: 'new-password',
      });
      const hints = {
        length: h('li', { class: 'hint' }, copy.hintLength),
        common: h('li', { class: 'hint' }, copy.hintCommon),
        user: h('li', { class: 'hint' }, copy.hintUsername),
      };
      const COMMON = ['password', 'letmein', 'qwerty', 'welcome', '123456', 'admin', 'iloveyou'];
      const paintHints = (): void => {
        const pass = password.value;
        const lower = pass.toLowerCase();
        const name = username.value.trim().toLowerCase();
        const ok = {
          length: pass.length >= 12,
          common: pass.length > 0 && !COMMON.some((word) => lower.includes(word)),
          user: pass.length > 0 && !(name.length >= 3 && lower.includes(name)),
        };
        for (const key of ['length', 'common', 'user'] as const) {
          hints[key].dataset.ok = String(ok[key]);
        }
      };
      password.addEventListener('input', paintHints);
      username.addEventListener('input', paintHints);
      paintHints();
      const registerBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, copy.register);
      const registerForm = h(
        'form',
        { class: 'ticket-form', novalidate: true },
        field(username.id, copy.username, username),
        field(password.id, copy.password, password),
        h('ul', { class: 'hint-list' }, hints.length, hints.common, hints.user),
        h('p', { class: 'note' }, copy.policyNote),
        h('div', { class: 'demo-actions' }, registerBtn)
      );
      const registerOut = h('div', { class: 'outcome', 'aria-live': 'polite' });

      const flagMeaning = (flag: string): string => {
        if (flag === 'HttpOnly') return copy.flagHttpOnly;
        if (flag.startsWith('SameSite')) return copy.flagSameSite;
        if (flag === 'Secure') return copy.flagSecure;
        return copy.flagPath;
      };
      const showIssued = (res: ApiResult<WristbandResponse> & { ok: true }): void => {
        const { demo } = res.data;
        const [algorithm, cost, salt, key] = demo.hashFormat.split('$');
        const part = (label: string, value: string, meaning: string): HTMLElement =>
          h(
            'li',
            {},
            h('span', { class: 'part-label' }, label),
            h('code', {}, value),
            h('span', { class: 'note' }, meaning)
          );
        const hashEl = h(
          'div',
          { class: 'block' },
          h('h4', {}, copy.hashTitle),
          h('code', { class: 'hash-line' }, demo.hashFormat),
          h(
            'ul',
            { class: 'hash-parts' },
            part(copy.partAlgo, algorithm ?? '', copy.partAlgoText),
            part(copy.partCost, cost ?? '', copy.partCostText),
            part(copy.partSalt, salt ?? '', copy.partSaltText),
            part(copy.partKey, key ?? '', copy.partKeyText)
          ),
          h('p', { class: 'note' }, format(copy.hashNote, { ms: demo.hashMs }))
        );
        const cookieEl = h(
          'div',
          { class: 'block' },
          h('h4', {}, copy.cookieTitle),
          h(
            'ul',
            { class: 'flag-list' },
            ...demo.cookieFlags.map((flag) =>
              h('li', {}, h('code', { class: 'chip' }, flag), h('span', {}, flagMeaning(flag)))
            )
          ),
          h(
            'p',
            { class: 'note' },
            format(copy.ttl, { hours: Math.round(demo.sessionTtlSeconds / 3600) })
          )
        );
        const visible = document.cookie.includes('rfp_sid');
        const proofEl = h(
          'div',
          { class: 'callout' },
          h('p', {}, h('strong', {}, copy.proofTitle)),
          h('p', {}, copy.proofContains, ' ', h('code', {}, String(visible))),
          h(
            'p',
            {},
            copy.proofValue,
            ' ',
            h('code', {}, document.cookie === '' ? copy.proofEmpty : document.cookie)
          )
        );
        const card = createRequestCard(t);
        card.setResult(res);
        registerOut.replaceChildren(
          h('div', { class: 'banner' }, icon('check', 18), h('span', {}, copy.issuedTitle)),
          hashEl,
          cookieEl,
          proofEl,
          card.el
        );
      };

      registerForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (account) {
          registerOut.replaceChildren(h('p', { class: 'error-text' }, copy.alreadyHave));
          return;
        }
        registerBtn.disabled = true;
        const res = await api.wristbandRegister({
          username: username.value,
          password: password.value,
        });
        if (disposed) return;
        registerBtn.disabled = false;
        if (res.ok) {
          paintAccount({ username: res.data.username, role: res.data.role });
          password.value = '';
          paintHints();
          celebrate(ISSUED);
          showIssued(res);
          return;
        }
        const details =
          'details' in res.error && res.error.details
            ? res.error.details.map((d) =>
                h('li', {}, h('code', {}, d.path || 'body'), ` ${d.message}`)
              )
            : [];
        registerOut.replaceChildren(
          h('p', { class: 'error-text' }, failureText(res)),
          ...(details.length > 0 ? [h('ul', { class: 'detail-list' }, ...details)] : [])
        );
      });

      // ---- 3 upgrade
      const upgradePass = h('input', {
        id: `wb-up-${uid}`,
        class: 'field-input',
        type: 'password',
        autocomplete: 'current-password',
      });
      const upgradeBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, copy.upgrade);
      const upgradeOut = h('div', { class: 'outcome', 'aria-live': 'polite' });
      const upgradeForm = h(
        'form',
        { class: 'ticket-form', novalidate: true },
        field(upgradePass.id, copy.upgradePassword, upgradePass),
        h('div', { class: 'demo-actions' }, upgradeBtn),
        h('p', { class: 'note' }, copy.upgradeWhy)
      );
      upgradeForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!account) {
          upgradeOut.replaceChildren(h('p', { class: 'error-text' }, copy.needWristband));
          return;
        }
        upgradeBtn.disabled = true;
        const res = await api.wristbandUpgrade({ password: upgradePass.value });
        if (disposed) return;
        upgradeBtn.disabled = false;
        if (!res.ok) {
          upgradeOut.replaceChildren(h('p', { class: 'error-text' }, failureText(res)));
          return;
        }
        upgradePass.value = '';
        paintAccount({ username: res.data.username, role: res.data.role });
        upgradeOut.replaceChildren(
          h('div', { class: 'banner' }, icon('check', 18), h('span', {}, copy.upgradedTitle))
        );
        await tryLounge();
      });

      // ---- 4 guessing
      const guessInput = h('input', {
        id: `wb-guess-${uid}`,
        class: 'field-input',
        type: 'password',
        autocomplete: 'off',
        value: WRONG_GUESS,
      });
      const guessBtn = h('button', { class: 'btn btn-ghost', type: 'submit' }, copy.guess);
      const showMe = h('button', { class: 'btn btn-quiet', type: 'button' }, copy.showMe);
      const compareBtn = h('button', { class: 'btn btn-quiet', type: 'button' }, copy.compare);
      const lamps = Array.from({ length: ATTEMPTS_ALLOWED }, () =>
        h('li', { class: 'lamp', 'data-on': 'false' })
      );
      const lampText = h('p', { class: 'note', role: 'status' }, format(copy.attempts, { n: 0 }));
      const guessOut = h('div', { class: 'outcome', 'aria-live': 'polite' });
      let wrong = 0;
      const paintWrong = (blocked: boolean): void => {
        lamps.forEach((lamp, index) => {
          lamp.dataset.on = String(index < wrong);
          lamp.dataset.blocked = String(blocked);
        });
        lampText.textContent = format(copy.attempts, { n: Math.min(wrong, ATTEMPTS_ALLOWED) });
      };
      const guessCard = createRequestCard(t);
      /** One wrong login. Returns true once the server answers 429. */
      const guessOnce = async (name: string, countIt: boolean): Promise<boolean> => {
        const res = await api.wristbandLogin({
          username: name,
          password: guessInput.value || WRONG_GUESS,
        });
        if (disposed) return false;
        guessCard.setResult(res);
        if (res.status === 429) {
          wrong = ATTEMPTS_ALLOWED;
          paintWrong(true);
          guessOut.replaceChildren(callout(copy.blockedTitle, copy.blockedText), guessCard.el);
          return true;
        }
        if (!res.ok && res.status === 401) {
          if (countIt) wrong += 1;
          paintWrong(false);
          guessOut.replaceChildren(
            h(
              'div',
              { class: 'refusal' },
              h('p', { class: 'refusal-title' }, copy.wrongTitle),
              h('p', {}, res.error.message)
            ),
            guessCard.el
          );
          return false;
        }
        if (res.ok) {
          paintAccount({ username: res.data.username, role: res.data.role });
          return false;
        }
        guessOut.replaceChildren(h('p', { class: 'error-text' }, failureText(res)), guessCard.el);
        return false;
      };
      const setGuessBusy = (on: boolean): void => {
        for (const button of [guessBtn, showMe, compareBtn]) button.disabled = on;
      };
      const guessForm = h(
        'form',
        { class: 'ticket-form', novalidate: true },
        h('p', {}, copy.game),
        h('p', { class: 'note' }, copy.target, ': ', h('code', {}, DECOY_USERNAME)),
        field(guessInput.id, copy.guessLabel, guessInput),
        h('ol', { class: 'lamps', 'aria-label': copy.attempts }, ...lamps),
        lampText,
        h('div', { class: 'demo-actions' }, guessBtn, showMe, compareBtn),
        h('p', { class: 'note' }, copy.gameNote)
      );
      guessForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        setGuessBusy(true);
        await guessOnce(DECOY_USERNAME, true);
        setGuessBusy(false);
      });
      showMe.addEventListener('click', async () => {
        setGuessBusy(true);
        showMe.textContent = copy.showing;
        for (let attempt = 0; attempt < ATTEMPTS_ALLOWED + 3; attempt += 1) {
          if (await guessOnce(DECOY_USERNAME, true)) break;
          if (disposed) return;
          await sleep(350);
        }
        showMe.textContent = copy.showMe;
        setGuessBusy(false);
      });
      compareBtn.addEventListener('click', async () => {
        if (!account) {
          guessOut.replaceChildren(h('p', { class: 'error-text' }, copy.compareNeed));
          return;
        }
        setGuessBusy(true);
        const [real, fake] = [
          await api.wristbandLogin({ username: account.username, password: WRONG_GUESS }),
          await api.wristbandLogin({ username: MADE_UP_USERNAME, password: WRONG_GUESS }),
        ];
        if (disposed) return;
        setGuessBusy(false);
        const row = (label: string, name: string, res: ApiResult<unknown>): HTMLElement =>
          h(
            'li',
            {},
            h('span', { class: 'part-label' }, label),
            h('code', {}, name),
            h('span', {}, `${res.status} ${res.ok ? '' : res.error.message}`)
          );
        guessOut.replaceChildren(
          h(
            'div',
            { class: 'callout' },
            h('p', {}, h('strong', {}, copy.compareTitle)),
            h(
              'ul',
              { class: 'hash-parts' },
              row(copy.compareReal, account.username, real),
              row(copy.compareFake, MADE_UP_USERNAME, fake)
            ),
            h('p', {}, copy.compareText)
          )
        );
      });

      logout.addEventListener('click', async () => {
        logout.disabled = true;
        await api.wristbandLogout();
        if (disposed) return;
        logout.disabled = false;
        paintAccount(null);
        loungeOut.replaceChildren(h('p', { class: 'note' }, copy.loggedOut));
      });

      container.append(
        statusBar,
        h('ul', { class: 'check-chips' }, chips[401], chips[403], chips[200]),
        section(copy.step1, loungeBtn, loungeOut),
        section(copy.step2, registerForm, registerOut),
        section(copy.step3, upgradeForm, upgradeOut),
        section(copy.step4, guessForm, guessOut)
      );

      // Already holding a wristband from an earlier visit?
      void api.wristbandMe().then((res) => {
        if (!disposed && res.ok) paintAccount({ username: res.data.username, role: res.data.role });
      });
    },
    dispose() {
      disposed = true;
    },
  };
}
