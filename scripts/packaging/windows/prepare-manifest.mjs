import fs from 'node:fs';
import path from 'node:path';
const repo = path.resolve(import.meta.dirname, '../../..');
const version = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version;
const folders = ['vendor', 'apps'].flatMap(group => fs.readdirSync(path.join(repo, group)).map(name => path.join(group, name)));
for (const group of fs.readdirSync(path.join(repo, 'packages'))) {
  const dir = path.join(repo, 'packages', group);
  if (fs.statSync(dir).isDirectory()) for (const name of fs.readdirSync(dir)) folders.push(path.join('packages', group, name));
}
const packages = new Map();
for (const folder of folders) {
  const filename = path.join(repo, folder, 'package.json');
  if (fs.existsSync(filename)) { const manifest = JSON.parse(fs.readFileSync(filename, 'utf8')); packages.set(manifest.name, { manifest, folder }); }
}
const selected = new Set();
function visit(name) {
  if (selected.has(name)) return;
  const item = packages.get(name);
  if (!item) return;
  selected.add(name);
  for (const child of Object.keys({ ...item.manifest.dependencies, ...item.manifest.peerDependencies })) visit(child);
}
visit('@deepseek-ai/dsh');
visit('@deepseek-ai/dsh-web-frontend');
const output = path.join(repo, 'apps/local-installer-runtime');
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'package.json'), JSON.stringify({ name: 'dsh-local-installer-runtime', version, private: true, type: 'module', description: 'Local Windows installer closure, including workspace peer providers.', dependencies: Object.fromEntries([...selected].sort().map(name => [name, 'workspace:*'])) }, null, 2) + '\n');
console.log(`Installer closure: ${selected.size} workspace packages`);
