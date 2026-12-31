// A small data grammar for rule files. Never interpret YAML types, tags,
// references or arbitrary regexes. Unknown options are reported to the writer.
function invalid(reason) {
  throw new Error('Custom rules — ' + reason);
}

function atom(value) {
  const s = value.trim();
  if (s.startsWith('"')) {
    try { return JSON.parse(s); } catch (_) { invalid('invalid double-quoted string'); }
  }
  if (s.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(s)) invalid('invalid single-quoted string');
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^[!&*|>{]/.test(s)) invalid('unsupported YAML construct');
  if (s === 'true' || s === 'false') return s === 'true';
  if (/^\d+$/.test(s)) return Number(s);
  return s;
}

function splitOutside(value, delimiter) {
  const parts = [];
  let quote = '', start = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && (!i || /[\s[:,]/.test(value[i - 1]))) quote = c;
    else if (c === delimiter && (c !== '#' || !i || /\s/.test(value[i - 1]))) {
      parts.push(value.slice(start, i));
      start = i + 1;
      if (c === '#') return parts;
    }
  }
  if (quote) invalid('unclosed quote');
  parts.push(value.slice(start));
  return parts;
}

function pair(map, key, value) {
  if (!key || typeof key !== 'string' || Object.prototype.hasOwnProperty.call(map, key)) invalid('invalid or duplicate key');
  map[key] = value;
}

function yaml(source) {
  const list = [];
  let rule = Object.create(null), group = '';
  function finish() {
    if (Object.keys(rule).length) list.push(rule);
    rule = Object.create(null);
    group = '';
  }
  for (const row of source.split(/\r?\n/)) {
    const content = splitOutside(row, '#')[0].trim();
    if (!content) continue;
    if (content === '---' || content === '...') { finish(); continue; }
    if (group === 'tokens' && /^- +/.test(content)) {
      rule.tokens.push(atom(content.slice(2)));
      continue;
    }
    const [key, ...tail] = splitOutside(content, ':');
    if (!tail.length) invalid('expected a key and value');
    const value = tail.join(':').trim();
    if (/^\s/.test(row)) {
      if (group !== 'swap') invalid('unexpected indentation');
      pair(rule.swap, atom(key), atom(value));
      continue;
    }
    group = '';
    if (!value && (key === 'tokens' || key === 'swap')) {
      group = key;
      pair(rule, key, key === 'tokens' ? [] : Object.create(null));
    } else if (key === 'tokens' && value.startsWith('[') && value.endsWith(']')) {
      pair(rule, key, splitOutside(value.slice(1, -1), ',').map(atom));
    } else pair(rule, key.trim(), atom(value));
  }
  finish();
  return list;
}

const allWords = new Set(['\\w+', '\\b\\w+\\b', '[^\\s.!?]+']);
const types = ['existence', 'substitution', 'repetition'];
const keys = new Set(['extends', 'name', 'message', 'level', 'ignorecase', 'matchcase', 'alpha', 'max', 'tokens', 'swap', 'nonword', 'scope']);

