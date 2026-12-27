// File parsing utilities
export {
  extractPageNumber,
  detectSpread,
  parseFile,
  sortFilesByPageOrder,
  parseAndSortFiles,
} from './fileParser';

// Image processing utilities
export {
  loadImage,
  validateImageDimensions,
  convertToCMYK,
} from './imageProcessor';

// Spread organization utilities
export {
  organizeIntoSpreads,
} from './spreadOrganizer';
export type { PreviewSpread } from './spreadOrganizer';

// `./pdfGenerator` stays out: listing it here put pdf-lib (175 KB) in the first load. Import it lazily.
