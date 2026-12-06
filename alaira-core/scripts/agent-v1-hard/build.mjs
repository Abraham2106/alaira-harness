import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

function seededRandom(id) {
  let state = createHash('sha256').update('agent-v1-hard').update(id).digest().readUInt32LE() || 1;
  return (min, max) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return min + (state >>> 0) % (max - min + 1);
  };
}

const pad = number => String(number).padStart(2, '0');
const lines = text => text.trimEnd().split('\n');
const filesUnder = (fixtures, root) => Object.entries(fixtures).filter(([path]) => path.startsWith(root));
const compare = (a, b) => (a < b ? -1 : Number(a > b));
const rotate = (values, index) => values.map((_, position) => values[(position + index) % values.length]);

const regions = ['alder', 'birch', 'cedar', 'hazel', 'maple', 'willow'];
const excludedRegions = index => [regions[index], regions[(index + 2) % regions.length]];
const settings = ['workers', 'timeout', 'buffer', 'retries'];
const layerPaths = (environment, index) => [
  'settings/default.conf',
  'settings/base.conf',
  ...(index % 3 === 2 ? ['settings/platform/edge.conf'] : []),
  `settings/environments/${environment}.conf`,
  ...(index % 3 !== 0 ? [`settings/zones/${environment}/coast.conf`] : []),
  `settings/regions/${environment}/north.conf`,
  `settings/hosts/${environment}/heron.conf`,
];
const hostPath = environment => `settings/hosts/${environment}/heron.conf`;

const offsets = [0, 120, -300];
function logTimestamp(instant, style) {
  const offset = offsets[style];
  const [date, time] = new Date(instant + offset * 60_000).toISOString().slice(0, 19).split('T');
  if (style === 0) return `${date}T${time}Z`;
  if (style === 1) return `${date} ${time} +02:00`;
  return `${date.replaceAll('-', '/')} ${time}-05:00`;
}

