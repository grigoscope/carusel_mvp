import { Icon } from "./Icon";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AccountError, loginAccount, registerAccount, type Account } from "./accountApi";

interface Props {
  open: boolean;
  onClose: () => void;
  account: Account | null;
  onAuthenticated: (account: Account) => void;
  onSignedOut: () => Promise<void>;
  onBackup: () => Promise<string>;
  onImport: () => Promise<string>;
  localCount: number;
}

/** Account sign-in remains hidden when backend accounts feature is disabled. */
export function AccountDialog({
  open, onClose, account, onAuthenticated, onSignedOut, onBackup, onImport, localCount
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
    return () => { if (node.open) node.close(); };
  }, [open]);

  function switchMode(next: "login" | "register"): void {
    setMode(next);
    setPassword("");
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    setProblem(false);
    try {
      const signedIn = mode === "register"
        ? await registerAccount(email.trim(), password)
        : await loginAccount(email.trim(), password);
      setPassword("");
      onAuthenticated(signedIn);
      setMessage("Готово! Аккаунт подключён. Локальные проекты остались на устройстве.");
    } catch (cause) {
      setMessage(cause instanceof AccountError ? cause.message : "Не получилось войти. Попробуй ещё раз.");
      setProblem(true);
    } finally {
      setBusy(false);
    }
  }

  async function execute(action: () => Promise<string>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setProblem(false);
    try {
      setMessage(await action());
    } catch (cause) {
      setProblem(true);
      setMessage(cause instanceof Error ? cause.message : "Не удалось завершить действие.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="account-dialog" aria-labelledby="account-title"
      onClose={() => { setPassword(""); setMessage(""); onClose(); }}
      onClick={event => { if (event.target === ref.current && !busy) onClose(); }}>
      <div className="account-panel">
        <button type="button" className="account-close" onClick={onClose} aria-label="Закрыть"><Icon name="close" size={18}/></button>
        <span className="account-eyebrow">SWIPELAB · ЛИЧНОЕ ПРОСТРАНСТВО</span>
        {account ? (
          <>
            <h2 id="account-title">Твой аккаунт.</h2>
            <p className="account-user-email">{account.email}</p>
            <span className="account-tier">Тариф {account.plan === "free" ? "Free" : account.plan}</span>
            <div className="account-cloud-actions">
              <div className="account-cloud-item">
                <strong>Сохранить новые проекты в облако</strong>
                <p>Загрузим только отсутствующие проекты. Существующие облачные копии не перезапишем.</p>
                <button type="button" className="btn btn-primary" disabled={busy || localCount === 0}
                  onClick={() => void execute(onBackup)}>
                  {busy ? "Подождите..." : "Сохранить копии"}
                </button>
              </div>
              <div className="account-cloud-item">
                <strong>Загрузить проекты на это устройство</strong>
                <p>Добавим недостающие проекты из аккаунта. Локальные изменения останутся нетронутыми.</p>
                <button type="button" className="btn" disabled={busy}
                  onClick={() => void execute(onImport)}>
                  {busy ? "Подождите..." : "Загрузить копии"}
                </button>
              </div>
            </div>
            <p className="account-privacy-note">Это ручной перенос, не автоматическая синхронизация.
              Копии на этом устройстве доступны и после выхода из аккаунта.
              Для общей техники лучше использовать отдельный профиль браузера.</p>
            {message && <p className={"account-result" + (problem ? " account-problem" : "")} role="status">{message}</p>}
            <button type="button" className="account-signout" disabled={busy}
              onClick={() => void execute(async () => {
                await onSignedOut();
                return "Ты вышел из аккаунта. Проекты на устройстве сохранены.";
              })}>Выйти из аккаунта</button>
          </>
        ) : (
          <>
            <h2 id="account-title">{mode === "register" ? "Создай своё пространство." : "Рады видеть тебя снова."}</h2>
            <p className="account-subtitle">Создавай карусели без регистрации или подключи аккаунт,
              чтобы вручную сохранять резервные копии проектов.</p>
            <div className="account-auth-tabs" role="group" aria-label="Вход или регистрация">
              <button type="button" className={mode === "login" ? "active" : ""}
                aria-pressed={mode === "login"} onClick={() => switchMode("login")}>Войти</button>
              <button type="button" className={mode === "register" ? "active" : ""}
                aria-pressed={mode === "register"} onClick={() => switchMode("register")}>Регистрация</button>
            </div>
            <form className="account-auth-form" onSubmit={event => void submit(event)}>
              <label htmlFor="account-email">Email</label>
              <input id="account-email" type="email" autoComplete="email" required maxLength={320}
                value={email} onChange={event => setEmail(event.target.value)}
                placeholder="you@example.com" />
              <label htmlFor="account-password">Пароль</label>
              <input id="account-password" type="password" required minLength={12} maxLength={128}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password} onChange={event => setPassword(event.target.value)}
                placeholder="Не менее 12 символов" />
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? "Подождите..." : mode === "register" ? "Создать аккаунт" : "Войти"}
              </button>
            </form>
            {message && <p className={"account-result" + (problem ? " account-problem" : "")} role="alert">{message}</p>}
            <p className="account-privacy-note">Регистрация доступна только в тестовом окружении.
              Подтверждение почты и восстановление пароля ещё в разработке.</p>
          </>
        )}
      </div>
    </dialog>
  );
}
