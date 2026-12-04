import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export const SUBJECT_PATHS = Object.freeze([
  'bin/alaira.ts', 'catalogs/product-v1', 'docs/evals-producto/perfiles', 'hosts-patches', 'src/evals',
  'src/hosts/dsh-sdk', 'src/hosts/judge-loopback', 'src/hosts/loopback-eval',
  'src/launcher/eval-*.ts', 'src/launcher/gpu-lock.ts', 'src/launcher/main.ts', 'src/tasks',
])

function git(repo: string, args: readonly string[]): string {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

export function subjectPaths(repo: string, profile?: string): readonly string[] {
  const path = profile ? relative(repo, profile) : ''
  return path && !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
    ? [...SUBJECT_PATHS, path.split(sep).join('/')]
    : SUBJECT_PATHS
}

export function computeSubject(repo: string, profile?: string): { readonly digest: string; readonly commit: string } {
  if (!isAbsolute(repo)) throw new Error('Expected absolute repository path')
  const root = resolve(git(repo, ['rev-parse', '--show-toplevel']).trim())
  if (relative(root, repo)) throw new Error('Expected repository root for product subject')
  const paths = subjectPaths(root, profile)
  if (git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--', ...paths])) {
    throw new Error('DIRTY_SUBJECT: tracked, untracked or ignored evaluation inputs changed')
  }
  const indexed = git(root, ['ls-files', '-s', '-z', '--', ...paths]).split('\0').filter(Boolean)
  if (indexed.some(entry => !/^[0-9]{6} [a-f0-9]+ 0\t/.test(entry) || entry.startsWith('120000 ') || entry.startsWith('160000 '))) {
    throw new Error('Evaluation subject contains a symlink, submodule or unmerged file')
  }
  return {
    digest: createHash('sha256').update(indexed.sort().join('\0')).digest('hex'),
    commit: git(root, ['rev-parse', '--verify', 'HEAD']).trim(),
  }
}
