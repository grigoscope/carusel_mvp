import { Icon } from "./Icon";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AccountError, loginAccount, registerAccount, resendVerification,
  requestPasswordReset, resetPassword, type Account, type RemoteProjectSummary
} from "./accountApi";
import type { AccountEmailLink } from "./authLink";
import { syncAccountModal } from "./accountModalLifecycle";

interface Props {
  open: boolean;
  emailLink: AccountEmailLink | null;
  emailVerificationBusy: boolean;
  emailVerificationError: string;
  onClose: () => void;
  account: Account | null;
  onAuthenticated: (account: Account) => void;
  onSessionInvalidated: () => void;
  onSignedOut: () => Promise<void>;
  onBackup: () => Promise<string>;
  onImport: () => Promise<string>;
  onImportOne: (id: string) => Promise<string>;
  onListCloud: () => Promise<RemoteProjectSummary[]>;
  localProjectIds: string[];
  localCount: number;
}
type Mode = "login" | "register" | "recovery" | "verify" | "reset";

export function AccountDialog({
  open, emailLink, emailVerificationBusy, emailVerificationError,
  onClose, account, onAuthenticated, onSessionInvalidated, onSignedOut, onBackup, onImport,
  onImportOne, onListCloud, localProjectIds, localCount
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode>("login");
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState(false);
  const [cloudProjects, setCloudProjects] = useState<RemoteProjectSummary[] | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudProblem, setCloudProblem] = useState("");
  const cloudRequestId = useRef(0);
  const localIds = new Set(localProjectIds);

  useEffect(() => {
    // The parent captures the link *before* this dialog mounts. A hidden
    // dialog must never consume the hash before App can decide to open it.
    if (!open || !emailLink) return;
    setToken(emailLink.token);
    setMode(emailLink.mode);
  }, [open, emailLink]);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    syncAccountModal(node, open);
    // Deliberately NO cleanup close(): React StrictMode replays effects and
    // closing on cleanup emits an onClose event that can hide the modal
    // before the account verification even starts.
  }, [open]);

  useEffect(() => {
    if (!emailLink && mode === "verify") {
      setMode("login");
      setToken("");
    }
  }, [emailLink, mode]);

  async function refreshCloudLibrary(): Promise<void> {
    const requestId = ++cloudRequestId.current;
    setCloudLoading(true);
    setCloudProblem("");
    try {
      const items = await onListCloud();
      if (requestId === cloudRequestId.current) setCloudProjects(items);
    } catch (cause) {
      if (requestId === cloudRequestId.current) {
        setCloudProblem(cause instanceof Error ? cause.message : "Не удалось загрузить список.");
      }
    } finally {
      if (requestId === cloudRequestId.current) setCloudLoading(false);
    }
  }

  useEffect(() => {
    if (!open || !account) {
      cloudRequestId.current += 1;
      setCloudProjects(null);
      setCloudProblem("");
      setCloudLoading(false);
      return;
    }
    setCloudProjects(null);
    void refreshCloudLibrary();
    // Ignore stale API responses after closing the dialog or changing accounts.
    return () => { cloudRequestId.current += 1; };
  }, [open, account?.id, onListCloud]);

  function executeCloudAction(action: () => Promise<string>): void {
    void execute(async () => {
      const result = await action();
      await refreshCloudLibrary();
      return result;
    });
  }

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


  return <dialog ref={ref} className="account-dialog" aria-labelledby="account-title"
    onClose={() => {setPassword("");setConfirmPassword("");setMessage("");onClose();}}
    onClick={event => {if(event.target===ref.current&&!busy)onClose();}}>
    <div className="account-panel">
      <button type="button" className="account-close" onClick={onClose} aria-label="Закрыть"><Icon name="close" size={18}/></button>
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
              onClick={() => executeCloudAction(onBackup)}>
              {busy?"Подождите...":"Сохранить копии"}
            </button>
          </div>
          <div className="account-cloud-item">
            <strong>Загрузить проекты на это устройство</strong>
            <p>Добавим недостающие проекты из аккаунта. Локальные изменения останутся нетронутыми.</p>
            <button type="button" className="btn" disabled={busy}
              onClick={() => executeCloudAction(onImport)}>
              {busy?"Подождите...":"Загрузить копии"}
            </button>
          </div>
        </div>
        <section className="account-library" aria-labelledby="account-library-title">
          <div className="account-library-heading">
            <div>
              <h3 id="account-library-title">Мои облачные проекты</h3>
              <small>{cloudProjects ? cloudProjects.length + " из 40 сохранено" : "Список копий в аккаунте"}</small>
            </div>
            <button type="button" className="account-library-refresh" disabled={busy || cloudLoading}
              onClick={() => void refreshCloudLibrary()}>Обновить</button>
          </div>
          {cloudProblem && <p className="account-result account-problem" role="alert">
            {cloudProblem} Можно попробовать обновить список.
          </p>}
          {cloudLoading && !cloudProjects ? <p className="account-library-note" role="status">
            Загружаем список проектов…
          </p> : cloudProjects?.length ? (
            <ul className="account-library-list">
              {cloudProjects.map(project => {
                const alreadyLocal = localIds.has(project.id);
                const localFull = localCount >= 40;
                return <li key={project.id} className="account-library-row">
                  <div className="account-library-details">
                    <strong title={project.topic || "Без названия"}>
                      {project.topic || "Без названия"}
                    </strong>
                    <small>Изменён {new Date(project.updated_at * 1000).toLocaleDateString("ru-RU")}</small>
                  </div>
                  {alreadyLocal ? <span className="account-library-local">На устройстве</span>
                    : <button type="button" className="btn account-library-import"
                        disabled={busy || cloudLoading || localFull}
                        title={localFull ? "Достигнут лимит в 40 локальных проектов" : "Добавить без замены существующих"}
                        onClick={() => executeCloudAction(() => onImportOne(project.id))}>
                        Загрузить
                      </button>}
                </li>;
              })}
            </ul>
          ) : !cloudLoading && !cloudProblem ? (
            <p className="account-library-note">Пока нет облачных копий.
              Нажми «Сохранить копии», чтобы перенести проекты с этого устройства.</p>
          ) : null}
        </section>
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
          {emailVerificationError
            ? <p className="account-result account-problem" role="alert">
                {emailVerificationError}
              </p>
            : <p className="account-subtitle" role="status" aria-live="polite">
                {emailVerificationBusy
                  ? "Подтверждаем почту и выполняем вход в аккаунт…"
                  : "Проверяем ссылку подтверждения…"}
              </p>}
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
