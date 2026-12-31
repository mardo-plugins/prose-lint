// The scanner never normalizes its input. All indices are half-open UTF-16
// code-unit ranges, as used by Mardo, including both halves of a CRLF.
export function* lines(text, from = 0) {
  while (from < text.length) {
    const lf = text.indexOf('\n', from);
    const next = lf < 0 ? text.length : lf + 1;
    let end = lf < 0 ? next : lf;
    if (text[end - 1] === '\r') end--;
    yield {start: from, end, next, text: text.slice(from, end)};
    from = next;
  }
}

export function frontmatterEnd(text) {
  const open = /^\uFEFF?---[ \t]*\r?\n/.exec(text);
  if (!open) return 0;
  const close = /^(?:---|\.\.\.)[ \t]*\r?$/gm;
  close.lastIndex = open[0].length;
  const match = close.exec(text);
  if (!match) return 0;
  // Two thematic breaks enclosing ordinary prose aren't a metadata block.
  const body = text.slice(open[0].length, match.index);
  if (body.trim() && !/^(?:[^:\r\n]+:|[ \t]*(?:#|[{[]|-[ \t]))/m.test(body)) return 0;
  return Math.min(text.length, close.lastIndex + 1);
}

function escaped(text, pos) {
  let n = 0;
  while (pos > 0 && text[--pos] === '\\') n++;
  return (n & 1) !== 0;
}

function tagEnd(text, start) {
  if (text.startsWith('<!--', start)) {
    const end = text.indexOf('-->', start + 4);
    return end < 0 ? text.length : end + 3;
  }
  const match = /^<\/?([a-z][\w:-]*|![A-Z]+)(?=[\s/>])/i.exec(text.slice(start, start + 256));
  if (!match) return 0;
  let quote = '';
  for (let i = start + match[0].length; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '<') break;
    else if (c === '>') {
      if (/^(pre|code|kbd|script|style|textarea|samp)$/i.test(match[1]) &&
          text[start + 1] !== '/' && text[i - 1] !== '/') {
        const close = /<\/(pre|code|kbd|script|style|textarea|samp)\s*>/ig;
        close.lastIndex = i + 1;
        for (let m; (m = close.exec(text)); ) {
          if (m[1].toLowerCase() === match[1].toLowerCase()) return close.lastIndex;
        }
        return text.length;
      }
      return i + 1;
    }
  }
  return 0;
}

function destinationEnd(text, start, unmatched) {
  if (unmatched.has(start)) return 0;
  const stack = [start];
  let quote = '';
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\n' && /^\r?\n/.test(text.slice(i + 1, i + 3))) break;
    if (c === '\\') i++;
    else if (quote) {
      if (quote === c) quote = '';
    } else if ((c === '"' || c === "'") && /\s/.test(text[i - 1])) quote = c;
    else if (c === '<') quote = '>';
    else if (c === '(') stack.push(i);
    else if (c === ')') {
      stack.pop();
      if (!stack.length) return i + 1;
    }
  }
  // In a damaged paragraph, don't rescan the same suffix for each open
  // destination. Balanced inner links are still processed normally.
  for (const pos of stack) if (text[pos - 1] === ']') unmatched.add(pos);
  return 0;
}

// Pandoc permits a prefix, suppressed authors (-@key), and several locators
// inside one bracket pair. Keep the entire citation verbatim, including quotes.
function citationEnd(text, start, unmatched) {
  if (unmatched.has(start)) return 0;
  const stack = [start];
  let cited = false;
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\n' && /^\r?\n/.test(text.slice(i + 1, i + 3))) break;
    if (c === '\\') i++;
    else if (c === '[') {
      if (!cited) return 0; // Let the scanner handle the inner bracket independently.
      stack.push(i);
    } else if (c === ']') {
      stack.pop();
      // Leave ]( available to the Markdown destination scanner.
      if (!stack.length) return cited ? (text[i + 1] === '(' ? i : i + 1) : 0;
    } else if (c === '@' && /[\s[;(-]/.test(text[i - 1]) && /^[\p{L}\p{N}_{]/u.test(text.slice(i + 1, i + 3))) {
      cited = true;
    }
  }
  for (const pos of stack) unmatched.add(pos);
  return 0;
}

function urlEnd(token, start, before) {
  let n = token.length;
  if (before === "'" || before === '‘') {
    const quote = token.search(/['’](?=$|[.,;:!?)…—–-])/);
    if (quote >= 0) n = quote;
  }
  // Paired curly quotes can belong to a URL path. An unmatched closing
  // quote ends the surrounding speech, even if a dash immediately follows.
  let depth = 0, quotes = 0;
  for (let i = 0; i < n; i++) {
    if (token[i] === '(') depth++;
    else if (token[i] === ')' && --depth < 0) { n = i; break; }
    else if (token[i] === '“') quotes++;
    else if (token[i] === '”' && --quotes < 0) { n = i; break; }
  }
  while (n && /[.,;:!?'’]/.test(token[n - 1])) {
    if (token.endsWith('...', n)) break;
    n--;
  }
  return start + n;
}

function isSeparator(line) {
  const s = line.trim();
  if (/^(?:-(?:[ \t]*-){2,}|\*(?:[ \t]*\*){2,}|_(?:[ \t]*_){2,})$/.test(s)) return true;
  if (!s.includes('|') || /[^|: \t-]/.test(s)) return false;
  return s.replace(/^\||\|$/g, '').split('|').every(cell => /^:?-+:?$/.test(cell.trim()));
}

// Each quote consumes its own optional space. Repeated optional spaces at
// adjacent levels must never be re-partitioned by regexp backtracking.
function bodyOf(line) {
  if (!line.includes('>')) return line;
  const quote = / {0,3}>[ \t]?/y;
  let at = 0;
  while (quote.test(line)) at = quote.lastIndex;
  return line.slice(at);
}

function fenceMarker(line) {
  if (!line.includes('```') && !line.includes('~~~')) return null;
  const container = / {0,3}(?:>[ \t]?|(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX-]\][ \t]+)?)/y;
  const marker = / {0,3}(`{3,}|~{3,})/y;
  while (container.test(line)) marker.lastIndex = container.lastIndex;
  const m = marker.exec(line);
  if (!m || (m[1][0] === '`' && line.includes('`', marker.lastIndex))) return null;
  return {run:m[1],indent:m.index};
}

// Pair runs once per paragraph. Unmatched runs of many different widths
// used to search the entire remaining manuscript once per distinct width.
function tickPairs(text, from) {
  const pairs = new Map(), previous = new Map();
  for (const line of lines(text,from)) {
    if (!line.text.trim() || fenceMarker(line.text)) {
      previous.clear();
      continue;
    }
    if (!line.text.includes('`')) continue;
    for (const m of line.text.matchAll(/`+/g)) {
      const pos = line.start + m.index, width = m[0].length;
      const earlier = previous.get(width);
      if (earlier !== undefined) pairs.set(earlier,pos+width);
      previous.set(width,pos);
      if (width > 1 && escaped(text,pos)) previous.set(width-1,pos+1);
    }
  }
  return pairs;
}

function crossesFence(text, start, end) {
  for (const line of lines(text,start)) {
    if (line.start >= end) break;
    if (line.start !== start && fenceMarker(line.text)) return true;
  }
  return false;
}

function mathEnd(text, start, marker, lineEnd) {
  const padded = marker === '$' && /\s/.test(text[start + 1]);
  let i = start + marker.length;
  while ((i = text.indexOf(marker, i)) >= 0) {
    if (!escaped(text, i)) {
      if (i > lineEnd && crossesFence(text,start,i)) return 0;
      if (marker === '$') {
        // Consecutive formulas can share a boundary ($x$$y$). A soft
        // wrap is legal within a formula, a new paragraph or fence is not.
        if (padded !== /\s/.test(text[i - 1]) || /\d/.test(text[i + 1])) return 0;
        if (i > lineEnd && /\n[ \t]*\r?\n/.test(text.slice(start,i))) return 0;
      }
      return i + marker.length;
    }
    i += marker.length;
  }
  return 0;
}

export function protectedRanges(text) {
  const ranges = [];
  let until = frontmatterEnd(text);
  if (until) ranges.push({start: 0, end: until, kind: 'frontmatter'});
  let ticks;
  const unmatched = new Set();
  const tokens = /\\[([]|`+|\${1,2}|\[\[|\[|<|\]\(|\b(?:[a-z][a-z0-9+.\-]{1,31}:\/\/|mailto:|www\.)[^\s<>"\]]+/gi;
  const texEnds = new Map(), texOpen = new Map();
  const tex = /\\[()[\]]/g;
  tex.lastIndex = until;
  for (let m; (m = tex.exec(text));) {
    if (escaped(text,m.index)) continue;
    const c=m[0][1], opener=c===')'?'(':c===']'?'[':'';
    if (!opener) texOpen.set(c,m.index);
    else if (texOpen.has(opener)) {
      texEnds.set(texOpen.get(opener),m.index+2);
      texOpen.delete(opener);
    }
  }
  let fence = null, definition = false, wikiExhausted = false;
  for (const line of lines(text, until)) {
    if (line.next <= until) continue;
    if (until <= line.start) {
      const raw = bodyOf(!line.start && text[0] === '\uFEFF' ? line.text.slice(1) : line.text);
      if (!fence && raw.trim() && !/^(?:    |\t)/.test(raw)) {
        definition = /^ {0,3}\[\^[^\]\s]+\]:/.test(raw);
      }
      // A first indent in a multi-line footnote is part of the definition.
      const s = definition ? raw.replace(/^(?:    |\t)/, '') : raw;
      if (fence) {
        const closer = /^([ \t]*)(`{3,}|~{3,})[ \t]*$/.exec(s);
        if (closer && closer[1].length<=fence.indent+3 &&
            closer[2][0] === fence.char && closer[2].length >= fence.length) {
          ranges.push({start: fence.start, end: line.next, kind: 'fence'});
          fence = null;
        }
        continue;
      }
      const open = fenceMarker(s);
      if (open) {
        fence = {start: line.start, char: open.run[0], length: open.run.length, indent:open.indent};
        continue;
      }
      const shortUnderline = s.trim() === '--' && line.start > 0 &&
        text.slice(text.lastIndexOf('\n', line.start - 2) + 1, line.start).trim();
      if (/^(?:    |\t)/.test(s) || isSeparator(s) || shortUnderline || /^ {0,3}\[[^\]^\r\n]+\]:[ \t]*\S/.test(s)) {
        ranges.push({start: line.start, end: line.next, kind: 'block'});
        continue;
      }
    }
    // Search on the current line so a many-line file with no delimiters
    // costs one pass. A matched span may protect all or part of later lines.
    tokens.lastIndex = Math.max(0, until - line.start);
    for (let m; (m = tokens.exec(line.text)); ) {
      const token = m[0], start = line.start + m.index;
      if (escaped(text, start)) {
        // A backslash quotes just one character of a delimiter run.
        if (token.length > 1) tokens.lastIndex = m.index + 1;
        continue;
      }
      let end = 0, kind;
      if (token[0] === '`') {
        kind = 'code';
        ticks ??= tickPairs(text, line.start);
        end = ticks.get(start);
      } else if (token[0] === '\\') {
        kind = 'math';
        end = texEnds.get(start);
        if (end > line.end && crossesFence(text,start,end)) end=0;
      } else if (token[0] === '$') {
        kind = 'math';
        end = mathEnd(text, start, token, line.end);
        if (!end && token === '$$' && line.text.trim() === '$$') end = text.length;
      } else if (token === '[[') {
        kind = 'wiki';
        if (wikiExhausted) continue;
        const close = text.indexOf(']]', start + 2);
        if (close >= 0) end = close + 2;
        else wikiExhausted = true;
      } else if (token === '[') {
        kind = 'citation';
        end = citationEnd(text, start, unmatched);
      } else if (token === '](') {
        kind = 'link';
        end = destinationEnd(text, start + 1, unmatched);
      } else if (token === '<') {
        kind = 'html';
        end = tagEnd(text, start);
      } else {
        kind = 'url';
        end = urlEnd(token, start, text[start - 1]);
      }
      if (!end) continue;
      ranges.push({start: token === '](' ? start + 1 : start, end, kind});
      until = end;
      tokens.lastIndex = end - line.start;
    }
  }
  if (fence) ranges.push({start: fence.start, end: text.length, kind: 'fence'});
  return ranges;
}

export function proseSpans(text, ranges = protectedRanges(text)) {
  const spans = [];
  let start = 0;
  for (const range of ranges) {
    if (start < range.start) spans.push({start, end: range.start, text: text.slice(start, range.start)});
    start = range.end;
  }
  if (start < text.length) spans.push({start, end: text.length, text: text.slice(start)});
  return spans;
}
