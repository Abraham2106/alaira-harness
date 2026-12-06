import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function seededRandom(id) {
  let state = createHash('sha256').update('agent-v1-xl').update(id).digest().readUInt32LE() || 1;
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

const regions = ['alder', 'birch', 'cedar', 'hazel', 'maple'];
const excludedRegion = index => regions[index % regions.length];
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
    const paths = regions.flatMap(region => sequence(2).flatMap(week =>
      sequence(12 + index).map(day => `shards/${region}/week-${pad(week + 1)}/day-${pad(day + 1)}${day % 9 === 3 ? '-shadow' : ''}.csv`)));
    const rowCount = 24 + index * 5;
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

const settings = ['workers', 'timeout', 'buffer', 'retries', 'quota'];
const entry = 'settings/hosts/heron.conf';
const hop = {
  variants: ['canary', 'stage', 'pilot', 'preview', 'shadow', 'release', 'edge', 'stable'],
  title: environment => `Resolve the ${environment} host through its configuration graph`,
  output: [...settings.map(key => `${key} (string)`), 'longest (integer)'],
  example: { workers: '4', timeout: 'CYCLE', buffer: 'unset', retries: '2', quota: '50', longest: 3 },
  instructions(environment) {
    return `Read configuration files under settings/. Resolve workers, timeout, buffer, retries and quota in ${entry} for the environment ${environment}. Each file is one profile. For the requested key, use its exact assignment in [${environment}] if present, otherwise use its assignment in [base]. Ignore other sections and lines starting with #. A plain value, including unset, ends resolution and is returned as a string. An alias: KEY continues at KEY in the current file; include: PATH continues at the same key in the fixture-root-relative PATH; inherit: PROFILE continues at the same key in settings/profiles/PROFILE.conf. If neither applicable section assigns the key, return "unset". Start each lookup independently with zero hops and count one hop per followed directive. If a directive returns to a (file, key) pair already visited in that lookup, count that directive and stop with "CYCLE". Report the maximum hop count across all five lookups, including cyclic lookups. Names and values are case-sensitive.`;
  },
  fixtures(environment, random, index) {
    const lengths = shuffle(random, [10, 11, 12, 13, 14 + index % 4]);
    const profiles = shuffle(random, sequence(lengths.reduce((a, b) => a + b) - 5).map(i => `p-${pad(i + 1)}`));
    const profilePath = profile => `settings/profiles/${profile}.conf`;
    const files = new Map([[entry, []]]);
    const cyclic = new Set(shuffle(random, settings).slice(0, 1 + index % 2));
    const unset = pick(random, settings.filter(key => !cyclic.has(key)));
    for (const [lane, key] of settings.entries()) {
      const chain = [entry, ...profiles.splice(0, lengths[lane] - 1).map(profilePath)];
      const renameAt = random(2, chain.length - 2);
      const randomSuffix = random(10, 99);
      const keys = chain.map((_, i) => i < renameAt ? key : `slot_${lane}_${randomSuffix}`);
      for (const [i, path] of chain.entries()) {
        const current = keys[i];
        const rows = files.get(path) ?? [];
        if (i + 1 < chain.length) {
          const target = chain[i + 1];
          const directive = random(0, 1) ? `include: ${target}` : `inherit: ${target.split('/').at(-1).slice(0, -5)}`;
          if (current === keys[i + 1]) {
            rows.push([current, directive]);
          } else {
            rows.push([current, `alias: ${keys[i + 1]}`], [keys[i + 1], directive]);
          }
        } else if (cyclic.has(key)) {
          // Revisit an incoming key chosen from the chain, counting the closing edge.
          const targetIndex = renameAt - 1;
          rows.push([current, `include: ${chain[targetIndex]}`]);
        } else {
          rows.push([current, key === unset ? 'unset' : String(random(2, 980))]);
        }
        files.set(path, rows);
      }
    }
    // Mix effective rows with settings for alternate environments and unused keys.
    return Object.fromEntries(shuffle(random, [...files]).map(([path, rows]) => {
      const base = [];
      const override = [];
      const other = [];
      const occupied = new Set(rows.map(([key]) => key));
      const decoy = () => pick(random, ['unset', String(random(1, 999)), `include: ${pick(random, [...files.keys()])}`]);
      for (const [key, value] of rows) {
        if (random(0, 2)) {
          base.push([key, decoy()]);
          override.push([key, value]);
        } else {
          base.push([key, value]);
        }
        other.push([key, decoy()]);
      }
      for (const key of shuffle(random, settings).filter(key => !occupied.has(key))) {
        base.push([key, decoy()]);
        if (random(0, 1)) override.push([key, decoy()]);
        other.push([key, decoy()]);
      }
      const sections = [['base', base], [environment, override], ['offline', other]];
      return [path, serialize(shuffle(random, sections).flatMap(([section, items]) =>
        [`[${section}]`, '# profile assignments', ...shuffle(random, items).map(pair => pair.join(' = ')), '']))];
    }));
  },
  solve(environment, fixtures) {
    const profiles = new Map(Object.entries(fixtures).map(([path, content]) => {
      const sections = new Map();
      let section;
      for (const line of lines(content)) {
        if (line.startsWith('[')) {
          section = new Map();
          sections.set(line.slice(1, -1), section);
        } else if (line && !line.startsWith('#')) {
          const [key, value] = line.split(' = ');
          section.set(key, value);
        }
      }
      return [path, sections];
    }));
    const answer = {};
    let longest = 0;
    for (const setting of settings) {
      const visited = new Set();
      let path = entry;
      let key = setting;
      let count = 0;
      let value = 'CYCLE';
      while (!visited.has(`${path}#${key}`)) {
        visited.add(`${path}#${key}`);
        const sections = profiles.get(path);
        const assignment = sections.get(environment).get(key) ?? sections.get('base').get(key) ?? 'unset';
        const [directive, target] = assignment.split(': ');
        if (target === undefined) {
          value = assignment;
          break;
        }
        if (directive === 'alias') key = target;
        else path = directive === 'inherit' ? `settings/profiles/${target}.conf` : target;
        count++;
      }
      answer[setting] = value;
      longest = Math.max(longest, count);
    }
    return { ...answer, longest };
  },
};

const xref = {
  variants: ['orchard', 'quarry', 'harbor', 'circuit', 'grove', 'summit', 'estuary', 'foundry'],
  title: name => `Find unused exported functions in ${name}`,
  output: ['unused (array of strings sorted lexicographically by full path#name)', 'count (integer)'],
  example: { unused: ['code/core/example.js#parse'], count: 1 },
  instructions() {
    return 'Read the synthetic JavaScript modules under code/. Ignore code/tests/ and code/vendor/ completely. Find every exported function definition with no live call anywhere in the remaining modules. A bare call resolves first to an exact local function name or to the exact local binding of a named import. Import and re-export sources are fixture-root-relative. A named re-export forwards to the exact named export in its source module, possibly through other re-exports. Re-exports, imports and declarations alone do not count as calls. Ignore names in // line comments, /* block comments */ and single- or double-quoted strings except when reading the source path of an import or re-export. Treat every actual bare call in the remaining modules as live. Return each unused definition as its fixture-root-relative path, followed by # and its original declared name. Sort the full strings in ascending ASCII order.';
  },
  fixtures(name, random, index) {
    const fixtures = {};
    const symbols = ['parse', 'parseAll', 'parse_all', 'merge', 'mergeAll', 'merge_all'];
    const moduleCount = 18 + index;
    const definitions = Array.from({ length: moduleCount }, (_, module) => {
      const path = `code/core/${name}-${pad(module + 1)}.js`;
      const names = shuffle(random, symbols).slice(0, 4);
      const localCall = pick(random, names);
      fixtures[path] = serialize([...names.map(symbol => `export function ${symbol}() {}`), `${localCall}();`]);
      return names.map(symbol => ({ path, symbol, local: symbol === localCall }));
    }).flat();
    const exports = shuffle(random, definitions);
    for (const [i, definition] of exports.entries()) {
      definition.route = [{ path: definition.path, symbol: definition.symbol }];
      for (let layer = 0; layer < 3; layer++) {
        const path = `code/api/layer-${layer}/group-${pad(Math.floor(i / 7) + 1)}.js`;
        const symbol = `${definition.symbol}${pad((i * 37 + layer * 11) % 101)}`;
        const source = definition.route.at(-1);
        fixtures[path] = (fixtures[path] ?? '') + `export { ${source.symbol} as ${symbol} } from "${source.path}";\n`;
        definition.route.push({ path, symbol });
      }
    }
    const candidates = shuffle(random, definitions.filter(definition => !definition.local));
    const unused = new Set(candidates.slice(0, 5 + index % 4));
    for (const [i, groupStart] of sequence(Math.ceil(exports.length / 5)).map(i => [i, i * 5])) {
      const group = exports.slice(groupStart, groupStart + 5);
      const imports = [];
      const statements = [];
      const excludedCalls = [];
      for (const [position, definition] of group.entries()) {
        const { path, symbol } = pick(random, definition.route);
        const binding = `${pick(random, symbols)}${position}`;
        imports.push(`import { ${symbol} as ${binding} } from "${path}";`);
        statements.push(`const sample${position} = "${binding}(); // example";`,
          `/* usage example\n${binding}();\n*/`, `// ${binding}();`);
        if (!unused.has(definition)) statements.push(`${binding}();`);
        excludedCalls.push(`${binding}();`);
      }
      const file = `consumer-${pad(i + 1)}.js`;
      fixtures[`code/app/${file}`] = serialize([...shuffle(random, imports), ...shuffle(random, statements)]);
      if (group.some(definition => unused.has(definition))) {
        const folder = i % 2 ? 'tests' : 'vendor';
        fixtures[`code/${folder}/${file}`] = serialize([...imports, ...excludedCalls]);
      }
    }
    return Object.fromEntries(shuffle(random, Object.entries(fixtures)));
  },
  solve(_name, fixtures) {
    const modules = new Map();
    const unused = new Set();
    for (const [path, content] of Object.entries(fixtures)) {
      if (!path.startsWith('code/') || /^code\/(tests|vendor)\//.test(path)) continue;
      // Tokenize before matching so comment markers inside strings stay literal.
      const tokens = content.match(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"[^"\n]*"|'[^'\n]*'|\w+|[^\s]/g)
        .filter(token => !token.startsWith('//') && !token.startsWith('/*'));
      const exported = new Map();
      const bindings = new Map();
      const calls = [];
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (token === 'export' && tokens[i + 1] === 'function') {
          const symbol = tokens[i + 2];
          const id = `${path}#${symbol}`;
          exported.set(symbol, id);
          bindings.set(symbol, id);
          unused.add(id);
          i += 6;
        } else if (token === 'import' || token === 'export') {
          const symbol = tokens[i + 2];
          const alias = tokens[i + 4];
          const source = tokens[i + 7].slice(1, -1);
          (token === 'import' ? bindings : exported).set(alias, { path: source, symbol });
          i += 8;
        } else if (/^[a-zA-Z_]\w*$/.test(token) && tokens[i + 1] === '(') {
          calls.push(token);
        }
      }
      modules.set(path, { exported, bindings, calls });
    }
    for (const { bindings, calls } of modules.values()) {
      for (const call of calls) {
        let target = bindings.get(call);
        while (typeof target === 'object') {
          target = modules.get(target.path).exported.get(target.symbol);
        }
        unused.delete(target);
      }
    }
    return { unused: [...unused].sort(), count: unused.size };
  },
};

const specs = new Map(Object.entries({ sum, hop, xref }).flatMap(([family, spec]) =>
  spec.variants.map((variant, index) => [`ax-${family}-${pad(index + 1)}-${variant}`, { spec, variant, index }])));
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
