// Node's process.env without pulling Node types into the browser-targeted tsconfig.
export const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
