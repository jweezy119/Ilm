import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every route module's source, concatenated.
 *
 * The routes are split by domain, and the tests that read them assert on the
 * presence of a handler or a guard rather than on which file it lives in.
 * Reading the whole directory keeps those assertions true when a module is
 * added, renamed or moved, which is exactly what happened when api.ts was split.
 */
export function readRouteSources(): string {
  const dir = join(__dirname, '../src/routes');
  return readdirSync(dir)
    .filter((file) => file.endsWith('.ts'))
    .sort()
    .map((file) => readFileSync(join(dir, file), 'utf8'))
    .join('\n');
}