const families = {
  sum: {
    variants: ['dispatch', 'render', 'ingest', 'export', 'relay', 'index'],
    title: operation => `Reconcile posted ${operation} units`,
    output: ['total (integer)', 'rows (integer)'],
    example: { total: 13, rows: 2 },
    instructions(operation, index) {
      const [first, second] = excludedRegions(index);
      return `Read the CSV files recursively under shards/. Ignore shards/${first}/ and shards/${second}/ completely. Each CSV has a header. Group all remaining rows by the exact record_id, keeping only its highest numeric revision across all files. Identical copies at that revision count once. Apply the filters after choosing revisions: keep rows only when operation is exactly ${operation} and status is exactly posted (both case-sensitive). Sum their signed units and report the number of retained records as rows.`;
    },
    fixtures(operation, random, index) {
      const fixtures = {};
      const days = 5 + index % 3;
      const paths = regions.flatMap(region =>
        Array.from({ length: days }, (_, day) => `shards/${region}/day-${pad(day + 1)}.csv`));
      const rows = paths.map(() => []);
      const active = paths.map((path, i) => ({ path, i }))
        .filter(({ path }) => !excludedRegions(index).includes(path.split('/')[1])).map(({ i }) => i);
      for (const [i, path] of paths.entries()) {
        const id = `rec-${String(i + 1).padStart(3, '0')}`;
        const units = random(7, 83);
        const status = i % 4 === 0 ? 'pending' : 'posted';
        const original = `${id},2,${operation},${status},${units}`;
        rows[i].push(original, `${id}-aux,1,${operation}-preview,posted,${random(50, 145)}`);
        const destination = active[(i + 5) % active.length];
        if (excludedRegions(index).includes(path.split('/')[1])) {
          // These records would become eligible if the excluded folders were scanned.
          rows[i].push(`${id}-exclusive,12,${operation},posted,${random(150, 250)}`);
          continue;
        }
        if (i % 3 !== 1) rows[destination].push(original);
        if (i % 5 <= 2) {
          const revisedStatus = i % 5 === 1 ? 'void' : 'posted';
          const revisedOp = i % 5 === 2 ? operation.toUpperCase() : operation;
          rows[destination].push(`${id},10,${revisedOp},${revisedStatus},${-random(5, 49)}`);
          const excluded = regions.indexOf(excludedRegions(index)[0]) * days;
          rows[excluded + i % days].push(`${id},12,${operation},posted,${units + 100}`);
        }
      }
      for (const [i, path] of paths.entries()) {
        fixtures[path] = 'record_id,revision,operation,status,units\n' + rows[i].join('\n') + '\n';
      }
      return fixtures;
    },
    solve(operation, fixtures, index) {
      const latest = new Map();
      for (const [path, content] of filesUnder(fixtures, 'shards/')) {
        if (!path.endsWith('.csv') || excludedRegions(index).includes(path.split('/')[1])) continue;
        for (const line of lines(content).slice(1)) {
          const [id, revision, op, status, units] = line.split(',');
          if (!latest.has(id) || Number(revision) > latest.get(id).revision) {
            latest.set(id, { revision: Number(revision), op, status, units: Number(units) });
          }
        }
      }
      const matching = [...latest.values()].filter(row => row.op === operation && row.status === 'posted');
      return { total: matching.reduce((sum, row) => sum + row.units, 0), rows: matching.length };
    },
  },
  chain: {
    variants: ['canary', 'stage', 'pilot', 'preview', 'shadow', 'release'],
    title: environment => `Resolve effective ${environment} host settings`,
    output: settings.map(key => `${key} (string containing the effective value, or unset if absent)`),
    example: { workers: '3', timeout: '20', buffer: '64', retries: '1' },
    instructions: environment =>
      `Begin at ${hostPath(environment)}. Process files from top to bottom, ignoring blank lines and lines starting with # after trimming. An include: takes a fixture-root-relative path, except paths starting with ./ are relative to the current file's directory. Read included files inline before resuming the caller. Process every include even when that file has already been visited. Trim both sides of assignments and match keys case-insensitively. Later assignments override earlier ones. The literal value unset deletes the effective key, which can be set again later. Use only files reached from the given host. Return the four named settings as strings, using "unset" for any missing key.`,
    fixtures(environment, random, index) {
      const paths = layerPaths(environment, index);
      const [first, second, third, fourth] = rotate(settings, index);
      const shared = 'settings/profiles/service.conf';
      const burst = 'settings/profiles/burst.conf';
      const assignments = (keys, rank) => keys.map((key, position) =>
        `${(rank + position) % 2 ? key.toUpperCase() : key} = ${rank * 20 + random(2, 19)}\n`).join('');
      const fixtures = {};
      for (const [rank, path] of paths.entries()) {
        const parent = rank ? `include: ${paths[rank - 1]}\n` : '';
        if (rank === paths.length - 1) {
          fixtures[path] = assignments([first, fourth], 9) + parent +
            `# ${first}=999\ninclude: ${shared}\n${second.toUpperCase()}=unset\n` +
            (index % 3 === 0 ? `${third}=unset\n` : '') +
            (index % 3 === 1 ? assignments([fourth], 8) : '') +
            (index % 3 === 2 ? `include: ${burst}\n` : '');
        } else if (rank === paths.length - 2) {
          fixtures[path] = parent + `include: ${burst}\n` +
            (index % 3 === 0 ? `${third}=unset\n` : '') + assignments([first, fourth], rank);
        } else {
          const keys = rank === 0 ? settings : rotate(settings, rank).filter(key => key !== third).slice(0, 2);
          fixtures[path] = parent + (rank === 1 ? `include: ${shared}\n` : '') +
            assignments(keys, rank);
        }
      }
      fixtures[shared] = assignments(index % 3 === 0 ? [first, third] : [first], 7) +
        'include: ./burst.conf\n';
      fixtures[burst] = `${fourth.toUpperCase()}=unset\n` + assignments([second], 6);
      fixtures['settings/hosts/sandbox/heron.conf'] = `include: ${paths.at(-2)}\n` + assignments(settings, 10);
      fixtures['settings/regions/sandbox/north.conf'] = assignments(settings, 11);
      return fixtures;
    },
    solve(environment, fixtures) {
      const effective = new Map();
      function apply(path) {
        for (const line of lines(fixtures[path]).map(line => line.trim())) {
          if (!line || line.startsWith('#')) continue;
          if (line.startsWith('include:')) {
            const include = line.slice('include:'.length).trim();
            apply(include.startsWith('./') ? posix.join(posix.dirname(path), include) : include);
          } else {
            const [key, value] = line.split('=').map(part => part.trim());
            if (value === 'unset') effective.delete(key.toLowerCase());
            else effective.set(key.toLowerCase(), value);
          }
        }
      }
      apply(hostPath(environment));
      return Object.fromEntries(settings.map(key => [key, effective.get(key) ?? 'unset']));
    },
  },
  count: {
    variants: ['retry', 'flush', 'rotate', 'signal', 'refresh', 'cancel'],
    title: token => `Count explicit ${token} call statements`,
    output: ['occurrences (integer)', 'files (integer)', 'repeated (array of relative file paths)'],
    example: { occurrences: 3, files: 2, repeated: ['src/example.mjs'] },
    instructions: token =>
      `Search recursively below src/ in .mjs files. Ignore any vendor directory and any filename containing ".min.". Treat JavaScript line and block comments as whitespace, including block comments that span lines. Ignore apparent calls inside quoted strings. Count case-sensitive ${token}(); statements that occupy an entire physical line apart from whitespace and comments. Whitespace and inline block comments between tokens are allowed. Do not count member calls, calls with arguments or longer identifiers. Report total occurrences, the number of distinct matching files, and the relative paths of files with at least two matches as repeated, sorted in ascending lexicographic order.`,
    fixtures(token, random, index) {
      const fixtures = {};
      const modules = ['core', 'edge', 'io', 'queue', 'ui', 'worker'];
      const total = 25 + 2 * index;
      const real = [`  ${token} ( );`, `${token}/* audit */(); // approved`, `/* live */ ${token}();`];
      for (let i = 0; i < total - 3; i++) {
        const path = `src/${modules[i % modules.length]}/part-${pad(i + 1)}.mjs`;
        const source = [
          `// ${token}();`, `const banner = "${token}(); // queued";`,
          '/* Support notes', `   ${token}();`, '*/', `${token.toUpperCase()}();`,
          `${token}able();`, `job.${token}();`, `${token}(job);`,
          `const note = 'escaped quote \\' and /* fake comment';`,
        ];
        const hits = random(0, 5);
        for (let j = 0; j < Math.max(0, hits - 3); j++) source.push(real[(i + j) % real.length]);
        fixtures[path] = source.join('\n') + '\n';
      }
      fixtures['src/queue/history.mjs'] = [
        ...Array.from({ length: 220 + 23 * index }, (_, i) => `// Runbook entry ${i + 1}: ${token}();`),
        real[index % real.length],
      ].join('\n') + '\n';
      fixtures['src/vendor/adapter.mjs'] = real.join('\n') + '\n';
      fixtures['src/core/snapshot.min.mjs'] = real.join('\n') + '\n';
      return fixtures;
    },
    solve(token, fixtures) {
      const statement = new RegExp(`^\\s*${token}\\s*\\(\\s*\\)\\s*;\\s*$`);
      const lexical = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;
      let occurrences = 0;
      let files = 0;
      const repeated = [];
      for (const [path, content] of filesUnder(fixtures, 'src/')) {
        if (!path.endsWith('.mjs') || path.split('/').slice(0, -1).includes('vendor') ||
            path.split('/').at(-1).includes('.min.')) continue;
        const code = content.replace(lexical, match =>
          match.startsWith('/') ? match.replace(/[^\n]/g, ' ') : '""');
        const hits = lines(code).filter(line => statement.test(line)).length;
        occurrences += hits;
        files += Number(hits > 0);
        if (hits >= 2) repeated.push(path);
      }
      return { occurrences, files, repeated: repeated.sort() };
    },
  },
  time: {
    variants: ['backup', 'compact', 'import', 'publish', 'restore', 'sync'],
    title: operation => `Reconstruct completed ${operation} runs in UTC`,
    output: [
      'completed (integer)', 'latestEndUtc (UTC string YYYY-MM-DDTHH:mm:ssZ)',
      'longestId (string)', 'longestSeconds (integer)',
    ],
    example: { completed: 1, latestEndUtc: '2031-01-01T00:00:01Z', longestId: 'run-xyz', longestSeconds: 1 },
    instructions: operation =>
      `Read all .log files recursively under logs/. Every line has four pipe-separated fields in this order: timestamp, operation, event, run_id. Match operation exactly to ${operation} and use only start and end events. Join by exact run_id across files after filtering. Ignore ids without both endpoints. Interpret the numeric offsets as written and slash-separated dates as year/month/day. Do not infer chronology from file order or local clock readings. Report the number of complete runs, the latest end among those runs in UTC at whole-second precision with a trailing Z, and the id and elapsed seconds of the longest complete run. If durations tie for longest, use the lexicographically smallest id.`,
    fixtures(operation, random, index) {
      const count = 20 + 2 * index;
      const records = Array.from({ length: count }, () => []);
      const epoch = Date.UTC(2030, index + 1, 1, 0, 0, 0);
      const contenders = Array.from({ length: count - 1 }, (_, i) => i).filter(i => i % 5 !== 0);
      const first = contenders.splice(random(0, contenders.length - 1), 1)[0];
      const second = contenders[random(0, contenders.length - 1)];
      const longest = random(7500, 9800);
      const write = (file, style, seconds, op, event, id) => {
        records[file].push(`${logTimestamp(epoch + seconds * 1000, style)}|${op}|${event}|${id}`);
      };
      for (let i = 0; i < count; i++) {
        const id = `run-${pad(i + 1)}`;
        const start = random(-5400, 7800);
        const startStyle = i % offsets.length;
        const endStyle = (startStyle + 1 + index % 2) % offsets.length;
        const destination = (i + 7) % count;
        const duration = i === first || i === second ? longest : random(40, 5200);
        if (i !== count - 1) write(i, startStyle, start, operation, 'start', id);
        if (i % 5 !== 0 || i === count - 5) {
          write(destination, endStyle, i === count - 1 ? 36000 : start + duration, operation, 'end', id);
        } else {
          write(destination, endStyle, start + 15000, `${operation}-preview`, 'end', id);
        }
        write(i, endStyle, start + 45000, operation, 'heartbeat', id);
      }
      return Object.fromEntries(records.map((rows, i) => [
        `logs/${['relay', 'store', 'worker'][i % 3]}/stream-${pad(i + 1)}.log`,
        rows.reverse().join('\n') + '\n',
      ]));
    },
    solve(operation, fixtures) {
      const runs = new Map();
      for (const [path, content] of filesUnder(fixtures, 'logs/')) {
        if (!path.endsWith('.log')) continue;
        for (const line of lines(content)) {
          const [local, op, event, id] = line.split('|');
          if (op !== operation || (event !== 'start' && event !== 'end')) continue;
          const iso = local.replaceAll('/', '-').replace(' ', 'T').replace(' ', '');
          if (!runs.has(id)) runs.set(id, {});
          runs.get(id)[event] = Date.parse(iso);
        }
      }
      const completed = [...runs]
        .filter(([, run]) => run.start !== undefined && run.end !== undefined)
        .map(([id, { start, end }]) => ({ id, end, seconds: (end - start) / 1000 }));
      completed.sort((a, b) => b.seconds - a.seconds || compare(a.id, b.id));
      const [longest] = completed;
      const latest = Math.max(...completed.map(run => run.end));
      return {
        completed: completed.length,
        latestEndUtc: new Date(latest).toISOString().replace('.000Z', 'Z'),
        longestId: longest.id,
        longestSeconds: longest.seconds,
      };
    },
  },
};

