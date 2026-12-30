// Who is asking. The owner of the studio sees everything; a customer who was given a login (server/members.ts) sees
// only their own projects. The answer travels with the request, through every await and into the jobs it starts, so
// the store itself (server/store.ts) refuses another customer's project: no route has to remember to check.
import { AsyncLocalStorage } from 'node:async_hooks';

export interface Member {
  id: string;
  name: string;
  /** The customer's brand kit: the only one they see, and the look their videos get. */
  brandId?: string;
}

const als = new AsyncLocalStorage<Member | null>();
/** Run a request (and everything it starts) as this customer; null is the owner. */
export const actAs = <T>(member: Member | null, fn: () => T): T => als.run(member, fn);
/** The customer behind the current request or job, or null for the owner and for the studio's own work. */
export const currentMember = (): Member | null => als.getStore() ?? null;

export const forbidden = (message = 'This is open only to the owner of the studio'): never => {
  throw Object.assign(new Error(message), { status: 403 });
};

/**
 * What a customer may reach. Everything not named here is refused, so a route added later is closed to customers
 * until someone decides otherwise. Paths are compared in lower case, because Express matches them that way.
 */
const OPEN: [RegExp, string[]][] = [
  [/^\/api\/(health|presets|me|ready|starters|templates|caption-languages|fonts|fonts\.css|jobs|jobs\/[\w-]+|uploads|events|settings|stock\/(status|search)|agent\/settings|a\/config|brands|pro|pro\/taste|pro\/styles)$/, ['GET']],
  [/^\/api\/brands\/[\w-]+\/logo$/, ['GET']],
  [/^\/api\/pro\/styles\/[\w-]+\/outro$/, ['GET']],
  [/^\/api\/(activity|voice-note|a\/e|a\/forget)$/, ['POST']],
  [/^\/api\/projects$/, ['GET', 'POST']],
  [/^\/api\/projects\/[\w-]+(\/.*)?$/, ['GET', 'POST', 'PUT', 'DELETE']],
  [/^\/api\/shelf$/, ['GET']],
  [/^\/api\/shelf\/(join|split|hide|name)$/, ['POST']],
  [/^\/api\/library$/, ['GET']],
  [/^\/api\/library\/[\w-]+\/thumb$/, ['GET']],
  [/^\/api\/library\/[\w-]+$/, ['DELETE']],
  [/^\/api\/uploads\/[\w-]+(\/complete)?$/, ['GET', 'PUT', 'POST', 'DELETE']],
  [/^\/logout$/, ['POST']],
  [/^\/share$/, ['POST']],
];
/** Inside a project, still the owner's: files by path, the owner's voice, sending work to agents on this computer. */
const CLOSED = /^\/api\/projects\/[\w-]+\/(assets\/import|speak|clone-voice|handoffs?|owner|pro\/(concepts|gphotos|outro|ai-edit))(\/|$)/;

export function memberMay(method: string, rawPath: string): boolean {
  let path: string;
  try {
    path = decodeURIComponent(rawPath).toLowerCase().replace(/\/+$/, '') || '/';
  } catch {
    return false;
  }
  if (/\.\.|\\|\/\//.test(path)) return false;
  const m = method === 'HEAD' ? 'GET' : method;
  if (CLOSED.test(path)) return false;
  if (path.startsWith('/api') || path === '/mcp' || m !== 'GET') return OPEN.some(([re, methods]) => methods.includes(m) && re.test(path));
  // Pages, scripts and sounds of the app itself. Exports are checked by name (memberFile).
  return true;
}

/** A customer's finished videos carry their id in the file name, so the exports folder can tell whose they are. */
export const memberPrefix = (m: Member | null) => (m ? `${m.id}__` : '');
export function memberFile(m: Member, rawPath: string): boolean {
  let name: string;
  try {
    name = decodeURIComponent(rawPath).replace(/^\/exports\//i, '');
  } catch {
    return false;
  }
  return !/[\\/]/.test(name) && name.startsWith(memberPrefix(m));
}
