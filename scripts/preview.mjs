// Produce a single local file from the standard Angular production build.
// The inliner expects exactly one JS entry, a global stylesheet and no lazy chunks.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const root = 'dist/videoops-web/browser';
const read = (file) => readFileSync(join(root, file), 'utf8');
function entry(extension) {
  const files = readdirSync(root).filter((f) => f.endsWith(extension));
  if (files.length !== 1) throw new Error('Expected one ' + extension + ' entry point.');
  return read(files[0]);
}
const mime = { svg: 'image/svg+xml', webp: 'image/webp', mp4: 'video/mp4', woff2: 'font/woff2' };
const data = new Map();
function embed(content) {
  return content.replace(
    /(?:\.\/|\/)?(media\/[\w.-]+\.(?:woff2|webp|mp4)|mark\.svg)/g,
    (_, file) => {
      if (!data.has(file)) {
        const type = mime[file.split('.').pop()];
        data.set(
          file,
          'data:' + type + ';base64,' + readFileSync(join(root, file)).toString('base64'),
        );
      }
      return data.get(file);
    },
  );
}
const head = read('index.html')
  .split('<style>')[0]
  .split('<link rel="stylesheet"')[0]
  .replace(/<base[^>]*>/, '');
const licenses = [
  read('../3rdpartylicenses.txt'),
  ...['inter', 'bodoni-moda'].map((font) =>
    readFileSync('node_modules/@fontsource-variable/' + font + '/LICENSE', 'utf8'),
  ),
].join('\n');
const page =
  embed(
    head +
      '<style>' +
      entry('.css') +
      '</style></head><body><vo-root></vo-root><script type="module">' +
      entry('.js') +
      '</script>',
  ) +
  '<script type="text/plain" id="licenses">' +
  licenses.replace(/<\/script/gi, '&lt;/script') +
  '</script></body></html>';
writeFileSync('dist/VideoOps-Preview.html', page);
