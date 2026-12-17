// What an export is doing, in words. The server reports short stage names (server/index.ts, server/export.ts):
// 'Waiting:N' (N exports ahead of it), 'Preparing', 'Rendering text', 'Encoding'.
export type ExportStage = 'waiting' | 'prepare' | 'text' | 'encode' | 'done';

export function exportStage(message = '', status?: string): { stage: ExportStage; ahead: number } {
  if (status === 'done') return { stage: 'done', ahead: 0 };
  const w = /^Waiting(?::(\d+))?/.exec(message);
  if (w) return { stage: 'waiting', ahead: Number(w[1] || 1) };
  if (/^Rendering text/i.test(message)) return { stage: 'text', ahead: 0 };
  if (/^Encoding/i.test(message)) return { stage: 'encode', ahead: 0 };
  return { stage: 'prepare', ahead: 0 };
}

export function exportStageText(message: string, he: boolean, status?: string) {
  const { stage, ahead } = exportStage(message, status);
  const L = (h: string, e: string) => (he ? h : e);
  switch (stage) {
    case 'waiting':
      return ahead > 1 ? L(`ממתין: ${ahead} ייצואים לפניו`, `Waiting: ${ahead} exports ahead`) : L('ממתין שהייצוא הקודם יסתיים', 'Waiting for the export ahead of it');
    case 'text':
      return L('מצייר את הטקסט והכתוביות', 'Drawing the text and captions');
    case 'encode':
      return L('מקודד את הווידאו', 'Encoding the video');
    case 'done':
      return L('מוכן', 'Done');
    default:
      return L('מכין את הייצוא', 'Preparing the export');
  }
}
