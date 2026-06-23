import { useT } from '../i18n/useT'

export function HelpModal({ onClose }: { onClose: () => void }) {
  const t = useT()
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{t('help.title')}</h2>
          <button className="icon-btn" onClick={onClose} title={t('help.close')}>
            ✕
          </button>
        </div>
        <p>{t('help.body')}</p>
        <p className="modal-thanks">{t('help.thanks')}</p>
        <p className="modal-link">
          <a href="https://github.com/jarikomppa/img2spec" target="_blank" rel="noreferrer">
            github.com/jarikomppa/img2spec
          </a>
        </p>
      </div>
    </div>
  )
}
