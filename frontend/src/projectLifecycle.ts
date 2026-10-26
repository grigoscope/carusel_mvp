import type { Draft } from "./projectStore";

/** A new canvas has generated slide IDs and preset placeholder strings.
 * Those identities/placeholders do not count as authored work.
 * Compare against the exact initial snapshot; preserve old saved projects.
 */
function comparable(draft: Draft): string {
  const { ideaSlides, slides, ...settings } = draft;
  const removeIdentity = ({ id: _id, order: _order, ...content }: Draft["ideaSlides"][number]) => content;
  return JSON.stringify({
    ...settings,
    ideaSlides: ideaSlides.map(removeIdentity),
    slides: slides.map(removeIdentity),
  });
}

export function hasProjectEdits(current: Draft, initial: Draft): boolean {
  return comparable(current) !== comparable(initial);
}

/** Never treat generated blank template cards as authored content. */
export function shouldKeepNewProject(current: Draft, initial: Draft): boolean {
  return hasProjectEdits(current, initial);
}

export type PendingProjectAction =
  | { kind: "new" }
  | { kind: "open"; id: string }
  | { kind: "duplicate"; id: string };
