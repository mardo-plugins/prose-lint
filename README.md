# Prose Lint

An offline English style review for Mardo Plugin API v1. The plugin runs in the focused editor for `.md`, `.markdown`, `.mdown` and `.txt` files. It needs only `edit`. There is no build step, package install or network request.

To use it locally, choose **Settings → Plugins → Install…** in Mardo and select the `prose-lint` folder. The full plugin is in `plugin.json`, `main.js` and `lib/`.

## Install

If your catalog lists Prose Lint, you can install it from Terminal.

```sh
mardo plugin install mardo.prose-lint
```

## Working with a draft

The right sidebar shows word and sentence counts, six readability scores, and a breakdown of suggestions. Click the bottom-right count to hide or show the sidebar. Click the summary or run **Prose Lint · Review Suggestions** to jump to a passage.

Hover over an underline to read the suggestion. Click a fixable mark or run **Prose Lint · Fix at Cursor** to apply a single rewrite. A successful rewrite leaves the replacement selected. Other marks select the passage for review. Edits use native Undo. No changes are applied automatically.

| Command | Effect |
| --- | --- |
| Apply Smart Typography | Converts straight quotes, apostrophes, `--`, `---` and `...` throughout prose. Keeps literal feet and inches in measurements such as `5'10"` or `12" pipe`. |
| Revert to Straight Quotes | Straightens curly quotes and apostrophes. Dashes, ellipses and symbols remain intact. |
| Prose Lint · Toggle Summary | Shows or hides the sidebar for this editor. |

Enable **Convert (c), (tm) and arrows** to include ©, ™, →, ← and ↔. Use native Undo to reverse an entire conversion. Prose detection protects frontmatter, code, dollar math, `\(…\)` and `\[…\]` formulas, Markdown separators, HTML tags and comments, raw code elements, wiki links, bracketed Pandoc citations, URLs and Markdown destinations. Link labels remain editable. Offsets count UTF-16 code units and preserve CRLF.

## How to read the scores

- **Grade** shows the Flesch–Kincaid grade level with a minimum of zero. The analysis API keeps the signed formula result in `metrics.grade` and the displayed value in `metrics.gradeLevel`. **Ease** is Flesch Reading Ease, where higher scores indicate easier reading.
- Reading time (`metrics.readingMinutes`) assumes 200 words per minute and rounds up to the next whole minute. Empty prose takes zero minutes.
- **Fog** estimates the Gunning Fog index using words with three or more estimated syllables. **ARI** is the Automated Readability Index. The scores are rounded to one decimal place.
- **SMOG** uses polysyllables per 30 sentences. A short-sample note appears below 30 sentences. **Coleman–Liau** uses letters and sentences per 100 words. Both are estimates and can vary widely on short samples.
- **Hard** marks 25 or more words, or at least 14 words and a sentence grade of 10 or more. **Very hard** marks 35 or more words, or at least 20 words and a grade of 14 or more. These thresholds are local heuristics inspired by [Hemingway’s readability guidance](https://hemingwayapp.com/help/docs/readability).

Passive voice, syllables and sentence boundaries are estimates. The passive check looks for a form of *be* followed by a regular or irregular participle, allows intervening modifiers and suppresses common predicate adjectives. Review suggestions in context. In Settings you can independently turn off passive hints, weak language hints and sentence underlines.

**Suggest inclusive alternatives** adds optional wording suggestions such as *chair* for *chairman*. The weak language setting controls adverbs, hedges and vague claims. The plugin also highlights clichés, jargon and nominalizations. Click *make a decision* to replace it with *decide*. A noun like *implementation* gets a review prompt. The summary flags frequent adverbs when there are at least two and more than one per 50 words.

The scanner counts dotted abbreviations, decimal numbers and version strings such as `v1.2.3` as single words. It checks for repeated words and passive constructions across one soft line break. A blank line separates paragraphs. Unspaced runs of CJK characters can count as a single word. The readability formulas are intended for English.

## Custom rules

Paste one YAML rule, YAML documents separated by `---`, or a JSON object or array into **Custom Vale subset rules**. These are examples of the supported [existence](https://docs.vale.sh/checks/existence), [substitution](https://docs.vale.sh/checks/substitution) and [repetition](https://docs.vale.sh/checks/repetition) checks.

```yaml
extends: existence
name: Unclear timing
level: warning
message: "Give a date instead of '%s'."
ignorecase: true
tokens:
  - very soon
  - shortly
---
extends: substitution
message: "Prefer '%s' over '%s'."
ignorecase: true
matchcase: true
swap:
  ascertain: find out
  demonstrate: show
---
extends: repetition
message: "Repeated '%s'."
ignorecase: true
alpha: true
max: 0
tokens:
  - '[^\s.!?]+'
```

```json
[{"extends":"substitution","ignorecase":true,"swap":{"commence":"start"}}]
```

Terms are **literal** words or phrases. The default is case-sensitive matching at word boundaries. Use `nonword: true` for substring matching. Substitution messages receive the replacement and then the original term. Each substitution has one literal replacement. Repetition uses successive words, with `max` specifying allowed repeats. Omit its tokens for all words, use a single-word allowlist, or supply `\w+`, `\b\w+\b` or `[^\s.!?]+` as a built-in word selector.

The loader accepts flat value fields, token lists and a single-level `swap` mapping. Only text scope is supported. Regex operators, executable YAML, aliases, arbitrary nesting and remote styles are unsupported. Literal matchers escape metacharacters. Limits are 16,384 input characters, 16 rules, 64 terms total and 96 characters per term. Invalid configuration displays a warning and leaves built-in checks running.

## Performance and verification

Analysis runs on initial focus and after a typing pause. Retained renders return `false` until the prepared scene changes. The editor shows up to 320 underline segments and 2,000 review entries. Counts still cover the full analyzed text. To stay within the v1 worker budget, live review pauses above 160,000 UTF-16 units and typography above 512,000. Capped editors are skipped. The scanner targets common Markdown and [SmartyPants-style typography](https://daringfireball.net/projects/smartypants/) and does not implement a full Markdown or HTML parser.

From the repository root, run all four suites in each engine.

```sh
node prose-lint/test/run.mjs
node prose-lint/test/edge-cases.test.mjs
node prose-lint/test/property.test.mjs
node prose-lint/test/workflow-parity.test.mjs
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m prose-lint/test/run.mjs
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m prose-lint/test/edge-cases.test.mjs
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m prose-lint/test/property.test.mjs
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m prose-lint/test/workflow-parity.test.mjs
```

The original suite exercises the engine and a simulated v1 editor, then times 10,000 retained renders and a 10,000-word manuscript. The edge suite checks round trips, Markdown protection, passive hints and custom rules. It reports separate median times for analysis and typography on 25,000 words and a full lint and readability pass on 50,000 words. Each measurement uses five runs after warmup. The longer benchmark calls the engine directly, outside the live editor size limit.

The property suite compares 600 seeded documents against independently assembled typography expectations, then checks a second pass, UTF-16 diagnostic boundaries and readability.
