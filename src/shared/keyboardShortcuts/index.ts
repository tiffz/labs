/**
 * Material Design–style keyboard shortcuts help (`Ctrl/Cmd + ?`).
 *
 * ## Agent checklist
 * - When adding a **user-facing keyboard shortcut** to any Labs app, register it in that app's
 *   `*KeyboardShortcutSections()` helper (or add a new helper here) and wire
 *   {@link LabsKeyboardShortcutsDialog} + {@link useLabsKeyboardShortcutsHelp}.
 * - Reuse {@link labsUndoRedoShortcutEntries} when the app mounts {@link LabsUndoProvider}.
 * - Theme the dialog with `theme="words" | "drums" | "encore" | …` so kbd chips match the app.
 * - Update {@link keyboardShortcutsAuditStatus} when an app moves from partial → documented.
 */

export { LabsKeyboardShortcutsHost } from './LabsKeyboardShortcutsHost';
export {
  drumsKeyboardShortcutSections,
  encoreKeyboardShortcutSections,
  gestureKeyboardShortcutSections,
  labsCommonEditingShortcutSection,
  labsCommonHelpShortcutSection,
  sightKeyboardShortcutSections,
  stanzaKeyboardShortcutSections,
  wordsKeyboardShortcutSections,
  zineboxKeyboardShortcutSections,
} from './commonShortcuts';
export type {
  LabsKeyboardShortcutEntry,
  LabsKeyboardShortcutSection,
  LabsKeyboardShortcutsTheme,
} from './types';
