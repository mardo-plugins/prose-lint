import {proseSpans} from './scanner.js';
import {compileRules, checkRules, matchCase} from './vale.js';

export {compileRules};
const auxiliaries = new Set('am is are was were be been being'.split(' '));
const participles = new Set((
  'arisen beaten begun bent bet bitten blown born borne bought bound broadcast broken brought ' +
  'built burnt burst cast caught chosen clung come cost cut dealt done drawn dreamt driven drunk ' +
  'dug eaten fallen fed felt fired fit flown forbidden forgiven forgotten fought found frozen ' +
  'given gone ground grown heard held hidden hit hung hurt kept known laid learnt led left lent ' +
  'let lit lost made meant met mistaken misunderstood overcome overseen paid proven put read ' +
  'rebuilt redone resold returned rewritten ridden risen run rung said seen sent set sewn shaken ' +
  'shone shot shown shrunk shut signed slain slept slid smelt sold sought sown sped spelt spent ' +
  'split spoiled spoken spread sprung spun stolen struck stuck sung sunk swept sworn swung taken ' +
  'taught thought thrown told torn undergone understood upheld upset withdrawn withheld woken ' +
  'won worn wound woven written'
).split(' '));
const adjectives = new Set((
  'accustomed advanced aged amazed annoyed ashamed bed beloved bored closed committed ' +
  'complicated concerned confused contented convinced crooked crowded dedicated delighted ' +
  'depressed disappointed disgusted distressed embarrassed engaged excited exhausted experienced ' +
  'frightened frustrated gifted gone hundred indeed interested involved married motivated naked ' +
  'need overwhelmed pleased prepared red related relaxed relieved retired sacred satisfied ' +
  'scared seed shocked skilled speed supposed sure surprised talented terrified thrilled tired ' +
  'upset wicked worried'
).split(' '));
const soft = new Set('not never already often still just recently sometimes always also soon once ever again well first then now'.split(' '));
const weak = new Set((
  'absolutely actually almost apparently arguably basically carefully certainly clearly ' +
  'completely deeply definitely easily especially essentially extremely fairly generally gently ' +
  'highly honestly immediately incredibly just literally loudly nearly obviously openly ' +
  'particularly possibly practically pretty probably quickly quietly quite rather really ' +
  'seemingly seriously simply slowly softly somehow somewhat suddenly terribly totally truly ' +
  'undoubtedly usually very'
).split(' '));
const qualifiers = new Set((
  'almost apparently arguably fairly likely maybe nearly perhaps possibly presumably probably ' +
  'quite rather roughly seemingly somewhat'
).split(' '));
const blandAdjectives = new Set((
  'ally apply bully butterfly costly curly daily deadly early elderly family fly friendly ' +
  'heavenly holy italy july kindly likely lively lonely lovely melancholy monthly mostly ' +
  'multiply only orderly rely reply silly supply timely ugly weekly yearly'
).split(' '));

