/**
 * Essentia.js (WASM) for Find-the-Beat analysis, Stanza segment tempo, key and section detection.
 */

type EssentiaConstructor = typeof import('essentia.js/dist/essentia.js-core.es.js').default;
export type EssentiaInstance = InstanceType<EssentiaConstructor>;

let loadPromise: ReturnType<typeof loadEssentiaModules> | null = null;

async function loadEssentiaModules() {
  const [{ default: Essentia }, { default: createBackend }, { default: wasmDataUrl }] =
    await Promise.all([
      import('essentia.js/dist/essentia.js-core.es.js'),
      import('essentia.js/dist/essentia-wasm.web.js'),
      import('essentia.js/dist/essentia-wasm.web.wasm?url&inline'),
    ]);
  const bytes = Uint8Array.from(atob(wasmDataUrl.split(',')[1]), (char) => char.charCodeAt(0));
  return { Essentia, createBackend, wasm: await WebAssembly.compile(bytes) };
}

/**
 * A new Essentia with its own empty heap. Ask for one per analysis and do not keep it.
 *
 * Its answers depend on what earlier runs left in the heap (`percival` can double), and it seeds
 * noise from the clock. A new heap and a stopped clock make the same audio read the same each time.
 */
export async function getEssentia(): Promise<EssentiaInstance> {
  loadPromise ??= loadEssentiaModules();
  try {
    const { Essentia, createBackend, wasm } = await loadPromise;
    const backend = await createBackend({
      instantiateWasm(imports, onReady) {
        const env = { ...imports.env, clock: () => 0, time: () => 0 };
        const instance = new WebAssembly.Instance(wasm, { ...imports, env });
        onReady(instance);
        return instance.exports;
      },
    });
    return new Essentia(backend);
  } catch (error) {
    loadPromise = null;
    console.error('Failed to initialize Essentia.js:', error);
    throw error;
  }
}
