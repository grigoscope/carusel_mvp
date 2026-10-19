import { useCallback, useReducer, useRef } from "react";
import type { Draft } from "./projectStore";

export const HISTORY_LIMIT = 30;
export const TYPING_GROUP_MS = 900;

export type DraftUpdate = Draft | ((current: Draft) => Draft);
export type HistoryMode = "typing" | "gesture";
export interface HistoryState {
  past: Draft[];
  present: Draft;
  future: Draft[];
  lastGroup: string | null;
  lastAt: number;
  lastMode: HistoryMode | null;
}
export type HistoryAction =
  | { type: "change"; update: DraftUpdate; at: number; group?: string; mode?: HistoryMode }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; draft: Draft };

export function initialHistory(draft: Draft): HistoryState {
  return { past: [], present: draft, future: [], lastGroup: null, lastAt: 0, lastMode: null };
}

export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  if (action.type === "reset") return initialHistory(action.draft);
  if (action.type === "undo") {
    if (!state.past.length) return state;
    return {
      past: state.past.slice(0, -1),
      present: state.past[state.past.length - 1],
      future: [state.present, ...state.future].slice(0, HISTORY_LIMIT),
      lastGroup: null, lastAt: 0, lastMode: null
    };
  }
  if (action.type === "redo") {
    if (!state.future.length) return state;
    return {
      past: [...state.past, state.present].slice(-HISTORY_LIMIT),
      present: state.future[0],
      future: state.future.slice(1),
      lastGroup: null, lastAt: 0, lastMode: null
    };
  }

  // Function updates are evaluated inside the pure reducer, so successive
  // React-batched updates compose against the actual latest draft.
  const next = typeof action.update === "function"
    ? action.update(state.present) : action.update;
  if (Object.is(next, state.present)) return state;

  const canGroup = !!action.group && state.past.length > 0 &&
    state.lastGroup === action.group && state.lastMode === action.mode &&
    (action.mode === "gesture" ||
      (action.mode === "typing" && action.at - state.lastAt <= TYPING_GROUP_MS &&
        action.at >= state.lastAt));

  return {
    past: canGroup ? state.past : [...state.past, state.present].slice(-HISTORY_LIMIT),
    present: next,
    // Any new edit, including grouped typing, creates a new branch.
    future: [],
    lastGroup: action.group ?? null,
    lastAt: action.at,
    lastMode: action.mode ?? null
  };
}

export interface Shortcut {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
}

export function historyShortcut(event: Shortcut): "undo" | "redo" | null {
  if (event.altKey || event.isComposing || !(event.ctrlKey || event.metaKey)) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}

/**
 * All edits use the same bounded, in-memory history.
 * Gesture pointer moves coalesce until endGesture; a burst of typing in the
 * same field also coalesces. Images are immutable strings, not deep-copied.
 * No history is written to localStorage or sent to the server.
 */
export function useDraftHistory(initial: Draft) {
  const [state, dispatch] = useReducer(historyReducer, initial, initialHistory);
  const gesture = useRef<string | null>(null);
  const gestureCounter = useRef(0);

  const setDraft = useCallback((update: DraftUpdate, typingKey?: string) => {
    const activeGesture = gesture.current;
    dispatch({
      type: "change", update, at: Date.now(),
      group: activeGesture ?? (typingKey ? "typing:" + typingKey : undefined),
      mode: activeGesture ? "gesture" : typingKey ? "typing" : undefined
    });
  }, []);

  const resetDraft = useCallback((draft: Draft) => {
    gesture.current = null;
    dispatch({ type: "reset", draft });
  }, []);

  const undo = useCallback(() => {
    gesture.current = null;
    dispatch({ type: "undo" });
  }, []);

  const redo = useCallback(() => {
    gesture.current = null;
    dispatch({ type: "redo" });
  }, []);

  const beginGesture = useCallback(() => {
    gesture.current = "pointer:" + ++gestureCounter.current;
  }, []);

  const endGesture = useCallback(() => {
    gesture.current = null;
  }, []);

  return {
    draft: state.present, setDraft, resetDraft, undo, redo, beginGesture, endGesture,
    canUndo: state.past.length > 0, canRedo: state.future.length > 0,
    undoCount: state.past.length, redoCount: state.future.length
  };
}
