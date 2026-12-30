export const KEEP: Set<string>;
export function walk(dir: string, rel?: string): string[];
export function putCode(root: string, from: string): void;
export function install(o: { root: string; start: () => unknown }): Promise<void>;
