import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import { voiceIntensity } from "./voiceLevel";
import { validAiInput, type AiCarouselInput, type AiCarouselMode } from "./aiCarousel";

type Result = ArrayLike<{transcript:string}> & {isFinal:boolean};
type SpeechEvent = {resultIndex:number;results:ArrayLike<Result>};
type BrowserSpeech = {
  lang:string; continuous:boolean;interimResults:boolean;
  onresult:((event:SpeechEvent)=>void)|null;
  onerror:(()=>void)|null;onend:(()=>void)|null;
  start:()=>void;stop:()=>void;
};
type BrowserSpeechConstructor = new()=>BrowserSpeech;

interface Props {
  open:boolean;
  premium:boolean;
  onClose:()=>void;
  onPremium:()=>void;
  onGenerate:(input:AiCarouselInput)=>Promise<void>;
}

/** Browser speech only for transcription; audio waveform comes from local WebAudio. */
export function AiCarouselDialog({open,premium,onClose,onPremium,onGenerate}:Props) {
  const dialogRef=useRef<HTMLDialogElement>(null);
  const stageRef=useRef<HTMLDivElement>(null);
  const recognitionRef=useRef<BrowserSpeech|null>(null);
  const streamRef=useRef<MediaStream|null>(null);
  const captureVersionRef=useRef(0);
  const contextRef=useRef<AudioContext|null>(null);
  const frameRef=useRef<number|null>(null);
  const capturedFinalRef=useRef<string[]>([]);
  const seedRef=useRef("");
  const [prompt,setPrompt]=useState("");
  const [count,setCount]=useState(6);
  const [mode,setMode]=useState<AiCarouselMode>("auto");
  const [recording,setRecording]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");

  function stopAudio():void {
    if(frameRef.current!==null){
      cancelAnimationFrame(frameRef.current);frameRef.current=null;
    }
    streamRef.current?.getTracks().forEach(track=>track.stop());
    streamRef.current=null;
    const context=contextRef.current;
    contextRef.current=null;
    if(context)void context.close().catch(()=>{});
    stageRef.current?.style.setProperty("--voice-level","0");
    stageRef.current?.style.setProperty("--halo-outer-scale","1.15");
    stageRef.current?.style.setProperty("--halo-inner-scale","1");
    stageRef.current?.style.setProperty("--orb-scale","1");
    stageRef.current?.style.setProperty("--voice-glow","14px");
  }
  function stopRecording():void {
    captureVersionRef.current++;
    const recognition=recognitionRef.current;
    recognitionRef.current=null;
    if(recognition){
      recognition.onend=null;recognition.onerror=null;recognition.onresult=null;
      try {recognition.stop();} catch {/* speech recognition may already be stopped */}
    }
    stopAudio();
    setRecording(false);
    setStatus("");
  }

  useEffect(()=>{
    const node=dialogRef.current;
    if(!node)return;
    if(open && premium && !node.open)node.showModal();
    else if((!open || !premium) && node.open)node.close();
    if(!open || !premium){stopRecording();setError("");}
    return ()=>{
      stopRecording();
      if(node.open)node.close();
    };
  },[open,premium]);

  async function startRecording():Promise<void>{
    if(recording || busy)return;
    const browser=window as typeof window & {
      SpeechRecognition?:BrowserSpeechConstructor;
      webkitSpeechRecognition?:BrowserSpeechConstructor;
    };
    const Speech=browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if(!Speech){
      setError("В этом браузере недоступно распознавание речи. Опиши идею текстом.");
      return;
    }
    if(!navigator.mediaDevices?.getUserMedia){
      setError("Для голосового ввода нужен HTTPS или localhost и доступ к микрофону.");
      return;
    }
    const requestVersion=++captureVersionRef.current;
    try{
      setError("");
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(captureVersionRef.current!==requestVersion || !dialogRef.current?.open){
        stream.getTracks().forEach(track=>track.stop());
        return;
      }
      streamRef.current=stream;
      const context=new AudioContext();
      contextRef.current=context;
      const source=context.createMediaStreamSource(stream);
      const analyser=context.createAnalyser();
      analyser.fftSize=1024;
      source.connect(analyser);
      const buffer=new Uint8Array(analyser.fftSize);
      let smoothed=0;
      const draw=()=>{
        analyser.getByteTimeDomainData(buffer);
        smoothed=smoothed*.72+voiceIntensity(buffer)*.28;
        const stage=stageRef.current;
        if(stage){
          stage.style.setProperty("--voice-level",smoothed.toFixed(3));
          stage.style.setProperty("--halo-outer-scale",(1.15+smoothed*.85).toFixed(3));
          stage.style.setProperty("--halo-inner-scale",(1+smoothed*.43).toFixed(3));
          stage.style.setProperty("--orb-scale",(1+smoothed*.12).toFixed(3));
          stage.style.setProperty("--voice-glow",Math.round(14+smoothed*40)+"px");
        }
        frameRef.current=requestAnimationFrame(draw);
      };
      draw();
      const recognition=new Speech();
      recognition.lang="ru-RU";
      recognition.continuous=true;
      recognition.interimResults=false;
      capturedFinalRef.current=[];
      seedRef.current=prompt.trim();
      recognition.onresult=event=>{
        for(let i=event.resultIndex;i<event.results.length;i++){
          const result=event.results[i];
          if(result?.isFinal)capturedFinalRef.current[i]=result[0]?.transcript?.trim()??"";
        }
        const transcript=capturedFinalRef.current.filter(Boolean).join(" ");
        setPrompt([seedRef.current,transcript].filter(Boolean).join(" ").slice(0,3000));
      };
      recognition.onerror=()=>{
        setError("Распознавание прервалось. Проверь доступ к микрофону или используй текст.");
        stopRecording();
      };
      recognition.onend=()=>stopRecording();
      recognitionRef.current=recognition;
      recognition.start();
      setRecording(true);
      setStatus("Слушаю тебя. Говори — микрофон реагирует на громкость.");
    }catch{
      stopRecording();
      setError("Не удалось начать запись. Разреши доступ к микрофону или введи текст.");
    }
  }

  async function submit(event:FormEvent):Promise<void>{
    event.preventDefault();
    if(!premium){onClose();onPremium();return;}
    if(recording)stopRecording();
    const input={prompt:prompt.trim(),slideCount:count,mode};
    if(!validAiInput(input)){
      setError("Нужно описание от 15 до 3000 символов и от 3 до 12 слайдов.");
      return;
    }
    setBusy(true);setError("");
    try {await onGenerate(input);}
    catch(cause){setError(cause instanceof Error?cause.message:"Не удалось сгенерировать карусель.");}
    finally{setBusy(false);}
  }

  return <dialog ref={dialogRef} className="ai-dialog ai-dialog--voice"
    aria-labelledby="ai-dialog-title"
    onClose={onClose}
    onCancel={event=>{if(busy)event.preventDefault();}}
    onClick={event=>{if(!busy && event.target===dialogRef.current)onClose();}}>
    <div className="ai-dialog-panel ai-voice-panel">
      <div className="ai-dialog-heading">
        <span className="ai-premium-label"><Icon name="sparkles" size={13}/> PREMIUM</span>
        <button type="button" className="ai-dialog-close" onClick={onClose}
          disabled={busy} aria-label="Закрыть"><Icon name="close"/></button>
      </div>
      <h2 id="ai-dialog-title">Расскажи свою идею</h2>
      <p className="ai-dialog-lead">Нажми на микрофон и надиктуй будущую карусель.</p>
      <div ref={stageRef} className={"ai-voice-stage"+(recording?" is-recording":"")}>
        <div className="ai-voice-halo ai-voice-halo--outer" aria-hidden="true"/>
        <div className="ai-voice-halo ai-voice-halo--inner" aria-hidden="true"/>
        <button className="ai-voice-orb" type="button"
          onClick={()=>{if(recording)stopRecording();else void startRecording();}}
          disabled={busy} aria-label={recording?"Остановить диктовку":"Начать диктовку"}
          aria-pressed={recording} title={recording?"Завершить запись":"Начать запись"}>
          <Icon name={recording?"stop":"mic"} size={40}/>
        </button>
      </div>
      <p className="ai-voice-status" role="status" aria-live="polite">
        {status || (recording?"Идёт запись":"Нажми на микрофон, чтобы начать запись")}
      </p>
      <form onSubmit={event=>void submit(event)}>
        <label htmlFor="ai-prompt">Что должно быть в карусели</label>
        <textarea id="ai-prompt" className="ai-voice-textarea" value={prompt}
          maxLength={3000} rows={3} onChange={event=>setPrompt(event.target.value)}
          placeholder="Здесь появится надиктованный текст. Его также можно написать вручную."/>
        <div className="ai-dialog-options">
          <label>Количество слайдов: <strong>{count}</strong>
            <input aria-label="Количество слайдов" type="range" min={3} max={12}
              value={count} onChange={event=>setCount(Number(event.target.value))}/>
          </label>
          <label>Структура
            <select value={mode} onChange={event=>setMode(event.target.value as AiCarouselMode)}>
              <option value="auto">Подобрать автоматически</option>
              <option value="steps">Инструкция</option>
              <option value="case">Кейс</option>
              <option value="list">Подборка</option>
            </select>
          </label>
        </div>
        {error && <p className="ai-dialog-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary ai-dialog-submit"
          disabled={busy || !premium || !validAiInput({prompt,slideCount:count,mode})}>
          <Icon name="sparkles" size={18}/>
          {busy?"Генерируем карусель…":"Сгенерировать карусель"}
        </button>
      </form>
      <p className="ai-speech-disclaimer">
        Звук используется локально для анимации; распознавание речи может
        обрабатываться сервисом браузера. Текст отправляется ИИ при генерации.
      </p>
    </div>
  </dialog>;
}
