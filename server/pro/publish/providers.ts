// The connectors, by network. A new network is one file in providers/ and one line here.
import type { Provider } from './provider';
import type { Network } from './store';
import { testProvider } from './providers/test';
import { xProvider } from './providers/x';
import { instagramProvider } from './providers/instagram';
import { youtubeProvider } from './providers/youtube';

export const PROVIDERS: Partial<Record<Network, Provider>> = {
  youtube: youtubeProvider,
  x: xProvider,
  instagram: instagramProvider,
  test: testProvider,
};
/** Networks being built next, shown in the center as "coming" (verified API notes in docs/PRO.md). */
export const COMING: { network: Network; he: string; en: string; gate: { he: string; en: string } }[] = [
  { network: 'facebook', he: 'פייסבוק', en: 'Facebook', gate: { he: 'דף פייסבוק; בדיקת אפליקציה של מטא', en: 'A Facebook Page; Meta App Review' } },
  { network: 'tiktok', he: 'טיקטוק', en: 'TikTok', gate: { he: 'עד הביקורת של טיקטוק: פרסום פרטי בלבד', en: 'Private posts only until TikTok’s audit' } },
  { network: 'linkedin', he: 'לינקדאין', en: 'LinkedIn', gate: { he: 'פרופיל אישי: מוצר Share on LinkedIn', en: 'Personal profile: the Share on LinkedIn product' } },
];
