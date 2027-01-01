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
        { id: 'studio-eraser', label: 'Ink eraser', keys: ['E'] },
        { id: 'studio-lasso-fill', label: 'Lasso fill flatting', keys: ['L'] },
        { id: 'studio-smart-bucket', label: 'Smart bucket flatting', keys: ['G'] },
        { id: 'studio-eyedropper', label: 'Sample color from canvas', keys: ['I'] },
        { id: 'studio-brush-size', label: 'Smaller / larger brush size', keys: ['[', ']'] },
        { id: 'studio-fit-view', label: 'Fit page to screen', keys: ['0'] },
      ],
    },
    labsCommonEditingShortcutSection(),
    labsCommonHelpShortcutSection(),
  ];
}
