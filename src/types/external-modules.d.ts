/* eslint-disable @typescript-eslint/no-explicit-any */
declare module 'essentia.js/dist/essentia.js-core.es.js' {
  const Essentia: new (wasmModule: unknown) => any;
  export default Essentia;
}

declare module 'essentia.js/dist/essentia-wasm.web.js' {
  const createBackend: (options: {
    instantiateWasm?: (
      imports: WebAssembly.Imports,
      onReady: (instance: WebAssembly.Instance) => void,
    ) => WebAssembly.Exports;
  }) => Promise<unknown>;
  export default createBackend;
}

declare module 'file-saver' {
  export function saveAs(data: Blob | File | string, filename?: string, options?: unknown): void;
}

declare module 'jest-axe' {
  export interface AxeResults {
    violations: Array<unknown>;
  }

  export function axe(node: Element | DocumentFragment, options?: unknown): Promise<AxeResults>;
  export function toHaveNoViolations(results: AxeResults): { pass: boolean; message: () => string };
}

declare module '@fontsource/noto-music';

/** No bundled types. Labs narrows the node in `src/shared/audio/stretchNode.ts`. */
declare module 'signalsmith-stretch' {
  const SignalsmithStretch: {
    (context: BaseAudioContext, options?: AudioWorkletNodeOptions): Promise<AudioWorkletNode>;
    /** Where to load the worklet from, in place of a blob of the library's own source text. */
    moduleUrl?: string;
  };
  export default SignalsmithStretch;
}