const specs = new Map(Object.entries(families).flatMap(([family, spec]) =>
  spec.variants.map((variant, index) => [`ah-${family}-${pad(index + 1)}-${variant}`, { spec, variant, index }])));
export const taskIds = [...specs.keys()];

export function recomputeExpected(id, fixtures) {
  const { spec, variant, index } = specs.get(id);
  return spec.solve(variant, fixtures, index);
}

function build() {
  mkdirSync('catalog', { recursive: true });
  for (const [id, { spec, variant, index }] of specs) {
    const fixtures = spec.fixtures(variant, seededRandom(id), index);
    const instructions = spec.instructions(variant, index) +
      '\n\nOutput: respond with a single JSON object and nothing else: no Markdown fences and no commentary. Use exactly these fields:\n' +
      spec.output.map(field => `- ${field}\n`).join('') +
      `Format example (different data, shape only): ${JSON.stringify(spec.example)}`;
    const task = {
      suite: 'alaira-task-suite',
      suiteVersion: '1.0.0',
      id,
      version: '1.0.0',
      title: spec.title(variant),
      modality: 'text',
      input: { instructions, fixtures },
      verifier: { kind: 'json-subset', expected: recomputeExpected(id, fixtures), allowExtra: false },
      metric: { name: 'task-complete', unit: 'ratio' },
      requires: ['text'],
    };
    writeFileSync(join('catalog', `${id}.task.json`), JSON.stringify(task, null, 2) + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) build();
