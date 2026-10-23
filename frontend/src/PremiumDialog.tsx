import { Icon } from "./Icon";
import { useEffect, useRef, useState } from "react";
import { createPremiumEnquiry, AccountError, type Account } from "./accountApi";
import { premiumQuote, type BillingCurrency, type BillingPeriod } from "./premium";

interface Props {
  open: boolean;
  account: Account | null;
  onClose: () => void;
  onRequireLogin: () => void;
}

export function PremiumDialog({ open, account, onClose, onRequireLogin }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [period, setPeriod] = useState<BillingPeriod>("yearly");
  const [currency, setCurrency] = useState<BillingCurrency>("usd");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [draftMailto, setDraftMailto] = useState("");
  const [notice, setNotice] = useState("");
  const quote = premiumQuote(currency, period);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
    // Do not close a live dialog in an effect cleanup in React StrictMode.
  }, [open]);

  function choosePeriod(next: BillingPeriod) {
    setPeriod(next); setDraftMailto(""); setError(""); setNotice("");
  }
  function chooseCurrency(next: BillingCurrency) {
    setCurrency(next); setDraftMailto(""); setError(""); setNotice("");
  }

  async function handleRequest() {
    if (!account) {
      onRequireLogin();
      return;
    }
    if (account.plan === "premium") {
      setNotice("У тебя уже активен Premium.");
      return;
    }
    if (sending) return;
    setSending(true); setError(""); setNotice(""); setDraftMailto("");
    try {
      const result = await createPremiumEnquiry({period, currency});
      if (!result.mailto_url.startsWith("mailto:")) {
        throw new Error("Не удалось подготовить письмо. Попробуй позже.");
      }
      setDraftMailto(result.mailto_url);
      setNotice(result.telegram_notified
        ? "Telegram-уведомление отправлено. Осталось отправить подготовленное письмо."
        : "Письмо подготовлено. Отправь его через почтовый клиент, чтобы мы получили заявку.");
      // A mailto link opens the OS email compose window. No payment occurs.
      window.location.href = result.mailto_url;
    } catch (cause) {
      if (cause instanceof AccountError && cause.status === 401) {
        onRequireLogin();
        return;
      }
      if (cause instanceof AccountError && cause.status === 409) {
        setNotice("Premium уже активен на этом аккаунте.");
      } else if (cause instanceof AccountError && cause.status === 503) {
        setError("Почта для заявок пока не настроена. Попробуй позже.");
      } else {
        setError(cause instanceof Error ? cause.message : "Не удалось подготовить заявку.");
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="premium-dialog"
      aria-labelledby="premium-title" aria-describedby="premium-description"
      onClose={onClose}
      onCancel={event=>{if(sending)event.preventDefault();}}
      onClick={event => {
        if (!sending && event.target === dialogRef.current) onClose();
      }}>
      <div className="premium-panel">
        <button type="button" className="premium-close" onClick={onClose}
          disabled={sending} aria-label="Закрыть окно Premium"><Icon name="close" size={18}/></button>
        <div className="premium-sparkle" aria-hidden="true"><Icon name="sparkles" size={36}/></div>
        <h2 id="premium-title">Чуть больше магии для твоих слайдов.</h2>
        <p id="premium-description" className="premium-description">
          Создавай карусели быстрее и работай с изображениями без лишних действий.
        </p>
        <div className="premium-feature-list" aria-label="Возможности Premium">
          <div className="premium-feature">
            <span className="premium-feature-icon"><Icon name="sparkles" size={20}/></span>
            <span><strong>Генерация карусели с ИИ</strong>
              <small>Опиши идею голосом или текстом — получи структуру и слайды.</small>
            </span>
          </div>
          <div className="premium-feature">
            <span className="premium-feature-icon"><Icon name="image" size={20}/></span>
            <span><strong>Удаление фона с изображения</strong>
              <small>Выделяй главный объект, убирая лишнее с фотографии.</small>
            </span>
          </div>
        </div>
        <div className="premium-toggle-group" role="group" aria-label="Валюта">
          <button type="button" className={currency === "usd" ? "selected" : ""}
            disabled={sending}
            aria-pressed={currency === "usd"} onClick={() => chooseCurrency("usd")}>USD · $</button>
          <button type="button" className={currency === "rub" ? "selected" : ""}
            disabled={sending}
            aria-pressed={currency === "rub"} onClick={() => chooseCurrency("rub")}>RUB · ₽</button>
        </div>
        <div className="premium-plan-options" role="group" aria-label="Период подписки">
          <button type="button" className={"premium-plan " + (period === "monthly" ? "active" : "")}
            disabled={sending}
            aria-pressed={period === "monthly"} onClick={() => choosePeriod("monthly")}>
            <span className="premium-plan-head">Ежемесячно</span>
            <strong>{premiumQuote(currency, "monthly").label}</strong>
            <span>за 1 месяц</span>
          </button>
          <button type="button" className={"premium-plan " + (period === "yearly" ? "active" : "")}
            disabled={sending}
            aria-pressed={period === "yearly"} onClick={() => choosePeriod("yearly")}>
            <span className="premium-plan-head">За год <span className="premium-discount">−{quote.savingsPercent}%</span></span>
            <strong>{premiumQuote(currency, "yearly").label}</strong>
            <span>за 12 месяцев</span>
          </button>
        </div>
        <div className="premium-price-summary" aria-live="polite">
          <strong>{quote.perMonthLabel} / мес.</strong>
          <span>{period === "yearly" ? "при оплате за год" : "при помесячной оплате"}</span>
        </div>
        <button type="button" className="premium-request-button"
          onClick={() => void handleRequest()} disabled={sending || account?.plan === "premium"}>
          <Icon name={account ? "file-text" : "user"} size={17}/>
          {sending ? "Подготавливаем заявку…" :
            account?.plan === "premium" ? "Premium уже активен" :
            account ? "Оформить Premium по email" : "Войти, чтобы оформить Premium"}
        </button>
        {account && account.plan !== "premium" && (
          <p className="premium-account-hint">Заявка от аккаунта: <strong>{account.email}</strong></p>
        )}
        {error && <p className="premium-request-error" role="alert">{error}</p>}
        {notice && <p className="premium-request-status" role="status">{notice}</p>}
        {draftMailto && <a className="premium-mailto-retry" href={draftMailto}>
          Не открылось почтовое приложение? Открыть письмо ещё раз
        </a>}
        <p className="premium-checkout-note">
          Отправь письмо — мы ответим на почту аккаунта с инструкцией по оплате.
          Подписка подключается после согласования и подтверждения оплаты.
        </p>
        <button type="button" className="premium-back" onClick={onClose}>Вернуться в SwipeLab</button>
      </div>
    </dialog>
  );
}
