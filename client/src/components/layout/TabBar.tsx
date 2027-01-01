import React from 'react';
import { CloudDownload, FolderHeart, House, Menu, TvMinimal } from 'lucide-react';
import { useVidArch } from '../../context/VidArchContext';
import { useI18n } from '../../i18n/I18nProvider';

/** Phone navigation. The full menu stays one tap away. */
export const TabBar: React.FC<{ onMenu: () => void }> = ({ onMenu }) => {
  const { nav, goTo } = useVidArch();
  const { t } = useI18n();
  const items = [
    { page: 'home', label: t('nav.home'), Icon: House },
    { page: 'subscriptions', label: t('nav.subscriptions'), Icon: TvMinimal },
    { page: 'library', label: t('nav.library'), Icon: FolderHeart },
    { page: 'downloads', label: t('nav.downloads'), Icon: CloudDownload },
  ] as const;
  const style = (active: boolean) => `h-12 flex items-center justify-center ${active ? 'text-ink' : 'text-mute'}`;
  return (
    <nav aria-label={t('nav.menu')} className="lg:hidden fixed inset-x-0 bottom-0 z-40 bg-ground px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] grid grid-cols-5">
      {items.map(({ page, label, Icon }) => (
        <button key={page} type="button" aria-label={label} aria-current={nav.page === page ? 'page' : undefined} onClick={() => goTo(page)} className={style(nav.page === page)}>
          <Icon className="w-[25px] h-[25px]" strokeWidth={nav.page === page ? 2.2 : 1.8} />
        </button>
      ))}
      <button type="button" aria-label={t('nav.menu')} onClick={onMenu} className={style(false)}><Menu className="w-[25px] h-[25px]" strokeWidth={1.8} /></button>
    </nav>
  );
};
