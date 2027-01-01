import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';

interface Rejected { id: string; title: string; channel_title: string; rejected: string }

export const RejectedDialog: React.FC<{ feedId: string; onClose: () => void }> = ({ feedId, onClose }) => {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Rejected[] | null>(null);

  useEffect(() => {
    ref.current?.showModal();
    fetch(`/api/feeds/rejected?feed=${encodeURIComponent(feedId)}`).then((res) => (res.ok ? res.json() : [])).then(setItems).catch(() => setItems([]));
  }, [feedId]);

  const keep = async (id: string) => {
    setItems((previous) => previous?.filter((item) => item.id !== id) || null);
    await fetch(`/api/feeds/rejected/${encodeURIComponent(id)}/keep`, { method: 'POST' });
  };

  return (
    <dialog ref={ref} onClose={onClose} onClick={(event) => { if (event.target === ref.current) ref.current?.close(); }} className="m-auto w-[min(92vw,640px)] max-h-[80dvh] rounded-[20px] bg-surface text-ink p-0 backdrop:bg-black/70">
      <div className="p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{t('feeds.rejectedTitle')}</h2>
            <p className="text-sm text-soft">{t('feeds.rejectedHint')}</p>
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label={t('common.close')} className="va-btn is-round is-quiet -mt-2 -mr-2"><X className="w-5 h-5" /></button>
        </div>
        {items?.length === 0 && <p className="text-sm text-soft">{t('feeds.rejectedNone')}</p>}
        <ul className="space-y-3">
          {items?.map((item) => (
            <li key={item.id} className="flex items-center gap-4">
              <span className="flex-1 min-w-0">
                <span className="block truncate text-[15px] font-medium">{item.title}</span>
                <span className="block truncate text-[13px] text-soft">{item.channel_title}</span>
              </span>
              <span className="text-[13px] text-soft whitespace-nowrap">{t(`feeds.reject.${item.rejected}`)}</span>
              <button type="button" onClick={() => void keep(item.id)} className="va-btn !h-9">{t('feeds.keep')}</button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
};
