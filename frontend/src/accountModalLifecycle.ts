/** Synchronize native <dialog> with React state without effect-cleanup close().
 *
 * React StrictMode replays mount effects in development. Closing a dialog
 * during effect cleanup dispatches a native close event, which can
 * inadvertently tell the parent to hide the modal before verification starts.
 */
export interface AccountModalElement {
  open: boolean;
  showModal(): void;
  close(): void;
}

export function syncAccountModal(node: AccountModalElement, shouldOpen: boolean): void {
  if (shouldOpen && !node.open) node.showModal();
  if (!shouldOpen && node.open) node.close();
}
