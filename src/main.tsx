import { createRoot } from 'react-dom/client';
import { App } from './App';
import { MobileApp } from './mobile/MobileApp';
import { UpdateBanner } from './UpdateBanner';
import { applyA11y, loadA11y } from './a11y';
import { startAnalytics, track } from './analytics';
import { ConsentBanner } from './ConsentBanner';
import { RateEdit } from './RateEdit';
import './fonts';
import './styles.css';
import './fx.css';

/** Phones get the mobile mode; ?m=1 forces it, and "Full editor" in it saves the choice to stay on the desktop editor. */
function wantsMobile() {
  const q = new URLSearchParams(location.search);
  if (q.has('m')) return q.get('m') !== '0';
  let pref = '';
  try {
    pref = localStorage.getItem('studio.ui') || '';
  } catch {}
  if (pref) return pref === 'mobile';
  return matchMedia('(max-width: 820px) and (pointer: coarse)').matches;
}

// Text size, contrast, motion and target size, before anything is drawn.
applyA11y(loadA11y());
const mobile = wantsMobile();
if (mobile) {
  try {
    if (new URLSearchParams(location.search).get('m') === '1') localStorage.removeItem('studio.ui');
  } catch {}
}
// Usage measurement: wired always, sends nothing until the person agreed in the banner.
startAnalytics();
track('view', { screen: new URLSearchParams(location.search).has('project') ? 'editor' : 'home', mode: mobile ? 'mobile' : 'desktop' });
createRoot(document.getElementById('root')!).render(
  <>
    {mobile ? <MobileApp /> : <App />}
    <UpdateBanner />
    <ConsentBanner />
    <RateEdit />
  </>,
);
