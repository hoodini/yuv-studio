// Open one of the editor's tools from anywhere, in whichever view is on: beside the video in the simple view, as a tab
// of the library in the full one.
export type StockKind = 'video' | 'overlay' | 'image' | 'audio';
/** What the free library should open on, taken once. */
export const stockStart = { kind: null as StockKind | null };
export function openTool(id: string, kind?: StockKind) {
  if (kind) stockStart.kind = kind;
  window.dispatchEvent(new CustomEvent('studio:tool', { detail: id }));
}
