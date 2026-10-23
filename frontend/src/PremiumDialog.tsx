import { Icon } from "./Icon";
import { useEffect, useRef, useState } from "react";
import { premiumQuote, type BillingCurrency, type BillingPeriod } from "./premium";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function PremiumDialog({ open, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [period, setPeriod] = useState<BillingPeriod>("yearly");
  const [currency, setCurrency] = useState<BillingCurrency>("usd");
  const quote = premiumQuote(currency, period);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  return (
    <dialog ref={dialogRef} className="premium-dialog"
      aria-labelledby="premium-title" aria-describedby="premium-description"
      onClose={onClose}
      onClick={event => {
        if (event.target === dialogRef.current) onClose();
      }}>
      <div className="premium-panel">
        <button type="button" className="premium-close" onClick={onClose}
          aria-label="Закрыть окно Premium"><Icon name="close" size={18}/></button>
        <span className="premium-eyebrow">SWIPELAB · PREMIUM</span>
        <div className="premium-sparkle" aria-hidden="true"><Icon name="sparkles" size={36}/></div>
        <h2 id="premium-title">Чуть больше магии для твоих слайдов.</h2>
        <p id="premium-description" className="premium-description">
          Генерация каруселей с ИИ и удаление фона — функции Premium.
          Возможности и тарифы пока в предварительном режиме; оплата не подключена.
        </p>

        <div className="premium-toggle-group" aria-label="Валюта">
          <button type="button" className={currency === "usd" ? "selected" : ""}
            aria-pressed={currency === "usd"} onClick={() => setCurrency("usd")}>USD · $</button>
          <button type="button" className={currency === "rub" ? "selected" : ""}
            aria-pressed={currency === "rub"} onClick={() => setCurrency("rub")}>RUB · ₽</button>
        </div>
        <div className="premium-plan-options" role="group" aria-label="Период подписки">
          <button type="button" className={"premium-plan " + (period === "monthly" ? "active" : "")}
            aria-pressed={period === "monthly"} onClick={() => setPeriod("monthly")}>
            <span className="premium-plan-head">Ежемесячно</span>
            <strong>{premiumQuote(currency, "monthly").label}</strong>
            <span>за 1 месяц</span>
          </button>
          <button type="button" className={"premium-plan " + (period === "yearly" ? "active" : "")}
            aria-pressed={period === "yearly"} onClick={() => setPeriod("yearly")}>
            <span className="premium-plan-head">За год <span className="premium-discount">−{quote.savingsPercent}%</span></span>
            <strong>{premiumQuote(currency, "yearly").label}</strong>
            <span>за 12 месяцев</span>
          </button>
        </div>
        <div className="premium-price-summary" aria-live="polite">
          <strong>{quote.perMonthLabel} / мес.</strong>
          <span>{period === "yearly" ? "при оплате за год" : "при помесячной оплате"}</span>
        </div>
        <button className="premium-coming-soon" disabled aria-disabled="true">
          Оформление подписки скоро
        </button>
        <p className="premium-fine-print">
          Предварительные цены. Оплата не подключена, деньги не списываются.
          Доступ к Premium пока не предоставляется.
        </p>
        <button type="button" className="premium-back" onClick={onClose}>Вернуться в SwipeLab</button>
      </div>
    </dialog>
  );
}
