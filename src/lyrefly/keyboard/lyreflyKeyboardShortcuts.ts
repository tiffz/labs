import {
  labsCommonEditingShortcutSection,
  labsCommonHelpShortcutSection,
  type LabsKeyboardShortcutSection,
} from '../../shared/keyboardShortcuts';

export function lyreflyKeyboardShortcutSections(): LabsKeyboardShortcutSection[] {
  return [
    {
      title: 'Drawing Studio',
      shortcuts: [
        { id: 'studio-pen', label: 'Inking pen (Pentel / active brush)', keys: ['B'] },
        { id: 'studio-eraser', label: 'Eraser (independent size & opacity)', keys: ['E'] },
        { id: 'studio-lasso-fill', label: 'Lasso fill flatting', keys: ['L'] },
        { id: 'studio-smart-bucket', label: 'Smart bucket flatting', keys: ['G'] },
        { id: 'studio-eyedropper', label: 'Sample color (or hold Alt)', keys: ['I'] },
        { id: 'studio-swap-color', label: 'Swap active & previous color', keys: ['X'] },
        { id: 'studio-brush-size', label: 'Smaller / larger brush size', keys: ['[', ']'] },
        { id: 'studio-flip-canvas', label: 'Flip canvas horizontally (view only)', keys: ['H'] },
        { id: 'studio-pan-canvas', label: 'Pan canvas (hold & drag)', keys: ['Space'] },
        { id: 'studio-fit-view', label: 'Fit page to screen', keys: ['0'] },
        { id: 'studio-clean-canvas', label: 'Clean canvas (or 4-finger tap)', keys: ['Tab'] },
      ],
    },
    {
      title: 'Touch & Apple Pencil',
      shortcuts: [
        { id: 'touch-undo', label: 'Undo (2-finger tap)', keys: ['2-finger tap'] },
        { id: 'touch-redo', label: 'Redo (3-finger tap)', keys: ['3-finger tap'] },
        { id: 'touch-clean', label: 'Toggle clean canvas (4-finger tap)', keys: ['4-finger tap'] },
        { id: 'touch-quickshape', label: 'QuickShape snap (hold stylus at stroke end)', keys: ['Hold pen'] },
      ],
    },
    labsCommonEditingShortcutSection(),
    labsCommonHelpShortcutSection(),
  ];
}
