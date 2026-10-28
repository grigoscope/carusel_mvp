import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { canvasDimensions, drawSlide, illustrationBounds, initialImagePlacement, themes } from "./canvas";
import { outputFormats } from "./platformFormats";
import { canvasToBlob, makePdf, makeZip, safeFilename } from "./export";
import { loadSlideImage, optimizeImageFile } from "./images";
import { PremiumDialog } from "./PremiumDialog";
import { AiCarouselDialog } from "./AiCarouselDialog";
import { shouldShowAiHint, type AiCarouselInput } from "./aiCarousel";
import { Icon } from "./Icon";
import { CanvasFloatingControls } from "./CanvasFloatingControls";
import { angleFromCenter, hitRotatedRect, normalizeAngle, rotatedBounds, rotationDelta, floatingTextRect, type Rectangle } from "./editorTransforms";
import { measureRichLines } from "./richText";
import { panCover } from "./backgroundPosition";
import { SwipeMark, SwipeWordmark } from "./SwipeBrand";
import { AccountDialog } from "./AccountDialog";
import { ProjectSearchDialog } from "./ProjectSearchDialog";
import { AccountUnavailableDialog } from "./AccountUnavailableDialog";
import { initialAccountDialogOpen, mailLinkNeedsAccountRetry, parseAccountEmailLink, shouldAttemptEmailVerification, watchAccountEmailLinks, type AccountEmailLink } from "./authLink";
import {
  accountFeatureAvailable, currentAccount, logoutAccount, verifyEmail, AccountError,
  listCloudProjects, getCloudProject, storeCloudProject, updateCloudProject, deleteCloudProject, generatePremiumCarousel,
  type Account
} from "./accountApi";
import { backupNewProjects, collectMissingCloudProjects } from "./cloudTransfer";
import { CloudWriteQueue, type CloudSaveState } from "./cloudWriteQueue";
import { backupFilename, createProjectBackup, MAX_BACKUP_BYTES, parseProjectBackup } from "./projectBackup";
import { applyBackground, removeBackground, backgroundAssetBytes, cloudDraftFits, type BackgroundScope } from "./backgrounds";
import { FONT_OPTIONS, MULLER_WEIGHTS, installedMullerWeights, mullerHasStyle, ensureFontsLoaded, fontFamilyFor, restoreMullerFont, installMullerFonts, type FontId } from "./fontCatalog";
import {installUserFont,listUserFonts,type UserFont} from "./userFonts";
import {snapObjectCenter} from "./editorGuides";
import { shouldDeleteSelectedPhoto } from "./editorShortcuts";
import { insertEditorSlideAt, moveEditorSlideToGap, duplicateEditorSlideAt, deleteEditorSlideAt } from "./editorSlideOperations";
import { computeSlideTextLayout, type TextBlockRect } from "./textLayout";
import { clampTextPlacement } from "./textLayout";
import { imageSizing, clampImageScale, clampTextFontScale } from "./editorSizing";
import { historyShortcut, useDraftHistory } from "./history";
import { IdeaSlideCard } from "./IdeaSlideCard";
import { applyComposerPreset, composerPresets, moveIdeaCardToGap, targetDropGap, reconcileComposedSlides, insertIdeaCard, removeIdeaCard } from "./ideaComposer";
import { canProceed, createProject, createLocalId, duplicateLocalProject, emptyDraft, projectDisplayName, readProjects, renameLocalProject, setProjectFavorite } from "./projectStore";
import type { Draft, LocalProject, ProjectSort } from "./projectStore";
import type { PendingProjectAction } from "./projectLifecycle";
import type { Platform, Slide, ThemeName, TextBlockKey, TextBlockPlacement } from "./types";