export function compileRules(config) {
  if (!config) return [];
  if (typeof config !== 'string' || config.length > 16384) invalid('use at most 16 KiB of JSON or YAML');
  const s = config.trim();
  const raw = /^[\[{]/.test(s) ? JSON.parse(s) : yaml(s);
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length > 16) invalid('at most 16 rules');
  let count = 0;
  return list.map(rule => {
    if (!rule || !types.includes(rule.extends)) invalid('expected existence, substitution or repetition');
    for (const k of Object.keys(rule)) if (!keys.has(k)) invalid('unsupported option ' + k);
    for (const k of ['ignorecase', 'matchcase', 'alpha', 'nonword']) {
      if (k in rule && typeof rule[k] !== 'boolean') invalid(k + ' must be boolean');
    }
    for (const k of ['message', 'name']) {
      if (k in rule && (typeof rule[k] !== 'string' || rule[k].length > 256)) invalid('invalid ' + k);
    }
    if ('scope' in rule && rule.scope !== 'text') invalid('only text scope is supported');
    if ('level' in rule && !['suggestion', 'warning', 'error'].includes(rule.level)) invalid('invalid level');
    const max = rule.max === undefined ? 0 : rule.max;
    if (!Number.isInteger(max) || max < 0 || max > 100) invalid('invalid max');
    const rep = rule.extends === 'repetition', sub = rule.extends === 'substitution';
    if (sub && (!rule.swap || typeof rule.swap !== 'object' || Array.isArray(rule.swap))) invalid('expected a swap map');
    const tokens = sub ? Object.keys(rule.swap) : (rule.tokens || (rep ? ['\\w+'] : null));
    if (!Array.isArray(tokens) || !tokens.length || (count += tokens.length) > 64) invalid('supply 1–64 tokens total');
    const terms = new Map();
    let wildcard = false;
    for (const token of tokens) {
      if (rep && allWords.has(token)) { wildcard = true; continue; }
      if (typeof token !== 'string' || !token.trim() || token.length > 96 || /[\\^$*?{}()[\]|\r\n]|\+\+/.test(token)) {
        invalid('use short literal tokens, not regular expressions');
      }
      if (rep && /\s/.test(token)) invalid('repetition expects single words');
      const value = sub ? rule.swap[token] : null;
      if (sub && (typeof value !== 'string' || value.length > 128 || /[|\r\n]/.test(value))) invalid('expected one literal replacement');
      pairTerm(terms, rule.ignorecase ? token.toLowerCase() : token, value);
    }
    if (rep) return {rule, terms, pattern:null, max, wildcard};
    // Keep the exact spelling for Unicode matching. For substitutions the
    // participating capture identifies the replacement even when Unicode
    // case folding differs from lowercasing (for example Greek final sigma).
    const ordered = tokens.slice().sort((a, b) => b.length - a.length);
    const replacements = sub ? ordered.map(term => rule.swap[term]) : null;
    const literals = ordered.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    // Check boundaries as part of matching. Post-filtering a greedy match
    // loses "foo" in "foo barge" and "bar" in "xfoo bar". Consume the
    // prefix separately to avoid UTF-16 lookbehind at an astral letter.
    const body = sub ? '(?:(' + literals.join(')|(') + '))' : '(' + literals.join('|') + ')';
    const pattern = new RegExp(rule.nonword ? body :
      '(?:^|[^\\p{L}\\p{M}\\p{N}_])' + body + '(?![\\p{L}\\p{M}\\p{N}_])', rule.ignorecase ? 'giu' : 'gu');
    return {rule, terms, pattern, max, wildcard, replacements};
  });
}

function pairTerm(map, key, value) {
  if (map.has(key)) invalid('duplicate token');
  map.set(key, value);
}

export function matchCase(source, replacement) {
  if (!replacement) return replacement;
  if (source === source.toUpperCase()) return replacement.toUpperCase();
  return /^[A-Z]/.test(source) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
}

function message(rule, found, replacement) {
  if (!rule.message) {
    if (replacement !== null) return 'Replace “' + found + '” with “' + replacement + '”.';
    return rule.extends === 'repetition' ? 'Repeated word.' : 'Review “' + found + '”.';
  }
  const fields = replacement === null ? [found] : [replacement, found];
  let i = 0;
  return rule.message.replace(/%s/g, () => fields[i++] || '');
}

export function checkRules(compiled, span, words, emit) {
  for (const {rule, terms, pattern, max, wildcard, replacements} of compiled) {
    function report(start, end, found, replacement = null) {
      if (rule.matchcase && replacement) replacement = matchCase(found, replacement);
      if (replacement === found) return;
      emit('custom', start, end, message(rule, found, replacement), replacement, rule.level, rule.name);
    }
    if (!pattern) {
      let last = null, end = -1, repeats = 0;
      for (const w of words) {
        const key = rule.ignorecase ? w.lower : w.value;
        repeats = key === last && /^\s+$/.test(span.text.slice(end - span.start, w.start - span.start)) ? repeats + 1 : 0;
        if (repeats > max && (wildcard || terms.has(key)) && (!rule.alpha || /^[\p{L}\p{N}]+$/u.test(key))) {
          report(w.start, w.end, w.value);
        }
        last = key;
        end = w.end;
      }
    } else {
      pattern.lastIndex = 0;
      for (let m; (m = pattern.exec(span.text)); ) {
        const end = span.start + pattern.lastIndex;
        let group = 1;
        while (group < m.length && m[group] === undefined) group++;
        report(end - m[group].length, end, m[group], replacements ? replacements[group - 1] : null);
      }
    }
  }
}
