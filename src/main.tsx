import { createRoot } from 'react-dom/client';
import { App } from './App';
import { MobileApp } from './mobile/MobileApp';
import { UpdateBanner } from './UpdateBanner';
import { applyA11y, loadA11y } from './a11y';
import { Setup } from './components/Setup';
import { applyLook, loadLook } from './look';
import { startAnalytics, track } from './analytics';
import { ConsentBanner } from './ConsentBanner';
import { RateEdit } from './RateEdit';
import './fonts';
import './styles.css';
import './fx.css';

const PHONE = matchMedia('(max-width: 820px) and (pointer: coarse)').matches;
/**
 * Phones get the mobile mode; ?m=1 forces it. "Full editor" holds for this visit only, with a way back on the screen:
 * the choice used to be saved, and one tap on it left a phone in the computer's screens for good (29.12.2026).
 */
function wantsMobile() {
  const q = new URLSearchParams(location.search);
  if (q.has('m')) return q.get('m') !== '0';
  let pref = '';
  try {
    localStorage.removeItem('studio.ui');
    pref = sessionStorage.getItem('studio.ui') || '';
  } catch {}
  if (pref) return pref === 'mobile';
  return PHONE;
}

/** On a phone inside the computer's editor: one button back to the simple screen, on the same video. */
function BackToPhone() {
  const he = localStorage.getItem('studio.lang') !== 'en';
  const back = () => {
    const id = new URLSearchParams(location.search).get('project');
    location.href = `/?m=1${id ? `&project=${encodeURIComponent(id)}` : ''}`;
  };
  return (
    <button className="back-to-phone" onClick={back}>
      {he ? 'חזרה למסך הפשוט' : 'Back to the simple screen'}
    </button>
  );
}

// Text size, contrast, motion, target size and colours, before anything is drawn. The page a frame of the video is
// rendered from has its own entry (render.html), so none of this can reach an export.
applyA11y(loadA11y());
applyLook(loadLook());
const mobile = wantsMobile();
if (mobile) {
  try {
    if (new URLSearchParams(location.search).get('m') === '1') sessionStorage.removeItem('studio.ui');
  } catch {}
}
// Usage measurement: wired always, sends nothing until the person agreed in the banner.
startAnalytics();
track('view', { screen: new URLSearchParams(location.search).has('project') ? 'editor' : 'home', mode: mobile ? 'mobile' : 'desktop' });
createRoot(document.getElementById('root')!).render(
  <>
    {mobile ? <MobileApp /> : <App />}
    {!mobile && PHONE && <BackToPhone />}
    <Setup />
    <UpdateBanner />
    <ConsentBanner />
    <RateEdit />
  </>,
);