const phrases = new Map();
function phraseGroup(kind, table) {
  for (const [phrase, rewrite] of Object.entries(table)) {
    const parts = phrase.split(' ');
    const list = phrases.get(parts[0]) || [];
    list.push({kind, parts, rewrite});
    phrases.set(parts[0], list.sort((a, b) => b.parts.length - a.parts.length));
  }
}
phraseGroup('wordy', {
  'in order to': 'to', 'in order for': 'for', 'utilize': 'use', 'utilizes': 'uses',
  'utilized': 'used', 'utilizing': 'using', 'utilization': 'use', 'at this point in time': 'now',
  'at the present time': 'now', 'at this time': 'now', 'due to the fact that': 'because',
  'in spite of the fact that': 'although', 'in the event that': 'if', 'with regard to': 'about',
  'with respect to': 'about', 'a large number of': 'many', 'a majority of': 'most',
  'a number of': 'several', 'prior to': 'before', 'subsequent to': 'after', 'in close proximity to': 'near',
  'for the purpose of': 'to', 'in the near future': 'soon', 'on a daily basis': 'daily',
  'in a timely manner': 'promptly', 'make use of': 'use', 'has the ability to': 'can',
  'with the exception of': 'except for', 'in the process of': '', 'whether or not': 'whether',
  'commence': 'start', 'facilitate': 'help', 'approximately': 'about', 'in addition to': 'besides'
});
phraseGroup('cliche', {
  'at the end of the day': 'ultimately', 'think outside the box': 'try a new approach',
  'thinking outside the box': 'trying a new approach', 'low hanging fruit': 'easy wins',
  'last but not least': 'finally', 'better late than never': null, 'time will tell': null,
  'in a nutshell': 'in brief', 'the tip of the iceberg': 'a small part', 'only time will tell': null,
  'as a matter of fact': 'in fact', 'when all is said and done': 'ultimately', 'hit the ground running': 'start quickly'
});
phraseGroup('qualifier', {
  'i think': null, 'i feel': null, 'i believe': null, 'kind of': null, 'sort of': null,
  'a little bit': null, 'it seems': null, 'it appears': null, 'in my opinion': null, 'to some extent': null
});
phraseGroup('weasel', {
  'some argue': null, 'many say': null, 'people think': null, 'it is often said': null,
  'some say': null, 'many believe': null, 'some people say': null, 'people say': null,
  'experts say': null, 'experts agree': null, 'studies show': null, 'research shows': null,
  'critics argue': null, 'it is believed': null, 'it is said': null, 'it is widely believed': null,
  'everyone knows': null, 'many people': null, 'some believe': null, 'it is widely accepted': null,
  'reportedly': null, 'arguably': null, 'allegedly': null, 'obviously': null, 'clearly': null
});
// A light verb and its noun can be rewritten together. An isolated noun
// needs the writer to decide how to restructure its sentence.
phraseGroup('nominalization', {
  'make a decision':'decide', 'made a decision':'decided', 'makes a decision':'decides',
  'conduct an investigation':'investigate', 'conducted an investigation':'investigated',
  'give consideration to':'consider', 'take into consideration':'consider',
  'provide an explanation':'explain', 'perform an analysis':'analyze',
  'make an assessment':'assess', 'come to a conclusion':'conclude'
});
const nounVerbs = new Map(Object.entries({
  implementation:'implement', development:'develop', establishment:'establish',
  evaluation:'evaluate', investigation:'investigate', assessment:'assess', consideration:'consider',
  optimization:'optimize', identification:'identify', recommendation:'recommend',
  determination:'determine', achievement:'achieve', improvement:'improve', completion:'complete',
  execution:'execute', decision:'decide', modification:'modify', communication:'communicate'
}));
phraseGroup('jargon', {
  'leverage':'use', 'leveraging':'using', 'leverage our synergies':null,
  'synergy':'cooperation', 'synergies':null, 'circle back':'follow up', 'touch base':'talk',
  'move the needle':null, 'bandwidth':null, 'paradigm shift':null,
  'best in class':null, 'cutting edge':null, 'actionable insights':null
});
phraseGroup('inclusive', {
  'manpower':'staffing', 'mankind':'humanity', 'chairman':'chair', 'chairwoman':'chair',
  'salesman':'salesperson', 'fireman':'firefighter', 'policeman':'police officer',
  'businessmen':'businesspeople', 'you guys':'everyone', 'blacklist':'blocklist',
  'whitelist':'allowlist', 'master server':'primary server', 'slave server':'replica server',
  'master slave':'primary and replica', 'the disabled':'people with disabilities',
  'grandfathered in':'exempt'
});
const advice = {
  jargon: 'Replace this term with a specific result or action.',
  inclusive: 'Consider a neutral description for this context.',
  qualifier: 'State the claim directly if your evidence supports it.',
  adverb: 'Try a more precise verb or omit this modifier.',
  weasel: 'Name the source or give a specific figure.',
  cliche: 'Replace this familiar phrase with a concrete detail.',
  wordy: 'Try cutting this phrase.'
};
const syllableExceptions = new Map(Object.entries({
  the: 1, are: 1, our: 1, one: 1, once: 1, every: 2, people: 2, business: 2, different: 3,
  beautiful: 3, quiet: 2, science: 2, poem: 2, poems: 2, poetry: 3, create: 2, created: 3,
  being: 2, area: 3, real: 1, really: 2, rhythm: 2, fire: 1, hour: 1, read: 1, words: 1,
  family: 3, sentence: 2, sentences: 3, example: 3, interesting: 4, little: 2, queue: 1,
  idea: 3, ideas: 3, world: 1, computer: 3, chocolate: 2, usually: 4, writing: 2
}));

