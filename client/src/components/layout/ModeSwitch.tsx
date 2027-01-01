import React from 'react';
import { Globe, HardDrive } from 'lucide-react';
import { useVidArch } from '../../context/VidArchContext';
import { useI18n } from '../../i18n/I18nProvider';

export const ModeSwitch: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { localOnly, setLocalOnly } = useVidArch();
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t('nav.mode')} className={`va-mode ${className}`}>
      <button type="button" data-mode="online" aria-pressed={!localOnly} title={t('nav.modeSwitchToOnline')} onClick={() => localOnly && void setLocalOnly(false)}>
        <Globe className="w-4 h-4" />
        {t('nav.modeOnline')}
      </button>
      <button type="button" data-mode="local" aria-pressed={localOnly} title={t('nav.modeSwitchToLocal')} onClick={() => !localOnly && void setLocalOnly(true)}>
        <HardDrive className="w-4 h-4" />
        {t('nav.modeLocal')}
      </button>
    </div>
  );
};
