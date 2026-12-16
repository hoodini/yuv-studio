// Pro features plug in here. src/pro exists only in the private edition; in the open-source edition the glob
// matches nothing and `pro` is null, so nothing pro is shown.
import type { ComponentType } from 'react';

export interface ProModule {
  /** Clips and photos in, one fast social edit out. */
  ReelWizard: ComponentType<{ onClose: () => void; onDone?: (projectId: string) => void }>;
  /** Opens the voice-over recorder: a wide button (the narration tab) or a round icon (the phone header). */
  VoiceOverButton?: ComponentType<{ variant?: 'panel' | 'icon' }>;
  /** The recorder and teleprompter, mounted once inside the stage. */
  VoiceOverRecorder?: ComponentType;
  /** Pick from Google Photos into a project (the open one by default): the media tab, the phone. */
  GooglePhotosImport?: ComponentType<{ projectId?: string; onImported?: (assetIds: string[]) => void }>;
}

const found = import.meta.glob<ProModule>('./pro/index.tsx', { eager: true });
export const pro: ProModule | null = Object.values(found)[0] || null;
