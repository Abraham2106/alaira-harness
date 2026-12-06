import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function seededRandom(id) {
  let state = createHash('sha256').update('agent-v1-mid').update(id).digest().readUInt32LE() || 1;
  return (min, max) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return min + (state >>> 0) % (max - min + 1);
  };
}

const sequence = count => Array.from({ length: count }, (_, index) => index);
const pad = number => String(number).padStart(2, '0');
const lines = content => content.trimEnd().split('\n');
const serialize = rows => rows.join('\n') + '\n';
const pick = (random, items) => items[random(0, items.length - 1)];

function shuffle(random, items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = random(0, index);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

const regions = ['alder', 'birch', 'cedar', 'hazel', 'maple', 'oak', 'willow'];
const regionsFor = index => regions.slice(0, 6 + index % 2);
const excludedRegion = index => regions[index % regionsFor(index).length];
const batches = ['retail', 'wholesale', 'transfer'];
const sum = {
  variants: ['dispatch', 'render', 'ingest', 'export', 'relay', 'index', 'review', 'archive'],
  title: operation => `Reconcile ${operation} quantities across shards`,
  output: batches.map(batch => `${batch} (integer)`),
  example: { retail: 13, wholesale: -2, transfer: 10 },
  instructions(operation, index) {
    return `Read the CSV files recursively under shards/. Ignore shards/${excludedRegion(index)}/ and all files whose names end in -shadow.csv. Each file has a header. Among remaining rows with the same exact record_id, retain only the row with the latest date (YYYY-MM-DD); copies tied on that date are identical and count once. Then retain only winners with operation exactly ${operation} and state exactly posted. Use shards/units/factors.tsv to convert each signed quantity by multiplying it by the integer factor for its exact unit. Sum converted quantities separately by the winning row's batch (retail, wholesale, transfer). All comparisons are case-sensitive. The date column alone determines recency.`;
  },
  fixtures(operation, random, index) {
    const activeRegions = regionsFor(index);
    const fileCount = 55 + index * 4;
    const paths = activeRegions.flatMap((region, regionIndex) => {
      const count = Math.floor(fileCount / activeRegions.length) +
        Number(regionIndex < fileCount % activeRegions.length);
      return sequence(count).map(day =>
        `shards/${region}/day-${pad(day + 1)}${day % 9 === 3 ? '-shadow' : ''}.csv`);
    });
    const rowCount = Math.min(12 + index * 2, 25);
    const slots = paths.flatMap((_, file) => sequence(rowCount).map(row => ({ file, row })));
    const rows = paths.map(() => Array(rowCount));
    const units = ['unit', 'bundle', 'crate', 'pallet', 'lot'];
    const factors = units.map((unit, i) => [unit, i === 0 ? 1 : 10 * i + random(1, 9)]);
    const order = shuffle(random, slots);
    for (let start = 0, id = 1; start < order.length; id++) {
      const group = order.slice(start, start + random(2, 5));
      const dates = shuffle(random, ['2025-02-03', '2025-03-17', '2025-07-24', '2025-10-08', '2025-12-15']);
      let previous;
      for (const [i, { file, row }] of group.entries()) {
        const record = [
          `rec-${id.toString(36).padStart(4, '0')}`, dates[i],
          pick(random, [operation, operation, operation, operation.toUpperCase(), operation + '-preview']),
          pick(random, ['posted', 'posted', 'pending', 'void']),
          pick(random, batches), random(-120, 180), pick(random, units),
        ].join(',');
        rows[file][row] = i > 0 && random(0, 5) === 0 ? previous : record;
        previous = rows[file][row];
      }
      start += group.length;
    }
    return {
      ...Object.fromEntries(paths.map((path, i) => [path,
        serialize(['record_id,date,operation,state,batch,quantity,unit', ...rows[i]])])),
      'shards/units/factors.tsv': serialize(['unit\tfactor', ...factors.map(row => row.join('\t'))]),
    };
  },
  solve(operation, fixtures, index) {
    const factors = new Map(lines(fixtures['shards/units/factors.tsv']).slice(1).map(line => line.split('\t')));
    const winners = new Map();
    for (const [path, content] of Object.entries(fixtures)) {
      if (!path.startsWith('shards/') || !path.endsWith('.csv') ||
          path.endsWith('-shadow.csv') || path.split('/')[1] === excludedRegion(index)) continue;
      for (const line of lines(content).slice(1)) {
        const [id, date, op, state, batch, quantity, unit] = line.split(',');
        if (!winners.has(id) || date > winners.get(id).date) {
          winners.set(id, { date, op, state, batch, quantity, unit });
        }
      }
    }
    const totals = Object.fromEntries(batches.map(batch => [batch, 0]));
    for (const { op, state, batch, quantity, unit } of winners.values()) {
      if (op === operation && state === 'posted') totals[batch] += Number(quantity) * Number(factors.get(unit));
    }
    return totals;
  },
};

const specs = new Map(sum.variants.map((variant, index) =>
  [`am-sum-${pad(index + 1)}-${variant}`, { spec: sum, variant, index }]));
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
