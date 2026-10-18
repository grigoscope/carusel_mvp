/** Deletion is only for a canvas-selected image, never a focused text field. */
export function shouldDeleteSelectedPhoto(
  key: string, selected: boolean, targetTag = "", editable = false,
  modifier = false
): boolean {
  if (!selected || modifier || (key !== "Delete" && key !== "Backspace")) return false;
  return !editable && !["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(targetTag.toUpperCase());
}