type FlowStep = 0 | 1 | 2 | 3;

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
  // Cloud is authoritative. Browser storage is read only for explicit one-time legacy migration.
  const [projects, setProjects] = useState<LocalProject[]>([]);
  const [legacyProjects, setLegacyProjects] = useState<LocalProject[]>(readProjects);
  const [cloudLoaded, setCloudLoaded] = useState(false);
  const [cloudLoadError, setCloudLoadError] = useState("");
  const [saveState, setSaveState] = useState<CloudSaveState>("saved");
  const [saveFailure, setSaveFailure] = useState("");
  const cloudQueueRef = useRef<CloudWriteQueue | null>(null);
  const lastQueuedDraftsRef = useRef(new Map<string, string>());
  const currentAccountIdRef = useRef<string | null>(null);
  const [projectSearch, setProjectSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [backupImportBusy, setBackupImportBusy] = useState(false);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [projectSort, setProjectSort] = useState<ProjectSort>("updated");
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [projectNameInput, setProjectNameInput] = useState("");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [step, setStep] = useState<FlowStep>(0);
  const {
    draft, setDraft, resetDraft, undo, redo, beginGesture, endGesture,
    canUndo, canRedo
  } = useDraftHistory(emptyDraft());
  // Keep the latest editor state visible to async cloud transfers. If the
  // user changes any local draft while a download is in flight, we abort
  // instead of restoring a stale snapshot over their work.
  const currentProjectsRef = useRef(projects);
  currentProjectsRef.current = projects;
  const currentDraftRef = useRef(draft);
  currentDraftRef.current = draft;
  const currentProjectIdRef = useRef(projectId);
  currentProjectIdRef.current = projectId;
  const [active, setActive] = useState(0);
  const draggingSlideRef = useRef<string | null>(null);
  const draggingIdeaRef = useRef<string | null>(null);
  const [ideaDropGap, setIdeaDropGap] = useState<number | null>(null);
  const [dropGap, setDropGap] = useState<number | null>(null);
  const [exportBusy, setExportBusy] = useState<"zip" | "pdf" | null>(null);
  const [exportProgress, setExportProgress] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [resumePremiumAfterLogin, setResumePremiumAfterLogin] = useState(false);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiHintOpen, setAiHintOpen] = useState(() => shouldShowAiHint(Math.random()));
  const [accountsAvailable, setAccountsAvailable] = useState(false);
  const [accountFeatureChecked, setAccountFeatureChecked] = useState(false);
  const [accountFeatureRetry, setAccountFeatureRetry] = useState(0);
  const [account, setAccount] = useState<Account | null>(null);
  const [pendingProjectAction, setPendingProjectAction] = useState<PendingProjectAction | null>(null);
  const [emailVerificationError, setEmailVerificationError] = useState("");
  const [emailVerificationBusy, setEmailVerificationBusy] = useState(false);
  // Prevent replaying one-time verification during React StrictMode effect replays.
  const verificationAttemptRef = useRef<string | null>(null);
  // Capture the mail link before any child effect can clear the URL fragment.
  // The parent owns deep links, including modal visibility and credentials.
  const [emailLink, setEmailLink] = useState<AccountEmailLink | null>(
    () => parseAccountEmailLink(window.location.hash)
  );
  const [accountDialogOpen, setAccountDialogOpen] = useState(() =>
    initialAccountDialogOpen(window.location.hash)
  );
  const [artworkSelected, setArtworkSelected] = useState(false);
  const [backgroundSelected, setBackgroundSelected] = useState(false);
  const [selectedFooter, setSelectedFooter] = useState<"handle" | "page" | null>(null);
  const [pendingBackground, setPendingBackground] = useState<{source:string;slideId:string} | null>(null);
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const designBackgroundInputRef = useRef<HTMLInputElement>(null);
  const mullerInputRef = useRef<HTMLInputElement>(null);
  const customFontInputRef = useRef<HTMLInputElement>(null);
  const [userFonts,setUserFonts] = useState<UserFont[]>([]);
  const [importingFont,setImportingFont] = useState(false);
  const allFontOptions = [...FONT_OPTIONS,...userFonts.map(font=>({id:font.id,label:font.name,family:font.name}))];
  const applyMullerRef = useRef<(() => void) | null>(null);
  const [mullerStyles, setMullerStyles] = useState<number[]>([]);
  const [alignmentGuides,setAlignmentGuides]=useState({vertical:false,horizontal:false});
  const [textSelected, setTextSelected] = useState<TextBlockKey | null>(null);
  const [editingText, setEditingText] = useState<TextBlockKey | null>(null);
  const [selectedFloatingId, setSelectedFloatingId] = useState<string | null>(null);
  const [editingFloatingId, setEditingFloatingId] = useState<string | null>(null);
  const pasteLocationRef = useRef<{x:number;y:number}|null>(null);
  const backgroundDragRef = useRef<{
    pointerId:number;slideId:string;startX:number;startY:number;focusX:number;focusY:number;
    zoom:number;sourceWidth:number;sourceHeight:number
  } | null>(null);
  const transformRef = useRef<{
    pointerId:number;slideId:string;type:"image"|"text"|"floating";
    key?:TextBlockKey;noteId?:string;mode:"move"|"rotate";
    clientX:number;clientY:number;startX:number;startY:number;rotation:number;
    centerX:number;centerY:number;startAngle:number;
  }|null>(null);
  const inlineEditorRef = useRef<HTMLTextAreaElement>(null);
  const selectedTextRange = useRef<{key: TextBlockKey; start: number; end: number} | null>(null);
  const [artworkMetrics, setArtworkMetrics] = useState<{src:string; width:number; height:number} | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const previewRef = useRef<HTMLCanvasElement>(null);
  const loadedArtworkRef = useRef<HTMLImageElement | null>(null);
  const loadedBackgroundRef = useRef<{source:string;image:HTMLImageElement} | null>(null);
  const draggingRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);
  const resizingRef = useRef<{
    pointerId: number; corner: string; startX: number; startY: number;
    startScale: number; x: number; y: number; width: number; height: number;
  } | null>(null);
  const textDraggingRef = useRef<{pointerId:number; slideId:string; key:TextBlockKey;
    offsetX:number; offsetTop:number; textHeight:number; startX:number; startY:number; moved:boolean} | null>(null);
  const textResizingRef = useRef<{pointerId:number; slideId:string; key:TextBlockKey;
    corner:string; startX:number; startY:number; rect:TextBlockRect} | null>(null);
  const exportMenuRef = useRef<HTMLDetailsElement>(null);
  const { slides, topic, platform, theme, handle, ratioWidth, ratioHeight, ideaSlides } = draft;
  const selected = slides[active];
  const selectedBackgroundSource = selected?.backgroundId
    ? draft.backgroundAssets?.[selected.backgroundId] : undefined;
  const dimensions = canvasDimensions(platform, ratioWidth, ratioHeight);
  const displayRatio = dimensions.width / dimensions.height;
  const imageForBounds = artworkMetrics && selected?.image && artworkMetrics.src === selected.image
    ? { naturalWidth: artworkMetrics.width, naturalHeight: artworkMetrics.height } : undefined;
  const picture = selected?.image && selected.imageMode !== "background"
    ? illustrationBounds(selected, dimensions.width, dimensions.height, imageForBounds)
    : null;
  const pictureVisualBounds = picture
    ? rotatedBounds(picture,selected?.imageRotation ?? 0) : null;
  const selectionStyle = pictureVisualBounds ? {
    left: (pictureVisualBounds.x / dimensions.width * 100) + "%",
    top: (pictureVisualBounds.y / dimensions.height * 100) + "%",
    width: (pictureVisualBounds.width / dimensions.width * 100) + "%",
    height: (pictureVisualBounds.height / dimensions.height * 100) + "%"
  } : undefined;
  const canvasContext = previewRef.current?.getContext("2d");
  const textLayout = selected && canvasContext
    ? computeSlideTextLayout(canvasContext, selected, dimensions.width,
        dimensions.height, picture ?? undefined)
    : null;
  const selectedTextRect = textSelected ? textLayout?.[textSelected] : null;
  const textSelectionStyle = selectedTextRect ? {
    left: `${selectedTextRect.x / dimensions.width * 100}%`,
    top: `${selectedTextRect.top / dimensions.height * 100}%`,
    width: `${selectedTextRect.width / dimensions.width * 100}%`,
    height: `${selectedTextRect.height / dimensions.height * 100}%`,
    transform:`rotate(${selected?.textBlocks?.[textSelected!]?.rotation ?? 0}deg)`
  } : undefined;
  const selectedFloatingNote = selected?.floatingTexts?.find(note => note.id === selectedFloatingId);
  const floatingTextGeometry = selectedFloatingNote && canvasContext
    ? floatingTextRect(selectedFloatingNote, dimensions.width, dimensions.height,
        measureRichLines(canvasContext, selectedFloatingNote.text,
          Math.min(selectedFloatingNote.width,1-selectedFloatingNote.x)*dimensions.width,
          32*selectedFloatingNote.fontScale,400,fontFamilyFor(selectedFloatingNote.font)).length)
    : null;
  const selectedTransformRect: Rectangle | null = artworkSelected && pictureVisualBounds
    ? pictureVisualBounds
    : textSelected && selectedTextRect
    ? rotatedBounds({x:selectedTextRect.x,y:selectedTextRect.top,
        width:selectedTextRect.width,height:selectedTextRect.height},
        selected?.textBlocks?.[textSelected]?.rotation ?? 0)
    : selectedFloatingNote && floatingTextGeometry
    ? rotatedBounds(floatingTextGeometry,selectedFloatingNote.rotation??0)
    : null;

  // Email links can navigate to an already mounted SPA without reloading
  // React (hash-only navigation). Pick those links up as well as initial ones.
  useEffect(() => watchAccountEmailLinks(
    window, () => window.location.hash, incoming => {
      // A previously attempted one-use token must not be submitted twice.
      // Reopen the existing result instead of leaving the verification UI busy.
      if (incoming.mode === "verify" && verificationAttemptRef.current === incoming.token) {
        setAccountDialogOpen(true);
        return;
      }
      setEmailVerificationError("");
      setEmailLink(incoming);
      setAccountDialogOpen(true);
    }
  ), []);

  // Preserve the one-use fragment while the account backend is unavailable:
  // reloading the page must not silently discard the user's email link.
  // Once the API is ready, the parent owns the link and clears it from URL.
  useEffect(() => {
    if (!emailLink || !accountsAvailable) return;
    window.history.replaceState(window.history.state, "",
      window.location.pathname + window.location.search);
  }, [emailLink, accountsAvailable]);

  // Only offer accounts when the opted-in backend is genuinely available.
  // A mail link gets a visible retry action if API/SMTP are not running.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const available = await accountFeatureAvailable();
      if (cancelled) return;
      setAccountFeatureChecked(true);
      setAccountsAvailable(available);
      if (!available) {
        setAccount(null);
        return;
      }
      if (emailLink) {
        // Do not overwrite a freshly verified session with stale /auth/me.
        setAccountDialogOpen(true);
        return;
      }
      try {
        const current = await currentAccount();
        if (!cancelled) setAccount(current);
      } catch {
        // A stale session must never authorize project creation after
        // the server stops recognizing it or becomes unreachable.
        if (!cancelled) setAccount(null);
      }
    })();
    return () => { cancelled = true; };
  }, [accountFeatureRetry]);

  // Verify email and create a session at app level regardless of modal state.
  useEffect(() => {
    if (!emailLink || !shouldAttemptEmailVerification(
      emailLink, accountsAvailable, verificationAttemptRef.current
    )) return;
    const token = emailLink.token;
    verificationAttemptRef.current = token;
    setEmailVerificationBusy(true);
    setEmailVerificationError("");
    setAccountDialogOpen(true);
    void (async () => {
      try {
        // Verifying the token also creates an HttpOnly login session.
        const signedIn = await verifyEmail(token);
        setAccount(signedIn);
        setEmailLink(null);
        setAccountDialogOpen(true);
        setNotice("Почта подтверждена — ты уже вошёл в аккаунт.");
      } catch (cause) {
        setEmailVerificationError(
          cause instanceof AccountError && cause.status === 400
            ? "Ссылка уже использована или срок действия истёк. Запроси новую ссылку подтверждения."
            : cause instanceof Error ? cause.message : "Не удалось подтвердить почту."
        );
        setAccountDialogOpen(true);
      } finally {
        setEmailVerificationBusy(false);
      }
    })();
  }, [accountsAvailable, emailLink]);

  currentAccountIdRef.current = account?.id ?? null;
  if (!cloudQueueRef.current) {
    cloudQueueRef.current = new CloudWriteQueue(updateCloudProject, (state, failure) => {
      setSaveState(state);
      if (state === "saved") setSaveFailure("");
      if (state === "error") {
        setSaveFailure(failure instanceof Error ? failure.message : "Ошибка облачного сохранения.");
      }
    });
  }
  const cloudQueue = cloudQueueRef.current;
  const cloudLoadRequestRef = useRef(0);

  async function reloadCloudWorkspace(): Promise<void> {
    if (!account) return;
    const accountId = account.id;
    const requestId = ++cloudLoadRequestRef.current;
    // Capture the current editor snapshot before refreshing from the server.
    queueOpenDraft();
    setCloudLoaded(false);
    setCloudLoadError("");
    try {
      // Never discard unsaved edits in memory just to refresh the server list.
      await cloudQueue.flush();
      const summary = await listCloudProjects();
      const revisions = new Map<string, string>();
      const restored = await collectMissingCloudProjects([], summary, async id => {
        const result = await getCloudProject(id);
        revisions.set(id, result.revision);
        return result;
      });
      if (currentAccountIdRef.current !== accountId ||
          requestId !== cloudLoadRequestRef.current) return;
      cloudQueue.reset();
      lastQueuedDraftsRef.current.clear();
      for (const project of restored.incoming) {
        cloudQueue.register(project.id, revisions.get(project.id) ?? "");
        lastQueuedDraftsRef.current.set(project.id, JSON.stringify(project.draft));
      }
      setProjects(restored.incoming);
      const openId = currentProjectIdRef.current;
      if (openId) {
        const refreshed = restored.incoming.find(project => project.id === openId);
        if (refreshed) resetDraft(refreshed.draft);
        else {
          setProjectId(null);
          resetDraft(emptyDraft());
          setStep(0);
        }
      }
      setCloudLoaded(true);
    } catch (cause) {
      if (currentAccountIdRef.current === accountId &&
          requestId === cloudLoadRequestRef.current) {
        setCloudLoadError(cause instanceof Error ? cause.message : "Облако недоступно.");
      }
    }
  }

  useEffect(() => {
    if (!account) {
      ++cloudLoadRequestRef.current;
      cloudQueue.reset();
      lastQueuedDraftsRef.current.clear();
      setProjects([]);
      setCloudLoaded(false);
      setCloudLoadError("");
      return;
    }
    void reloadCloudWorkspace();
  }, [account?.id]);

  // Editor changes remain only in React memory until acknowledged by Neon.
  useEffect(() => {
    if (!projectId || !cloudLoaded) return;
    setProjects(previous => previous.map(project => project.id === projectId
      ? { ...project, draft, updatedAt: Date.now() }
      : project));
  }, [draft, projectId, cloudLoaded]);

  // A single queue debounces edits, serializes writes and uses If-Match.
  useEffect(() => {
    if (!account || !cloudLoaded) return;
    for (const project of projects) {
      if (!cloudQueue.revision(project.id)) continue;
      const encoded = JSON.stringify(project.draft);
      if (lastQueuedDraftsRef.current.get(project.id) === encoded) continue;
      lastQueuedDraftsRef.current.set(project.id, encoded);
      cloudQueue.enqueue(project.id, project.draft);
    }
  }, [projects, account?.id, cloudLoaded]);

  // Retry transient interruptions once the browser regains connectivity.
  useEffect(() => {
    const online = () => {
      if (cloudQueue.hasUnsaved()) void cloudQueue.flush().catch(() => undefined);
    };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [cloudQueue]);

  // The browser cannot guarantee completion of async requests during unload.
  // Warn rather than pretending an unsaved cloud change was persisted.
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!cloudQueue.hasUnsaved()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [cloudQueue]);

  useEffect(() => {
    if (!projectId || premiumOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = historyShortcut(event);
      if (!action) return;
      // Within this project's editor the application owns the content history,
      // including Markdown textareas. Never undo a different browser field.
      const target = event.target;
      if (target instanceof HTMLElement && (target.closest("dialog") ||
        (target.isContentEditable && !target.closest(".workspace")))) return;
      if (action === "undo" ? !canUndo : !canRedo) return;
      event.preventDefault();
      if (action === "undo") undo();
      else redo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [projectId, premiumOpen, canUndo, canRedo, undo, redo]);

  /** Legacy browser storage is read-only until the owner deliberately migrates it. */
  async function backupToAccount(): Promise<string> {
    if (!account || !cloudLoaded) throw new Error("Войди в аккаунт и дождись загрузки облака.");
    if (!legacyProjects.length) return "Старых проектов на устройстве нет.";
    const existing = await listCloudProjects();
    const result = await backupNewProjects(legacyProjects, existing,
      (id, projectDraft) => storeCloudProject(id, projectDraft));
    if (result.skipped === 0 && result.copied === legacyProjects.length) {
      const checked = await listCloudProjects();
      if (legacyProjects.every(project => checked.some(item => item.id === project.id))) {
        // Only after ALL copies have reached Neon do we clear the old
        // browser-only storage. A partial or failed migration leaves it intact.
        localStorage.removeItem("swipelab_projects_v1");
        localStorage.removeItem("carusel_draft_v1");
        setLegacyProjects([]);
      }
    }
    await reloadCloudWorkspace();
    return result.skipped
      ? "В облако добавлено " + result.copied + ". Старые копии оставлены в браузере: " +
        result.skipped + " проектов не перенесены (дубликат ID или лимит)."
      : "Все " + result.copied + " старых проектов сохранены в облаке.";
  }

  async function importFromAccount(onlyCloudId?: string): Promise<string> {
    if (!account) throw new Error("Сначала войди в аккаунт.");
    if (onlyCloudId) {
      const target = currentProjectsRef.current.find(project => project.id === onlyCloudId);
      if (!target) throw new Error("Проект ещё не загружен. Обнови облачный список.");
      setAccountDialogOpen(false);
      openProject(target);
      return "Проект открыт из облака.";
    }
    await reloadCloudWorkspace();
    return "Список проектов обновлён из облака. Ничего не сохранялось в браузере.";
  }

  /** Ensure the newest editor state is queued even during rapid navigation. */
  function queueOpenDraft(): void {
    const id = currentProjectIdRef.current;
    if (!id || !currentAccountIdRef.current || !cloudLoaded || !cloudQueue.revision(id)) return;
    const latest = currentDraftRef.current;
    const encoded = JSON.stringify(latest);
    if (lastQueuedDraftsRef.current.get(id) === encoded) return;
    lastQueuedDraftsRef.current.set(id, encoded);
    cloudQueue.enqueue(id, latest);
    setProjects(previous => previous.map(project =>
      project.id === id ? {...project, draft: latest, updatedAt: Date.now()} : project));
  }

  async function signOutOfAccount(): Promise<void> {
    queueOpenDraft();
    await cloudQueue.flush();
    await logoutAccount();
    cloudQueue.reset();
    lastQueuedDraftsRef.current.clear();
    setAccount(null);
    setProjects([]);
    setCloudLoaded(false);
    setResumePremiumAfterLogin(false);
    backToDashboard();
  }

  // Replay exactly the requested action after a successful login or email
  // verification. Closing the auth dialog cancels the pending action.
  useEffect(()=>{
    if(!account || !cloudLoaded || !pendingProjectAction)return;
    const action=pendingProjectAction;
    setPendingProjectAction(null);
    setAccountDialogOpen(false);
    if(action.kind==="new") {
      startNewProject();
      return;
    }
    const target=currentProjectsRef.current.find(project=>project.id===action.id);
    if(!target)return;
    if(action.kind==="open")openProject(target);
    if(action.kind==="duplicate")duplicateProject(target);
  },[account,cloudLoaded,pendingProjectAction]);

  useEffect(()=>{
    if(!account || !resumePremiumAfterLogin)return;
    setResumePremiumAfterLogin(false);
    setAccountDialogOpen(false);
    setPremiumOpen(true);
  },[account,resumePremiumAfterLogin]);

  function requirePremiumLogin():void {
    setPremiumOpen(false);
    setResumePremiumAfterLogin(true);
    setAccountDialogOpen(true);
  }

  function requireProjectAccount(action:PendingProjectAction):boolean {
    if (account && cloudLoaded) return true;
    if (account) {
      // Loading feedback already lives under "Мои проекты".
      // Don't duplicate it in the global notification at the top.
      if (projectId) setError("Дождись загрузки проектов из облака.");
      return false;
    }
    setPendingProjectAction(action);
    setAccountDialogOpen(true);
    return false;
  }

  function closeAccountDialog():void {
    setAccountDialogOpen(false);
    setPendingProjectAction(null);
    setResumePremiumAfterLogin(false);
  }

  useEffect(() => {
    if (!aiHintOpen) return;
    const timer=window.setTimeout(()=>setAiHintOpen(false),8000);
    return ()=>window.clearTimeout(timer);
  },[aiHintOpen]);

  async function generateAiProject(input: AiCarouselInput): Promise<void> {
    if (!account || account.plan !== "premium") {
      throw new Error("Генерация доступна только с активным Premium.");
    }
    const snapshot=currentProjectsRef.current;
    if (snapshot.length >= 40)throw new Error("Лимит — 40 проектов. Удали ненужный проект.");
    const response=await generatePremiumCarousel({
      prompt:input.prompt,slide_count:input.slideCount,mode:input.mode
    });
    if(snapshot!==currentProjectsRef.current){
      throw new Error("Проекты изменились за время генерации. Повтори попытку.");
    }
    if(response.slides.length!==input.slideCount ||
      !response.slides.every((slide,index)=>
        typeof slide.title==="string" && slide.title.trim().length>=3 &&
        typeof slide.body==="string" &&
        slide.role===(index===0?"cover":index===response.slides.length-1?"closing":"content"))){
      throw new Error("ИИ вернул неполные карточки. Попробуй ещё раз.");
    }
    const project=createProject();
    const slides=response.slides.map((slide,index)=>({
      id:createLocalId(),order:index+1,role:slide.role,
      eyebrow:slide.eyebrow,title:slide.title,body:slide.body
    }));
    const nextDraft:Draft={
      ...project.draft,
      topic:slides[0].title.slice(0,180),
      source:input.prompt,
      slideCount:input.slideCount,
      closingTitle:slides[slides.length-1].title,
      closingBody:slides[slides.length-1].body,
      ideaSlides:slides,slides,compositionMode:"cards"
    };
    const updated={...project,draft:nextDraft};
    const remote = await storeCloudProject(updated.id, updated.draft);
    cloudQueue.register(updated.id, remote.revision);
    lastQueuedDraftsRef.current.set(updated.id, JSON.stringify(updated.draft));
    setProjects([updated, ...currentProjectsRef.current]);
    resetDraft(nextDraft);
    setProjectId(updated.id);
    setStep(1);
    setActive(0);
    setAiDialogOpen(false);
    setAiHintOpen(false);
    setError("");
    setNotice("Карусель создана. Проверь тексты, затем выбери оформление.");
  }

  function createNewProject(): void {
    if(!requireProjectAccount({kind:"new"}))return;
    void startNewProject();
  }

  async function startNewProject(): Promise<void> {
    if (!account || !cloudLoaded) { setAccountDialogOpen(true); return; }
    if (currentProjectsRef.current.length >= 40) {
      setError("Лимит облачных проектов — 40. Удали ненужные перед созданием нового.");
      return;
    }
    try {
      const project = createProject();
      // A project only appears in the UI after Neon has acknowledged it.
      const remote = await storeCloudProject(project.id, project.draft);
      cloudQueue.register(project.id, remote.revision);
      lastQueuedDraftsRef.current.set(project.id, JSON.stringify(project.draft));
      setProjects(previous => [project, ...previous]);
      setProjectId(project.id);
      resetDraft(project.draft);
      setActive(0);
      setStep(0);
      setError("");
      setNotice("Новый проект создан в облаке.");
      closeExportMenu();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось создать облачный проект.");
    }
  }

  function downloadProjectBackup(selected: LocalProject[]): void {
    try {
      const content = createProjectBackup(selected);
      downloadBlob(new Blob([content], {type: "application/json;charset=utf-8"}), backupFilename());
      setError("");
      setNotice(selected.length === 1 ? "Копия карусели скачана." : "Резервная копия проектов скачана.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось создать резервную копию.");
    }
  }

  async function importProjectBackupFile(file: File): Promise<void> {
    if (!account || !cloudLoaded) { setAccountDialogOpen(true); return; }
    if (backupImportBusy) return;
    setBackupImportBusy(true);
    let created = 0;
    try {
      await cloudQueue.flush();
      if (file.size > MAX_BACKUP_BYTES) throw new Error("Файл слишком большой (лимит 25 МБ).");
      const content = await file.text();
      const incoming = parseProjectBackup(content, currentProjectsRef.current);
      for (const project of incoming) {
        const remote = await storeCloudProject(project.id, project.draft);
        cloudQueue.register(project.id, remote.revision);
        lastQueuedDraftsRef.current.set(project.id, JSON.stringify(project.draft));
        setProjects(previous => [project, ...previous]);
        created++;
      }
      setProjectSearch("");
      setFavoriteOnly(false);
      setError("");
      setNotice("Импортировано в облако: " + created + ". Старые проекты не перезаписаны.");
    } catch (cause) {
      setError((cause instanceof Error ? cause.message : "Не удалось импортировать проекты.") +
        (created ? " При этом " + created + " проектов уже сохранены в облаке." : ""));
    } finally {
      setBackupImportBusy(false);
    }
  }

  function updateSavedProject(updated: LocalProject, noticeMessage: string): void {
    setProjects(previous => previous.map(project => project.id === updated.id ? updated : project));
    setNotice(noticeMessage + " Сохраняем в облако…");
    setEditingProjectId(null);
  }

  function saveProjectName(project: LocalProject): void {
    try {
      updateSavedProject(renameLocalProject(project, projectNameInput),
        "Название обновлено. Тексты слайдов не изменились.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Некорректное название.");
    }
  }

  function toggleProjectFavorite(project: LocalProject): void {
    const favorite = !project.draft.favorite;
    updateSavedProject(setProjectFavorite(project, favorite),
      favorite ? "Добавлено в избранное." : "Удалено из избранного.");
  }

  async function duplicateProject(project: LocalProject): Promise<void> {
    if (!requireProjectAccount({kind: "duplicate", id: project.id})) return;
    if (currentProjectsRef.current.length >= 40) {
      setError("Лимит — 40 облачных проектов.");
      return;
    }
    try {
      await cloudQueue.flush();
      const duplicate = duplicateLocalProject(project);
      const saved = await storeCloudProject(duplicate.id, duplicate.draft);
      cloudQueue.register(duplicate.id, saved.revision);
      lastQueuedDraftsRef.current.set(duplicate.id, JSON.stringify(duplicate.draft));
      setProjects(previous => [duplicate, ...previous]);
      setProjectSearch("");
      setError("");
      setNotice("Копия создана в облаке. Оригинал не изменён.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось скопировать проект.");
    }
  }

  function openProject(project: LocalProject): void {
    if(!requireProjectAccount({kind:"open",id:project.id}))return;
    resetDraft(project.draft);
    setProjectId(project.id);
    setActive(0);
    setStep(project.draft.slides.length ? 3 : 0);
    setError("");
    setNotice("");
    closeExportMenu();
  }

  async function deleteProject(project: LocalProject): Promise<void> {
    if (!window.confirm("Удалить облачный проект «" + projectDisplayName(project) +
      "»? Это действие нельзя отменить.")) return;
    try {
      await cloudQueue.flush();
      const version = cloudQueue.revision(project.id);
      if (!version) throw new Error("Неизвестна актуальная версия проекта.");
      await deleteCloudProject(project.id, version);
      cloudQueue.remove(project.id);
      lastQueuedDraftsRef.current.delete(project.id);
      setProjects(previous => previous.filter(item => item.id !== project.id));
      if (projectId === project.id) {
        setProjectId(null);
        resetDraft(emptyDraft());
        setStep(0);
      }
      setError("");
      setNotice("Проект удалён из облака.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось удалить проект.");
    }
  }

  function backToDashboard(): void {
    queueOpenDraft();
    setProjectId(null);
    resetDraft(emptyDraft());
    setStep(0);
    setError("");
    setNotice("");
    closeExportMenu();
  }

  function updateIdeaSlide(id: string, field: "title"|"body"|"eyebrow", value: string): void {
    setDraft(old => {
      const ideaSlides = old.ideaSlides.map(slide => slide.id === id
        ? {...slide, [field]:value} : slide);
      return {...old,ideaSlides,topic:ideaSlides[0]?.title || ""};
    }, "idea:" + id + ":" + field);
  }

  function addIdeaSlide(beforeIndex: number): void {
    setDraft(old => ({
      ...old,
      ideaSlides: insertIdeaCard(old.ideaSlides, createLocalId, beforeIndex)
    }));
  }

  function deleteIdeaSlide(id: string): void {
    setDraft(old=>({...old,ideaSlides:removeIdeaCard(old.ideaSlides,id)}));
  }

  function reorderIdeaSlideToGap(id: string, gap: number): void {
    setDraft(old=>({...old,ideaSlides:moveIdeaCardToGap(old.ideaSlides,id,gap)}));
    draggingIdeaRef.current=null;
    setIdeaDropGap(null);
  }
  function clearIdeaDrag(): void {
    draggingIdeaRef.current=null;
    setIdeaDropGap(null);
  }

  function applyBlankStructure(preset: typeof composerPresets[number]["id"]): void {
    if (ideaSlides.length !== 2 || slides.length > 0) return;
    setDraft(old => ({
      ...old,
      ideaSlides: applyComposerPreset(old.ideaSlides,preset,createLocalId)
    }));
    setStep(1);
    setError("");
    setNotice("Структура добавлена. Теперь заполни заголовки слайдов.");
  }

  function addEditorSlide(beforeIndex: number): void {
    const next = insertEditorSlideAt(slides,beforeIndex,createLocalId);
    if (next!==slides) mutateSlides(next,beforeIndex);
  }

  function goToDesign(): void {
    if (!canProceed(draft)) {
      setError("Заполни заголовки всех карточек.");
      return;
    }
    setError("");
    setStep(2);
  }

  function goToStep(next: FlowStep): void {
    if (next === 2) return goToDesign();
    if (next === 3 && slides.length === 0) return;
    setStep(next);
    setError("");
    setNotice("");
    closeExportMenu();
  }

  useEffect(() => {
    if (!selected || !previewRef.current) return;
    let cancelled = false;
    if (loadedArtworkRef.current?.src !== selected.image) loadedArtworkRef.current = null;
    if (loadedBackgroundRef.current?.source !== selectedBackgroundSource) loadedBackgroundRef.current = null;
    const paint = () => {
      if (!cancelled && previewRef.current) {
        drawSlide(previewRef.current, selected, platform, theme, active, slides.length, handle,
          loadedArtworkRef.current ?? undefined, dimensions, editingText ?? undefined,
          editingFloatingId ?? undefined, loadedBackgroundRef.current?.image);
      }
    };
    paint();
    if (selected.image && !loadedArtworkRef.current) {
      void loadSlideImage(selected.image).then(image => {
        if (cancelled) return;
        loadedArtworkRef.current = image;
        setArtworkMetrics({src:selected.image!,width:image.naturalWidth,height:image.naturalHeight});
        paint();
      }).catch(() => {if (!cancelled) setError("Не удалось отобразить изображение на слайде");});
    }
    if (selectedBackgroundSource && !loadedBackgroundRef.current) {
      void loadSlideImage(selectedBackgroundSource).then(image => {
        if (cancelled) return;
        loadedBackgroundRef.current = {source:selectedBackgroundSource,image};
        paint();
      }).catch(() => {if (!cancelled) setError("Не удалось показать фон карточки");});
    }
    void ensureFontsLoaded([
      selected.textBlocks?.eyebrow?.font,selected.textBlocks?.title?.font,selected.textBlocks?.body?.font,
      ...(selected.floatingTexts ?? []).map(note => note.font),selected.handleFont,selected.pageFont
    ]).then(paint).catch(cause => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : "Ошибка загрузки шрифта");
    });
    return () => { cancelled = true; };
  }, [selected, selectedBackgroundSource, platform, theme, active, slides.length, handle,
      step, editingText, editingFloatingId, dimensions.width, dimensions.height]);

  useEffect(() => {
    setArtworkSelected(false);
    setBackgroundSelected(false);
    setSelectedFooter(null);
    setTextSelected(null);
    setEditingText(null);setEditingFloatingId(null);setSelectedFloatingId(null);
    pasteLocationRef.current=null;
    selectedTextRange.current = null;
  }, [active, projectId, step]);

  useEffect(() => {
    if (!editingText || !inlineEditorRef.current) return;
    inlineEditorRef.current.focus();
    const end = inlineEditorRef.current.value.length;
    inlineEditorRef.current.setSelectionRange(end,end);
  }, [editingText, active]);

  useEffect(() => {
    if (!textSelected) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTextSelected(null);
    };
    window.addEventListener("keydown",onEscape);
    return () => window.removeEventListener("keydown",onEscape);
  }, [textSelected]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, [projectId, step]);

  useEffect(() => {
    const closeOnOutside = (event: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        exportMenuRef.current.open = false;
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && exportMenuRef.current?.open) {
        exportMenuRef.current.open = false;
        exportMenuRef.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(""), 5200);
    return () => window.clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const closeExportMenu = (): void => {
    if (exportMenuRef.current) exportMenuRef.current.open = false;
  };

  function patch<K extends keyof Draft>(key: K, value: Draft[K]): void {
    const typingKey = key === "handle" ? "handle" : undefined;
    setDraft(old => ({ ...old, [key]: value }), typingKey);
  }

  function updateSelected(field: "title" | "body" | "eyebrow", value: string): void {
    setDraft(old => ({
      ...old,
      slides: old.slides.map((slide,index)=>index===active ? {...slide,[field]:value} : slide),
      ideaSlides: old.ideaSlides.map(slide=>slide.id === selected?.id
        ? {...slide,[field]:value} : slide)
    }), "slide:" + selected?.id + ":" + field);
  }

  useEffect(()=>{
    let active=true;
    void restoreMullerFont().then(()=>{
      if(active)setMullerStyles(installedMullerWeights());
    }).catch(()=>{});
    return ()=>{active=false;};
  },[]);

  useEffect(()=>{
    let active=true;
    void listUserFonts().then(fonts=>{if(active)setUserFonts(fonts);})
      .catch(()=>{if(active)setNotice("Не удалось восстановить пользовательские шрифты.");});
    return ()=>{active=false;};
  },[]);

  async function importCustomFont(files:File[]):Promise<void>{
    if(!files.length)return;
    setImportingFont(true);
    try{
      const added:UserFont[]=[];
      for(const file of files)added.push(await installUserFont(file));
      setUserFonts(old=>[...old,...added].sort((a,b)=>a.name.localeCompare(b.name,"ru")));
      setNotice("Загружено шрифтов: "+added.length+". Они хранятся только в этом браузере.");
    }catch(cause){
      setError(cause instanceof Error?cause.message:"Не удалось добавить свой шрифт.");
    }finally{setImportingFont(false);}
  }

  function selectTypeface(font:FontId,apply:(value:FontId)=>void):void {
    if(font!=="muller"){apply(font);return;}
    if(installedMullerWeights().length){apply(font);return;}
    // The file picker must open synchronously from the user's click.
    // Awaiting IndexedDB here loses browser user-activation (especially on mobile).
    applyMullerRef.current=()=>apply("muller");
    setNotice("Выбери купленный архив Muller .zip или файлы .otf. Они останутся только в браузере.");
    mullerInputRef.current?.click();
  }

  async function importMullerFonts(files:File[]):Promise<void> {
    try {
      const count=await installMullerFonts(files);
      setMullerStyles(installedMullerWeights());
      applyMullerRef.current?.();
      applyMullerRef.current=null;
      setNotice("Muller: импортировано "+count+" начертаний, включая жирные и курсивные из архива. Файлы остаются в браузере.");
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"Не удалось установить Muller.");
    }
  }
  function changeTextWeight(key:TextBlockKey,weight:number):void {
    if(!selected||!textLayout)return;
    const current=selected.textBlocks?.[key]??placementForRect(textLayout[key]);
    changeTextPlacement(key,{...current,fontWeight:weight},selected.id);
  }

  function changeTextTypeface(key: TextBlockKey, font: FontId): void {
    if (!selected || !textLayout) return;
    const current = selected.textBlocks?.[key] ?? placementForRect(textLayout[key]);
    changeTextPlacement(key, {...current,font}, selected.id);
  }

  function changeFooterTypeface(key: "handle" | "page", font: FontId): void {
    if (!selected) return;
    const id=selected.id;
    setDraft(old => ({...old, slides: old.slides.map(slide => slide.id === id
      ? {...slide, [key === "handle" ? "handleFont" : "pageFont"]: font} : slide)}));
  }

  function updatePageLabel(value: string | undefined): void {
    if (!selected) return;
    const slideId = selected.id;
    setDraft(old => ({...old, slides: old.slides.map(slide =>
      slide.id === slideId ? {...slide,pageLabel:value} : slide)}), "slide:"+slideId+":pageLabel");
  }

  function updateFloatingText(id: string, change: Partial<{text:string;x:number;y:number;width:number;fontScale:number;font:FontId;fontWeight:number;rotation:number}>): void {
    if (!selected) return;
    const slideId=selected.id;
    setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id===slideId
      ? {...slide,floatingTexts:(slide.floatingTexts??[]).map(note=>note.id===id?{...note,...change}:note)}
      :slide)}));
  }
  function deleteSelectedText(): void {
    if(!selected)return;
    if(selectedFloatingId){removeFloatingText(selectedFloatingId);return;}
    if(!textSelected)return;
    const field=textSelected,id=selected.id;
    // Built-in fields are hidden instead of destroying authored content.
    // Undo and the Restore buttons recover the exact original wording.
    setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id===id
      ? {...slide,hiddenTextBlocks:[...new Set([...(slide.hiddenTextBlocks??[]),field])]}
      : slide)}));
    setTextSelected(null);setEditingText(null);selectedTextRange.current=null;
    setNotice("Надпись удалена с карточки. Её можно восстановить.");
  }

  function restoreTextBlock(field:TextBlockKey):void {
    if(!selected)return;
    const id=selected.id;
    setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id===id
      ? {...slide,hiddenTextBlocks:(slide.hiddenTextBlocks??[]).filter(key=>key!==field)}
      :slide)}));
  }

  function removeFloatingText(id: string): void {
    if(!selected)return;
    const slideId=selected.id;
    setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id===slideId
      ? {...slide,floatingTexts:(slide.floatingTexts??[]).filter(note=>note.id!==id)}:slide)}));
    setSelectedFloatingId(null);setEditingFloatingId(null);
  }
  function textField(key: TextBlockKey): HTMLTextAreaElement | null {
    return editingText === key ? inlineEditorRef.current : null;
  }

  function rememberTextSelection(key: TextBlockKey): void {
    const field = textField(key);
    if (!field) return;
    selectedTextRange.current = {key, start: field.selectionStart, end: field.selectionEnd};
    setTextSelected(key);
    setBackgroundSelected(false);
    setSelectedFooter(null);
    setSelectedFloatingId(null);
    setEditingFloatingId(null);
    setArtworkSelected(false);
  }

  function formatSelectedMarkdown(marker: string): void {
    if (!selected) return;
    const range = selectedTextRange.current;
    if (!range || range.start === range.end) {
      setNotice("Выдели фрагмент текста в поле справа, затем нажми кнопку форматирования.");
      return;
    }
    const field = textField(range.key);
    const source = selected[range.key];
    const inside = source.slice(range.start,range.end);
    const updated = source.slice(0,range.start) + marker + inside + marker + source.slice(range.end);
    const max = range.key === "title" ? 250 : range.key === "body" ? 1100 : 100;
    if (updated.length > max) {
      setNotice("Для этого поля достигнут лимит символов.");
      return;
    }
    updateSelected(range.key,updated);
    selectedTextRange.current = {
      key:range.key,start:range.start+marker.length,end:range.end+marker.length
    };
    window.requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(range.start+marker.length,range.end+marker.length);
    });
  }

  function formatSelectedSize(scale: number): void {
    if (!selected) return;
    const range = selectedTextRange.current;
    if (!range || range.start === range.end) {
      setNotice("Сначала выдели часть текста.");
      return;
    }
    const source = selected[range.key];
    const opening = "[[s:" + scale.toFixed(1) + "]]";
    const closing = "[[/s]]";
    const next = source.slice(0,range.start) + opening +
      source.slice(range.start,range.end) + closing + source.slice(range.end);
    const max = range.key === "title" ? 250 : range.key === "body" ? 1100 : 100;
    if (next.length > max) return setNotice("Для этого поля достигнут лимит символов.");
    const field = textField(range.key);
    updateSelected(range.key,next);
    selectedTextRange.current = {key:range.key,start:range.start+opening.length,end:range.end+opening.length};
    window.requestAnimationFrame(() => {
      field?.focus(); field?.setSelectionRange(range.start+opening.length,range.end+opening.length);
    });
  }

  function handleTextKey(event: ReactKeyboardEvent<HTMLTextAreaElement>, key: TextBlockKey): void {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      const marker = event.key.toLowerCase() === "b" ? "**"
        : event.key.toLowerCase() === "i" ? "*"
        : event.key.toLowerCase() === "u" ? "++" : null;
      if (marker) {
        event.preventDefault();
        rememberTextSelection(key);
        formatSelectedMarkdown(marker);
      }
    }
  }

  function placementForRect(rect: TextBlockRect): TextBlockPlacement {
    return clampTextPlacement({
      x:rect.x/dimensions.width, y:rect.baseline/dimensions.height,
      width:rect.width/dimensions.width, fontScale:rect.fontScale
    });
  }

  function changeTextPlacement(key: TextBlockKey, placement: TextBlockPlacement, slideId: string): void {
    const safe = clampTextPlacement(placement);
    setDraft(old => ({...old,slides:old.slides.map(slide =>
      slide.id === slideId ? {...slide,textBlocks:{...slide.textBlocks,[key]:safe}} : slide)}));
  }

  function changeTextFont(key: TextBlockKey, delta: number): void {
    if (!selected || !textLayout) return;
    const current = selected.textBlocks?.[key] ?? placementForRect(textLayout[key]);
    changeTextPlacement(key,{...current,fontScale:clampTextFontScale(current.fontScale+delta)},selected.id);
  }

  function resetTextPosition(key: TextBlockKey): void {
    if (!selected) return;
    setDraft(old => ({...old,slides:old.slides.map(slide => {
      if (slide.id !== selected.id) return slide;
      const next={...slide.textBlocks};
      delete next[key];
      return {...slide,textBlocks:next};
    })}));
  }

  async function chooseDesignBackground(file: File): Promise<void> {
    if (imageBusy || exportBusy) return;
    setImageBusy(true);
    setError("");
    try {
      const source = await optimizeImageFile(file);
      await loadSlideImage(source);
      const existingId=Object.entries(draft.backgroundAssets ?? {})
        .find(([,value]) => value === source)?.[0];
      const id=existingId ?? createLocalId();
      const nextAssets={...(draft.backgroundAssets ?? {}),[id]:source};
      const byteCount=Object.values(nextAssets).reduce((sum,image)=>sum+image.length,0);
      if (byteCount > 8_000_000) throw new Error("Лимит фонов проекта: 8 МБ.");
      const candidate = {
        ...draft,backgroundAssets:nextAssets,designBackgroundId:id,
        slides:draft.slides.map(slide=>({...slide,backgroundId:id}))
      };
      if (!cloudDraftFits(candidate)) throw new Error(
        "Фон не добавлен: проект превысит лимит 4,5 МБ для облачного сохранения."
      );
      setDraft(old => ({
        ...old,
        backgroundAssets:{...(old.backgroundAssets ?? {}),[id]:source},
        designBackgroundId:id,
        slides:old.slides.map(slide=>({...slide,backgroundId:id}))
      }));
      setNotice("Свой фон выбран для всех карточек. В редакторе можно изменить отдельную карточку.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось загрузить фон.");
    } finally {
      setImageBusy(false);
    }
  }

  function clearDesignBackground(): void {
    setDraft(old=>({
      ...old,
      designBackgroundId:undefined,
      slides:old.slides.map(slide=>slide.backgroundId === old.designBackgroundId
        ? {...slide,backgroundId:undefined} : slide)
    }));
  }

  async function prepareBackground(file: File, slideId: string): Promise<void> {
    if (imageBusy || exportBusy) return;
    setImageBusy(true);
    setError("");
    try {
      const source = await optimizeImageFile(file);
      await loadSlideImage(source);
      setPendingBackground({source,slideId});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось загрузить фон.");
    } finally {
      setImageBusy(false);
    }
  }

  function confirmBackground(scope: BackgroundScope): void {
    if (!pendingBackground) return;
    const assetId = createLocalId();
    const next = applyBackground(draft,pendingBackground.slideId,assetId,
      pendingBackground.source,scope);
    if (backgroundAssetBytes(next) > 8_000_000) {
      setError("Для фоновых изображений достигнут лимит проекта (8 МБ).");
      return;
    }
    if (!cloudDraftFits(next)) {
      setError("Фон не добавлен: проект превысит лимит 4,5 МБ для облачного сохранения.");
      return;
    }
    setDraft(old => applyBackground(old,pendingBackground.slideId,
      assetId,
      pendingBackground.source,scope));
    setPendingBackground(null);
    setBackgroundSelected(true);
    setNotice(scope === "all" ? "Фон добавлен на все карточки." : "Фон добавлен на эту карточку.");
  }

  function clearSelectedBackground(): void {
    if (!selected) return;
    setDraft(old => removeBackground(old,selected.id));
    setNotice("Фон этой карточки удалён.");
  }

  async function insertImage(file: File, targetId: string): Promise<void> {
    if (imageBusy || exportBusy) return;
    setImageBusy(true);
    setError("");
    try {
      const image = await optimizeImageFile(file);
      const otherImagesSize = draft.slides.reduce(
        (size, slide) => size + (slide.id === targetId ? 0 : (slide.image?.length || 0)), 0
      );
      if (otherImagesSize + image.length > 3_600_000) {
        throw new Error("В черновике слишком много изображений. Удали часть перед загрузкой нового.");
      }
      const placement = initialImagePlacement(dimensions.width, dimensions.height);
      // Wait for the decoded dimensions before the selection frame appears,
      // otherwise tall screenshots briefly get a misleading square frame.
      const decoded = await loadSlideImage(image);
      loadedArtworkRef.current = decoded;
      setArtworkMetrics({ src: image, width: decoded.naturalWidth, height: decoded.naturalHeight });
      setDraft(old => ({
        ...old,
        slides: old.slides.map(slide => slide.id === targetId ? {
          ...slide, image, imageMode: "illustration", ...placement
        } : slide)
      }));
      setArtworkSelected(true);
      setBackgroundSelected(false);
      setTextSelected(null);
      setNotice("Фотография добавлена.");
    } catch {
      setError("Не удалось добавить фотографию.");
    } finally {
      setImageBusy(false);
    }
  }

  useEffect(() => {
    if (step !== 3 || !projectId || !selected) return;
    function onPaste(event: ClipboardEvent): void {
      const file = Array.from(event.clipboardData?.items ?? [])
        .filter(item => item.kind === "file" && item.type.startsWith("image/"))
        .map(item => item.getAsFile()).find((candidate): candidate is File => !!candidate);
      if(file){event.preventDefault();void insertImage(file,selected!.id);return;}
      const target=event.target instanceof HTMLElement ? event.target:null;
      if(target?.isContentEditable||["INPUT","TEXTAREA","SELECT"].includes(target?.tagName??""))return;
      const point=pasteLocationRef.current;
      const value=event.clipboardData?.getData("text/plain")?.trim();
      if(!point||!value)return;
      event.preventDefault();
      const id=createLocalId(),slideId=selected!.id;
      setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id!==slideId?slide:{
        ...slide,floatingTexts:[...(slide.floatingTexts??[]).slice(-19),{
          id,text:value.slice(0,1500),
          x:Math.max(0,Math.min(.85,point.x/dimensions.width)),
          y:Math.max(.03,Math.min(.94,point.y/dimensions.height)),width:.5,fontScale:1
        }]
      })}));
      setSelectedFloatingId(id);setEditingFloatingId(id);
      setTextSelected(null);setArtworkSelected(false);setBackgroundSelected(false);
      setSelectedFooter(null);pasteLocationRef.current=null;
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [step, projectId, selected?.id, imageBusy, exportBusy, draft.slides]);

  function pointerLocation(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * dimensions.width / rect.width,
      y: (event.clientY - rect.top) * dimensions.height / rect.height
    };
  }

  function startPictureDrag(event: ReactPointerEvent<HTMLCanvasElement>): void {
    if (!selected) return;
    const point = pointerLocation(event);
    if (selected.image && selected.imageMode !== "background" && loadedArtworkRef.current) {
      const bounds = illustrationBounds(selected, dimensions.width, dimensions.height, loadedArtworkRef.current);
      if (hitRotatedRect(point.x,point.y,bounds,selected.imageRotation??0)) {
        setArtworkSelected(true);
        setBackgroundSelected(false);
        setSelectedFooter(null);
        setTextSelected(null);
        setSelectedFloatingId(null);
        setEditingFloatingId(null);
        setEditingText(null);
        beginGesture();
        draggingRef.current = {
          pointerId:event.pointerId,offsetX:point.x-bounds.x,offsetY:point.y-bounds.y
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
    }
    const field = (["title","body","eyebrow"] as const).find(key => {
      if(selected.hiddenTextBlocks?.includes(key))return false;
      const rect=textLayout?.[key];
      return rect && hitRotatedRect(point.x,point.y,
        {x:rect.x,y:rect.top,width:rect.width,height:rect.height},
        selected.textBlocks?.[key]?.rotation??0,10);
    });
    if (field && textLayout) {
      selectedTextRange.current = null;
      setTextSelected(field);
      setBackgroundSelected(false);
      setSelectedFooter(null);
      setSelectedFloatingId(null);
      setEditingFloatingId(null);
      setArtworkSelected(false);
      const rect=textLayout[field];
      beginGesture();
      textDraggingRef.current={
        pointerId:event.pointerId,slideId:selected.id,key:field,
        offsetX:point.x-rect.x,offsetTop:point.y-rect.top,textHeight:rect.fontSize*.85,
        startX:event.clientX,startY:event.clientY,moved:false
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    pasteLocationRef.current=point;
    // Signature and page counter can each have their own font.
    if (point.y >= dimensions.height - 126 && point.y <= dimensions.height - 50) {
      setSelectedFooter(point.x < dimensions.width / 2 ? "handle" : "page");
      setBackgroundSelected(false);
      setTextSelected(null);setEditingText(null);setArtworkSelected(false);
      setSelectedFloatingId(null);setEditingFloatingId(null);
      return;
    }
    setSelectedFooter(null);
    if(backgroundSelected && selectedBackgroundSource && loadedBackgroundRef.current) {
      const image=loadedBackgroundRef.current.image;
      beginGesture();
      backgroundDragRef.current={
        pointerId:event.pointerId,slideId:selected.id,startX:event.clientX,startY:event.clientY,
        focusX:selected.backgroundX??.5,focusY:selected.backgroundY??.5,
        zoom:selected.backgroundScale??1,
        sourceWidth:image.naturalWidth,sourceHeight:image.naturalHeight
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    }
    setBackgroundSelected(true);
    setTextSelected(null);setEditingText(null);setArtworkSelected(false);
    setSelectedFloatingId(null);setEditingFloatingId(null);
  }

  function snapDuringDrag(x:number,y:number,width:number,height:number,alt=false){
    const canvas=previewRef.current;
    const bounds=canvas?.getBoundingClientRect();
    const threshold=bounds?.width ? 8*dimensions.width/bounds.width : 10;
    const result=snapObjectCenter(x,y,width,height,dimensions.width,dimensions.height,threshold,alt);
    setAlignmentGuides(previous=>previous.vertical===result.vertical&&previous.horizontal===result.horizontal
      ? previous : {vertical:result.vertical,horizontal:result.horizontal});
    return result;
  }

  function dragPicture(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const bg=backgroundDragRef.current;
    if(bg && bg.pointerId===event.pointerId){
      const box=event.currentTarget.getBoundingClientRect();
      if(!box.width||!box.height)return;
      const shift=panCover(bg.sourceWidth,bg.sourceHeight,dimensions.width,dimensions.height,
        bg.zoom,bg.focusX,bg.focusY,
        (event.clientX-bg.startX)*dimensions.width/box.width,
        (event.clientY-bg.startY)*dimensions.height/box.height);
      setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id===bg.slideId
        ? {...slide,backgroundX:shift.x,backgroundY:shift.y} : slide)}));
      event.preventDefault();
      return;
    }
    const pictureDrag = draggingRef.current;
    if (pictureDrag && pictureDrag.pointerId === event.pointerId && selected && loadedArtworkRef.current) {
      const point=pointerLocation(event);
      const bounds=illustrationBounds(selected,dimensions.width,dimensions.height,loadedArtworkRef.current);
      const x=Math.max(0,Math.min(dimensions.width-bounds.width,point.x-pictureDrag.offsetX));
      const y=Math.max(0,Math.min(dimensions.height-bounds.height,point.y-pictureDrag.offsetY));
      const snapped=snapDuringDrag(x,y,bounds.width,bounds.height,event.altKey);
      setDraft(old => ({...old,slides:old.slides.map(slide=>slide.id===selected.id
        ? {...slide,imageX:snapped.x/dimensions.width,imageY:snapped.y/dimensions.height} : slide)}));
      return;
    }
    const textDrag=textDraggingRef.current;
    if (!textDrag || textDrag.pointerId !== event.pointerId || !selected || !textLayout) return;
    const distance=Math.hypot(event.clientX-textDrag.startX,event.clientY-textDrag.startY);
    if (!textDrag.moved && distance < 5) return;
    textDrag.moved=true;
    setEditingText(null);
    const point=pointerLocation(event);
    const current=selected.textBlocks?.[textDrag.key] ?? placementForRect(textLayout[textDrag.key]);
    const rect=textLayout[textDrag.key];
    const snapped=snapDuringDrag(point.x-textDrag.offsetX,
      point.y-textDrag.offsetTop,rect.width,rect.height,event.altKey);
    changeTextPlacement(textDrag.key,{
      ...current,
      x:snapped.x/dimensions.width,
      y:(snapped.y+textDrag.textHeight)/dimensions.height
    },textDrag.slideId);
  }

  function endPictureDrag(event: ReactPointerEvent<HTMLCanvasElement>): void {
    setAlignmentGuides({vertical:false,horizontal:false});
    const wasDragging = draggingRef.current?.pointerId === event.pointerId ||
      textDraggingRef.current?.pointerId === event.pointerId ||
      backgroundDragRef.current?.pointerId === event.pointerId;
    if(backgroundDragRef.current?.pointerId===event.pointerId)backgroundDragRef.current=null;
    if (draggingRef.current?.pointerId === event.pointerId) draggingRef.current=null;
    const clickText=textDraggingRef.current?.pointerId === event.pointerId &&
      !textDraggingRef.current.moved ? textDraggingRef.current.key : null;
    if (textDraggingRef.current?.pointerId === event.pointerId) textDraggingRef.current=null;
    if (wasDragging) endGesture();
    if (clickText) setEditingText(clickText);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function startResize(event: ReactPointerEvent<HTMLButtonElement>, corner: string): void {
    if (!selected || !picture || imageBusy) return;
    event.stopPropagation();
    event.preventDefault();
    beginGesture();
    resizingRef.current = {
      pointerId: event.pointerId, corner,
      startX: event.clientX, startY: event.clientY,
      startScale: selected.imageScale ?? .34, x: picture.x, y: picture.y,
      width: picture.width, height: picture.height
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onResize(event: ReactPointerEvent<HTMLButtonElement>): void {
    const drag = resizingRef.current;
    if (!drag || event.pointerId !== drag.pointerId || !selected) return;
    event.preventDefault();
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    const dx = (event.clientX - drag.startX) * dimensions.width / rect.width;
    const dy = (event.clientY - drag.startY) * dimensions.height / rect.height;
    const right = drag.corner.includes("right");
    const bottom = drag.corner.includes("bottom");
    const horizontalChange = dx * (right ? 1 : -1);
    const verticalChange = dy * (bottom ? 1 : -1);
    const aspect = drag.height / Math.max(1, drag.width);
    const sizing = imageSizing(dimensions.width, dimensions.height, aspect);
    const deltaWidth = (horizontalChange + verticalChange / aspect) / 2;
    const scale = clampImageScale(
      drag.startScale + deltaWidth / sizing.baseWidth * .75,
      sizing.maxScale
    );
    const nextBounds = illustrationBounds(
      { ...selected, imageScale: scale, imageX: 0, imageY: 0 },
      dimensions.width, dimensions.height, loadedArtworkRef.current ?? undefined
    );
    const nextWidth = nextBounds.width;
    const nextHeight = nextBounds.height;
    const oppositeX = right ? drag.x : drag.x + drag.width;
    const oppositeY = bottom ? drag.y : drag.y + drag.height;
    const x = Math.max(0, Math.min(dimensions.width - nextWidth,
      right ? oppositeX : oppositeX - nextWidth));
    const y = Math.max(0, Math.min(dimensions.height - nextHeight,
      bottom ? oppositeY : oppositeY - nextHeight));
    const id = selected.id;
    setDraft(old => ({...old, slides: old.slides.map(slide => slide.id === id
      ? {...slide, imageScale: scale, imageX: x / dimensions.width, imageY: y / dimensions.height}
      : slide)}));
  }

  function endResize(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (resizingRef.current?.pointerId !== event.pointerId) return;
    resizingRef.current = null;
    endGesture();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function startTextResize(event: ReactPointerEvent<HTMLButtonElement>, corner: string): void {
    if (!selected || !selectedTextRect || !textSelected) return;
    event.stopPropagation();
    event.preventDefault();
    beginGesture();
    textResizingRef.current={
      pointerId:event.pointerId,slideId:selected.id,key:textSelected,
      corner,startX:event.clientX,startY:event.clientY,rect:selectedTextRect
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function resizeText(event: ReactPointerEvent<HTMLButtonElement>): void {
    const drag=textResizingRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const bounds=previewRef.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return;
    const dx=(event.clientX-drag.startX)*dimensions.width/bounds.width;
    const dy=(event.clientY-drag.startY)*dimensions.height/bounds.height;
    const right=drag.corner.includes("right");
    const bottom=drag.corner.includes("bottom");
    const width=Math.max(165,Math.min(dimensions.width*.92,
      drag.rect.width+(right?dx:-dx)));
    const fontScale=clampTextFontScale(
      drag.rect.fontScale+(bottom?dy:-dy)/Math.max(160,drag.rect.height)*.24);
    const x=right?drag.rect.x:drag.rect.x+drag.rect.width-width;
    changeTextPlacement(drag.key,{
      x:x/dimensions.width,y:drag.rect.baseline/dimensions.height,
      width:width/dimensions.width,fontScale
    },drag.slideId);
  }

  function endTextResize(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (textResizingRef.current?.pointerId !== event.pointerId) return;
    textResizingRef.current=null;
    endGesture();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function transformImage(change: {rotate?: number; flipX?: boolean; flipY?: boolean}): void {
    if (!selected) return;
    const id = selected.id;
    setDraft(old => ({...old, slides: old.slides.map(slide => slide.id === id ? {
      ...slide,
      imageRotation: change.rotate === undefined ? slide.imageRotation : ((slide.imageRotation ?? 0) + change.rotate + 360) % 360,
      imageFlipX: change.flipX ? !slide.imageFlipX : slide.imageFlipX,
      imageFlipY: change.flipY ? !slide.imageFlipY : slide.imageFlipY
    } : slide)}));
  }

  function startTransform(event: ReactPointerEvent<HTMLButtonElement>,mode:"move"|"rotate"): void {
    if (!selected || !selectedTransformRect) return;
    const canvas=previewRef.current,box=canvas?.getBoundingClientRect();
    if (!box || !canvas || !box.width || !box.height) return;
    const type=artworkSelected?"image":textSelected?"text":"floating";
    const config=type==="text"&&textSelected&&selectedTextRect
      ? selected.textBlocks?.[textSelected] ?? placementForRect(selectedTextRect) : undefined;
    const note=type==="floating"?selectedFloatingNote:undefined;
    const x=type==="image"&&picture?picture.x/dimensions.width
      :type==="text"?config?.x??0:note?.x??0;
    const y=type==="image"&&picture?picture.y/dimensions.height
      :type==="text"?config?.y??0:note?.y??0;
    const rotation=type==="image"?selected.imageRotation??0
      :type==="text"&&textSelected?selected.textBlocks?.[textSelected]?.rotation??0:note?.rotation??0;
    const cx=box.left+(selectedTransformRect.x+selectedTransformRect.width/2)*box.width/dimensions.width;
    const cy=box.top+(selectedTransformRect.y+selectedTransformRect.height/2)*box.height/dimensions.height;
    beginGesture();
    setAlignmentGuides({vertical:false,horizontal:false});
    setEditingFloatingId(null);
    event.preventDefault();event.stopPropagation();
    transformRef.current={pointerId:event.pointerId,slideId:selected.id,type,key:textSelected??undefined,
      noteId:note?.id,mode,clientX:event.clientX,clientY:event.clientY,startX:x,startY:y,
      rotation,centerX:cx,centerY:cy,startAngle:angleFromCenter(event.clientX,event.clientY,cx,cy)};
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveTransform(event: ReactPointerEvent<HTMLButtonElement>):void {
    const gesture=transformRef.current;
    if(!gesture||gesture.pointerId!==event.pointerId) return;
    const canvas=previewRef.current,box=canvas?.getBoundingClientRect();
    if(!canvas||!box?.width||!box.height)return;
    event.preventDefault();
    const dx=(event.clientX-gesture.clientX)/box.width;
    const dy=(event.clientY-gesture.clientY)/box.height;
    const nextRotation=normalizeAngle(gesture.rotation+rotationDelta(gesture.startAngle,
      angleFromCenter(event.clientX,event.clientY,gesture.centerX,gesture.centerY)));
    const rotation=event.shiftKey?normalizeAngle(Math.round(nextRotation/15)*15):nextRotation;
    const id=gesture.slideId;
    if (gesture.type==="image") {
      const maxX=Math.max(0,1-(picture?.width??0)/dimensions.width);
      const maxY=Math.max(0,1-(picture?.height??0)/dimensions.height);
      const x=Math.max(0,Math.min(maxX,gesture.startX+dx))*dimensions.width;
      const y=Math.max(0,Math.min(maxY,gesture.startY+dy))*dimensions.height;
      const aligned=gesture.mode==="move"&&picture
        ? snapDuringDrag(x,y,picture.width,picture.height,event.altKey) : {x,y};
      setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id===id ? gesture.mode==="rotate"
        ? {...slide,imageRotation:rotation}
        : {...slide,imageX:aligned.x/dimensions.width,
            imageY:aligned.y/dimensions.height}
        :slide)}));
    } else if(gesture.type==="text"&&gesture.key){
      const key=gesture.key;
      const topOffset=selectedTextRect
        ? selectedTextRect.top-gesture.startY*dimensions.height:0;
      const x=(gesture.startX+dx)*dimensions.width;
      const y=(gesture.startY+dy)*dimensions.height+topOffset;
      const aligned=gesture.mode==="move"&&selectedTextRect
        ? snapDuringDrag(x,y,selectedTextRect.width,selectedTextRect.height,event.altKey):{x,y};
      setDraft(old=>({...old,slides:old.slides.map(slide=>{
        if(slide.id!==id)return slide;
        const base=slide.textBlocks?.[key] ?? (selectedTextRect ? placementForRect(selectedTextRect) :
          {x:gesture.startX,y:gesture.startY,width:.6,fontScale:1});
        const config=gesture.mode==="rotate"
          ? {...base,rotation}
          : {...base,x:aligned.x/dimensions.width,
              y:(aligned.y-topOffset)/dimensions.height};
        return {...slide,textBlocks:{...slide.textBlocks,[key]:clampTextPlacement(config)}};
      })}));
    } else if(gesture.noteId){
      const x=gesture.startX+dx,y=gesture.startY+dy;
      const box=floatingTextGeometry;
      const offset=box ? box.y-gesture.startY*dimensions.height : 0;
      const aligned=gesture.mode==="move"&&box
        ? snapDuringDrag(x*dimensions.width,y*dimensions.height+offset,
          box.width,box.height,event.altKey) : {x:x*dimensions.width,y:y*dimensions.height+offset};
      setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id!==id?slide:{
        ...slide,floatingTexts:(slide.floatingTexts??[]).map(note=>note.id!==gesture.noteId?note:
          gesture.mode==="rotate"?{...note,rotation}:{
            ...note,x:Math.max(0,Math.min(1-note.width,aligned.x/dimensions.width)),
            y:Math.max(.03,Math.min(.94,(aligned.y-offset)/dimensions.height))})
      })}));
    }
  }

  function endTransform(event:ReactPointerEvent<HTMLButtonElement>):void {
    if(transformRef.current?.pointerId!==event.pointerId)return;
    setAlignmentGuides({vertical:false,horizontal:false});
    transformRef.current=null;
    endGesture();
    if(event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function nudgeSelection(dx: number, dy: number): void {
    if (!selected) return;
    const id = selected.id;
    const floating=selectedFloatingId?selected.floatingTexts?.find(note=>note.id===selectedFloatingId):null;
    if(floating){
      updateFloatingText(floating.id,{
        x:Math.max(0,Math.min(1-floating.width,floating.x+dx/dimensions.width)),
        y:Math.max(.03,Math.min(.94,floating.y+dy/dimensions.height))
      });
    } else if (artworkSelected && picture) {
      setDraft(old => ({...old, slides: old.slides.map(slide => slide.id === id ? {
        ...slide,
        imageX: Math.max(0, Math.min(1 - picture.width / dimensions.width, picture.x / dimensions.width + dx / dimensions.width)),
        imageY: Math.max(0, Math.min(1 - picture.height / dimensions.height, picture.y / dimensions.height + dy / dimensions.height))
      } : slide)}));
    } else if (textSelected && textLayout) {
      const config = selected.textBlocks?.[textSelected] ?? placementForRect(textLayout[textSelected]);
      changeTextPlacement(textSelected, {...config, x: config.x + dx / dimensions.width, y: config.y + dy / dimensions.height}, id);
    }
  }

  function clearImage(): void {
    setArtworkSelected(false);
    setDraft(old => ({
      ...old,
      slides: old.slides.map((slide, index) => index === active
        ? { ...slide, image: undefined, imageMode: undefined } : slide)
    }));
  }

  useEffect(() => {
    if (step !== 3 || !projectId || !selected?.image || premiumOpen) return;
    const slideId = selected.id;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && artworkSelected) {
        setArtworkSelected(false);
        return;
      }
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!shouldDeleteSelectedPhoto(event.key, artworkSelected, target?.tagName,
        !!target?.isContentEditable, event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)) return;
      event.preventDefault();
      setArtworkSelected(false);
      setDraft(current => ({
        ...current,
        slides: current.slides.map(slide => slide.id === slideId
          ? { ...slide, image: undefined, imageMode: undefined }
          : slide)
      }));
      setNotice("Фотография удалена.");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [step, projectId, selected?.id, selected?.image, artworkSelected, premiumOpen]);

  function mutateSlides(next: Slide[], nextActive: number): void {
    const ordered = next.map((slide,index)=>({...slide,order:index+1}));
    setDraft(old=>({
      ...old,slides:ordered,
      ideaSlides: ordered.map(slide=>({...slide,image:undefined,imageMode:undefined}))
    }));
    setActive(Math.max(0, Math.min(nextActive, next.length - 1)));
  }

  useEffect(() => {
    if (active >= slides.length && slides.length > 0) setActive(slides.length-1);
  }, [active,slides.length]);

  function moveSlideToGap(id: string, gap: number): void {
    const next = moveEditorSlideToGap(slides,id,gap);
    if (next !== slides) mutateSlides(next,next.findIndex(slide=>slide.id===id));
    setDropGap(null);
    draggingSlideRef.current=null;
  }

  function duplicateEditorSlide(id: string): void {
    const index=slides.findIndex(slide=>slide.id===id);
    const next=duplicateEditorSlideAt(slides,id,createLocalId);
    if (next!==slides) mutateSlides(next,Math.min(index+1,slides.length-1));
  }

  function removeEditorSlide(id: string): void {
    const index=slides.findIndex(slide=>slide.id===id);
    const next=deleteEditorSlideAt(slides,id);
    if (next!==slides) mutateSlides(next,Math.max(0,Math.min(index,next.length-2)));
  }

  function runGeneration(): void {
    if (exportBusy || !canProceed(draft)) return;
    try {
      const prepared = reconcileComposedSlides(ideaSlides, slides);
      setDraft(old => ({
        ...old,
        topic:prepared[0].title,
        slides:prepared.map(slide=>({
          ...slide, backgroundId:slide.backgroundId ?? old.designBackgroundId
        }))
      }));
      setActive(0);
      setStep(3);
      setNotice("Карточки готовы. Редактируй текст прямо на слайде.");
      setError("");
    } catch {
      setError("Проверь заголовки карточек и попробуй снова.");
    }
  }

  async function prepareSlideFonts(slide: Slide): Promise<void> {
    await ensureFontsLoaded([
      slide.textBlocks?.eyebrow?.font, slide.textBlocks?.title?.font, slide.textBlocks?.body?.font,
      ...(slide.floatingTexts ?? []).map(note=>note.font), slide.handleFont,slide.pageFont
    ]);
  }

  async function loadBackgroundForExport(slide: Slide): Promise<HTMLImageElement | undefined> {
    const source = slide.backgroundId ? draft.backgroundAssets?.[slide.backgroundId] : undefined;
    return source ? await loadSlideImage(source) : undefined;
  }

  async function exportPng(): Promise<void> {
    if (!selected || exportBusy) return;
    setError("");
    try {
      const canvas = document.createElement("canvas");
      const artwork = selected.image ? await loadSlideImage(selected.image) : undefined;
      const background = await loadBackgroundForExport(selected);
      await prepareSlideFonts(selected);
      drawSlide(canvas, selected, platform, theme, active, slides.length, handle, artwork,
        dimensions, undefined, undefined, background);
      const blob = await canvasToBlob(canvas, "image/png");
      downloadBlob(blob, "swipelab-slide-" + String(active + 1).padStart(2, "0") + ".png");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось скачать PNG.");
    }
  }

  async function exportAll(format: "zip" | "pdf"): Promise<void> {
    if (!slides.length || exportBusy) return;
    setExportBusy(format);
    setExportProgress("Подготовка экспорта...");
    setError("");
    setNotice("");
    try {
      const images: Uint8Array[] = [];
      for (let index = 0; index < slides.length; index++) {
        setExportProgress("Готовим слайды: " + (index + 1) + " / " + slides.length);
        const canvas = document.createElement("canvas");
        const artwork = slides[index].image ? await loadSlideImage(slides[index].image!) : undefined;
        const background = await loadBackgroundForExport(slides[index]);
        await prepareSlideFonts(slides[index]);
        drawSlide(canvas, slides[index], platform, theme, index, slides.length, handle,
          artwork, dimensions, undefined, undefined, background);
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
      setError(cause instanceof Error ? cause.message : "Не удалось скачать файл.");
    } finally {
      setExportProgress("");
      setExportBusy(null);
    }
  }

  return (
    <div className="app">
      <input ref={customFontInputRef} type="file" accept=".woff,.woff2,.ttf,.otf" multiple
        className="background-file-input" aria-label="Загрузить свои шрифты"
        onChange={event=>{
          const files=Array.from(event.currentTarget.files??[]);
          event.currentTarget.value="";
          if(files.length)void importCustomFont(files);
        }} />
      <input ref={mullerInputRef} type="file" accept=".zip,.woff,.woff2,.ttf,.otf" multiple
        className="background-file-input" aria-label="Загрузить купленный ZIP Muller или файлы шрифта"
        onChange={event=>{
          const files=Array.from(event.currentTarget.files??[]);
          event.currentTarget.value="";
          if(files.length)void importMullerFonts(files);
          else applyMullerRef.current=null;
        }} />
      {pendingBackground && (
        <div className="background-upload-backdrop" onMouseDown={event => {
          if(event.target === event.currentTarget) setPendingBackground(null);
        }}>
          <section className="background-upload-dialog" role="dialog" aria-modal="true"
            aria-labelledby="background-upload-title"
            onKeyDown={event => {if(event.key === "Escape") {event.preventDefault();setPendingBackground(null);}}}>
            <h2 id="background-upload-title">Куда поставить новый фон?</h2>
            <p>Изображение будет за текстом. Можно применить его только на эту карточку или сразу на все.</p>
            <div className="background-dialog-actions">
              <button type="button" autoFocus onClick={() => confirmBackground("current")}>Только на эту карточку</button>
              <button type="button" onClick={() => confirmBackground("all")}>На все карточки</button>
              <button type="button" onClick={() => setPendingBackground(null)}>Отмена</button>
            </div>
          </section>
        </div>
      )}
      <PremiumDialog open={premiumOpen} account={account}
        onClose={() => setPremiumOpen(false)} onRequireLogin={requirePremiumLogin}/>
      <AiCarouselDialog open={aiDialogOpen} premium={account?.plan === "premium"}
        onClose={() => setAiDialogOpen(false)}
        onPremium={() => setPremiumOpen(true)} onGenerate={generateAiProject}/>
      <ProjectSearchDialog open={searchOpen} projects={projects}
        search={projectSearch} favoriteOnly={favoriteOnly} sort={projectSort}
        onSearch={setProjectSearch} onFavoriteOnly={setFavoriteOnly} onSort={setProjectSort}
        onToggleFavorite={toggleProjectFavorite}
        onOpen={project=>{setSearchOpen(false);setProjectSearch("");setFavoriteOnly(false);openProject(project);}}
        onClose={()=>{setSearchOpen(false);setProjectSearch("");setFavoriteOnly(false);}}/>
      {!accountsAvailable && <AccountUnavailableDialog open={accountDialogOpen}
        checked={accountFeatureChecked}
        onRetry={()=>{setAccountFeatureChecked(false);setAccountFeatureRetry(value=>value+1);}}
        onClose={closeAccountDialog}/>}
      {accountsAvailable && <AccountDialog
        open={accountDialogOpen}
        emailLink={emailLink}
        onClose={closeAccountDialog}
        account={account}
        emailVerificationBusy={emailVerificationBusy}
        emailVerificationError={emailVerificationError}
        onAuthenticated={signedIn => {
          setAccount(signedIn);
          setEmailLink(null);
        }}
        onSessionInvalidated={() => {setAccount(null);backToDashboard();}}
        onSignedOut={signOutOfAccount}
        onBackup={backupToAccount}
        onImport={() => importFromAccount()}
        onImportOne={id => importFromAccount(id)}
        onListCloud={listCloudProjects}
        localProjectIds={projects.map(project => project.id)}
        localCount={legacyProjects.length}
      />}
      {mailLinkNeedsAccountRetry(emailLink, accountFeatureChecked, accountsAvailable) && (
        <div className="auth-mail-unavailable" role="alert">
          <div>
            <strong>Ссылка из письма получена, но аккаунты пока недоступны.</strong>
            <p>Запусти FastAPI с тестовой базой и SMTP или проверь
              <code>/api/v1/features</code>. Ссылка сохранена — заново открывать письмо не нужно.</p>
          </div>
          <button type="button" className="btn" onClick={() => {
            setAccountFeatureChecked(false);
            setAccountFeatureRetry(value => value + 1);
          }}>Повторить проверку</button>
        </div>
      )}
      {(error || saveFailure || notice) && (
        <div className={"app-toast " + (error || saveFailure ? "toast-error" : "toast-success")}
          role={error || saveFailure ? "alert" : "status"} aria-live="polite">
          <span className="toast-indicator" aria-hidden="true" />
          <span className="toast-copy">{error || saveFailure || notice}</span>
          {saveFailure && projects.length > 0 && <button type="button"
            title="Только аварийный экспорт несохранённых изменений, без фонового локального хранения"
            onClick={() => downloadProjectBackup(projects)}>Скачать копию</button>}
          {saveFailure && <button type="button"
            onClick={() => {
              void cloudQueue.flush().catch(() => undefined);
            }}>Повторить</button>}
          <button type="button" aria-label="Скрыть уведомление"
            onClick={() => {setError("");setNotice("");}}>
            <Icon name="close" size={15}/>
          </button>
        </div>
      )}
      <header className="topbar">
        <button type="button" className="brand brand-nav" onClick={backToDashboard}
          aria-label="Вернуться в мои проекты">
          <SwipeMark size={42} className="brand-mark brand-mark-svg"/>
          <div>
            <div className="brand-title"><SwipeWordmark/></div>
            <div className="brand-subtitle">ТВОЯ СТУДИЯ КАРУСЕЛЕЙ</div>
          </div>
        </button>
        <div className="header-right">
          <span className="version" role="status" aria-live="polite">
            <span className="status-dot" /> {saveState === "error" ? "Не сохранено в облаке" :
              saveState === "saving" ? "Сохраняем в облако…" :
              saveState === "unsaved" ? "Есть несохранённые изменения" :
              account && cloudLoaded ? "Все изменения в облаке" : "Проекты в облаке"}
          </span>
          <button type="button" className="account-header-trigger"
            onClick={() => setAccountDialogOpen(true)}
            aria-label={account ? "Открыть аккаунт " + account.email : "Войти или зарегистрироваться"}>
            <span className="account-header-avatar" aria-hidden="true">{account ? account.email.slice(0, 1).toUpperCase() : <Icon name="user" size={14}/>}</span>
            <span>{account ? "Мой аккаунт" : "Войти"}</span>
          </button>
          {!!projectId && step === 3 && slides.length ? (
            <details className="export-menu" ref={exportMenuRef}>
              <summary className="btn btn-primary export-trigger" aria-label="Варианты экспорта">
                <Icon name="download" size={17}/> Экспорт <span className="chevron" aria-hidden="true"><Icon name="chevron-down" size={16}/></span>
              </summary>
              <div className="export-popover">
                <div className="export-popover-heading">
                  <strong>Скачать карусель</strong>
                  <span>Выбери удобный формат</span>
                </div>
                <button type="button" disabled={!!exportBusy}
                  onClick={() => { closeExportMenu(); void exportPng(); }}>
                  <span className="export-icon" aria-hidden="true"><Icon name="image" size={20}/></span>
                  <span><strong>Текущий слайд</strong><small>PNG · 1080 px</small></span>
                </button>
                <button type="button" disabled={!!exportBusy}
                  onClick={() => { closeExportMenu(); void exportAll("zip"); }}>
                  <span className="export-icon" aria-hidden="true"><Icon name="files" size={20}/></span>
                  <span><strong>Все слайды</strong><small>ZIP · PNG по отдельности</small></span>
                </button>
                <button type="button" disabled={!!exportBusy}
                  onClick={() => { closeExportMenu(); void exportAll("pdf"); }}>
                  <span className="export-icon" aria-hidden="true"><Icon name="file-text" size={20}/></span>
                  <span><strong>Документ</strong><small>PDF · вся карусель</small></span>
                </button>
              </div>
            </details>
          ) : projectId && step === 3 ? (
            <button className="btn btn-primary" disabled title="Сначала собери карусель"><Icon name="download" size={16}/> Экспорт</button>
          ) : null}
        </div>
      </header>

      {!projectId ? (
        <main className="projects-page" key="dashboard">
          <div className="projects-intro transition-enter">
            <h1>Идеи становятся <em>историями.</em></h1>
            <p>Каждая карусель — отдельный проект. Начни с идеи, выбери оформление и опубликуй.</p>
            <div className="projects-hero-actions">
              <button type="button" className="btn btn-primary projects-create" onClick={createNewProject}>
                <Icon name="plus" size={18}/> Новый проект
              </button>
              <div className="ai-entry-wrap">
                <button type="button" className="ai-entry-button" onClick={() => {
                  setAiHintOpen(false);
                  if(account?.plan==="premium")setAiDialogOpen(true);
                  else setPremiumOpen(true);
                }} aria-label="Создать карусель с ИИ — Premium" title="Создать карусель с ИИ">
                  <Icon name="mic" size={21}/>
                  <span className="ai-entry-premium"><Icon name="sparkles" size={11}/> PRO</span>
                </button>
                {aiHintOpen && <div className="ai-entry-hint" role="status">
                  <Icon name="sparkles" size={16}/>
                  <span>Используйте ИИ для генерации карточки</span>
                  <button type="button" aria-label="Закрыть подсказку" onClick={() => setAiHintOpen(false)}>
                    <Icon name="close" size={13}/>
                  </button>
                </div>}
              </div>
            </div>
          </div>
          {legacyProjects.length > 0 && <div className="projects-empty" role="status">
            <strong>Найдены старые проекты в этом браузере: {legacyProjects.length}</strong>
            <p>Новые проекты хранятся только в облаке. Старые копии останутся нетронутыми до успешного переноса.</p>
            <button type="button" className="btn" disabled={!account || !cloudLoaded}
              onClick={() => void backupToAccount().then(setNotice).catch(cause =>
                setError(cause instanceof Error ? cause.message : "Перенос не удался."))}>
              Перенести старые проекты в облако
            </button>
          </div>}
          <div className="projects-section-title">
            <h2>Мои проекты</h2>
            <div className="projects-backup-actions" aria-label="Резервные копии проектов">
              <button className="btn" type="button" disabled={!projects.length || backupImportBusy}
                onClick={() => downloadProjectBackup(projects)}
                title="Экспортировать все проекты в JSON-файл на устройство">
                <Icon name="upload" size={15}/> Экспорт проектов
              </button>
              <button className="btn" type="button" disabled={backupImportBusy || projects.length >= 40}
                onClick={() => {if(account)backupInputRef.current?.click();else setAccountDialogOpen(true);}}
                title="Импортировать проекты из JSON-файла прямо в облако">
                <Icon name="download" size={15}/> {backupImportBusy ? "Импортируем…" : "Импорт проектов"}
              </button>
              <input ref={backupInputRef} type="file" accept=".json,application/json"
                className="projects-backup-input" aria-label="Выбрать файл копии SwipeLab"
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void importProjectBackupFile(file);
                }}/>
            </div>
          </div>
          {account && !cloudLoaded && <div className="projects-cloud-loading" role="status" aria-live="polite">
            <Icon name="download" size={18}/>
            <span>{cloudLoadError || "Загружаем проекты из облака…"}</span>
            {cloudLoadError && <button type="button" className="btn"
              onClick={()=>void reloadCloudWorkspace()}>Повторить</button>}
          </div>}
          {projects.length ? (<>
            <div className="projects-search">
              <button type="button" className="projects-search-trigger"
                onClick={()=>setSearchOpen(true)} aria-haspopup="dialog"
                aria-label="Открыть поиск по проектам">
                <Icon name="search" size={17}/> Поиск проектов
                <Icon name="arrow-right" size={15}/>
              </button>
            </div>
            <div className="project-grid">
              {projects.map(project => (
                <article key={project.id} className="project-card">
                  <div className="project-preview-wrap">
                    <button className="project-open" type="button" onClick={() => openProject(project)}
                      aria-label={"Открыть проект " + projectDisplayName(project)}>
                      <span className="project-art" style={{
                        background: themes[project.draft.theme].gradient
                          ? `linear-gradient(135deg, ${themes[project.draft.theme].gradient!.from}, ${themes[project.draft.theme].gradient!.to})`
                          : themes[project.draft.theme].background,
                        color: themes[project.draft.theme].foreground
                      }}>
                        <strong>{project.draft.slides[0]?.title || project.draft.ideaSlides[0]?.title || projectDisplayName(project)}</strong>
                        <span className="project-art-pages">{project.draft.slides.length || "—"} слайдов</span>
                      </span>
                    </button>
                    <button type="button" className="project-favorite-star"
                      aria-pressed={!!project.draft.favorite}
                      aria-label={(project.draft.favorite ? "Убрать из избранного: " : "Добавить в избранное: ") + projectDisplayName(project)}
                      title={project.draft.favorite ? "Убрать из избранного" : "Добавить в избранное"}
                      onClick={() => toggleProjectFavorite(project)}>
                      <Icon name="star" size={17} filled={!!project.draft.favorite}/>
                    </button>
                  </div>
                  <div className="project-info">
                    {editingProjectId === project.id ? (
                      <form className="project-title-editor"
                        onSubmit={event => {event.preventDefault();saveProjectName(project);}}>
                        <input autoFocus maxLength={80} required aria-label="Новое название проекта"
                          value={projectNameInput} onChange={event => setProjectNameInput(event.target.value)}
                          onKeyDown={event => {if(event.key === "Escape")setEditingProjectId(null);}}/>
                        <button type="submit" aria-label="Сохранить название">✓</button>
                      </form>
                    ) : (
                      <button type="button" className="project-title-button" title="Переименовать"
                        onClick={() => {setEditingProjectId(project.id);setProjectNameInput(projectDisplayName(project));}}>
                        <strong>{projectDisplayName(project)}</strong>
                      </button>
                    )}
                    <small>{project.draft.slides.length ? "Готов к редактированию" : "Черновик"} ·
                      {" "}Изменён {new Date(project.updatedAt).toLocaleDateString("ru-RU")}</small>
                  </div>
                  <div className="project-actions">
                    <button className="project-download" type="button"
                      title="Скачать JSON-копию" onClick={() => downloadProjectBackup([project])}>
                      <Icon name="download" size={15}/> Скачать
                    </button>
                    <button className="project-duplicate" type="button"
                      disabled={projects.length >= 40} onClick={() => duplicateProject(project)}
                      aria-label={"Создать копию проекта " + projectDisplayName(project)}>
                      <Icon name="copy" size={15}/> Дублировать
                    </button>
                    <button className="project-delete" type="button" onClick={() => deleteProject(project)}
                      aria-label={"Удалить проект " + projectDisplayName(project)}>
                      <Icon name="trash" size={15}/> Удалить
                    </button>
                  </div>
                </article>
              ))}
              <button type="button" className="project-add-card"
                disabled={projects.length >= 40} onClick={createNewProject}>
                <Icon name="plus" size={35}/><strong>Ещё одна идея</strong><small>Создать новую карусель</small>
              </button>
            </div>
          </>) : account && !cloudLoaded ? null : (
            <div className="projects-empty">
              <Icon name="sparkles" size={24}/>
              <h3>Здесь будет твоя коллекция.</h3>
              <p>{account ? "Создай первый облачный проект — он будет доступен после входа с любого устройства."
                : "Войди в аккаунт, чтобы создавать и хранить проекты только в облаке."}</p>
              <button type="button" className="btn btn-primary" onClick={createNewProject}>Начать <Icon name="arrow-right" size={16}/></button>
            </div>
          )}
        </main>
      ) : (
        <>
          <nav className="wizard-nav" aria-label="Этапы создания">
            <button className="wizard-home" type="button" onClick={backToDashboard}><Icon name="arrow-left" size={16}/> Мои проекты</button>
            <div className="wizard-steps">
              {(["Идея", "Слайды", "Оформление", "Редактор"] as const).map((label, index) => (
                <button type="button" key={label}
                  className={"wizard-step " + (step === index ? "current" : "") +
                    (step > index ? " completed" : "")}
                  aria-current={step === index ? "step" : undefined}
                  disabled={index === 3 && !slides.length}
                  onClick={() => goToStep(index as FlowStep)}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <strong>{label}</strong>
                </button>
              ))}
            </div>
          </nav>
          <div className={"workspace wizard-workspace phase-" + step +
              (step === 3 ? " editor-wide" : "")} key={step}>
            {step !== 3 && <aside className="panel sidebar wizard-form">
              <div className="wizard-heading">
                <div className="kicker">ШАГ {step + 1} ИЗ 4</div>
                <h1>{step === 0 ? "Расскажи об идее."
                  : step === 1 ? "Детализируй идею." : "Найди свой стиль."}</h1>
                <p>{step === 0
                  ? "Выбери подходящую структуру, чтобы начать работу над каруселью."
                  : step === 1
                    ? "Обложка и финал уже на месте. Добавляй слайды между ними и проверяй результат во вкладке «Превью»."
                    : "Выбери оформление и подпись для своей карусели."}</p>
              </div>
              {step === 0 && <div className="section">
                <section className="composer-preset-section composer-preset-section--choice"
                  aria-label="Выбор структуры карусели">
                  <h3>Выбери структуру</h3>
                  <div className="composer-preset-grid">
                    {composerPresets.map(preset => (
                      <button type="button" key={preset.id} className="composer-preset-button"
                        disabled={ideaSlides.length !== 2 || slides.length > 0}
                        onClick={() => applyBlankStructure(preset.id)}>
                        <strong>{preset.name}</strong><small>{preset.description}</small>
                      </button>
                    ))}
                    <button type="button" className="composer-preset-button"
                      onClick={() => goToStep(1)}>
                      <strong>{ideaSlides.length > 2 || slides.length ? "Продолжить" : "Другое"}</strong>
                      <small>{ideaSlides.length > 2 || slides.length
                        ? "Открыть существующие карточки" : "Создать свою структуру с нуля"}</small>
                    </button>
                  </div>
                </section>
              </div>}

              {step === 1 && <div className="section">
                  <div className="composer-stack" aria-label="Последовательность слайдов">
                    {ideaSlides.map((slide,index)=>(
                      <div className="composer-stack-entry" key={slide.id}>
                        {index>0 && <div className={"composer-insert-row"+(ideaDropGap===index?" composer-drop-ready":"")}
                          onDragOver={event=>{
                            if(!draggingIdeaRef.current)return;
                            event.preventDefault();event.dataTransfer.dropEffect="move";setIdeaDropGap(index);
                          }}
                          onDrop={event=>{
                            if(!draggingIdeaRef.current)return;
                            event.preventDefault();reorderIdeaSlideToGap(draggingIdeaRef.current,index);
                          }}>
                          <button type="button" className="composer-add" onClick={()=>addIdeaSlide(index)}
                            disabled={ideaSlides.length>=30} title="Добавить слайд здесь"
                            aria-label={`Добавить слайд перед ${index+1}`}>
                            <span className="composer-add-icon"><Icon name="plus" size={20}/></span>
                            <span>Добавить слайд</span>
                          </button>
                        </div>}
                        <div className={"composer-drag-surface"+
                            (draggingIdeaRef.current&&ideaDropGap!==null&&
                              (ideaDropGap===index||ideaDropGap===index+1)?" composer-drag-near":"")}
                          onDragOver={event=>{
                            if(!draggingIdeaRef.current)return;
                            event.preventDefault();event.dataTransfer.dropEffect="move";
                            const rect=event.currentTarget.getBoundingClientRect();
                            const gap=targetDropGap(index,ideaSlides.length,event.clientY>rect.top+rect.height/2);
                            setIdeaDropGap(gap);
                          }}
                          onDrop={event=>{
                            if(!draggingIdeaRef.current)return;
                            event.preventDefault();
                            const rect=event.currentTarget.getBoundingClientRect();
                            const gap=targetDropGap(index,ideaSlides.length,event.clientY>rect.top+rect.height/2);
                            reorderIdeaSlideToGap(draggingIdeaRef.current,gap);
                          }}>
                          <IdeaSlideCard slide={slide} index={index} total={ideaSlides.length}
                            platform={platform} ratioWidth={ratioWidth} ratioHeight={ratioHeight}
                            theme={theme} handle={handle}
                            onChange={(field,value)=>updateIdeaSlide(slide.id,field,value)}
                            onDragStart={slide.role==="content" ? event=>{
                              draggingIdeaRef.current=slide.id;
                              event.dataTransfer.effectAllowed="move";
                              event.dataTransfer.setData("text/plain",slide.id);
                            }:undefined}
                            onDragEnd={clearIdeaDrag}
                            onKeyReorder={slide.role==="content" ? direction=>
                              reorderIdeaSlideToGap(slide.id,index+(direction===-1?-1:2)):undefined}
                            onDelete={slide.role==="content"?()=>deleteIdeaSlide(slide.id):undefined}/>
                        </div>
                      </div>
                    ))}
                  </div>
                  <label htmlFor="platformCards">Площадка и формат</label>
                  <select id="platformCards" value={platform}
                    onChange={e => patch("platform", e.target.value as Platform)}>
                    {outputFormats.map(format=>(
                      <option key={format.id} value={format.id}>{format.label} · {format.ratio}</option>
                    ))}
                  </select>
                  {platform === "custom" && <div className="ratio-inputs">
                    <input aria-label="Части ширины" type="number" min={1} max={30} value={ratioWidth}
                      onChange={e=>patch("ratioWidth",Math.max(1,Math.min(30,Number(e.target.value)||1)))} />
                    <strong>:</strong>
                    <input aria-label="Части высоты" type="number" min={1} max={30} value={ratioHeight}
                      onChange={e=>patch("ratioHeight",Math.max(1,Math.min(30,Number(e.target.value)||1)))} />
                  </div>}
                  <p className="dimension-hint">Экспорт: {dimensions.width} × {dimensions.height} px</p>
                  <div className="wizard-form-actions">
                    <button type="button" className="btn" onClick={() => goToStep(0)}><Icon name="arrow-left" size={15}/> Назад</button>
                    <button type="button" className="btn btn-primary" onClick={goToDesign}
                      disabled={imageBusy || !!exportBusy}>Далее: оформление <Icon name="arrow-right" size={15}/></button>
                  </div>
              </div>}

          {step === 2 && <div className="section">
            <div className="section-title"><span>03</span> Дизайн</div>
            <div className="theme-grid">
              {(Object.keys(themes) as ThemeName[]).map(name => (
                <button key={name} aria-pressed={theme === name}
                  className={`theme-button ${theme === name ? "chosen" : ""}`}
                  onClick={() => patch("theme", name)}>
                  <span className="theme-sample" style={{
                    background: themes[name].gradient
                      ? `linear-gradient(135deg, ${themes[name].gradient.from}, ${themes[name].gradient.to})`
                      : themes[name].background, color: themes[name].foreground
                  }}>Aa<span style={{ background: themes[name].accent }} /></span>
                  <strong>{({ midnight: "Midnight", paper: "Paper", electric: "Electric", editorial: "Editorial", latte: "Latte", clay: "Clay", sage: "Sage", sunset: "Sunset", ocean: "Ocean", aurora: "Aurora", noir: "Noir", blush: "Blush", forest: "Forest", frost: "Frost" } as Record<ThemeName, string>)[name]}</strong>
                </button>
              ))}
            </div>
            <div className="design-upload-background">
              <label htmlFor="design-background-input">Свой фон для карусели</label>
              <p>Выбери JPG, PNG или WEBP. Фон будет установлен на все карточки, а в редакторе его можно заменить отдельно.</p>
              <input ref={designBackgroundInputRef} id="design-background-input"
                type="file" accept="image/jpeg,image/png,image/webp"
                onChange={event=>{
                  const file=event.currentTarget.files?.[0];
                  event.currentTarget.value="";
                  if(file)void chooseDesignBackground(file);
                }}/>
              <div className="design-background-actions">
                <button type="button" className="btn" disabled={imageBusy}
                  onClick={()=>designBackgroundInputRef.current?.click()}>
                  {draft.designBackgroundId ? "Заменить фон" : "Загрузить фон"}
                </button>
                {draft.designBackgroundId && <button className="btn" type="button"
                  onClick={clearDesignBackground}>Убрать фон</button>}
              </div>
              {draft.designBackgroundId && draft.backgroundAssets?.[draft.designBackgroundId] && (
                <img className="design-background-thumb"
                  src={draft.backgroundAssets[draft.designBackgroundId]}
                  alt="Выбранный фон карусели"/>
              )}
            </div>
            <div className="design-custom-fonts" data-feature="custom-fonts" aria-label="Пользовательские шрифты">
              <strong>Мои шрифты</strong>
              <p>Добавь свои OTF, TTF, WOFF или WOFF2. Их можно выбирать для любой надписи в редакторе.</p>
              <button type="button" className="btn" disabled={importingFont}
                onClick={()=>customFontInputRef.current?.click()}>
                <Icon name="upload" size={16}/> {importingFont?"Загружаем…":"Добавить свои шрифты"}
              </button>
              <span>{userFonts.length
                ? "Доступны в этом браузере: "+userFonts.map(font=>font.name).join(", ")
                : "Шрифты сохраняются только на этом устройстве. В будущем опция войдёт в Premium."}</span>
            </div>
            <label htmlFor="handle">Подпись / аккаунт</label>
            <input id="handle" maxLength={50} value={handle} onChange={e => patch("handle", e.target.value)} />

            <div className="wizard-form-actions">
              <button className="btn" onClick={() => goToStep(1)}><Icon name="arrow-left" size={15}/> Назад</button>
              <button className="btn btn-primary" onClick={() => void runGeneration()}
                disabled={imageBusy || !!exportBusy || !canProceed(draft)}>
                Открыть редактор →
              </button>
            </div>

          </div>}
        </aside>}

        {step === 3 && <main className="preview-area">
          <div className="preview-heading">
            <div><div className="kicker">ПРЕДПРОСМОТР</div><h1>Твоя карусель<span className="heading-period">.</span></h1></div>
            <div className="preview-header-controls">
              <div className="history-controls" role="group" aria-label="История редактирования">
                <button type="button" className="history-button" onClick={undo}
                  disabled={!canUndo || imageBusy || !!exportBusy}
                  title="Отменить (Ctrl+Z / Cmd+Z)" aria-label="Отменить действие"><Icon name="undo" size={17}/></button>
                <button type="button" className="history-button" onClick={redo}
                  disabled={!canRedo || imageBusy || !!exportBusy}
                  title="Повторить (Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y)"
                  aria-label="Повторить действие"><Icon name="redo" size={17}/></button>
              </div>
              <div className="preview-counter">{slides.length ? `Слайд ${active + 1} из ${slides.length}` : "Новый проект"}</div>
            </div>
          </div>
          <div className="stage">
            {selected ? (
              <>
                <button className="nav-button" aria-label="Предыдущий слайд" disabled={active === 0}
                  onClick={() => setActive(i => i - 1)}><Icon name="chevron-left" size={20}/></button>
                <div className="preview-surface" style={{
                  aspectRatio: `${dimensions.width} / ${dimensions.height}`,
                  width: `min(calc(100% - var(--canvas-nav-room, 114px)), ${Math.round(690*displayRatio)}px, ${(61*displayRatio).toFixed(3)}vh)`
                }}
                  onDragOver={event => event.preventDefault()}
                  onDrop={event => {
                    event.preventDefault();
                    const file = Array.from(event.dataTransfer.files).find(item => item.type.startsWith("image/"));
                    if (file && selected) void insertImage(file, selected.id);
                  }}>
                  <input ref={backgroundInputRef} type="file" accept="image/png,image/jpeg,image/webp"
                    className="background-file-input" aria-label="Выбрать изображение для фона"
                    onChange={event => {
                      const file=event.currentTarget.files?.[0];
                      event.currentTarget.value="";
                      if(file && selected) void prepareBackground(file, selected.id);
                    }} />
                  <canvas key={selected.id + "-" + theme} ref={previewRef}
                    width={dimensions.width} height={dimensions.height}
                    className={"preview-canvas canvas-reveal surface-canvas" +
                      (selected.image && selected.imageMode !== "background" ? " picture-draggable" : "") +
                      (backgroundSelected && selectedBackgroundSource ? " background-draggable" : "")}
                    onPointerDown={startPictureDrag} onPointerMove={dragPicture}
                    onPointerUp={endPictureDrag} onPointerCancel={endPictureDrag}
                    aria-label="Предпросмотр карточки. Нажми на свободную область, чтобы выбрать фон." />
                  {(alignmentGuides.vertical||alignmentGuides.horizontal) && (
                    <div className="editor-alignment-guides" aria-hidden="true">
                      {alignmentGuides.vertical && <span className="guide-center-vertical"/>}
                      {alignmentGuides.horizontal && <span className="guide-center-horizontal"/>}
                    </div>
                  )}
                  {backgroundSelected && (
                    <div className="background-selection-outline" aria-label="Выделенный фон">
                      <CanvasFloatingControls canvas={previewRef.current} kind="toolbar"
                        anchor={{x:0,y:0,width:dimensions.width,height:0}}>
                        <div className="background-selection-tools">
                        <span>Фон карточки</span>
                        <button type="button" disabled={imageBusy}
                          onClick={() => backgroundInputRef.current?.click()}>
                          {selectedBackgroundSource ? "Заменить фон" : "Добавить картинку"}
                        </button>
                        {selectedBackgroundSource && (
                          <>
                            <span className="background-help">Двигай фон пальцем или мышью</span>
                            <label className="background-zoom-label">Масштаб
                              <input type="range" min="1" max="3" step=".05"
                                aria-label="Масштаб фонового изображения"
                                value={selected.backgroundScale??1}
                                onChange={event=>{
                                  const scale=Number(event.currentTarget.value),id=selected.id;
                                  setDraft(old=>({...old,slides:old.slides.map(slide=>
                                    slide.id===id?{...slide,backgroundScale:scale}:slide)}));
                                }}/>
                            </label>
                            <button type="button" onClick={()=>{
                              const id=selected.id;
                              setDraft(old=>({...old,slides:old.slides.map(slide=>slide.id===id
                                ? {...slide,backgroundX:.5,backgroundY:.5,backgroundScale:1}
                                : slide)}));
                            }}>По центру</button>
                            <button type="button" onClick={clearSelectedBackground}>Убрать фон</button>
                          </>
                        )}
                        <button type="button" aria-label="Снять выделение фона"
                          onClick={() => setBackgroundSelected(false)}>×</button>
                        </div>
                      </CanvasFloatingControls>
                    </div>
                  )}
                  {selectedFooter && (
                    <CanvasFloatingControls canvas={previewRef.current} kind="toolbar"
                      anchor={{x:selectedFooter==="handle"?0:dimensions.width*.5,
                        y:dimensions.height-104,width:dimensions.width*.5,height:58}}>
                      <div className={"footer-font-toolbar footer-font-" + selectedFooter}>
                      <label htmlFor="footer-font-select">
                        {selectedFooter === "handle" ? "Шрифт подписи" : "Шрифт нумерации"}
                      </label>
                      <select id="footer-font-select"
                        value={(selectedFooter === "handle" ? selected.handleFont : selected.pageFont) ?? "arial"}
                        onChange={event => selectTypeface(event.target.value as FontId,
                          value => changeFooterTypeface(selectedFooter,value))}>
                        {allFontOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                      </select>
                      <button type="button" aria-label="Закрыть выбор шрифта" onClick={() => setSelectedFooter(null)}>×</button>
                      </div>
                    </CanvasFloatingControls>
                  )}
                  {selected.image && selected.imageMode === "background" && (
                    <div className="background-photo-actions">
                      <button type="button" onClick={() => {
                        setDraft(old => ({...old, slides: old.slides.map(slide =>
                          slide.id === selected.id ? {...slide, imageMode: "illustration"} : slide)}));
                        setArtworkSelected(true);
                      }}>Перемещать фото</button>
                      <button type="button" onClick={clearImage}>Удалить фото</button>
                    </div>
                  )}
                  {artworkSelected && picture && selectionStyle && (
                    <div className="image-selection" style={selectionStyle} aria-label="Выделенная фотография">
                      <CanvasFloatingControls canvas={previewRef.current} kind="toolbar" anchor={pictureVisualBounds!}>
                        <div className="image-floating-toolbar">
                        <button type="button" onClick={() => setPremiumOpen(true)}>
                          <Icon name="sparkles" size={24}/> Убрать фон <span className="toolbar-pro">Premium</span>
                        </button>
                        <button type="button" onClick={() => transformImage({rotate:-90})} title="Повернуть влево">↶ 90°</button>
                        <button type="button" onClick={() => transformImage({rotate:90})} title="Повернуть вправо">↷ 90°</button>
                        <button type="button" onClick={() => transformImage({flipX:true})} title="Отразить горизонтально">⇄</button>
                        <button type="button" onClick={() => transformImage({flipY:true})} title="Отразить вертикально">⇅</button>
                        <button type="button" onClick={clearImage} aria-label="Удалить фотографию">Удалить</button>
                        </div>
                      </CanvasFloatingControls>
                      {(["top-left", "top-right", "bottom-left", "bottom-right"] as const).map(corner => (
                        <button key={corner} type="button"
                          className={`image-resize-handle handle-${corner}`}
                          aria-label={"Изменить размер фото: " + corner}
                          onPointerDown={event => startResize(event, corner)}
                          onPointerMove={onResize}
                          onPointerUp={endResize} onPointerCancel={endResize} />
                      ))}
                    </div>
                  )}
                  {(selected.floatingTexts??[]).map(note=>{
                      const size=32*note.fontScale;
                      const overlay={
                        left:(note.x*100)+"%",
                        top:((note.y*dimensions.height-size*.85)/dimensions.height*100)+"%",
                        width:(Math.min(note.width,1-note.x)*100)+"%",
                        fontSize:(size/dimensions.width*100)+"cqw"
                      };
                      return editingFloatingId===note.id ? (
                        <textarea key={note.id} autoFocus className="floating-note-editor"
                          aria-label="Редактировать вставленный текст"
                          style={{...overlay,color:themes[theme].foreground,
                            fontFamily:fontFamilyFor(note.font),
                            transform:`rotate(${note.rotation??0}deg)`,
                            background:themes[theme].background,lineHeight:1.28}}
                          value={note.text} maxLength={1500}
                          onChange={event=>updateFloatingText(note.id,{text:event.target.value})}
                          onKeyDown={event=>{if(event.key==="Escape"){event.preventDefault();setEditingFloatingId(null);}}}
                          onBlur={()=>setEditingFloatingId(null)}/>
                      ) : (
                        <button key={note.id} type="button" className="floating-note-hit"
                          style={{...overlay,fontFamily:fontFamilyFor(note.font),
                            transform:`rotate(${note.rotation??0}deg)`,
                            minHeight:(size*1.6/dimensions.height*100)+"%"}}
                          aria-label="Выбрать вставленный текст" title="Редактировать блок"
                          onClick={()=>{setSelectedFloatingId(note.id);setEditingFloatingId(note.id);setTextSelected(null);setArtworkSelected(false);setBackgroundSelected(false);setSelectedFooter(null);}}>
                          {note.text}</button>
                      );
                    })}
                    {selectedFloatingNote && floatingTextGeometry && (
                      <CanvasFloatingControls canvas={previewRef.current}
                        anchor={rotatedBounds(floatingTextGeometry,selectedFloatingNote.rotation??0)}
                        kind="toolbar" editing={editingFloatingId===selectedFloatingNote.id}>
                        <div className="floating-note-controls" role="group" aria-label="Управление отдельным текстом">
                        <button type="button" onClick={()=>setEditingFloatingId(null)}>Готово</button>
                        <label htmlFor="floating-font-select">Шрифт</label>
                        <select id="floating-font-select"
                          value={selected.floatingTexts?.find(item=>item.id===selectedFloatingNote.id)?.font ?? "arial"}
                          onChange={event => selectTypeface(event.target.value as FontId,
                            value => updateFloatingText(selectedFloatingNote.id,{font:value}))}>
                          {allFontOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                        </select>
                        {selectedFloatingNote.font==="muller" && (
                          <select aria-label="Начертание Muller" value={selectedFloatingNote.fontWeight??400}
                            onChange={event=>updateFloatingText(selectedFloatingNote.id,
                              {fontWeight:Number(event.target.value)})}>
                            {MULLER_WEIGHTS.map(weight=><option key={weight.value} value={weight.value}
                              disabled={!mullerStyles.includes(weight.value)}>{weight.label}</option>)}
                          </select>
                        )}
                        <button type="button" onClick={()=>{
                          const note=selected.floatingTexts?.find(item=>item.id===selectedFloatingNote.id);
                          if(note)updateFloatingText(note.id,{fontScale:Math.max(.5,note.fontScale-.1)});
                        }}>A−</button>
                        <button type="button" onClick={()=>{
                          const note=selected.floatingTexts?.find(item=>item.id===selectedFloatingNote.id);
                          if(note)updateFloatingText(note.id,{fontScale:Math.min(3,note.fontScale+.1)});
                        }}>A+</button>
                        <button type="button" onClick={()=>removeFloatingText(selectedFloatingNote.id)}>Удалить</button>
                        </div>
                      </CanvasFloatingControls>
                    )}
                    {editingText && selected && selectedTextRect && textSelectionStyle && (
                    <textarea ref={inlineEditorRef}
                      className="inline-slide-textarea"
                      aria-label={"Редактировать " + (editingText === "title" ? "заголовок" : editingText === "body" ? "основной текст" : "надпись")}
                      style={{
                        ...textSelectionStyle,
                        fontSize: `${selectedTextRect.fontSize / dimensions.width * 100}cqw`,
                        lineHeight: `${selectedTextRect.lineHeight / dimensions.width * 100}cqw`,
                        fontWeight: selectedTextRect.weight,
                        fontFamily: selectedTextRect.fontFamily,
                        color: editingText === "body" ? themes[theme].muted : themes[theme].foreground,
                        minHeight: `${selectedTextRect.fontSize * 1.8 / dimensions.height * 100}%`
                      }}
                      maxLength={editingText === "title" ? 250 : editingText === "body" ? 1100 : 100}
                      value={selected[editingText]}
                      onChange={e => updateSelected(editingText,e.target.value)}
                      onSelect={() => rememberTextSelection(editingText)}
                      onKeyDown={event => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          setEditingText(null);
                        } else handleTextKey(event,editingText);
                      }}
                      onBlur={() => setEditingText(null)}
                    />
                  )}
                  {textSelected && selectedTextRect && textSelectionStyle && (
                    <div className="text-selection" style={textSelectionStyle} aria-label="Выделенный текстовый блок">
                      <CanvasFloatingControls canvas={previewRef.current} kind="toolbar"
                        editing={editingText===textSelected}
                        anchor={rotatedBounds({x:selectedTextRect.x,y:selectedTextRect.top,
                          width:selectedTextRect.width,height:selectedTextRect.height},
                          selected.textBlocks?.[textSelected]?.rotation??0)}>
                        <div className="text-floating-toolbar" role="group" aria-label="Форматирование текста">
                        <div className="text-font-row">
                          <span>{textSelected === "title" ? "Заголовок" : textSelected === "body" ? "Текст" : "Надпись"}</span>
                        <select aria-label="Шрифт выделенной надписи"
                          value={selected.textBlocks?.[textSelected]?.font ?? "arial"}
                          onChange={event => selectTypeface(event.target.value as FontId,
                            value => changeTextTypeface(textSelected,value))}>
                          {allFontOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                        </select>
                        {selected.textBlocks?.[textSelected]?.font==="muller" && (
                          <select aria-label="Начертание Muller для надписи"
                            value={selected.textBlocks?.[textSelected]?.fontWeight??(textSelected==="body"?400:800)}
                            onChange={event=>changeTextWeight(textSelected,Number(event.target.value))}>
                            {MULLER_WEIGHTS.map(weight=><option key={weight.value} value={weight.value}
                              disabled={!mullerStyles.includes(weight.value)}>{weight.label}</option>)}
                          </select>
                        )}
                        </div>
                        <div className="text-format-row" role="group" aria-label="Форматирование выделенного текста">
                        <button type="button" title="Жирный" onMouseDown={e=>e.preventDefault()}
                          onClick={()=>{
                            const isMuller=selected.textBlocks?.[textSelected]?.font==="muller";
                            const weight=selected.textBlocks?.[textSelected]?.fontWeight
                              ?? (textSelected==="body"?400:800);
                            if(isMuller && !mullerHasStyle(Math.max(700,weight))){
                              setNotice("Чтобы сделать Muller жирным, загрузи файл Bold или полный ZIP Muller.");
                              applyMullerRef.current=()=>formatSelectedMarkdown("**");
                              mullerInputRef.current?.click();
                            } else formatSelectedMarkdown("**");
                          }}><strong>Ж</strong></button>
                        <button type="button" title="Курсив" onMouseDown={e=>e.preventDefault()}
                          onClick={() => formatSelectedMarkdown("*")}><em>К</em></button>
                        <button type="button" title="Подчеркнуть (Ctrl+U)" onMouseDown={e=>e.preventDefault()}
                          onClick={() => formatSelectedMarkdown("++")}><u>Ч</u></button>
                        <button type="button" title="Зачеркнуть" onMouseDown={e=>e.preventDefault()}
                          onClick={() => formatSelectedMarkdown("~~")}><s>З</s></button>
                        <button type="button" title="Уменьшить выделенный фрагмент" onMouseDown={e => e.preventDefault()} onClick={() => formatSelectedSize(.8)}>a−</button>
                        <button type="button" title="Увеличить выделенный фрагмент" onMouseDown={e => e.preventDefault()} onClick={() => formatSelectedSize(1.2)}>a+</button>
                        <button type="button" aria-label="Уменьшить текстовый блок" onClick={() => changeTextFont(textSelected,-.1)}>А−</button>
                        <button type="button" aria-label="Увеличить текст" onClick={() => changeTextFont(textSelected,.1)}>А+</button>
                        <button type="button" title="Вернуть исходное положение" onClick={() => resetTextPosition(textSelected)}>Сброс</button>
                        </div>
                        </div>
                      </CanvasFloatingControls>
                      {(["top-left","top-right","bottom-left","bottom-right"] as const).map(corner => (
                        <button key={corner} type="button" className={`text-resize-handle handle-${corner}`}
                          aria-label={"Изменить размер блока: " + corner}
                          onPointerDown={event => startTextResize(event,corner)}
                          onPointerMove={resizeText}
                          onPointerUp={endTextResize} onPointerCancel={endTextResize} />
                      ))}
                    </div>
                  )}
                  {selectedTransformRect && (
                    <CanvasFloatingControls canvas={previewRef.current} anchor={selectedTransformRect} kind="gizmo">
                      <div className="transform-gizmo" role="group" aria-label="Управление объектом">
                        <button type="button" className="transform-gizmo-button"
                          title="Перетаскивай, чтобы переместить объект"
                          aria-label="Перетащить объект"
                          onKeyDown={event=>{
                            if(event.key.startsWith("Arrow")){
                              event.preventDefault();
                              const moves:Record<string,[number,number]>={
                                ArrowUp:[0,-10],ArrowDown:[0,10],ArrowLeft:[-10,0],ArrowRight:[10,0]
                              };
                              const distance=moves[event.key];
                              if(distance)nudgeSelection(...distance);
                            }
                          }}
                          onPointerDown={event=>startTransform(event,"move")}
                          onPointerMove={moveTransform}
                          onPointerUp={endTransform} onPointerCancel={endTransform}>
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4"/></svg>
                        </button>
                        <button type="button" className="transform-gizmo-button"
                          title="Перетаскивай по кругу, чтобы повернуть. Shift: шаг 15°"
                          aria-label="Повернуть объект"
                          onPointerDown={event=>startTransform(event,"rotate")}
                          onPointerMove={moveTransform}
                          onPointerUp={endTransform} onPointerCancel={endTransform}>
                          <Icon name="rotate-ccw" size={20}/>
                        </button>
                        {(textSelected || selectedFloatingId) && (
                          <button type="button" className="transform-gizmo-button transform-delete"
                            aria-label="Удалить выбранный текстовый блок" title="Удалить текст"
                            onClick={deleteSelectedText}>
                            <Icon name="trash" size={18}/>
                          </button>
                        )}
                      </div>
                    </CanvasFloatingControls>
                  )}
                </div>
                <button className="nav-button" aria-label="Следующий слайд" disabled={active === slides.length - 1}
                  onClick={() => setActive(i => i + 1)}><Icon name="chevron-right" size={20}/></button>
              </>
            ) : (
              <div className="empty-state">
                <div className="empty-icon" aria-hidden="true"><Icon name="sparkles" size={40}/></div>
                <h2>Идея есть. Осталось оформить!</h2>
                <p>Заполни форму и нажми «Собрать карусель». Предпросмотр появится здесь.</p>
              </div>
            )}
          </div>
          {!!slides.length && (
            <div className="filmstrip" aria-label="Порядок слайдов">
              {slides.map((slide,index)=>(
                <div key={slide.id} className="filmstrip-item">
                  {index>0 && <div className={"filmstrip-gap" + (dropGap===index ? " drop-ready":"")}
                    onDragOver={event=>{
                      if (!draggingSlideRef.current) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect="move";
                      setDropGap(index);
                    }}
                    onDragLeave={()=>setDropGap(current=>current===index?null:current)}
                    onDrop={event=>{
                      event.preventDefault();
                      const id=draggingSlideRef.current || event.dataTransfer.getData("text/plain");
                      if (id) moveSlideToGap(id,index);
                    }}>
                    <button type="button" className="filmstrip-add" title="Добавить слайд здесь"
                      aria-label={"Добавить слайд перед " + (index+1)}
                      disabled={slides.length>=30} onClick={()=>addEditorSlide(index)}><Icon name="plus" size={17}/></button>
                  </div>}
                  <div className={"mini-slide-shell" + (index===active ? " active":"")+
                    (dropGap===index ? " drop-before":"")+
                    (dropGap===index+1 ? " drop-after":"")}
                    draggable={index>0 && index<slides.length-1}
                    onDragOver={event=>{
                      if(!draggingSlideRef.current)return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect="move";
                      const rect=event.currentTarget.getBoundingClientRect();
                      setDropGap(targetDropGap(index,slides.length,
                        event.clientX>rect.left+rect.width/2));
                    }}
                    onDrop={event=>{
                      if(!draggingSlideRef.current)return;
                      event.preventDefault();
                      const rect=event.currentTarget.getBoundingClientRect();
                      moveSlideToGap(draggingSlideRef.current,targetDropGap(index,slides.length,
                        event.clientX>rect.left+rect.width/2));
                    }}
                    onDragStart={event=>{
                      if (index===0 || index===slides.length-1) {event.preventDefault();return;}
                      draggingSlideRef.current=slide.id;
                      event.dataTransfer.effectAllowed="move";
                      event.dataTransfer.setData("text/plain",slide.id);
                    }}
                    onDragEnd={()=>{draggingSlideRef.current=null;setDropGap(null);}}>
                    <button type="button" className="mini-slide"
                      draggable={index>0 && index<slides.length-1}
                      onClick={()=>setActive(index)}
                      onKeyDown={event=>{
                        if (!event.altKey || slide.role!=="content")return;
                        if (event.key==="ArrowLeft" || event.key==="ArrowRight"){
                          event.preventDefault();
                          moveSlideToGap(slide.id,event.key==="ArrowLeft"?index-1:index+2);
                        }
                      }}
                      aria-current={index===active?"true":undefined}
                      title={slide.role==="content"?"Перетащи для смены порядка; Alt+←/→ для клавиатуры":undefined}>
                      <span>{String(index+1).padStart(2,"0")}</span>
                      <strong>{slide.title || "Без названия"}</strong>
                    </button>
                    <div className="mini-slide-actions">
                      <button type="button" disabled={slides.length>=30}
                        onClick={()=>duplicateEditorSlide(slide.id)} title="Дублировать слайд"
                        aria-label={"Дублировать слайд "+(index+1)}>
                        <Icon name="copy" size={15}/>
                      </button>
                      {index>0 && index<slides.length-1 &&
                        <button type="button" onClick={()=>removeEditorSlide(slide.id)}
                          title="Удалить слайд" aria-label={"Удалить слайд "+(index+1)}>
                          <Icon name="trash" size={15}/>
                        </button>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {selected && !!selected.hiddenTextBlocks?.length && (
            <div className="deleted-text-recovery" role="group" aria-label="Восстановить удалённые надписи">
              <span>Удалённые надписи:</span>
              {selected.hiddenTextBlocks.map(key=>(
                <button type="button" key={key} onClick={()=>restoreTextBlock(key)}>
                  Вернуть {key==="title"?"заголовок":key==="body"?"текст":"верхнюю надпись"}
                </button>
              ))}
            </div>
          )}
          {selected && <div className="muller-local-manager" data-feature="custom-fonts">
            <button type="button" disabled={importingFont} onClick={()=>customFontInputRef.current?.click()}>
              <Icon name="upload" size={14}/> Загрузить свой шрифт
            </button>
            <span>{userFonts.length?"Мои шрифты: "+userFonts.length:"Шрифты хранятся только в этом браузере"}</span>
          </div>}
          {selected && (
            <div className="muller-local-manager" role="group" aria-label="Локальные шрифты Muller">
              <button type="button" onClick={()=>mullerInputRef.current?.click()}>
                <Icon name="upload" size={14}/> Загрузить Muller ZIP
              </button>
              <span>{mullerStyles.length
                ? "Muller в этом браузере: "+mullerStyles.length+" начертаний"
                : "Регулярный и жирный Muller из купленного архива"}</span>
            </div>
          )}
          {selected && (
            <div className="page-number-editor">
              <label htmlFor="slide-page-label">Нумерация на карточке</label>
              <input id="slide-page-label" aria-label="Подпись номера текущей страницы"
                maxLength={40}
                value={selected.pageLabel ?? `${String(active+1).padStart(2,"0")} / ${String(slides.length).padStart(2,"0")}`}
                onChange={event=>updatePageLabel(event.target.value)}
              />
              <button type="button" onClick={()=>updatePageLabel(undefined)}
                disabled={selected.pageLabel === undefined}
                title="Вернуть автоматическую нумерацию">Авто</button>
            </div>
          )}
          {(exportBusy || exportProgress) && (
            <div className="export-status" role="status" aria-live="polite">{exportProgress}</div>
          )}

        </main>}


          </div>
        </>
      )}
    </div>
  );
}
