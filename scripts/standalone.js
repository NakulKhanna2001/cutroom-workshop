// Build a self-contained browser file. The optional build tool is esbuild.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const destination = resolve(process.argv[2] ?? resolve(root, 'dist/sheet-cutting-planner.html'));
const [template, css] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/style.css', import.meta.url), 'utf8'),
]);
const stylesheet = '<link rel="stylesheet" href="./src/style.css">';
const entry = '<script type="module" src="./src/app.js"></script>';
if (!template.includes(stylesheet) || !template.includes(entry)) {
  throw new Error('The template entry points have changed. Update the standalone exporter.');
}
const script = execFileSync('esbuild', [
  'src/app.js', '--bundle', '--format=iife', '--target=es2020', '--charset=utf8', '--log-level=warning'
], { cwd: root, encoding: 'utf8' });
const document = template
  .replace(entry, '')
  .replace(/^[\t ]+$/gm, '')
  .replace(stylesheet, () => '<style>\n' + css + '\n</style>')
  .replace('</body>', () => '<script>\n' + script.replace(/<\/script/gi, '<\\/script') + '\n</script>\n</body>');
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, document);
console.log(destination);
