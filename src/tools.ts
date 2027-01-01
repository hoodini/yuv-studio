// Open one of the editor's tools from anywhere, in whichever view is on: beside the video in the simple view, as a tab
// of the library in the full one.
export type StockKind = 'video' | 'overlay' | 'image' | 'audio';
/** What the free library should open on, taken once. */
export const stockStart = { kind: null as StockKind | null };
/** Captions were the choice on the way in: the captions tool makes them as soon as it is on the screen. */
export const captionsStart = { now: false };
export function makeCaptions() {
  captionsStart.now = true;
  openTool('captions');
  window.dispatchEvent(new Event('studio:make-captions'));
}
/** The animation to open for changing, taken once by the animations tool. */
export const animStart = { edit: null as string | null };
export function editAnim(clipId: string) {
  animStart.edit = clipId;
  openTool('anims');
  window.dispatchEvent(new Event('studio:edit-anim'));
}
export function openTool(id: string, kind?: StockKind) {
  if (kind) stockStart.kind = kind;
  window.dispatchEvent(new CustomEvent('studio:tool', { detail: id }));
}
