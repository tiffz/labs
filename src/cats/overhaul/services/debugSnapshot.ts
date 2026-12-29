import html2canvas from 'html2canvas';

/** Dev only: posts a screenshot and the game's state to the dev server. */
export async function sendDebugSnapshot(state: Record<string, unknown>): Promise<void> {
  try {
    const root = document.body as HTMLElement;
    const canvas = await html2canvas(root, { useCORS: true, logging: false, backgroundColor: null, windowWidth: window.innerWidth, windowHeight: window.innerHeight });
    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const form = new FormData();
    const overlay = (window as unknown as { __CAT_LAST_OVERLAY__?: unknown }).__CAT_LAST_OVERLAY__;
    const ecs = (window as unknown as { __ECS_DEBUG__?: unknown }).__ECS_DEBUG__;
    form.append('meta', new Blob([JSON.stringify({
      timestamp: new Date().toISOString(),
      ...state,
      overlay,
      ecs,
    })], { type: 'application/json' }), 'meta.json');
    if (blob) form.append('screenshot', blob, 'screenshot.png');
    await fetch('/__debug_snapshot', { method: 'POST', body: form });
    // eslint-disable-next-line no-console -- dev-only confirmation in terminal workflow
    console.debug('[CAT-DEBUG] Snapshot sent');
  } catch (e) {
    console.error('Snapshot failed', e);
  }
}
