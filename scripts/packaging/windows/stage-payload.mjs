import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const root = path.resolve(import.meta.dirname, process.argv[2] ?? 'payload-final');
const runtime = path.join(root, 'runtime');
const relocatedFrom=process.argv[3]?path.resolve(process.argv[3]):undefined;
const links = [];
const selectedNames = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(runtime, 'package.json'), 'utf8')).dependencies));
const providers = new Map();
function materialize(source, name) {
  if (providers.has(name)) return providers.get(name);
  const manifest = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
  const destination = path.join(runtime, 'node_modules', '.pnpm', '.local-providers', 'node_modules', name);
  fs.mkdirSync(destination, { recursive: true });
  const patterns = [...(manifest.files ?? ['lib', 'dist']), 'package.json', 'LICENSE*', 'README*'];
  const excludes = patterns.filter(p => p.startsWith('!')).map(p => p.slice(1));
  function copy(relative) {
    const src = path.join(source, relative);
    const dst = path.join(destination, relative);
    const entry = fs.lstatSync(src);
    if (entry.isSymbolicLink()) throw new Error(`Unexpected published file link: ${src}`);
    if (entry.isDirectory()) {
      if (path.basename(src) === 'node_modules') return;
      fs.mkdirSync(dst, { recursive: true });
      for (const child of fs.readdirSync(src)) copy(path.join(relative, child));
    } else { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); }
  }
  for (const pattern of patterns.filter(p => !p.startsWith('!'))) {
    for (const relative of fs.globSync(pattern, { cwd: source, exclude: excludes })) copy(relative);
  }
  providers.set(name, destination);
  return destination;
}
function inspect(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const filename = path.join(folder, entry.name);
    if (entry.isSymbolicLink()) {
      const rawTarget=fs.readlinkSync(filename);
      let target = path.resolve(path.dirname(filename), rawTarget);
      if(relocatedFrom&&!fs.existsSync(target)&&!path.isAbsolute(rawTarget)){
        const original=path.join(relocatedFrom,path.relative(runtime,filename));
        let candidate=path.resolve(path.dirname(original),rawTarget);
        if(candidate===relocatedFrom||candidate.startsWith(relocatedFrom+path.sep))candidate=path.join(runtime,path.relative(relocatedFrom,candidate));
        if(fs.existsSync(candidate)){target=candidate;fs.unlinkSync(filename);fs.symlinkSync(path.relative(path.dirname(filename),target),filename,'dir');}
      }
      if(relocatedFrom&&(target===relocatedFrom||target.startsWith(relocatedFrom+path.sep))){
        target=path.join(runtime,path.relative(relocatedFrom,target));
        fs.unlinkSync(filename);fs.symlinkSync(path.relative(path.dirname(filename),target),filename,'dir');
      }
      if (!target.startsWith(runtime + path.sep)) {
        const manifest = JSON.parse(fs.readFileSync(path.join(target, 'package.json'), 'utf8'));
        if (manifest.name === 'dsh-local-installer-runtime') { fs.unlinkSync(filename); continue; }
        if (filename.startsWith(path.join(runtime, 'node_modules', '.pnpm', 'node_modules') + path.sep) && !selectedNames.has(manifest.name)) { fs.unlinkSync(filename); continue; }
        if (manifest.os && !manifest.os.includes('win32') && !manifest.os.includes('*')) { fs.unlinkSync(filename); continue; }
        const topLevel = path.join(runtime, 'node_modules', manifest.name);
        let installed = fs.existsSync(topLevel) ? fs.realpathSync(topLevel) : target;
        if (!installed.startsWith(runtime + path.sep)) {
          const repo = path.resolve(import.meta.dirname, '../../..') + path.sep;
          if (!target.startsWith(repo) || manifest.name.startsWith('@deepseek-ai/') === false) throw new Error(`External dependency link: ${filename}`);
          installed = materialize(target, manifest.name);
        }
        // pnpm's legacy deploy can retain workspace peer links; select the deployed provider.
        fs.unlinkSync(filename);
        fs.symlinkSync(path.relative(path.dirname(filename), installed), filename, 'dir');
        target = installed;
      }
      if (!fs.statSync(filename).isDirectory()) throw new Error(`Unsupported file link: ${filename}`);
      links.push({ link: path.relative(runtime, filename), target: path.relative(runtime, target) });
    } else if (entry.isDirectory()) {
      // Legacy deploy can leave empty peer package placeholders.
      if (path.basename(folder) === '@deepseek-ai' && !fs.existsSync(path.join(filename, 'package.json')) && fs.readdirSync(filename).length === 0) {
        const provider = path.join(runtime, 'node_modules', '@deepseek-ai', entry.name);
        if (!fs.existsSync(path.join(provider, 'package.json'))) throw new Error(`Missing workspace peer: ${filename}`);
        const target = fs.realpathSync(provider);
        if (!target.startsWith(runtime + path.sep)) throw new Error(`External peer: ${provider}`);
        fs.rmdirSync(filename);
        fs.symlinkSync(path.relative(folder, target), filename, 'dir');
        links.push({ link: path.relative(runtime, filename), target: path.relative(runtime, target) });
      } else inspect(filename);
    }
  }
}
inspect(runtime);
fs.writeFileSync(path.join(runtime, 'install-links.json'), JSON.stringify(links, null, 2));
const lines = [];
let files = 0;
let bytes = 0;
const escape = value => value.replaceAll('$', '$$').replaceAll('"', '$\\"');
function list(folder) {
  const entries = fs.readdirSync(folder, { withFileTypes: true });
  const regular = entries.filter(item => item.isFile() && !/(?:\.map|\.d\.[cm]?ts)$/.test(item.name));
  if (regular.length) {
    const relative = path.relative(root, folder);
    lines.push(`SetOutPath "$INSTDIR${relative ? '\\' + escape(relative) : ''}"`);
    for (const entry of regular) {
      const filename = path.join(folder, entry.name);
      const rel = path.relative(import.meta.dirname, filename);
      if (/^(\.env|\.credentials)/i.test(entry.name)) throw new Error(`Private file in payload: ${filename}`);
      const inputPath = filename.length >= 248 ? path.toNamespacedPath(filename) : filename;
      lines.push(`File "/oname=${escape(entry.name)}" "${escape(inputPath)}"`);
      files++;
      bytes += fs.statSync(filename).size;
    }
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    if (path.basename(folder) === 'prebuilds' && entry.name !== 'win32-x64') continue;
    list(path.join(folder, entry.name));
  }
}
list(root);
fs.writeFileSync(path.join(import.meta.dirname, 'payload-files.nsh'), lines.join('\n') + '\n');
fs.writeFileSync(path.join(import.meta.dirname, 'payload-report.json'), JSON.stringify({
  files, bytes, links: links.length,
  node: execFileSync(path.join(root, 'node/node.exe'), ['--version'], { encoding: 'utf8' }).trim(),
  harness: JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version,
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim(),
  dirty: execFileSync('git', ['status', '--porcelain'], { cwd: repoRoot, encoding: 'utf8' }).trim().length > 0,
}, null, 2));
console.log(JSON.stringify({ files, megabytes: Math.round(bytes / 1e6), internalLinks: links.length }));
