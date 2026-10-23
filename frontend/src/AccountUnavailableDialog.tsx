import { useEffect, useRef } from "react";
import { Icon } from "./Icon";

interface Props {
  open: boolean;
  checked: boolean;
  onRetry: ()=>void;
  onClose: ()=>void;
}

/** Auth entry stays discoverable but is never a fake login on unconfigured hosts. */
export function AccountUnavailableDialog({open,checked,onRetry,onClose}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const node=dialog.current;
    if(!node)return;
    if(open && !node.open)node.showModal();
    else if(!open && node.open)node.close();
  },[open]);
  return <dialog ref={dialog} className="account-dialog" aria-labelledby="account-unavailable-title"
    onClose={onClose} onClick={event=>{if(event.target===dialog.current)onClose();}}>
    <div className="account-panel account-unavailable-panel">
      <button type="button" className="account-close" onClick={onClose}
        title="Закрыть" aria-label="Закрыть"><Icon name="close" size={18}/></button>
      <span className="account-eyebrow">SWIPELAB · АККАУНТ</span>
      <h2 id="account-unavailable-title">
        {checked?"Вход скоро появится.":"Проверяем подключение."}
      </h2>
      <p className="account-subtitle">
        {checked
          ? "Сервер авторизации пока не подключён. После настройки базы данных и отправки писем здесь будут регистрация, вход и восстановление пароля."
          : "Проверяем, доступна ли авторизация на этом сервере."}
      </p>
      <div className="account-unavailable-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <Icon name="refresh-cw" size={16}/>
          Повторить проверку
        </button>
        <button type="button" className="btn" onClick={onClose}>Продолжить без входа</button>
      </div>
      <p className="account-privacy-note">
        Локальные проекты остаются доступными. Регистрация не требуется для создания каруселей.
      </p>
    </div>
  </dialog>;
}
