import fs from 'fs';
import * as esbuild from 'esbuild';

const nodeStubs = { name: 'node-stubs', setup(b) {
  b.onResolve({ filter: /^(module|fs|path|url|crypto|worker_threads|node:.*)$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {};export const createRequire=()=>()=>({});', loader: 'js' }));
} };
const common = { bundle: true, write: false, minify: true, platform: 'browser', target: ['es2022', 'safari16'], legalComments: 'inline', logLevel: 'warning', define: { 'import.meta.url': '"https://localhost/app.js"' } };

const worker = (await esbuild.build({ ...common, entryPoints: ['src/step-worker.js'], format: 'iife', plugins: [nodeStubs] })).outputFiles[0].text;
const virtual = { name: 'virtual', setup(b) {
  b.onResolve({ filter: /^virtual:step-worker$/ }, () => ({ path: 'w', namespace: 'v' }));
  b.onLoad({ filter: /.*/, namespace: 'v' }, () => ({ contents: worker, loader: 'text' }));
} };
const js = (await esbuild.build({ ...common, entryPoints: ['src/main.js'], format: 'esm', plugins: [nodeStubs, virtual], loader: { '.wasm': 'binary' } })).outputFiles[0].text;
const html = fs.readFileSync('src/index.html', 'utf8')
  .replace('/*CSS*/', () => fs.readFileSync('src/style.css', 'utf8'))
  .replace('/*JS*/', () => js.replace(/<\/script/gi, '<\\/script'));
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('index.html', html);
console.log('built', (html.length / 1e6).toFixed(2), 'MB');
