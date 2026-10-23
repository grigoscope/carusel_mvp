import { createLocalId, duplicateLocalProject, projectDisplayName, sanitizeDraft, type LocalProject } from "./projectStore.js";

export const BACKUP_FORMAT = "swipelab-projects";
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;
const MAX_PROJECTS = 40;

interface BackupDocument {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  projects: Array<Pick<LocalProject, "id" | "createdAt" | "updatedAt" | "draft">>;
}

function objectValue(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function uniqueValidSlideIds(items: unknown[]): boolean {
  if (items.length > 30) return false;
  const ids = items.map(item =>
    objectValue(item) && typeof item.id === "string" && item.id.trim()
      ? item.id : null);
  return ids.every((id): id is string => id !== null) &&
    new Set(ids).size === ids.length;
}

/** Portable offline project backup. Never contains cookies, passwords or session data. */
export function createProjectBackup(projects: LocalProject[]): string {
  if (!projects.length || projects.length > MAX_PROJECTS) {
    throw new Error("Для экспорта выбери от 1 до 40 проектов.");
  }
  const document: BackupDocument = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    projects: projects.map(project => ({
      id: project.id,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      draft: project.draft
    }))
  };
  const text = JSON.stringify(document);
  if (new Blob([text]).size > MAX_BACKUP_BYTES) {
    throw new Error("Копия слишком большая для одного файла (лимит 25 МБ).");
  }
  return text;
}

/** Restores all projects as independent local copies with fresh project/slide IDs.
 * This function never writes localStorage; callers must persist atomically first.
 */
export function parseProjectBackup(
  text: string, existingProjects: LocalProject[]
): LocalProject[] {
  if (!text || text.length > MAX_BACKUP_BYTES) {
    throw new Error("Файл пустой или слишком большой (лимит 25 МБ).");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("Не удалось прочитать JSON-файл. Проверь формат копии.");
  }
  if (!objectValue(parsed) || parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION ||
      !Array.isArray(parsed.projects) || parsed.projects.length === 0 ||
      parsed.projects.length > MAX_PROJECTS) {
    throw new Error("Это не поддерживаемая резервная копия SwipeLab.");
  }
  if (existingProjects.length + parsed.projects.length > MAX_PROJECTS) {
    throw new Error("Недостаточно свободных мест. Лимит 40 локальных проектов. Удали лишние перед импортом.");
  }

  return parsed.projects.map((entry: unknown) => {
    if (!objectValue(entry) || !objectValue(entry.draft) ||
        typeof entry.draft.topic !== "string" ||
        !Array.isArray(entry.draft.slides) || !Array.isArray(entry.draft.ideaSlides) ||
        !uniqueValidSlideIds(entry.draft.slides) ||
        !uniqueValidSlideIds(entry.draft.ideaSlides)) {
      throw new Error("В файле есть повреждённый проект. Ничего не импортировано.");
    }
    const source: LocalProject = {
      id: createLocalId(), createdAt: Date.now(), updatedAt: Date.now(),
      draft: sanitizeDraft(entry.draft)
    };
    const imported = duplicateLocalProject(source);
    imported.draft.projectName = projectDisplayName(source).slice(0, 71) + " (импорт)";
    return imported;
  });
}

export function backupFilename(): string {
  return "swipelab-backup-" + new Date().toISOString().slice(0, 10) + ".json";
}
