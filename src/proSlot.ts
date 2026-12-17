// Pro features plug in here. src/pro exists only in the private edition; in the open-source edition the glob
// matches nothing and `pro` is null, so nothing pro is shown.
import type { ComponentType } from 'react';
import type { Clip, Track } from '../shared/types';

export interface ProModule {
  /** Clips and photos in, one fast social edit out. */
  ReelWizard: ComponentType<{ onClose: () => void; onDone?: (projectId: string) => void }>;
  /** Clips ready to post from the open long video (captions, zooms, title, sources, cover, post text). */
  ShortsWizard?: ComponentType<{ onClose: () => void }>;
  /** Connect networks, set what happens after approval, pair the Telegram bot, follow the publishing queue. */
  PublishCenter?: ComponentType<{ onClose: () => void }>;
  /** Opens the voice-over recorder: a wide button (the narration tab) or a round icon (the phone header). */
  VoiceOverButton?: ComponentType<{ variant?: 'panel' | 'icon' }>;
  /** The recorder and teleprompter, mounted once inside the stage. */
  VoiceOverRecorder?: ComponentType;
  /** Saved editing concepts in the agent tab: apply one to this video, save this edit as one, fold corrections in. */
  ConceptsBar?: ComponentType<{ busy: boolean; lastUserText: string; send: (text: string, o: { runToken: string }) => Promise<void> | void }>;
  /** A credit watermark: a name or handle with a social network's official logo (the project panel). */
  WatermarkMaker?: ComponentType;
  /** Pick from Google Photos into a project (the open one by default): the media tab, the phone. */
  GooglePhotosImport?: ComponentType<{ projectId?: string; onImported?: (assetIds: string[]) => void }>;
  /** Behind / in front of the speaker for the selected title (the inspector's text section). */
  TextDepth?: ComponentType<{ clip: Clip; track: Track }>;
  /** Auto depth titles from the transcript, alternating behind and in front of the speaker (the Smart tab). */
  DepthTitles?: ComponentType<{ language: string }>;
}

const found = import.meta.glob<ProModule>('./pro/index.tsx', { eager: true });
export const pro: ProModule | null = Object.values(found)[0] || null;
