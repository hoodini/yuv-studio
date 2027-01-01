// Pro features plug in here. src/pro exists only in the private edition; in the open-source edition the glob
// matches nothing and `pro` is null, so nothing pro is shown.
import type { ComponentType, ReactNode } from 'react';
import type { Asset, Clip, Track } from '../shared/types';

export interface ProModule {
  /** Clips and photos in, one fast social edit out. */
  ReelWizard: ComponentType<{ onClose: () => void; onDone?: (projectId: string) => void; projectId?: string }>;
  /** Clips ready to post from the open long video (captions, zooms, title, sources, cover, post text). */
  ShortsWizard?: ComponentType<{ onClose: () => void }>;
  /** Connect networks, set what happens after approval, pair the Telegram bot, follow the publishing queue. */
  PublishCenter?: ComponentType<{ onClose: () => void; onDownload?: () => void }>;
  /** Opens the voice-over recorder: a wide button (the narration tab) or a round icon (the phone header). */
  VoiceOverButton?: ComponentType<{ variant?: 'panel' | 'icon' | 'menu' | 'transport' }>;
  /** The recorder and teleprompter, mounted once inside the stage. */
  VoiceOverRecorder?: ComponentType;
  /** Saved editing concepts in the agent tab: apply one to this video, save this edit as one, fold corrections in. */
  ConceptsBar?: ComponentType<{ busy: boolean; lastUserText: string; send: (text: string, o: { runToken: string }) => Promise<void> | void }>;
  /** A credit watermark: a name or handle with a social network's official logo (the project panel). */
  WatermarkMaker?: ComponentType;
  /** Attach images to the AI agent's next message: `button` is the paperclip, without it the chips of what is attached. */
  AgentAttach?: ComponentType<{ button?: boolean }>;
  /** What is attached right now: `take` hands it to the message being sent and clears it. */
  agentAttachments?: { count: () => number; take: () => { ids: string[]; preview: string } };
  /** "Edit it for me": one window for any upload, run in the creator's taste; onDone opens the result. */
  EditForMe?: ComponentType<{ projectId: string; initialContext?: string; initialShape?: '9:16' | '16:9'; autoStart?: boolean; canLeave?: boolean; onClose: () => void; onDone: (r: { kind: 'reel' | 'clips' | 'polish'; projectId: string; clips?: string[]; notes?: string[]; also?: { projectId: string }[] }) => void }>;
  /** Every project in one grid (cost, runs, add media) and the analytics of tokens and spend. */
  Dashboard?: ComponentType<{ initialTab?: 'projects' | 'clients'; onClose: () => void; onOpen?: (id: string) => void }>;
  /** What happened to every published video: numbers, what worked, and the edit behind it. */
  Results?: ComponentType<{ onClose: () => void; onOpen?: (id: string) => void; onIdea?: (brief: string) => void; start?: 'next' | 'inspire' }>;
  /** What is taking off in the channels the creator loves, and one question. */
  TrendFlag?: ComponentType<{ onYes: () => void }>;
  /** Search, type and order controls over the media list; renders the list it keeps through `render`. */
  MediaFilter?: ComponentType<{ assets: Asset[]; render: (list: Asset[]) => ReactNode }>;
  /** Pick from Google Photos into a project (the open one by default): the media tab, the phone. */
  GooglePhotosImport?: ComponentType<{ projectId?: string; onImported?: (assetIds: string[]) => void }>;
  /** Behind / in front of the speaker for the selected title (the inspector's text section). */
  TextDepth?: ComponentType<{ clip: Clip; track: Track }>;
  /** Auto depth titles from the transcript, alternating behind and in front of the speaker (the Smart tab). */
  DepthTitles?: ComponentType<{ language: string }>;
  /** Words that land as they are said, picked from the captions (the title panel). */
  WordEffect?: ComponentType;
  /** Ready animations: a number, a chart, a comparison, a list, a name, a quote. */
  Anims?: ComponentType<{ onDone?: () => void }>;
  /** The light, the clothes or the background of the footage, changed by a video model. */
  AiEdit?: ComponentType<{ open?: boolean }>;
  /** Real footage for a finished video. */
  Upgrade?: ComponentType;
}

const found = import.meta.glob<ProModule>('./pro/index.tsx', { eager: true });
export const pro: ProModule | null = Object.values(found)[0] || null;
