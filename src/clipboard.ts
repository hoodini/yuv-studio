/** Put text on the clipboard, also where the browser keeps its clipboard closed (a phone on the home network, over http). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.style.cssText = 'position:fixed;top:0;opacity:0';
    (document.querySelector('[role="dialog"]') || document.body).appendChild(box);
    box.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {}
    box.remove();
    return ok;
  }
}
