import { h, icon, keepFocus } from './dom.js';
import type { I18n } from './i18n.js';

export const REPO_URL = 'https://github.com/newtonlomar/ready-for-production-nodejs';
const FESTA_URL = 'https://festadascriancas.org';

/** Fixed footer, always visible, compact on mobile (icon-only links). */
export function createFooter(i18n: I18n): HTMLElement {
  const el = h('footer', { class: 'footer' });
  const build = (): void => {
    const { t } = i18n;
    const heart = h(
      'span',
      { class: 'heart', role: 'img', 'aria-label': t('footer.heart') },
      icon('heart', 18)
    );
    const link = (
      href: string,
      name: 'github' | 'template' | 'scale',
      label: string,
      fid: string
    ): HTMLElement =>
      h(
        'a',
        {
          class: 'foot-link',
          href,
          target: '_blank',
          rel: 'noopener',
          'aria-label': label,
          'data-fid': fid,
        },
        icon(name, 18),
        h('span', { class: 'foot-label' }, label)
      );
    el.replaceChildren(
      h(
        'a',
        { class: 'made', href: FESTA_URL, target: '_blank', rel: 'noopener', 'data-fid': 'made' },
        t('footer.madeFor'),
        heart,
        h('strong', {}, 'festadascriancas.org')
      ),
      h(
        'nav',
        { class: 'foot-nav', 'aria-label': t('footer.nav') },
        link(REPO_URL, 'github', t('footer.github'), 'gh'),
        link(`${REPO_URL}/generate`, 'template', t('footer.template'), 'tpl'),
        link(`${REPO_URL}/blob/main/LICENSE`, 'scale', t('footer.license'), 'lic')
      )
    );
  };
  build();
  i18n.onChange(() => keepFocus(build));
  return el;
}
