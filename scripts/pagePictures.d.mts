/**
 * Types for `scripts/pagePictures.mjs`.
 *
 * The module stays plain JavaScript so Node scripts can import it directly,
 * while `e2e/visual/pagePictures.ts` imports `pageId` inside `tsconfig.json`.
 */

export const PICTURES_DIR: string;
export const COMMENT_MARK: string;
export const SHOWN_OPEN: number;

export function pageId(route: string): string;

export function appsTouched(files: string[]): {
  apps: string[];
  shared: boolean;
};

export interface PictureArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PictureBitmap {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

export function changedAreas(a: PictureBitmap, b: PictureBitmap): PictureArea[];

export function withoutMovement(
  areas: PictureArea[],
  moving: PictureArea[],
): PictureArea[];

export function cropFor(
  areas: PictureArea[],
  pageHeight: number,
): { top: number; height: number; cut: boolean };

export function commentFor<T extends { name: string; cut?: boolean }>(
  pages: T[],
  urlOf: (page: T) => string,
  hadComment: boolean,
): string | null;
