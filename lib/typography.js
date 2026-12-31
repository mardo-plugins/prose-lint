import {proseSpans} from './scanner.js';

const symbols = {'(c)': '©', '(tm)': '™', '->': '→', '<-': '←', '<->': '↔'};
const straight = {'‘': "'", '’': "'", '“': '"', '”': '"'};
const word = /[\p{L}\p{N}\p{M}]/u;
const opener = /[\s([{<>*_“‘"'—–：，。！？（「『【-]/;

function measurement(text, i, paired) {
  const after = text[i + 1] || '';
  // On a second pass the closing quote beside the inch/foot mark is curly.
  if (/\d/.test(after) || after === text[i] || straight[after] === text[i]) return true;
  if (!paired) return !word.test(after);
  if (text[i] === "'") return /^[ \t]+\d+(?:\.\d+)?["″]/.test(text.slice(i + 1, i + 21));
  // A foot mark or a later closing quote can disambiguate inches within
  // quoted speech. Keep both probes local, even in a long paragraph.
  if (/\d['′][ \t]*\d+(?:\.\d+)?$/.test(text.slice(Math.max(0, i - 20), i))) return true;
  // In "Room 12" ("North") the next straight quote opens another phrase.
  const later = /^[ \t][^"“”\r\n]*["”]/.exec(text.slice(i + 1, i + 128));
  return !!later && !opener.test(later[0][later[0].length - 2]);
}

function apostrophe(text, i) {
  return (word.test(text[i - 1] || '') && word.test(text[i + 1] || '')) ||
    /^(?:\d{2}s?\b(?!['’])|tis\b|twas\b|cause\b|em\b|til\b|round\b|n\b)/i.test(text.slice(i + 1, i + 8));
}

function quote(text, i, open) {
  const mark = text[i], single = mark === "'";
  const before = text[i - 1] || '', after = text[i + 1] || '';
  // Preserve literal feet/inches, including the first of two marks in
  // "5'10"". A matching opener distinguishes a quoted number ("Room 12").
  if (/\d/.test(before) && measurement(text, i, open[mark])) return mark;
  if (single && apostrophe(text, i)) return '’';
  const opening = !before || opener.test(before);
  const closing = !after || /[\s)\]}>.,!?:;…”’。，！？：；）」』】]/.test(after);
  const ellipsis = after === '…' || text.startsWith('...', i + 1);
  open[mark] = opening && (!closing || ellipsis) && !(open[mark] && /['"’”]/.test(before));
  if (open[mark]) return single ? '‘' : '“';
  return single ? '’' : '”';
}

function convert(text, options, revert, changed) {
  const pattern = revert ? /[‘’“”]/g : /['"‘’“”]|-{2,}|\.{3,}|\((?:c|tm)\)|<->|->|<-|\n[ \t]*\r?\n/gi;
  const out = [];
  const open = {"'":false, '"':false};
  let cursor = 0;
  for (const span of proseSpans(text)) {
    pattern.lastIndex = 0;
    for (let match; (match = pattern.exec(span.text)); ) {
      const token = match[0], start = span.start + match.index;
      if (token[0] === '\n') {
        open["'"] = open['"'] = false;
        continue;
      }
      let slash = start;
      while (text[slash - 1] === '\\') slash--;
      if ((start - slash) % 2) continue;
      let value;
      if (revert) value = straight[token];
      else if (token === '"' || token === "'") value = quote(text, start, open);
      else if (straight[token]) {
        if (token !== '’' || !apostrophe(text, start)) {
          open[straight[token]] = token === '“' || token === '‘';
        }
      } else if (token === '...') value = '…';
      else if (token === '--') value = '–';
      else if (token === '---') value = '—';
      else if (options.symbols === true) value = symbols[token.toLowerCase()];
      if (value && value !== token) {
        changed?.(start, start + token.length, value.length);
        out.push(text.slice(cursor, start), value);
        cursor = start + token.length;
      }
    }
  }
  out.push(text.slice(cursor));
  return out.join('');
}

export function smartTypography(text, options = {}, changed) {
  return convert(text, options, false, changed);
}

export function straightQuotes(text, changed) {
  return convert(text, {}, true, changed);
}
