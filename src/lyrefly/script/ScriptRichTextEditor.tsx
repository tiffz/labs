import { useEffect, useRef, type ReactElement } from 'react';

import { RichTextEditor } from '../../shared/components/RichTextEditor';

export type ScriptRichTextEditorProps = {
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
};

export function ScriptRichTextEditor({ value, onChange, disabled }: ScriptRichTextEditorProps): ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('.ProseMirror')) {
        event.preventDefault();
      }
    };
    el.addEventListener('keydown', onKeyDown);
    return () => el.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      ref={hostRef}
      style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, height: '100%' }}
    >
      <RichTextEditor
        className="shared-rich-text-editor--fill shared-rich-text-editor--canvas lyrefly-script-rich-editor"
        value={value}
        onChange={onChange}
        readOnly={disabled}
        preserveEditorHistory
        enableListNesting
        placeholder="Top bullet = page, Tab once = panel, Tab again = dialogue or action. Replace this example with your story."
        aria-label="Comic script"
        sx={{
          flex: 1,
          minHeight: 0,
          height: '100%',
          bgcolor: 'background.paper',
          borderColor: 'divider',
          '& .shared-rich-text-surface': {
            minHeight: '100%',
            height: '100%',
            px: { xs: 2, sm: 2.75 },
            py: { xs: 2, sm: 2.5 },
            fontSize: '1rem',
            lineHeight: 1.65,
            fontFamily: 'inherit',
          },
        }}
      />
    </div>
  );
}
