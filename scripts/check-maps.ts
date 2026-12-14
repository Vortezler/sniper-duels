// npm run check:maps            all maps
// npm run check:maps -- jungle  one map
import type { MapId } from '../src/shared/types';
import { checkAll } from './map-checks';

const proc = (globalThis as unknown as { process: { argv: string[]; exit(code: number): never } }).process;
const want = proc.argv.slice(2).filter(a => !a.startsWith('-')) as MapId[];
const reports = await checkAll(want.length ? want : undefined);
let failed = false;
for (const r of reports) {
  console.log(`\n${r.id}: ${r.errors.length ? 'FAIL' : 'ok'}`);
  for (const n of r.notes) console.log('  · ' + n);
  for (const e of r.errors) console.log('  ✗ ' + e);
  failed ||= r.errors.length > 0;
}
proc.exit(failed ? 1 : 0);
