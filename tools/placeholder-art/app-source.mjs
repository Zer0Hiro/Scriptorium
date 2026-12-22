// Lets a tool's page import the app's own modules from /src/ with no bundler: types stripped, `.ts` found for an
// import with no ending, and `?raw` text as a module, as Vite does it. The previews so draw with the app's own scene
// and shaders and hold no copy of them.
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';

/** The JavaScript to answer a request for `url` with, or null when it asks for no module of the app's. */
export function appSource(root, url) {
  const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(path.join(root, 'src') + path.sep)) return null;
  if (url.searchParams.has('raw')) return existsSync(file) ? `export default ${JSON.stringify(readFileSync(file, 'utf8'))};` : null;
  const source = file.endsWith('.ts') ? file : `${file}.ts`;
  if (!existsSync(source)) return null;
  return stripTypeScriptTypes(readFileSync(source, 'utf8')).replaceAll('import.meta.env.BASE_URL', '"/public/"');
}
