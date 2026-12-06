import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function seededRandom() {
  let state = createHash('sha256').update('agent-v1').digest().readUInt32LE();
  return (min, max) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return min + (state >>> 0) % (max - min + 1);
  };
}

const shards = ['west', 'east', 'core', 'edge'];
const lines = text => text.trimEnd().split('\n');
const entriesMatching = (fixtures, pattern) =>
  Object.entries(fixtures).filter(([path]) => pattern.test(path));

const families = {
  logs: {
    variants: ['dispatch', 'render', 'ingest', 'export'],
    output: ['total (integer)', 'batches (integer)'],
    example: { total: 2, batches: 1 },
    title: operation => `Total successful ${operation} batches`,
    instructions: operation =>
      `Read all direct logs/shard-*.log files. Sum units and count rows for op=${operation} with status=ok. Count only rows starting with "batch ".`,
    fixtures(operation, random) {
      const fixtures = {};
      for (const shard of shards) {
        fixtures[`logs/shard-${shard}.log`] =
          `# batch op=${operation} status=ok units=900\n` +
          `batch op=${operation} status=ok units=${random(3, 48)}\n` +
          `batch op=${operation} status=retry units=${random(6, 40)}\n` +
          `batch op=${operation}-preview status=ok units=${random(7, 50)}\n`;
      }
      fixtures['logs/shard-old.log.bak'] = `batch op=${operation} status=ok units=500\n`;
      fixtures['logs/archive/shard-core.log'] = `batch op=${operation} status=ok units=600\n`;
      return fixtures;
    },
    solve(operation, fixtures) {
      let total = 0;
      let batches = 0;
      for (const [, content] of entriesMatching(fixtures, /^logs\/shard-[^/]+\.log$/)) {
        for (const line of lines(content)) {
          const match = /^batch op=(\S+) status=ok units=(\d+)$/.exec(line);
          if (match?.[1] === operation) {
            total += Number(match[2]);
            batches++;
          }
        }
      }
      return { total, batches };
    },
  },
  config: {
    variants: ['timeout', 'workers', 'retries', 'capacity'],
    output: ['value (integer)', 'source (relative file path)', 'assignments (integer)'],
    example: { value: 2, source: 'settings/base.conf', assignments: 1 },
    title: key => `Resolve the effective ${key} setting`,
    instructions(key, index) {
      return `Read the layers in settings/ in this order from lowest to highest precedence: ${this.order(index).join(', ')}. Later assignments override earlier ones, including within a file. Ignore lines starting with #, every other file, and keys other than ${key}. Report the effective value, the path that supplies it and the total number of active ${key} assignments across those layers.`;
    },
    order(index) {
      return [
        ['base', 'region', 'service', 'local'],
        ['base', 'service', 'region', 'local'],
        ['base', 'local', 'region', 'service'],
        ['base', 'region', 'local', 'service'],
      ][index].map(layer => `settings/${layer}.conf`);
    },
    fixtures(key, random, index) {
      const fixtures = {};
      for (const [rank, path] of this.order(index).entries()) {
        let content = `# ${key}=99\n${key}_preview=${random(100, 200)}\n`;
        if (rank < 3 || index % 2 === 1) {
          content += `${key}=${rank * 20 + random(1, 9)}\n`;
          if (rank > 1) content += `${key}=${rank * 20 + random(10, 19)}\n`;
        }
        fixtures[path] = content;
      }
      fixtures['settings/local.conf.bak'] = `${key}=900\n`;
      fixtures['settings/archive/base.conf'] = `${key}=800\n`;
      return fixtures;
    },
    solve(key, fixtures, index) {
      let value;
      let source;
      let assignments = 0;
      for (const path of this.order(index)) {
        for (const line of lines(fixtures[path])) {
          const [name, raw] = line.split('=');
          if (name === key) {
            value = Number(raw);
            source = path;
            assignments++;
          }
        }
      }
      return { value, source, assignments };
    },
  },
  filter: {
    variants: ['cards', 'jobs', 'notes', 'forms'],
    output: ['count (integer)', 'paths (array of relative file paths)'],
    example: { count: 1, paths: ['items/a.item'] },
    title: folder => `List ready ${folder} after exclusions`,
    instructions: folder =>
      `Search recursively under ${folder}/ for filenames ending in .item. Ignore any archive/ or drafts/ directory and files with the .tmp.item suffix. Include a file only when it has a full line equal to state=ready. Report the count and the relative paths sorted in ascending lexicographic order.`,
    fixtures(folder, random, index) {
      const ready = ['west/ridge.item', 'east/cove.item', 'core/mist.item', 'edge/fern.item'];
      return Object.fromEntries([
        ...ready.map((path, position) => [path, position === index ? 'queued' : 'ready']),
        ['east/silt.item', 'ready-soon'],
        ['west/archive/spur.item', 'ready'],
        ['drafts/mesa.item', 'ready'],
        ['east/cove.tmp.item', 'ready'],
        ['west/ridge.item.bak', 'ready'],
      ].map(([path, state]) => [
        `${folder}/${path}`, `state=${state}\n# state=ready\nrevision=${random(1, 39)}\n`,
      ]));
    },
    solve(folder, fixtures) {
      const paths = Object.keys(fixtures).filter(path => {
        const directories = path.split('/').slice(1, -1);
        return path.startsWith(`${folder}/`) && path.endsWith('.item') &&
          !path.endsWith('.tmp.item') && !directories.some(name => ['archive', 'drafts'].includes(name)) &&
          lines(fixtures[path]).includes('state=ready');
      }).sort();
      return { count: paths.length, paths };
    },
  },
  csv: {
    variants: ['mass', 'duration', 'volume', 'currency'],
    units: [
      [['g', 1], ['kg', 1000]],
      [['ms', 1], ['s', 1000], ['min', 60000]],
      [['ml', 1], ['l', 1000]],
      [['tokens', 1], ['stamps', 7], ['chips', 13]],
    ],
    output: ['total (integer)', 'rows (integer)'],
    example: { total: 1, rows: 1 },
    title: kind => `Normalize and sum ${kind} records`,
    instructions(kind, index) {
      const [[base], ...conversions] = this.units[index];
      const rates = conversions.map(([unit, factor]) => `1 ${unit} = ${factor} ${base}`).join('; ');
      return `Combine the direct data/part-*.csv files. Skip headers and sum amount for rows whose status is exactly posted. Convert each amount to ${base} using these task-specific equivalences: ${rates}. Report the total in ${base} and the count of posted rows.`;
    },
    fixtures(_kind, random, index) {
      const units = this.units[index].map(([unit]) => unit);
      const fixtures = {};
      for (const [position, shard] of shards.entries()) {
        const unit = units[position % units.length];
        const next = units[(position + 1) % units.length];
        fixtures[`data/part-${shard}.csv`] = 'amount,unit,status\n' +
          `${random(2, 39)},${unit},posted\n${random(1, 23)},${next},posted\n` +
          `${random(30, 89)},${next},pending\n`;
      }
      fixtures['data/part-older.csv.bak'] = `amount,unit,status\n999,${units[0]},posted\n`;
      fixtures['data/archive/part-east.csv'] = `amount,unit,status\n888,${units[0]},posted\n`;
      return fixtures;
    },
    solve(_kind, fixtures, index) {
      const factors = Object.fromEntries(this.units[index]);
      let total = 0;
      let rows = 0;
      for (const [, content] of entriesMatching(fixtures, /^data\/part-[^/]+\.csv$/)) {
        for (const line of lines(content).slice(1)) {
          const [amount, unit, status] = line.split(',');
          if (status === 'posted') {
            total += Number(amount) * factors[unit];
            rows++;
          }
        }
      }
      return { total, rows };
    },
  },
  trace: {
    variants: ['mist', 'kelp', 'silt', 'fern'],
    output: ['definedIn (relative file path)', 'usedBy (array of relative file paths)'],
    example: { definedIn: 'app/a.mjs', usedBy: ['app/b.mjs'] },
    title: name => `Trace the ${name} handler registration`,
    instructions: name =>
      `Start from the "${name}" alias in app/routes.json. Find the direct app/*.mjs file that registers the exact handler ID mapped to that alias with register("ID"). Find the direct app/*.mjs files that use the same exact ID with invoke("ID"). Ignore comments and longer IDs. List each caller path once in ascending lexicographic order.`,
    fixtures(name, random, index) {
      const handler = `${name}-${random(210, 890)}`;
      const preview = `${handler}-preview`;
      const [owner, first, second, other] = shards.map((_, i) => shards[(i + index) % shards.length]);
      return {
        'app/routes.json': JSON.stringify({ [name]: handler, [`${name}-test`]: preview }, null, 2) + '\n',
        [`app/${owner}.mjs`]: `register("${handler}");\n`,
        [`app/${first}.mjs`]: `invoke("${handler}");\ninvoke("${handler}");\n`,
        [`app/${second}.mjs`]: `invoke("${preview}");\ninvoke("${handler}");\n`,
        [`app/${other}.mjs`]: `// invoke("${handler}");\ninvoke("${preview}");\n`,
        'app/preview.mjs': `register("${preview}");\n`,
        'app/archive/old.mjs': `invoke("${handler}");\n`,
      };
    },
    solve(name, fixtures) {
      const handler = JSON.parse(fixtures['app/routes.json'])[name];
      let definedIn;
      const usedBy = [];
      for (const [path, content] of entriesMatching(fixtures, /^app\/[^/]+\.mjs$/)) {
        const statements = lines(content);
        if (statements.includes(`register("${handler}");`)) definedIn = path;
        if (statements.includes(`invoke("${handler}");`)) usedBy.push(path);
      }
      return { definedIn, usedBy: usedBy.sort() };
    },
  },
  index: {
    variants: ['samples', 'tiles', 'labels', 'probes'],
    output: ['missing (array of IDs)', 'unindexed (array of IDs)', 'mismatched (array of IDs)'],
    example: { missing: ['agate'], unindexed: ['birch'], mismatched: ['chalk'] },
    title: folder => `Reconcile the ${folder} index with its records`,
    instructions: folder =>
      `Compare ${folder}/index.csv (id,revision) with the direct ${folder}/records/*.rec files. The filename without .rec is the ID, and the revision is on the revision= line. Report indexed IDs without a file as missing, file IDs absent from the index as unindexed, and IDs present on both sides with unequal revisions as mismatched. Ignore nested and backup files. Sort each array in ascending lexicographic order by ID.`,
    fixtures(folder, random, index) {
      const names = ['flint', 'dune', 'moss', 'plume', 'reed', 'tarn', 'sedge', 'rill'];
      const [sameA, missingA, changedA, extraA, sameB, missingB, changedB, extraB] =
        names.map((_, i) => names[(i + index) % names.length]);
      const indexed = [sameA, missingA, changedA, sameB, missingB, changedB];
      const revisions = Object.fromEntries(names.map(name => [name, random(1, 40)]));
      const fixtures = {
        [`${folder}/index.csv`]: 'id,revision\n' +
          indexed.map(id => `${id},${revisions[id]}\n`).join(''),
      };
      for (const id of [sameA, extraA, changedA, sameB, extraB, changedB]) {
        const revision = revisions[id] + Number(id === changedA || id === changedB);
        fixtures[`${folder}/records/${id}.rec`] = `# revision=99\nrevision=${revision}\n`;
      }
      fixtures[`${folder}/records/archive/${missingA}.rec`] = `revision=${revisions[missingA]}\n`;
      fixtures[`${folder}/records/${missingB}.rec.bak`] = `revision=${revisions[missingB]}\n`;
      return fixtures;
    },
    solve(folder, fixtures) {
      const indexed = new Map(lines(fixtures[`${folder}/index.csv`]).slice(1).map(line => line.split(',')));
      const records = new Map();
      for (const [path, content] of entriesMatching(fixtures, new RegExp(`^${folder}/records/[^/]+\\.rec$`))) {
        const id = path.split('/').at(-1).slice(0, -4);
        records.set(id, lines(content).find(line => line.startsWith('revision=')).slice('revision='.length));
      }
      return {
        missing: [...indexed.keys()].filter(id => !records.has(id)).sort(),
        unindexed: [...records.keys()].filter(id => !indexed.has(id)).sort(),
        mismatched: [...indexed.keys()].filter(id => records.has(id) && indexed.get(id) !== records.get(id)).sort(),
      };
    },
  },
};

export const taskIds = Object.entries(families).flatMap(([family, { variants }]) =>
  variants.map((variant, index) => `ag-${family}-0${index + 1}-${variant}`));

export function recomputeExpected(id, fixtures) {
  const [, family, number, variant] = id.split('-');
  return families[family].solve(variant, fixtures, Number(number) - 1);
}

function build() {
  const random = seededRandom();
  mkdirSync('catalog', { recursive: true });
  for (const id of taskIds) {
    const [, family, number, variant] = id.split('-');
    const index = Number(number) - 1;
    const spec = families[family];
    const fixtures = spec.fixtures(variant, random, index);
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