// Estimate English vowel nuclei. Silent e and inflection endings don't count,
// except in syllabic consonants (table, wanted, boxes).
export function syllables(word) {
  const w = word.toLowerCase().replace(/['’]/g, '');
  if (!/[\p{L}\p{N}]/u.test(w)) return 0;
  if (w.length <= 3) return 1;
  if (syllableExceptions.has(w)) return syllableExceptions.get(w);
  let n = (w.match(/[aeiouy]+/g) || []).length;
  if (/[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) n--;
  else if (/[^aeiouytd]ed$/.test(w)) n--;
  else if (/[^aeiouysxz]es$/.test(w) && !/(?:[cs]hes|ges|ces|[^aeiouy]les)$/.test(w)) n--;
  if (/(?:ia|io|eo|ua|iu)/.test(w) && !/(?:tion|sion|cial|cian|tial|ious)/.test(w)) n++;
  return Math.max(1, n);
}

const wordGap = /^[ \t]+$|^[ \t]*\r?\n[ \t]*$/;
function passiveEnd(words, i, text) {
  const aux = words[i].lower;
  if (!auxiliaries.has(aux) && !/^(?:is|are|was|were)n['’]t$/.test(aux)) return null;
  let j = i + 1;
  for (; j < words.length && j <= i + 4; j++) {
    const w = words[j].lower;
    if (!wordGap.test(text.slice(words[j - 1].end, words[j].start))) return null;
    if (soft.has(w) || w.endsWith('ly')) continue;
    if (w === 'being' || w === 'been') return null; // next auxiliary owns the finding
    if (!participles.has(w) && !(w.length > 3 && w.endsWith('ed'))) return null;
    const next = words[j + 1];
    const following = next && wordGap.test(text.slice(words[j].end, next.start)) ? next.lower : '';
    if (adjectives.has(w) && following !== 'by') return null;
    if ((w === 'used' && following === 'to') || (w === 'fed' && following === 'up') ||
        (w === 'based' && /^(?:on|upon|in)$/.test(following))) return null;
    return words[j].end;
  }
  return null;
}

function style(words, text, options, emit) {
  let covered = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i], prev = words[i - 1];
    if (prev && prev.lower === w.lower && /^(?: |[ \t]*\r?\n[ \t]*)$/.test(text.slice(prev.end,w.start))) {
      emit('duplicate', prev.start, w.end, 'Remove the repeated word.', prev.value);
    }
    if (options.passive !== false) {
      const end = passiveEnd(words, i, text);
      if (end) emit('passive', w.start, end, 'Possible passive voice. Name the actor and put it first.');
    }
    if (i < covered) continue;
    const list = phrases.get(w.lower);
    if (list) for (const {kind, parts, rewrite} of list) {
      if (kind === 'inclusive' && options.inclusive === false) continue;
      if (options.weak === false && (kind === 'qualifier' || kind === 'weasel')) continue;
      if (!parts.every((p, j) => words[i + j] && words[i + j].lower === p &&
          (!j || /^[ \t-]+$/.test(text.slice(words[i + j - 1].end, words[i + j].start))))) continue;
      covered = i + parts.length;
      const end = words[covered - 1].end;
      const fix = rewrite ? matchCase(text.slice(w.start, end), rewrite) : null;
      emit(kind, w.start, end, fix ? 'Try “' + fix + '”.' : advice[kind], fix);
      break;
    }
    if (i < covered) continue;
    const verb = nounVerbs.get(w.lower);
    if (verb) emit('nominalization', w.start, w.end, 'Could the verb “' + verb + '” name the action more directly?');
    if (options.weak === false) continue;
    if (qualifiers.has(w.lower)) emit('qualifier', w.start, w.end, advice.qualifier);
    else if (weak.has(w.lower) || (w.lower.length > 4 && w.lower.endsWith('ly') && !blandAdjectives.has(w.lower))) {
      emit('adverb', w.start, w.end, advice.adverb);
    }
  }
}

const round = n => Math.round(n * 10) / 10;
function metrics(words, sentences, syllableCount, complex, characters) {
  const length = sentences ? words / sentences : 0;
  const density = words ? syllableCount / words : 0;
  // The raw formula can be negative for short sentences. Keep it available
  // for analysis while bounding the grade shown in the reading summary.
  const grade = words ? round(0.39 * length + 11.8 * density - 15.59) : 0;
  return {
    words, sentences, syllables: syllableCount, complexWords: complex, characters,
    grade, gradeLevel: Math.max(0, grade), readingMinutes: Math.ceil(words / 200),
    ease: words ? round(206.835 - 1.015 * length - 84.6 * density) : 0,
    fog: words ? round(0.4 * (length + 100 * complex / words)) : 0,
    smog: sentences ? round(1.043 * Math.sqrt(30 * complex / sentences) + 3.1291) : 0,
    colemanLiau: words ? round((5.88 * characters - 29.6 * sentences) / words - 15.8) : 0,
    ari: words ? round(4.71 * characters / words + 0.5 * length - 21.43) : 0
  };
}

const titles = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st', 'vs', 'etc']);
function endsSentence(word, gap, next) {
  if (gap===' ' || gap==='\n' || gap==='\r\n' || !gap) return false;
  if (/\n[ \t]*\r?\n|\n {0,3}#{1,6}\s/.test(gap)) return true;
  if (/[。！？]/.test(gap)) return true;
  if (!/[.!?…]/.test(gap)) return false;
  // A speech tag or a lower-case continuation after a pause stays in
  // the same sentence. Repeated punctuation still counts as a single stop.
  if (next && /^\p{Ll}/u.test(next.value) &&
      (/[.!?…]["'’”»]/.test(gap) || (!/[!?]/.test(gap) && /…|\.{3}/.test(gap)))) return false;
  if (/[!?…]|\.\.\./.test(gap)) return true;
  if (/^[a-z](?:\.[a-z])+$/.test(word.lower)) {
    if (word.lower === 'e.g' || word.lower === 'i.e') return false;
    return !!next && /^(?:I|We|You|They|She|He|It|The|This|That)$/.test(next.value);
  }
  return !titles.has(word.lower) && !/^[A-Z]$/.test(word.value);
}

export function analyze(text, options = {}) {
  const compiled = options.compiled || compileRules(options.rules);
  const issues = [], counts = Object.create(null), cache = new Map();
  let total = 0;
  const limit = options.limit === undefined ? 10000 : options.limit;
  function emit(kind, start, end, message, replacement = null, level = 'suggestion', name = '') {
    counts[kind] = (counts[kind] || 0) + 1;
    total++;
    if (issues.length < limit) issues.push({kind, start, end, message, replacement, level, name});
  }
  let first = null, last = null, previousStarter = '', parts = [];
  let length = 0, sounds = 0, wordsTotal = 0, sentences = 0, syllableCount = 0, complex = 0, characters = 0;
  let hard = 0, veryHard = 0;
  function finish() {
    if (!length) return;
    sentences++;
    if (first.lower === previousStarter) emit('starter', first.start, first.end, 'Try varying the opening of consecutive sentences.');
    previousStarter = first.lower;
    const grade = 0.39 * length + 11.8 * sounds / length - 15.59;
    const very = length >= 35 || (length >= 20 && grade >= 14);
    if (very || length >= 25 || (length >= 14 && grade >= 10)) {
      if (very) veryHard++;
      else hard++;
      if (options.complexity !== false) {
        const count = issues.length;
        emit(very ? 'veryHard' : 'hard', first.start, last.end,
          (very ? 'Very hard' : 'Hard') + ' to read (' + length + ' words). Try splitting this sentence.');
        // Keep style ranges off excluded Markdown, even across a sentence.
        if (issues.length > count) issues[count].ranges = parts;
      }
    }
    length = sounds = 0;
    parts = [];
    first = last = null;
  }
  let boundary = 0;
  for (const span of proseSpans(text)) {
    if (last && text.slice(boundary, span.start).includes('\n')) finish();
    let words = [];
    // Keep the interior periods of abbreviations, decimal numbers and
    // versions inside the token. Leave the final stop in the gap.
    const tokenizer = /[a-zA-Z](?:\.[a-zA-Z])+(?=\.)|[vV]?\d+(?:\.\d+)+|[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}\p{N}]+)*/gu;
    // JSC can stop a global Unicode match at an astral symbol. Preserve
    // supplementary letters (notably CJK Extension B) as two searchable
    // units, then take the actual spelling from the unmodified document.
    const view = span.text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g,
      pair => /[\p{L}\p{N}]/u.test(pair) ? '字\u0301' : '  ');
    const original = view === span.text;
    for (let m; (m = tokenizer.exec(view)); ) {
      const start = span.start + m.index;
      const value = original ? m[0] : text.slice(start, start + m[0].length);
      const lower = value.toLowerCase();
      const w = {start, end: start + value.length, value, lower};
      if (last) {
        const gap=text.slice(Math.max(last.end,span.start),start);
        if (endsSentence(last,gap,w)) finish();
        // English checks cannot cross a paragraph boundary. Release words
        // as we go instead of retaining an entire book until its final word.
        // Custom checks receive the complete span for multi-word matches.
        if (!compiled.length && words.length>=256 && gap.length>=2 && /\n[ \t]*\r?\n/.test(gap)) {
          style(words,text,options,emit);
          words=[];
        }
      }
      if (!first) first = w;
      if (!last || last.end <= span.start) parts.push([start, w.end]);
      else parts[parts.length - 1][1] = w.end;
      last = w;
      let stats = cache.get(value);
      if (!stats) {
        stats={syllables:syllables(lower), letters:value.replace(/[.'’\uDC00-\uDFFF]/g,'').length};
        cache.set(value,stats);
      }
      const n=stats.syllables;
      words.push(w);
      wordsTotal++;
      length++;
      sounds += n;
      syllableCount += n;
      if (n >= 3) complex++;
      characters += stats.letters;
    }
    if (last && endsSentence(last, text.slice(Math.max(last.end, span.start), span.end))) finish();
    boundary = span.end;
    style(words, text, options, emit);
    checkRules(compiled, span, words, emit);
  }
  finish();
  issues.sort((a, b) => a.start - b.start || a.end - b.end);
  return {issues, total, counts, metrics: {...metrics(wordsTotal, sentences, syllableCount, complex, characters), hard, veryHard}};
}
