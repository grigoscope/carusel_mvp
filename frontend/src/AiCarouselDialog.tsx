import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import { validAiInput, type AiCarouselInput, type AiCarouselMode } from "./aiCarousel";

type SpeechResultEvent = { results: ArrayLike<ArrayLike<{transcript: string}>> };
type SpeechHandler = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (()=>void) | null; onend: (()=>void) | null;
  start: ()=>void; stop: ()=>void;
};
type SpeechConstructor = new () => SpeechHandler;

interface Props {
  open: boolean;
  premium: boolean;
  onClose: () => void;
  onPremium: () => void;
  onGenerate: (input: AiCarouselInput) => Promise<void>;
}

export function AiCarouselDialog({open,premium,onClose,onPremium,onGenerate}:Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const recordingRef=useRef<SpeechHandler|null>(null);
  const [prompt,setPrompt]=useState("");
  const [count,setCount]=useState(6);
  const [mode,setMode]=useState<AiCarouselMode>("auto");
  const [recording,setRecording]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");

  useEffect(()=>{
    const dialog=ref.current;
    if(!dialog) return;
    if(open && !dialog.open)dialog.showModal();
    if(!open && dialog.open)dialog.close();
    if(!open){
      recordingRef.current?.stop();recordingRef.current=null;
      setRecording(false);
      setError("");
    }
    return ()=>{
      recordingRef.current?.stop();recordingRef.current=null;
      if(dialog.open)dialog.close();
    };
  },[open]);

  function toggleSpeech(){
    if(recordingRef.current){
      recordingRef.current.stop();recordingRef.current=null;setRecording(false);return;
    }
    const browser=window as typeof window & {
      SpeechRecognition?:SpeechConstructor; webkitSpeechRecognition?:SpeechConstructor;
    };
    const Speech=browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if(!Speech){
      setError("В этом браузере диктовка недоступна. Введи описание текстом.");
      return;
    }
    try{
      const rec=new Speech();
      rec.lang="ru-RU";rec.interimResults=false;rec.continuous=false;
      rec.onresult=event=>{
        const transcript=event.results[0]?.[0]?.transcript?.trim() || "";
        if(transcript)setPrompt(p=>(p ? p.trim()+" " : "")+transcript);
      };
      rec.onerror=()=>{
        setError("Не удалось распознать голос. Можно ввести запрос вручную.");
        recordingRef.current=null;setRecording(false);
      };
      rec.onend=()=>{recordingRef.current=null;setRecording(false);};
      recordingRef.current=rec;
      setRecording(true);setError("");
      rec.start();
    }catch{
      recordingRef.current=null;setRecording(false);
      setError("Не получилось включить микрофон. Проверь разрешение браузера.");
    }
  }

  async function submit(event: FormEvent){
    event.preventDefault();
    const input={prompt:prompt.trim(),slideCount:count,mode};
    if(!premium){
      onClose();
      onPremium();
      return;
    }
    if(!validAiInput(input)){
      setError("Опиши идею подробнее (15–3000 символов), выбери от 3 до 12 слайдов.");
      return;
    }
    setBusy(true);setError("");
    try {await onGenerate(input);} catch(cause){
      setError(cause instanceof Error?cause.message:"Не удалось сгенерировать карусель.");
    }finally {setBusy(false);}
  }

  return <dialog ref={ref} className="ai-dialog" aria-labelledby="ai-dialog-title"
    onClose={onClose} onCancel={event=>{if(busy)event.preventDefault();}}
    onClick={e=>{if(!busy && e.target===ref.current)onClose();}}>
    <div className="ai-dialog-panel">
      <div className="ai-dialog-heading">
        <div className="ai-dialog-icon"><Icon name="mic" size={22}/></div>
        <span className="ai-premium-label"><Icon name="sparkles" size={13}/> PREMIUM</span>
        <button type="button" className="ai-dialog-close" onClick={onClose} disabled={busy} aria-label="Закрыть">
          <Icon name="close"/>
        </button>
      </div>
      <h2 id="ai-dialog-title">Расскажи, какую карусель создать</h2>
      <p className="ai-dialog-lead">Надиктуй идею или напиши её. ИИ подготовит структуру и тексты слайдов, которые можно отредактировать.</p>
      <form onSubmit={event=>void submit(event)}>
        <label htmlFor="ai-prompt">Описание карусели</label>
        <div className="ai-prompt-wrap">
          <textarea id="ai-prompt" value={prompt} rows={5} maxLength={3000}
            onChange={e=>setPrompt(e.target.value)}
            placeholder="Например: объясни начинающим, как использовать FastAPI, с короткими примерами и итоговым советом"/>
          <button type="button" className={"ai-speech-button"+(recording?" recording":"")}
            onClick={toggleSpeech} aria-pressed={recording}
            title={recording?"Завершить запись":"Надиктовать идею"}>
            <Icon name={recording?"stop":"mic"} size={19}/>
            {recording?"Стоп":"Диктовать"}
          </button>
        </div>
        <p className="ai-speech-disclaimer">Распознавание голоса может использовать сервис браузера. При генерации текст описания отправляется поставщику ИИ. Можно вводить запрос вручную.</p>
        <div className="ai-dialog-options">
          <label>Количество слайдов: <strong>{count}</strong>
            <input aria-label="Количество слайдов" type="range" min={3} max={12} value={count}
              onChange={e=>setCount(Number(e.target.value))}/>
          </label>
          <label>Структура
            <select value={mode} onChange={e=>setMode(e.target.value as AiCarouselMode)}>
              <option value="auto">Подобрать автоматически</option>
              <option value="steps">Инструкция</option>
              <option value="case">Кейс</option>
              <option value="list">Подборка</option>
            </select>
          </label>
        </div>
        {error && <p className="ai-dialog-error" role="alert">{error}</p>}
        {!premium && <p className="ai-dialog-paywall">
          <Icon name="crown" size={16}/> Создание с помощью ИИ — функция Premium.
          Подписка пока не продаётся.
        </p>}
        <button type="submit" disabled={busy || recording || (premium && !validAiInput({prompt,slideCount:count,mode}))}
          className="btn btn-primary ai-dialog-submit">
          <Icon name="sparkles" size={18}/>
          {busy?"Генерируем…" : premium?"Сгенерировать карусель":"Посмотреть Premium"}
        </button>
      </form>
    </div>
  </dialog>;
}
