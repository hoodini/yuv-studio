// Names people did not choose. A phone calls a video "F4407DE8-5AD7-43F0-892F-4AA4B7D30A3A" or "IMG_4021": in a list
// of videos that says nothing, so it is shown (and new uploads are named) by the day and the hour instead.

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const CAMERA = /^(IMG|VID|MVI|MOV|PXL|DSCN?|GOPR|GH|GX|DJI|WhatsApp[ _]Video|Screen[ _]?Recording|RPReplay|FullSizeRender|trim|video|image|copy)(?![a-z])/i;
/** Words cameras add around the numbers: "WhatsApp Video 2026-12-28 at 18.17", "PXL_20261228_1.TS", "RPReplay_Final17". */
const ADDED = /at|final|mp4?|ts|wa|ls/gi;
const numbersOnly = (s: string) => /^[\d\s_.,()-]*$/.test(s);
/** The name of a file a camera or a phone made up, with or without the number a second upload got. */
export const isFileName = (name: string) => {
  const s = name.trim().slice(0, 120);
  if (numbersOnly(s)) return true;
  if (GUID.test(s)) return numbersOnly(s.replace(GUID, ''));
  return CAMERA.test(s) && numbersOnly(s.replace(CAMERA, '').replace(ADDED, ''));
};

/** "Video 28.12, 18:17". */
export function dayName(at: Date, he: boolean) {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${he ? 'סרטון' : 'Video'} ${at.getDate()}.${at.getMonth() + 1}, ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** A name nobody chose: a camera's, or the day the studio gave instead of it. */
export const isAutoName = (name: string) => isFileName(name) || /^(סרטון|Video) \d{1,2}\.\d{1,2}, \d{2}:\d{2}( \(\d+\))?$/.test(name.trim());

/** A project's name for people: "FILE · Title" is its title, and a bare file name becomes its day. */
export function niceName(name: string, at: string | Date, he: boolean) {
  const cut = name.indexOf(' · ');
  if (cut > 0 && isAutoName(name.slice(0, cut))) return name.slice(cut + 3);
  return isFileName(name) ? dayName(new Date(at), he) : name;
}

/** Which way a name reads. A Hebrew sentence that opens with a Latin word ("AI ...") is still Hebrew, and "auto" gets it wrong. */
export const nameDir = (name: string): 'rtl' | 'ltr' => (/[\u0590-\u06ff]/.test(name) ? 'rtl' : 'ltr');
