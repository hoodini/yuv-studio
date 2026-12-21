// PRO publishing: what every network connector implements. Adding a network = one file with this shape, registered in
// providers.ts; the queue, the rules, the approval and the retries stay the same for all of them.
import type { Account, Network, Post } from './store';

export interface ConnectStart {
  /** Where to send the user to sign in (the network's own consent page). */
  url: string;
}
export interface Connected {
  label: string;
  meta: Record<string, any> & { remoteId: string };
  secret: unknown;
}
export interface Published {
  remoteId: string;
  url?: string;
  /** The network holds it and publishes it at the given time itself. */
  scheduled?: boolean;
  /** Something the user should know (e.g. "posted as private until the app is verified"). */
  note?: string;
}

/** A failure the queue understands: retry later, or stop and ask the user to connect again. */
export class PublishError extends Error {
  constructor(
    message: string,
    public retry = true,
    public broken = false,
  ) {
    super(message);
  }
}

export interface Provider {
  network: Network;
  label: { he: string; en: string };
  /** Set up on this server (app credentials present)? If not, why, in words. */
  ready(): { ok: boolean; why?: { he: string; en: string } };
  connect(redirectUri: string, state: string): ConnectStart;
  finish(code: string, redirectUri: string, extra: Record<string, string>): Promise<Connected>;
  publish(o: { account: Account; secret: any; saveSecret: (s: unknown) => void; post: Post; file: string; publishAt: Date }): Promise<Published>;
  /** Biggest file and longest clip the network takes for this kind of post. */
  limits: { maxBytes: number; maxSec: number };
}
