// Adapted from Counter-Attack Web's scripts/security-policy.mjs (MIT, see THIRD_PARTY.md).
// The game never talks to Supabase itself: Game Hub keeps the session and relays through a
// MessagePort, so the page only needs its own origin. Rapier needs 'wasm-unsafe-eval'.
import { createHash } from 'node:crypto';

export function securityMeta(html, devPort) {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => `'sha256-${createHash('sha256').update(match[1].replace(/\r\n?/g, '\n')).digest('base64')}'`);
  const connect = ["'self'"];
  if (devPort) connect.push(`ws://127.0.0.1:${devPort}`);
  const content = [
    "default-src 'self'", `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`.trim(),
    "worker-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    `connect-src ${connect.join(' ')}`, "object-src 'none'", "base-uri 'none'",
    "form-action 'none'", "frame-src 'none'",
  ].join('; ');
  return [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' },
    { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
  ];
}
