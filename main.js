import {analyze, compileRules} from './lib/rules.js';
import {smartTypography, straightQuotes} from './lib/typography.js';

const names = {
  nominalization: 'Nominalization', jargon: 'Jargon', inclusive: 'Inclusive language',
  passive: 'Passive voice', duplicate: 'Repeated word', starter: 'Repeated opening',
  adverb: 'Adverb', qualifier: 'Qualifier', weasel: 'Vague claim', cliche: 'Cliché',
  wordy: 'Wordy phrase', custom: 'Custom rule', hard: 'Hard sentence', veryHard: 'Very hard sentence'
};
const label = issue => issue.name || names[issue.kind];
const summary = result => {
  const m = result.metrics;
  const lines = [
    'Prose review', '', m.words + (m.words === 1 ? ' word' : ' words') + '  ·  ' +
      m.sentences + (m.sentences === 1 ? ' sentence' : ' sentences'),
    'Grade ' + m.gradeLevel + '  ·  Ease ' + m.ease, 'Fog ' + m.fog + '  ·  ARI ' + m.ari,
    'SMOG ' + m.smog + (m.sentences && m.sentences < 30 ? ' (short sample)' : ''),
    'Coleman–Liau ' + m.colemanLiau + '  ·  ' + m.readingMinutes + ' min read',
    '', m.hard + ' hard  ·  ' + m.veryHard + ' very hard', ''
  ];
  for (const [kind, title] of Object.entries(names)) {
    if (result.counts[kind] && kind !== 'hard' && kind !== 'veryHard') lines.push(title + '  ' + result.counts[kind]);
  }
  const adverbs = result.counts.adverb || 0;
  if (adverbs > Math.max(1, m.words / 50)) {
    lines.push('', 'Frequent adverbs · ' + adverbs + ' in ' + m.words + ' words. Try a stronger verb.');
  }
  if (result.total) lines.push('', 'Review suggestions ›');
  else lines.push('No suggestions');
  return lines.join('\n');
};

