import { useT } from '../i18n';

/** The way to post a downloaded video today, with no setup: each network's own upload page. */
export function PostLinks() {
  const { isHe } = useT();
  return (
    <p className="post-links">
      {isHe ? 'אחרי ההורדה, להעלות אל:' : 'After the download, upload it to:'}{' '}
      {[
        ['YouTube', 'https://www.youtube.com/upload'],
        ['TikTok', 'https://www.tiktok.com/upload'],
        ['Instagram', 'https://www.instagram.com/'],
        ['Facebook', 'https://www.facebook.com/'],
        ['LinkedIn', 'https://www.linkedin.com/feed/'],
        ['X', 'https://x.com/compose/post'],
      ].map(([n, u]) => (
        <a key={n} href={u} target="_blank" rel="noreferrer" dir="ltr">
          {n}
        </a>
      ))}
    </p>
  );
}
