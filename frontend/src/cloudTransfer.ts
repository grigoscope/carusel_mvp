import { sanitizeDraft, type LocalProject } from "./projectStore.js";
import type { RemoteProject, RemoteProjectSummary } from "./accountApi";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface TransferReport {
  copied: number;
  skipped: number;
  available: number;
}
export interface DownloadReport extends TransferReport {
  incoming: LocalProject[];
}

/** Upload only absent IDs: NEVER overwrite projects that already exist in the account. */
export async function backupNewProjects(
  local: LocalProject[],
  existing: RemoteProjectSummary[],
  put: (id: string, draft: object) => Promise<unknown>
): Promise<TransferReport> {
  const ids = new Set(existing.map(project => project.id));
  let copied = 0;
  let skipped = 0;
  const available = Math.max(0, 40 - existing.length);
  for (const project of local) {
    if (!UUID_PATTERN.test(project.id) || ids.has(project.id) || copied >= available) {
      skipped++;
      continue;
    }
    await put(project.id, project.draft);
    ids.add(project.id);
    copied++;
  }
  return { copied, skipped, available };
}

/** Refuse incomplete/malformed cloud data instead of restoring an empty or partial project.
 * Older outline drafts may omit ideaSlides; cards-based drafts must have them.
 */
function validCloudDraft(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const draft = value as Record<string, unknown>;
  if (typeof draft.topic !== "string" || !Array.isArray(draft.slides)) return false;
  if (draft.ideaSlides !== undefined && !Array.isArray(draft.ideaSlides)) return false;
  if (draft.compositionMode === "cards" &&
      (!Array.isArray(draft.ideaSlides) || draft.ideaSlides.length < 2)) return false;

  const validSlides = (items: unknown[], rendered = false): boolean => {
    if (items.length > 30) return false;
    const ids = new Set<string>();
    for (const item of items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const slide = item as Record<string, unknown>;
      if (typeof slide.id !== "string" || !slide.id.trim() || ids.has(slide.id) ||
          typeof slide.title !== "string" || typeof slide.body !== "string" ||
          typeof slide.eyebrow !== "string" ||
          (rendered && !["cover", "content", "closing"].includes(String(slide.role)))) return false;
      ids.add(slide.id);
    }
    return true;
  };

  return validSlides(draft.slides, true) &&
    (!Array.isArray(draft.ideaSlides) || validSlides(draft.ideaSlides));
}

/** Download cloud projects into fresh local IDs only; collision means skip, never overwrite. */
export async function collectMissingCloudProjects(
  local: LocalProject[],
  remote: RemoteProjectSummary[],
  get: (id: string) => Promise<RemoteProject>
): Promise<DownloadReport> {
  const ids = new Set(local.map(project => project.id));
  const available = Math.max(0, 40 - local.length);
  const incoming: LocalProject[] = [];
  let skipped = 0;
  for (const entry of remote) {
    if (ids.has(entry.id) || incoming.length >= available || !UUID_PATTERN.test(entry.id)) {
      skipped++;
      continue;
    }
    const project = await get(entry.id);
    if (project.id !== entry.id || !validCloudDraft(project.draft)) {
      throw new Error("Сервер вернул некорректный проект.");
    }
    incoming.push({
      id: entry.id,
      createdAt: entry.created_at * 1000,
      updatedAt: entry.updated_at * 1000,
      draft: sanitizeDraft(project.draft)
    });
    ids.add(entry.id);
  }
  return { incoming, copied: incoming.length, skipped, available };
}
