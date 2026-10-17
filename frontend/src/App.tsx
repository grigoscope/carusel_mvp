import { useEffect, useRef, useState } from "react";
import { generateCarousel } from "./api";
import { canvasDimensions, drawSlide, themes } from "./canvas";
import { canvasToBlob, makePdf, makeZip, safeFilename } from "./export";
import type { Language, Platform, Slide, ThemeName } from "./types";

const DEMO_TOPIC = "5 ошибок начинающего Python-разработчика";
const DEMO_TEXT = [
  "Только теория: Без небольших практических проектов знания быстро забываются.",
  "Не читать traceback: Обычно причина ошибки понятна из последних строк.",
  "Игнорировать Git: Даже для личного проекта история изменений полезна.",
  "Копировать без понимания: Попробуйте переписать пример самостоятельно.",
  "Браться за слишком большое: Лучше закончить один маленький проект."
].join("\n");

interface Draft {
  topic: string;
  source: string;
  platform: Platform;
  language: Language;
  slideCount: number;
  theme: ThemeName;
  handle: string;
  slides: Slide[];
}

const initialDraft: Draft = {
  topic: DEMO_TOPIC,
  source: DEMO_TEXT,
  platform: "instagram_portrait",
  language: "ru",
  slideCount: 7,
  theme: "midnight",
  handle: "@your.handle",
  slides: []
};

function loadDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem("carusel_draft_v1") || "null") as Partial<Draft> | null;
    if (!saved || !Array.isArray(saved.slides)) return initialDraft;
    const safeSlides = saved.slides.filter((s): s is Slide =>
      typeof s === "object" && s !== null && typeof s.id === "string" &&
      typeof s.title === "string" && typeof s.body === "string" &&
      typeof s.eyebrow === "string" && ["cover", "content", "closing"].includes(s.role)
    ).slice(0, 30);
    return {
      topic: typeof saved.topic === "string" ? saved.topic.slice(0, 180) : initialDraft.topic,
      source: typeof saved.source === "string" ? saved.source.slice(0, 10000) : initialDraft.source,
      platform: ["instagram_portrait", "instagram_square", "linkedin"].includes(saved.platform || "")
        ? saved.platform as Platform : initialDraft.platform,
      language: saved.language === "en" ? "en" : "ru",
      slideCount: Number.isInteger(saved.slideCount) && (saved.slideCount ?? 0) >= 3 && (saved.slideCount ?? 0) <= 12
        ? saved.slideCount! : 7,
      theme: Object.keys(themes).includes(saved.theme || "") ? saved.theme as ThemeName : "midnight",
      handle: typeof saved.handle === "string" ? saved.handle.slice(0, 50) : initialDraft.handle,
      slides: safeSlides.map((s, i) => ({ ...s, order: i + 1 }))
    };
  } catch {
    return initialDraft;
  }
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export default function App() {
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState<"zip" | "pdf" | null>(null);
  const [exportProgress, setExportProgress] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const previewRef = useRef<HTMLCanvasElement>(null);
  const { slides, topic, source, slideCount, platform, language, theme, handle } = draft;
  const selected = slides[active];
  const dimensions = canvasDimensions(platform);

  useEffect(() => {
    try {
      localStorage.setItem("carusel_draft_v1", JSON.stringify(draft));
    } catch {
      // Storage may be disabled; the editor remains usable for this session.
    }
  }, [draft]);

  useEffect(() => {
    if (!exportOpen) return;
    function closeOnPointer(event: PointerEvent): void {
      if (!exportMenuRef.current?.contains(event.target as Node)) setExportOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent): void {
      if (event.key === "Escape") setExportOpen(false);
    }
    document.addEventListener("pointerdown", closeOnPointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [exportOpen]);

  useEffect(() => {
    if (selected && previewRef.current) {
      drawSlide(previewRef.current, selected, platform, theme, active, slides.length, handle);
    }
  }, [selected, platform, theme, active, slides.length, handle]);

  function patch<K extends keyof Draft>(key: K, value: Draft[K]): void {
    setDraft(old => ({ ...old, [key]: value }));
  }

  function updateSelected(field: "title" | "body" | "eyebrow", value: string): void {
    setDraft(old => ({
      ...old,
      slides: old.slides.map((slide, index) => index === active ? { ...slide, [field]: value } : slide)
    }));
  }

  function mutateSlides(next: Slide[], nextActive: number): void {
    patch("slides", next.map((slide, index) => ({ ...slide, order: index + 1 })));
    setActive(Math.max(0, Math.min(nextActive, next.length - 1)));
  }

  function move(direction: -1 | 1): void {
    const target = active + direction;
    if (target < 0 || target >= slides.length) return;
    const next = [...slides];
    [next[active], next[target]] = [next[target], next[active]];
    mutateSlides(next, target);
  }

  function duplicate(): void {
    if (!selected || slides.length >= 30) return;
    const next = [...slides];
    next.splice(active + 1, 0, { ...selected, id: crypto.randomUUID() });
    mutateSlides(next, active + 1);
  }

  function remove(): void {
    if (slides.length <= 1) return;
    mutateSlides(slides.filter((_, i) => i !== active), active === 0 ? 0 : active - 1);
  }

  async function runGeneration(): Promise<void> {
    if (exportBusy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await generateCarousel({
        topic, source_text: source, slide_count: slideCount, platform, language
      });
      setDraft(old => ({ ...old, slides: response.slides }));
      setActive(0);
      setNotice(response.warnings.join(" ") || "Карусель собрана. Теперь можно править карточки справа.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Неизвестная ошибка генерации");
    } finally {
      setBusy(false);
    }
  }

  async function exportPng(): Promise<void> {
    if (!selected || exportBusy || busy) return;
    setExportOpen(false);
    setError("");
    try {
      const canvas = document.createElement("canvas");
      drawSlide(canvas, selected, platform, theme, active, slides.length, handle);
      const blob = await canvasToBlob(canvas, "image/png");
      downloadBlob(blob, "swipelab-slide-" + String(active + 1).padStart(2, "0") + ".png");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Ошибка экспорта PNG");
    }
  }

  async function exportAll(format: "zip" | "pdf"): Promise<void> {
    if (!slides.length || exportBusy || busy) return;
    setExportOpen(false);
    setExportBusy(format);
    setExportProgress("Подготовка экспорта...");
    setError("");
    setNotice("");
    try {
      const images: Uint8Array[] = [];
      for (let index = 0; index < slides.length; index++) {
        setExportProgress("Готовим слайды: " + (index + 1) + " / " + slides.length);
        const canvas = document.createElement("canvas");
        drawSlide(canvas, slides[index], platform, theme, index, slides.length, handle);
        const blob = await canvasToBlob(canvas, format === "zip" ? "image/png" : "image/jpeg");
        images.push(new Uint8Array(await blob.arrayBuffer()));
        canvas.width = 0;
        canvas.height = 0;
      }
      const name = safeFilename(topic);
      if (format === "zip") {
        const archive = makeZip(images.map((data, index) => ({
          name: "slide-" + String(index + 1).padStart(2, "0") + ".png", data
        })));
        downloadBlob(archive, name + "-slides.zip");
      } else {
        downloadBlob(makePdf(images, dimensions.width, dimensions.height), name + ".pdf");
      }
      setNotice("Готово: " + slides.length + " слайдов в " + format.toUpperCase() + ".");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось подготовить файл");
    } finally {
      setExportProgress("");
      setExportBusy(null);
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand" aria-label="SwipeLab — студия каруселей">
          <div className="brand-mark" aria-hidden="true">S</div>
          <div className="brand-copy">
            <div className="brand-title">Swipe<span>Lab</span></div>
            <div className="brand-subtitle">Твоя студия каруселей</div>
          </div>
        </div>
        <div className="header-right">
          <span className="draft-status"><span className="status-dot" /> Черновик на этом устройстве</span>
          <div className="export-control" ref={exportMenuRef}>
            <button type="button" className="btn btn-primary export-trigger"
              disabled={!slides.length || busy || !!exportBusy}
              aria-haspopup="menu" aria-expanded={exportOpen} aria-controls="export-menu"
              onClick={() => setExportOpen(open => !open)}>
              <span aria-hidden="true">↓</span>
              <span>{exportBusy ? "Подготовка..." : "Экспорт"}</span>
              <span className={"chevron " + (exportOpen ? "chevron-up" : "")} aria-hidden="true" />
            </button>
            {exportOpen && !!slides.length && (
              <div id="export-menu" className="export-menu" role="menu" aria-label="Формат экспорта">
                <div className="export-menu-heading">Скачать карусель</div>
                <button type="button" role="menuitem" onClick={() => void exportPng()}>
                  <span className="export-menu-icon" aria-hidden="true">01</span>
                  <span><strong>Текущий слайд</strong><small>PNG · один слайд</small></span>
                  <span className="export-menu-arrow" aria-hidden="true">↗</span>
                </button>
                <button type="button" role="menuitem" onClick={() => void exportAll("zip")}>
                  <span className="export-menu-icon" aria-hidden="true">02</span>
                  <span><strong>Все слайды</strong><small>ZIP · PNG по порядку</small></span>
                  <span className="export-menu-arrow" aria-hidden="true">↗</span>
                </button>
                <button type="button" role="menuitem" onClick={() => void exportAll("pdf")}>
                  <span className="export-menu-icon" aria-hidden="true">03</span>
                  <span><strong>Документ</strong><small>PDF · все страницы</small></span>
                  <span className="export-menu-arrow" aria-hidden="true">↗</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className={"workspace " + (slides.length ? "has-slides" : "no-slides")}>
        <aside className="panel sidebar">
          <div className="panel-intro">
            <div className="panel-overline">РАБОЧЕЕ ПРОСТРАНСТВО <span>01 / 03</span></div>
            <h2>Начни с идеи.</h2>
            <p>Тема, несколько мыслей — и основа карусели готова к оформлению.</p>
          </div>
          <div className="section">
            <div className="section-title"><span>01</span> Содержание <i aria-hidden="true" /></div>
            <label htmlFor="topic">Тема карусели</label>
            <textarea id="topic" rows={2} maxLength={180} value={topic}
              onChange={e => patch("topic", e.target.value)} placeholder="О чём карусель?" />
            <label htmlFor="source">Тезисы (по одному на строку)</label>
            <textarea id="source" rows={9} maxLength={10000} value={source}
              onChange={e => patch("source", e.target.value)} placeholder="Заголовок: пояснение" />
            <p className="help">Из этих тезисов мы соберём карточки без выдуманных фактов.</p>
            <div className="two-cols">
              <div>
                <label htmlFor="platform">Площадка</label>
                <select id="platform" value={platform} onChange={e => patch("platform", e.target.value as Platform)}>
                  <option value="instagram_portrait">Instagram 4:5</option>
                  <option value="instagram_square">Instagram 1:1</option>
                  <option value="linkedin">LinkedIn 4:5</option>
                </select>
              </div>
              <div>
                <label htmlFor="language">Язык карточек</label>
                <select id="language" value={language} onChange={e => patch("language", e.target.value as Language)}>
                  <option value="ru">Русский</option>
                  <option value="en">English</option>
                </select>
              </div>
            </div>
            <label htmlFor="slideCount">Слайдов: {slideCount}</label>
            <input id="slideCount" type="range" min={3} max={12} value={slideCount}
              onChange={e => patch("slideCount", Number(e.target.value))} />
            <button className="btn btn-primary full generate-button" onClick={runGeneration} disabled={busy || !!exportBusy}>
              {busy ? "Собираем..." : "Собрать карусель →"}
            </button>
          </div>

          <div className="section">
            <div className="section-title"><span>02</span> Оформление <i aria-hidden="true" /></div>
            <div className="theme-grid">
              {(Object.keys(themes) as ThemeName[]).map(name => (
                <button key={name} aria-pressed={theme === name}
                  className={`theme-button ${theme === name ? "chosen" : ""}`}
                  onClick={() => patch("theme", name)}>
                  <span className="theme-sample" style={{
                    background: themes[name].background, color: themes[name].foreground
                  }}>Aa<span style={{ background: themes[name].accent }} /></span>
                  <strong>{({ midnight: "Midnight", paper: "Paper", electric: "Electric", editorial: "Editorial" } as Record<ThemeName, string>)[name]}</strong>
                </button>
              ))}
            </div>
            <label htmlFor="handle">Подпись / аккаунт</label>
            <input id="handle" maxLength={50} value={handle} onChange={e => patch("handle", e.target.value)} />
            <p className="help">Цвета и подпись меняются сразу на всех карточках.</p>
          </div>
        </aside>

        <main className="preview-area">
          <div className="preview-heading">
            <div><div className="kicker">ТВОЯ КАРУСЕЛЬ · LIVE PREVIEW</div><h1>Посмотри, как выглядит идея.</h1></div>
            <div className="preview-counter">{slides.length ? `${active + 1} / ${slides.length}` : "Нет слайдов"}</div>
          </div>
          {error && <div className="message message-error" role="alert">{error}</div>}
          {notice && <div className="message" role="status">{notice}</div>}
          <div className="stage">
            {selected ? (
              <>
                <button className="nav-button" aria-label="Предыдущий слайд" disabled={active === 0}
                  onClick={() => setActive(i => i - 1)}>‹</button>
                <canvas ref={previewRef} width={dimensions.width} height={dimensions.height}
                  className="preview-canvas" aria-label="Предпросмотр карточки" />
                <button className="nav-button" aria-label="Следующий слайд" disabled={active === slides.length - 1}
                  onClick={() => setActive(i => i + 1)}>›</button>
              </>
            ) : (
              <div className="empty-state">
                <div className="empty-icon">✦</div>
                <h2>Хорошая история начинается с идеи.</h2>
                <p>Пример тезисов уже заполнен. Собери карусель — здесь появятся готовые слайды.</p>
              </div>
            )}
          </div>
          {!!slides.length && (
            <div className="filmstrip">
              {slides.map((slide, index) => (
                <button key={slide.id} className={`mini-slide ${index === active ? "active" : ""}`}
                  onClick={() => setActive(index)}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <strong>{slide.title || "Без названия"}</strong>
                </button>
              ))}
            </div>
          )}
          {!!slides.length && (
            <div className="export-toolbar" role="status">
              <span className="toolbar-status-dot" aria-hidden="true" />
              <span>{exportProgress || "Готово к экспорту. Выбери PNG, ZIP или PDF в меню сверху."}</span>
              <span className="toolbar-count">{slides.length} {slides.length === 1 ? "слайд" : "слайдов"}</span>
            </div>
          )}
        </main>

        <aside className="panel inspector">
          <div className="panel-overline inspector-overline">ДЕТАЛИ <span>03 / 03</span></div>
          <div className="section-title"><span>03</span> Редактирование <i aria-hidden="true" /></div>
          {selected ? (
            <>
              <div className="inspector-badge">{selected.role === "cover" ? "ОБЛОЖКА" :
                selected.role === "closing" ? "ЗАКЛЮЧЕНИЕ" : "СОДЕРЖАНИЕ"}</div>
              <label htmlFor="eyebrow">Надпись над заголовком</label>
              <input id="eyebrow" maxLength={100} value={selected.eyebrow}
                onChange={e => updateSelected("eyebrow", e.target.value)} />
              <label htmlFor="slideTitle">Заголовок</label>
              <textarea id="slideTitle" rows={4} maxLength={250} value={selected.title}
                onChange={e => updateSelected("title", e.target.value)} />
              <label htmlFor="slideBody">Основной текст</label>
              <textarea id="slideBody" rows={8} maxLength={1100} value={selected.body}
                onChange={e => updateSelected("body", e.target.value)} />
              <div className="inspector-buttons">
                <button className="btn" onClick={() => move(-1)} disabled={active === 0} title="Сдвинуть левее">←</button>
                <button className="btn" onClick={duplicate} disabled={slides.length >= 30}>Копия</button>
                <button className="btn" onClick={() => move(1)} disabled={active === slides.length - 1} title="Сдвинуть правее">→</button>
                <button className="btn btn-danger" onClick={remove} disabled={slides.length <= 1}>Удалить</button>
              </div>
              <div className="info-block">
                <strong>Готово для публикации</strong>
                <p>Используй меню «Экспорт» вверху, чтобы скачать один слайд или всю карусель.</p>
                <p>{dimensions.width} × {dimensions.height} px</p>
              </div>
            </>
          ) : (
            <div className="inspector-empty">Сначала соберите карусель. Здесь появится редактор каждого слайда.</div>
          )}
        </aside>
      </div>
    </div>
  );
}