export function onLoad({mardo, doc, settings = {}}) {
  let generation = 0, disposed = false;
  let expanded = settings.sidebar !== false, picker = false;
  let revision = -1, result = null, problem = '', scene = [], pending = true, windowId;
  const editor = doc.id;
  function active() {
    if (disposed) return null;
    const info = mardo.editorInfo({editor});
    return info && info.focused && !info.capped ? info : null;
  }
  function clear() {
    revision = -1;
    result = null;
    picker = false;
    if (scene.length) { scene = []; pending = true; }
  }
  function compose(info, status = '') {
    windowId = info.window;
    const items = [];
    if (result) {
      let n = 0;
      for (let i = 0; i < result.issues.length && n < 320; i++) {
        const issue = result.issues[i];
        const color = issue.level === 'error' || issue.kind === 'veryHard' ? 'error' :
          issue.kind === 'hard' || issue.level === 'warning' ? 'warning' : 'info';
        const fix = issue.replacement !== null;
        for (const range of issue.ranges || [[issue.start, issue.end]]) {
          items.push({
            id: 'mark-' + n++, kind: 'style', at: {editor, range},
            style: 'text-decoration: underline; text-decoration-color: var(--mardo-' + color + '); text-underline-offset: 3px',
            hover: {text: label(issue) + ' · ' + issue.message + (fix ? '\nClick to apply.' : '')},
            click: {index: i, revision, generation}
          });
          if (n >= 320) break;
        }
      }
    }
    const statusText = [problem, status].filter(Boolean).join('  ·  ');
    items.push({
      id: 'lint', kind: 'text', at: {window: windowId, place: 'bottom-right'},
      text: statusText || ('Prose · ' + result.total), click: {action: 'toggle'},
      hover: {text: 'Toggle prose summary'}, style: 'color: var(--mardo-muted)'
    });
    if (expanded && result) {
      items.push({id: 'summary', kind: 'text', at: {window: windowId, place: 'right'},
        text: summary(result), click: {action: 'review'}});
    }
    if (picker && result) {
      items.push({
        id: 'review', kind: 'picker', at: {window: windowId}, mode: 'filter',
        placeholder: 'Select to reveal a suggestion (' + result.issues.length + ' of ' + result.total + ')',
        choices: result.issues.map((issue, index) => ({
          title: label(issue) + ' · ' + issue.message,
          detail: 'Character ' + (issue.start + 1) + (issue.replacement !== null ? ' · Fix at Cursor available' : ''),
          data: {index, revision, generation}
        }))
      });
    }
    scene = items;
    pending = true;
  }
  function refresh(force = false) {
    const info = active();
    if (!info) { clear(); return; }
    if (!force && revision === doc.version && windowId === info.window) return;
    generation++;
    revision = doc.version;
    problem = '';
    picker = false;
    result = null;
    // A synchronous turn is watchdog-limited. Do not silently analyze a
    // fragment that might start in the middle of a protected block.
    if (doc.length > 160000) problem = 'Prose review paused above 160,000 characters';
    else {
      let compiled = [];
      try { compiled = compileRules(settings.rules); }
      catch (e) { problem = 'Custom rules disabled · ' + e.message.slice(0, 140); }
      result = analyze(doc.readText({all: true}), {...settings, compiled, limit: 2000});
    }
    compose(info);
  }
  function apply(info, range, text, reveal = false, selection) {
    if (doc.edit({range, text})) {
      if (reveal) doc.select({range:[range[0],range[0] + text.length], align:'center'});
      else if (selection) doc.select({range:selection,align:'center'});
      refresh(true);
    }
    else compose(info, 'Switch to Edit mode to apply changes');
  }
  function visit(info, data, fix) {
    if (!result || !data || revision !== doc.version || data.revision !== revision || data.generation !== generation) { refresh(true); return; }
    const issue = result.issues[data.index];
    if (!issue) return;
    const range = [issue.start, issue.end];
    if (fix && issue.replacement !== null) apply(info, range, issue.replacement, true);
    else {
      doc.select({range, align: 'center'});
      compose(info, issue.message);
    }
  }
  function command({command, editor: target}) {
    const info = active();
    if (!info || (target && target !== editor)) return;
    refresh();
    if (command === 'summary') {
      expanded = !expanded;
      compose(info);
    } else if (command === 'review' && result) {
      picker = result.total > 0;
      compose(info, picker ? '' : 'No suggestions');
    } else if (command === 'smart' || command === 'straight') {
      if (doc.length > 512000) { compose(info, 'Typography paused above 512,000 characters'); return; }
      const source = doc.readText({all: true});
      const points = [...doc.selection()].sort((a,b)=>a-b), mapped = [...points];
      let from = source.length, to = 0;
      // Map the original selection while visiting edits in source order.
      // The first and last replacements bound a single Undo transaction.
      function changed(a,b,width) {
        from = Math.min(from,a);
        to = b;
        for (let i=0;i<2;i++) if (points[i]>a)
          mapped[i] -= Math.max(0,Math.min(b,points[i])-a-width);
      }
      const after = command === 'smart' ? smartTypography(source, settings, changed) : straightQuotes(source, changed);
      if (after !== source) apply(info, [from,to], after.slice(from,to+after.length-source.length), false, mapped);
      else compose(info, 'Typography already up to date');
    } else if (command === 'fix' && result) {
      const [a, b] = [...doc.selection()].sort((x,y)=>x-y);
      const index = result.issues.findIndex(i => i.replacement !== null && a >= i.start && b <= i.end);
      if (index < 0) compose(info, 'No direct fix at cursor');
      else visit(info, {index, revision, generation}, true);
    }
  }
  return {
    on: {
      ready() { refresh(); },
      pause() { refresh(); },
      change() { if (!active() || doc.version !== revision) clear(); },
      editorChanged() {
        const info = active();
        if (!info) clear();
        else if (windowId !== info.window || !scene.length) refresh();
      },
      settings() { expanded = settings.sidebar !== false; refresh(true); },
      command,
      click({id, data}) {
        const info = active();
        if (!info) return;
        if (id === 'lint' || id === 'summary') command({command: id === 'lint' ? 'summary' : 'review'});
        else if (id.startsWith('mark-')) visit(info, data, true);
      },
      pick({id, data, cancelled}) {
        if (id !== 'review' || !picker) return;
        picker = false;
        const info = active();
        if (!info) { clear(); return; }
        if (cancelled) compose(info);
        else visit(info, data, false);
      }
    },
    onUnload() { disposed = true; clear(); pending = true; },
    onRender() {
      if (!pending) return false;
      pending = false;
      return scene;
    }
  };
}
