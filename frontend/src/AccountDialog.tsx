import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AccountError, loginAccount, registerAccount, resendVerification,
  requestPasswordReset, verifyEmail, resetPassword, type Account
} from "./accountApi";
import { parseAccountEmailLink } from "./authLink";

interface Props {
  open: boolean;
  onClose: () => void;
  account: Account | null;
  onAuthenticated: (account: Account) => void;
  onSessionInvalidated: () => void;
  onSignedOut: () => Promise<void>;
  onBackup: () => Promise<string>;
  onImport: () => Promise<string>;
  localCount: number;
}
type Mode = "login" | "register" | "recovery" | "verify" | "reset";

export function AccountDialog({
  open, onClose, account, onAuthenticated, onSessionInvalidated, onSignedOut, onBackup, onImport, localCount
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // React StrictMode may replay mount effects. Verification must be sent once.
  const autoVerificationStarted = useRef(false);
  const [mode, setMode] = useState<Mode>("login");
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState(false);

  useEffect(() => {
    const link = parseAccountEmailLink(window.location.hash);
    if (!link) return;
    // Do not transmit or retain raw email-link tokens in the URL/history.
    window.history.replaceState(window.history.state, "",
      window.location.pathname + window.location.search);
    setToken(link.token);
    setMode(link.mode);
  }, []);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
    return () => { if (node.open) node.close(); };
  }, [open]);

  function switchMode(next: Mode): void {
    setMode(next);
    setPassword("");
    setConfirmPassword("");
    setMessage("");
    setProblem(false);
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
      setMessage(cause instanceof AccountError ? cause.message
        : cause instanceof Error ? cause.message : "Не удалось выполнить действие.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (busy) return;
    void execute(async () => {
      const address = email.trim();
      if (mode === "register") {
        await registerAccount(address, password);
        setPassword("");
        return "Проверь почту и перейди по ссылке подтверждения. Пока вход не выполнен.";
      }
      if (mode === "recovery") {
        await requestPasswordReset(address);
        return "Если аккаунт существует, письмо для восстановления отправлено.";
      }
      if (mode === "reset") {
        if (password !== confirmPassword) throw new Error("Пароли не совпадают.");
        await resetPassword(token, password);
        onSessionInvalidated();
        setPassword("");
        setConfirmPassword("");
        setToken("");
        setMode("login");
        return "Пароль изменён. Теперь войди с новым паролем.";
      }
      const signedIn = await loginAccount(address, password);
      setPassword("");
      onAuthenticated(signedIn);
      return "Аккаунт подключён. Локальные проекты сохранены.";
    });
  }

  // Email verification is also a login: backend sets an HttpOnly session.
  // Start automatically on entering via a mail link; no second button needed.
  useEffect(() => {
    if (!open || mode !== "verify" || !token || autoVerificationStarted.current) return;
    autoVerificationStarted.current = true;
    void execute(async () => {
      const signedIn = await verifyEmail(token);
      setToken("");
      setMode("login");
      onAuthenticated(signedIn);
      return "Почта подтверждена. Ты уже вошёл в аккаунт.";
    });
  }, [open, mode, token]);

  return <dialog ref={ref} className="account-dialog" aria-labelledby="account-title"
    onClose={() => {setPassword("");setConfirmPassword("");setMessage("");onClose();}}
    onClick={event => {if(event.target===ref.current&&!busy)onClose();}}>
    <div className="account-panel">
      <button type="button" className="account-close" onClick={onClose} aria-label="Закрыть">×</button>
      <span className="account-eyebrow">SWIPELAB · ЛИЧНОЕ ПРОСТРАНСТВО</span>
      {account && mode !== "reset" && mode !== "verify" ? <>
        <h2 id="account-title">Твой аккаунт.</h2>
        <p className="account-user-email">{account.email}</p>
        <span className="account-tier">Тариф {account.plan === "free" ? "Free" : account.plan}</span>
        <div className="account-cloud-actions">
          <div className="account-cloud-item">
            <strong>Сохранить новые проекты в облако</strong>
            <p>Загрузим только отсутствующие проекты. Существующие облачные копии не перезапишем.</p>
            <button type="button" className="btn btn-primary" disabled={busy||localCount===0}
              onClick={() => void execute(onBackup)}>
              {busy?"Подождите...":"Сохранить копии"}
            </button>
          </div>
          <div className="account-cloud-item">
            <strong>Загрузить проекты на это устройство</strong>
            <p>Добавим недостающие проекты из аккаунта. Локальные изменения останутся нетронутыми.</p>
            <button type="button" className="btn" disabled={busy}
              onClick={() => void execute(onImport)}>
              {busy?"Подождите...":"Загрузить копии"}
            </button>
          </div>
        </div>
        <p className="account-privacy-note">Это ручной перенос, не автоматическая синхронизация.
          Копии на этом устройстве доступны и после выхода из аккаунта.
          Для общего компьютера лучше использовать отдельный профиль браузера.</p>
        {message && <p className={"account-result"+(problem?" account-problem":"")} role="status">{message}</p>}
        <button type="button" className="account-signout" disabled={busy}
          onClick={() => void execute(async () => {
            await onSignedOut();
            return "Ты вышел из аккаунта. Локальные проекты сохранены.";
          })}>Выйти из аккаунта</button>
      </> : <>
        <h2 id="account-title">{mode==="verify"?"Подтверди почту."
          : mode==="reset"?"Новый пароль."
          : mode==="recovery"?"Восстановим доступ."
          : mode==="register"?"Создай своё пространство.":"Рады видеть тебя снова."}</h2>
        <p className="account-subtitle">Проекты можно создавать без регистрации.
          Аккаунт нужен для ручных облачных копий между устройствами.</p>
        {mode==="verify" ? <>
          <p className="account-subtitle" role="status" aria-live="polite">
            {problem
              ? "Автоматическое подтверждение не удалось. Возможно, ссылка истекла или уже использовалась."
              : "Подтверждаем почту и выполняем вход в аккаунт…"}
          </p>
        </> : <>
          {(mode==="login"||mode==="register") && <div className="account-auth-tabs"
            role="group" aria-label="Вход или регистрация">
            <button type="button" className={mode==="login"?"active":""}
              aria-pressed={mode==="login"} onClick={()=>switchMode("login")}>Войти</button>
            <button type="button" className={mode==="register"?"active":""}
              aria-pressed={mode==="register"} onClick={()=>switchMode("register")}>Регистрация</button>
          </div>}
          <form className="account-auth-form" onSubmit={submit}>
            {mode!=="reset" && <>
              <label htmlFor="account-email">Email</label>
              <input id="account-email" type="email" autoComplete="email" required maxLength={320}
                value={email} onChange={event=>setEmail(event.target.value)}
                placeholder="you@example.com"/>
            </>}
            {mode!=="recovery" && <>
              <label htmlFor="account-password">{mode==="reset"?"Новый пароль":"Пароль"}</label>
              <input id="account-password" type="password" required minLength={12} maxLength={128}
                autoComplete={mode==="register"||mode==="reset"?"new-password":"current-password"}
                value={password} onChange={event=>setPassword(event.target.value)}
                placeholder="Не менее 12 символов"/>
            </>}
            {mode==="reset" && <>
              <label htmlFor="account-password-confirm">Повтори новый пароль</label>
              <input id="account-password-confirm" type="password" required minLength={12}
                maxLength={128} autoComplete="new-password" value={confirmPassword}
                onChange={event=>setConfirmPassword(event.target.value)}/>
            </>}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy?"Подождите...":mode==="register"?"Создать аккаунт":mode==="recovery"
                ?"Отправить письмо":mode==="reset"?"Изменить пароль":"Войти"}
            </button>
          </form>
        </>}
        {mode==="login" && <div className="account-auth-links">
          <button type="button" onClick={()=>switchMode("recovery")}>Забыл пароль</button>
          <button type="button" disabled={busy||!email.trim()}
            onClick={()=>void execute(async()=>{
              await resendVerification(email.trim());
              return "Если адрес ожидает подтверждения, письмо отправлено.";
            })}>Отправить подтверждение повторно</button>
        </div>}
        {(mode==="recovery"||mode==="reset"||mode==="verify") &&
          <button type="button" className="account-signout"
            onClick={()=>switchMode("login")}>Вернуться ко входу</button>}
        {message && <p className={"account-result"+(problem?" account-problem":"")}
          role="status">{message}</p>}
        <p className="account-privacy-note">Подтверждение почты обязательно.
          Восстановление доступа работает только через ссылку из письма.</p>
      </>}
    </div>
  </dialog>;
}
