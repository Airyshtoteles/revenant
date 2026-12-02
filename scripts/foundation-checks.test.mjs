// Repository rule checks for the Revenant foundation (design DD-11 and Testing Strategy,
// "Repository checks"). Run with `npm run check:repo` or
// `node --test scripts/foundation-checks.test.mjs`. Every path resolves from this file's location,
// so the working directory does not matter.
//
// Plain JavaScript ES module with Node built-ins only (node:test, node:assert/strict, node:fs,
// node:path, node:child_process): the repository root is not a Workspace, so no Type_Check covers
// this file, and it loads without any installed package.
//
// Layout: shared helpers first, then one section per area under a banner comment. Inside a
// section, the constants and helpers that only one describe block uses sit right above it. Test
// names end with the acceptance criterion they check, such as (2.3). New areas go below the last
// section.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

// -------------------------------------------------------------------------------------------------
// Shared helpers
// -------------------------------------------------------------------------------------------------

/** The repository root: the parent of this script's folder, as a real path in its true case. */
const REPO_ROOT = realpathSync.native(new URL('..', import.meta.url));

/** Absolute path of a repository-relative path written with forward slashes (`apps/ronda/src`). */
function repoPath(relativePath) {
  return path.join(REPO_ROOT, relativePath);
}

/**
 * True when `relativePath` names a file and its last segment matches in letter case too. Windows
 * file systems ignore case, so `statSync` alone would also accept `license` for `LICENSE`.
 */
function isFile(relativePath) {
  const absolutePath = repoPath(relativePath);
  return (
    statSync(absolutePath, { throwIfNoEntry: false })?.isFile() === true &&
    readdirSync(path.dirname(absolutePath)).includes(path.basename(absolutePath))
  );
}

/** UTF-8 text of a repository file, without a byte order mark and with LF line endings. */
function readText(relativePath) {
  return readFileSync(repoPath(relativePath), 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
}

/**
 * An existing path in a form fit for equality checks: resolved, with links and letter case taken
 * from the file system, and lower-cased on Windows, where paths are case-insensitive.
 */
function comparablePath(target) {
  const realPath = realpathSync.native(path.resolve(target));
  return process.platform === 'win32' ? realPath.toLowerCase() : realPath;
}

/**
 * Runs git in the repository root without a shell, so every argument reaches git unchanged.
 * @param {string[]} args
 * @returns {{ status: number | null, stdout: string, stderr: string }}
 */
function runGit(args) {
  const result = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', windowsHide: true });
  if (result.error) {
    throw new Error(`git ${args.join(' ')} did not start: ${result.error.message}`);
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// -------------------------------------------------------------------------------------------------
// Git repository, LICENSE, and .gitignore (Requirements 1 to 3, design C1)
// -------------------------------------------------------------------------------------------------

describe('git repository (Requirement 1)', () => {
  it('git rev-parse --show-toplevel prints the workspace root (1.1)', () => {
    const result = runGit(['rev-parse', '--show-toplevel']);
    assert.equal(result.status, 0, `git rev-parse --show-toplevel failed: ${result.stderr.trim()}`);
    const topLevel = result.stdout.trim();
    assert.equal(
      comparablePath(topLevel),
      comparablePath(REPO_ROOT),
      `the git top-level folder is ${topLevel}, not the workspace root ${REPO_ROOT}`,
    );
  });
});

/**
 * The SPDX `MIT` license text, verbatim from the `licenseText` field of
 * https://spdx.org/licenses/MIT.json, line breaks included.
 */
const SPDX_MIT_TEXT = `MIT License

Copyright (c) <year> <copyright holders>

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
USE OR OTHER DEALINGS IN THE SOFTWARE.
`;

/** The copyright line of the SPDX text: the one part of the license that a project fills in. */
const SPDX_MIT_COPYRIGHT_LINE = 'Copyright (c) <year> <copyright holders>';

/** The copyright line fixed by Requirement 2.3 and Open Question 3. */
const LICENSE_COPYRIGHT_LINE = 'Copyright (c) 2026 Revenant contributors';

/** Words of a text in order. Comparing word lists ignores line wrapping and diffs word by word. */
function words(text) {
  return text.split(/\s+/).filter((word) => word !== '');
}

describe('LICENSE (Requirement 2)', () => {
  it('exists at the repository root under the name LICENSE (2.1)', () => {
    assert.ok(isFile('LICENSE'), 'the repository root has no file named LICENSE');
  });

  it('holds the SPDX MIT text with the permission notice and the warranty disclaimer (2.2)', () => {
    // The copyright line goes back to the SPDX placeholder before the comparison, so this test
    // checks the license terms and the next test checks the copyright wording.
    const license = readText('LICENSE').replace(/^Copyright\b.*$/m, SPDX_MIT_COPYRIGHT_LINE);
    assert.deepEqual(words(license), words(SPDX_MIT_TEXT));
  });

  it(`has the line "${LICENSE_COPYRIGHT_LINE}" (2.3)`, () => {
    const copyrightLines = readText('LICENSE')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^copyright\b/i.test(line));
    assert.ok(
      copyrightLines.includes(LICENSE_COPYRIGHT_LINE),
      `LICENSE copyright lines: ${JSON.stringify(copyrightLines)}`,
    );
  });
});

/** Patterns that Requirement 3.1 requires, in the order of the design C1 listing. */
const REQUIRED_IGNORE_PATTERNS = [
  'node_modules',
  'dist',
  '.vite',
  '.env*',
  '.DS_Store',
  '.antigravity/',
  '.gemini/',
  '.claude/',
];

/** Kiro paths that git must not ignore (Requirement 3.2). */
const KIRO_TRACKED_PATHS = [
  '.kiro/steering/ui-craft.md',
  '.kiro/steering/architecture.md',
  '.kiro/specs/revenant-foundation/requirements.md',
];

/** Paths that git must ignore (Requirement 3.3). */
const IGNORED_PATHS = [
  'node_modules/x',
  'apps/peti-kas/dist/index.html',
  '.vite/x',
  '.env.local',
  '.DS_Store',
  '.antigravity/x',
  '.gemini/x',
  '.claude/x',
];

/** Patterns in `.gitignore`: every line that is not blank or a `#` comment, minus trailing spaces. */
function gitignorePatterns() {
  return readText('.gitignore')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

/**
 * Whether git ignores a repository path, judged by the ignore rules alone: `--no-index` stops a
 * tracked file from counting as not ignored. Exit status 0 means ignored and 1 means not ignored.
 */
function isIgnoredByGit(relativePath) {
  const result = runGit(['check-ignore', '-q', '--no-index', '--', relativePath]);
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(
      `git check-ignore exited with ${result.status} for ${relativePath}: ${result.stderr.trim()}`,
    );
  }
  return result.status === 0;
}

/** The last ignore rule that matches a path, as `source:line:pattern`, for failure messages. */
function lastMatchingRule(relativePath) {
  const { stdout } = runGit(['check-ignore', '-v', '--no-index', '--', relativePath]);
  return stdout.split('\t')[0].trim() || 'no rule matches';
}

describe('.gitignore (Requirement 3)', () => {
  it('lists the 8 required patterns (3.1)', () => {
    const patterns = gitignorePatterns();
    const missing = REQUIRED_IGNORE_PATTERNS.filter((pattern) => !patterns.includes(pattern));
    assert.deepEqual(missing, [], `.gitignore lacks ${missing.join(', ')}`);
  });

  for (const trackedPath of KIRO_TRACKED_PATHS) {
    it(`git check-ignore keeps ${trackedPath} tracked (3.2)`, () => {
      if (isIgnoredByGit(trackedPath)) {
        assert.fail(`${trackedPath} is ignored by ${lastMatchingRule(trackedPath)}`);
      }
    });
  }

  for (const ignoredPath of IGNORED_PATHS) {
    it(`git check-ignore ignores ${ignoredPath} (3.3)`, () => {
      if (!isIgnoredByGit(ignoredPath)) {
        assert.fail(`${ignoredPath} is not ignored (${lastMatchingRule(ignoredPath)})`);
      }
    });
  }
});

// -------------------------------------------------------------------------------------------------
// Kiro steering files (Requirements 4 to 8, design C2 and C3)
// -------------------------------------------------------------------------------------------------

/** The two always-included steering files, as repository-relative paths. */
const UI_CRAFT = '.kiro/steering/ui-craft.md';
const ARCHITECTURE = '.kiro/steering/architecture.md';

/** True when the first three lines are the `inclusion: always` YAML front matter. */
function hasAlwaysFrontMatter(text) {
  const [first, second, third] = text.split('\n');
  return first === '---' && second === 'inclusion: always' && third === '---';
}

/**
 * Whether a phrase spec is satisfied by `text`. A spec is `{ phrase }` for an exact substring,
 * `{ phrase, ci: true }` for a case-insensitive substring (harmless rewording still passes), or
 * `{ regex }` for a pattern. Literals such as hex values, font names, and policy words use exact
 * matching so a real regression trips the check.
 */
function phrasePresent(text, spec) {
  if (spec.regex) {
    return spec.regex.test(text);
  }
  if (spec.ci) {
    return text.toLowerCase().includes(spec.phrase.toLowerCase());
  }
  return text.includes(spec.phrase);
}

/** A phrase spec rendered for a failure message. */
function describeSpec(spec) {
  return spec.regex ? String(spec.regex) : JSON.stringify(spec.phrase);
}

/** Required phrases and literals of ui-craft.md, each tagged with its acceptance criterion. */
const UI_CRAFT_PHRASES = [
  { criterion: '4.3', label: 'names the direction Tactile Field Instrument', phrase: 'Tactile Field Instrument' },
  { criterion: '4.4', label: 'prohibits SaaS dashboard cards', phrase: 'SaaS dashboard cards', ci: true },
  { criterion: '4.4', label: 'prohibits the rounded-xl gray box', phrase: 'rounded-xl' },
  { criterion: '4.4', label: 'prohibits Halloween clichés', phrase: 'Halloween', ci: true },
  { criterion: '4.4', label: 'prohibits native OS emojis', phrase: 'emoji', ci: true },
  { criterion: '4.4', label: 'prohibits the native <select> dropdown', phrase: '<select>' },
  { criterion: '5.1', label: 'states the Peti Kas paper color #F4EFE6', phrase: '#F4EFE6' },
  { criterion: '5.1', label: 'states the Peti Kas carbon ink #1C1917', phrase: '#1C1917' },
  { criterion: '5.1', label: 'describes the Peti Kas thermal paper', phrase: 'thermal paper', ci: true },
  { criterion: '5.1', label: 'describes the Peti Kas calculator keypad', phrase: 'calculator keypad', ci: true },
  { criterion: '5.2', label: 'states the Ronda slate-iron color #121417', phrase: '#121417' },
  { criterion: '5.2', label: 'describes the Ronda field radio', phrase: 'field radio', ci: true },
  { criterion: '5.2', label: 'describes the Ronda telegraph patrol log', phrase: 'telegraph', ci: true },
  { criterion: '5.3', label: 'states the Ritual Stage workbench color #0F1114', phrase: '#0F1114' },
  { criterion: '5.3', label: 'describes the Ritual Stage handsets', phrase: 'handset', ci: true },
  { criterion: '5.3', label: 'describes the Ritual Stage conduit', phrase: 'conduit', ci: true },
  { criterion: '7.1', label: 'allows the font IBM Plex Mono', phrase: 'IBM Plex Mono' },
  { criterion: '7.1', label: 'allows the font Newsreader', phrase: 'Newsreader' },
  { criterion: '7.1', label: 'allows the font Space Grotesk', phrase: 'Space Grotesk' },
  { criterion: '7.2', label: 'requires tabular-nums figures', phrase: 'tabular-nums' },
  { criterion: '7.3', label: 'requires 44 by 44 CSS pixel touch targets', regex: /44\s*[×x]\s*44/i },
  { criterion: '7.3', label: 'names the touch target rule', phrase: 'touch target', ci: true },
];

/** Required phrases and literals of architecture.md, each tagged with its acceptance criterion. */
const ARCHITECTURE_PHRASES = [
  { criterion: '8.3', label: 'states a strict separation', phrase: 'strict separation', ci: true },
  { criterion: '8.3', label: 'names packages/revenant-core', phrase: 'packages/revenant-core' },
  { criterion: '8.3', label: 'names apps/peti-kas', phrase: 'apps/peti-kas' },
  { criterion: '8.3', label: 'names apps/ronda', phrase: 'apps/ronda' },
  { criterion: '8.4', label: 'lets apps import @revenant/core', phrase: '@revenant/core' },
  { criterion: '8.4', label: 'states core imports from no app', phrase: 'imports from no app', ci: true },
  { criterion: '8.4', label: 'states each app imports from no other app', phrase: 'imports from no other app', ci: true },
  { criterion: '8.5', label: 'requires an explicit merge policy', phrase: 'explicit merge policy', ci: true },
  { criterion: '8.5', label: 'cites the append-only policy literal', phrase: 'append-only' },
  { criterion: '8.5', label: 'cites the lww-logical-clock-audit policy literal', phrase: 'lww-logical-clock-audit' },
  { criterion: '8.6', label: 'prohibits paid or external AI APIs', phrase: 'paid or external AI APIs', ci: true },
];

/**
 * The WCAG 2.x relative luminance of a `#rrggbb` color
 * (https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).
 */
function relativeLuminance(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  const linear = (channel8) => {
    const c = channel8 / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * linear((value >> 16) & 0xff) +
    0.7152 * linear((value >> 8) & 0xff) +
    0.0722 * linear(value & 0xff)
  );
}

/** The WCAG 2.x contrast ratio of two `#rrggbb` colors: symmetric and in the range 1 to 21. */
function contrastRatio(hexA, hexB) {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/** The paper surface and the two dark surfaces the steering measures every ink against. */
const PAPER_SURFACE = '#F4EFE6';
const DARK_SURFACES = ['#121417', '#0F1114'];

/** The surfaces that belong to each surface group; a row's own ratios are measured against these. */
const SURFACE_GROUP_SURFACES = { Paper: [PAPER_SURFACE], Dark: DARK_SURFACES };

/**
 * Every ink row the two tables must carry: the hex assigned by its requirement, the surface group
 * it belongs to, and the criterion that assigns the hex. State inks come from Requirements 6.1,
 * 6.2, 6.4, and 6.5; the two base inks are checked under the contrast rule (6.7).
 */
const EXPECTED_INK_ROWS = {
  'ink-alive-paper': { hex: '#1F6A43', group: 'Paper', criterion: '6.1' },
  'ink-alive-dark': { hex: '#52C48A', group: 'Dark', criterion: '6.1' },
  'ink-undead-paper': { hex: '#3E4C59', group: 'Paper', criterion: '6.2' },
  'ink-undead-dark': { hex: '#94A3B8', group: 'Dark', criterion: '6.2' },
  'ink-resurrecting-paper': { hex: '#92400E', group: 'Paper', criterion: '6.4' },
  'ink-resurrecting-dark': { hex: '#F59E0B', group: 'Dark', criterion: '6.4' },
  'ink-conflict-paper': { hex: '#9F1239', group: 'Paper', criterion: '6.5' },
  'ink-conflict-dark': { hex: '#FB7185', group: 'Dark', criterion: '6.5' },
  'ink-carbon': { hex: '#1C1917', group: 'Paper', criterion: '6.7' },
  'ink-aluminum': { hex: '#D7DCE2', group: 'Dark', criterion: '6.7' },
};

/** The eight state inks; their hex values appear exactly once in ui-craft.md (their token row). */
const STATE_INK_TOKENS = [
  'ink-alive-paper',
  'ink-alive-dark',
  'ink-undead-paper',
  'ink-undead-dark',
  'ink-resurrecting-paper',
  'ink-resurrecting-dark',
  'ink-conflict-paper',
  'ink-conflict-dark',
];

/** Splits one markdown table row into trimmed cells with backticks removed. */
function splitTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim().replace(/`/g, ''));
}

/**
 * Finds every pipe table whose header row begins with `Token`, returning `{ header, rows }` with
 * the `|---|` separator skipped. The ink tables are the only `Token`-headed tables in the file.
 */
function parseTokenTables(markdown) {
  const lines = markdown.split('\n');
  const tables = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\|\s*Token\s*\|/.test(lines[i])) {
      continue;
    }
    const header = splitTableRow(lines[i]);
    const rows = [];
    let j = i + 2; // the row after the header and the |---| separator
    while (j < lines.length && lines[j].trimStart().startsWith('|')) {
      rows.push(splitTableRow(lines[j]));
      j += 1;
    }
    tables.push({ header, rows });
    i = j;
  }
  return tables;
}

/** The `#rrggbb` surface each column measures, read from its `vs #rrggbb` header (else `null`). */
function ratioColumnSurfaces(header) {
  return header.map((cell) => {
    const match = /#([0-9A-Fa-f]{6})/.exec(cell);
    return match ? `#${match[1].toUpperCase()}` : null;
  });
}

/**
 * Reads both ink tables into a flat list of rows. Each row is `{ token, group, hex, status,
 * ratios }`, where every ratio is `{ surface, text, value, parenthesized }`. Throws unless the
 * document holds exactly the two expected tables.
 */
function readInkRows(markdown) {
  const tables = parseTokenTables(markdown);
  assert.equal(tables.length, 2, `expected two ink tables in ui-craft.md, found ${tables.length}`);
  const rows = [];
  for (const table of tables) {
    const surfaces = ratioColumnSurfaces(table.header);
    const statusIndex = table.header.length - 1;
    for (const cells of table.rows) {
      const ratios = [];
      for (let col = 0; col < cells.length; col += 1) {
        if (!surfaces[col]) {
          continue;
        }
        const text = cells[col];
        ratios.push({
          surface: surfaces[col],
          text,
          value: text.replace(/[()]/g, ''),
          parenthesized: /^\(.*\)$/.test(text),
        });
      }
      rows.push({
        token: cells[0],
        group: cells[2],
        hex: cells[3].toUpperCase(),
        status: cells[statusIndex],
        ratios,
      });
    }
  }
  return rows;
}

/** The parsed ink row for `token`, or `null`. */
function findInkRow(markdown, token) {
  return readInkRows(markdown).find((row) => row.token === token) ?? null;
}

/** How many times a `#rrggbb` hex appears in `markdown`, case-insensitively. */
function hexOccurrences(markdown, hex) {
  return markdown.match(new RegExp(hex, 'gi'))?.length ?? 0;
}

/**
 * Asserts one parsed ink row against its requirement: the assigned hex, the surface group, a
 * `Pass` status, and, for all three ratio columns, that the shown ratio equals the ratio
 * recomputed from the hex (two decimals). Ratios against the row's own surfaces must be
 * unparenthesized and reach 4.5:1 unrounded; ratios against the other group must be parenthesized.
 */
function assertInkRow(row, token, expected) {
  assert.ok(row, `the ink tables have no row for ${token}`);
  assert.equal(row.hex, expected.hex, `${token} should carry hex ${expected.hex}, not ${row.hex}`);
  assert.equal(row.group, expected.group, `${token} should be in the ${expected.group} group`);
  assert.equal(row.status, 'Pass', `${token} Status should read Pass, not ${JSON.stringify(row.status)}`);
  assert.equal(row.ratios.length, 3, `${token} should show three ratio columns, found ${row.ratios.length}`);
  const ownSurfaces = SURFACE_GROUP_SURFACES[expected.group];
  for (const ratio of row.ratios) {
    const recomputed = contrastRatio(expected.hex, ratio.surface);
    assert.equal(
      ratio.value,
      recomputed.toFixed(2),
      `${token} vs ${ratio.surface}: table shows ${ratio.text}, recomputed ${recomputed.toFixed(2)}`,
    );
    if (ownSurfaces.includes(ratio.surface)) {
      assert.ok(
        !ratio.parenthesized,
        `${token} vs ${ratio.surface} is its own surface; the ratio must not be in parentheses`,
      );
      assert.ok(
        recomputed >= 4.5,
        `${token} vs ${ratio.surface} is ${recomputed.toFixed(4)}:1, below the 4.5:1 rule`,
      );
    } else {
      assert.ok(
        ratio.parenthesized,
        `${token} vs ${ratio.surface} is another group; the ratio must be in parentheses`,
      );
    }
  }
}

/** Validates both ink tables as a unit: exactly the expected tokens, each row correct. Throws. */
function validateInkTables(markdown) {
  const rows = readInkRows(markdown);
  assert.deepEqual(
    rows.map((row) => row.token).sort(),
    Object.keys(EXPECTED_INK_ROWS).sort(),
    'the ink tables do not list exactly the expected tokens',
  );
  for (const [token, expected] of Object.entries(EXPECTED_INK_ROWS)) {
    assertInkRow(
      rows.find((row) => row.token === token) ?? null,
      token,
      expected,
    );
  }
}

describe('steering files exist with inclusion: always front matter (Requirements 4, 8)', () => {
  it('ui-craft.md exists at .kiro/steering/ui-craft.md (4.1)', () => {
    assert.ok(isFile(UI_CRAFT), 'the repository has no .kiro/steering/ui-craft.md');
  });

  it('ui-craft.md opens with the inclusion: always front matter (4.2)', () => {
    assert.ok(
      hasAlwaysFrontMatter(readText(UI_CRAFT)),
      'ui-craft.md must open with ---, inclusion: always, --- on its first three lines',
    );
  });

  it('architecture.md exists at .kiro/steering/architecture.md (8.1)', () => {
    assert.ok(isFile(ARCHITECTURE), 'the repository has no .kiro/steering/architecture.md');
  });

  it('architecture.md opens with the inclusion: always front matter (8.2)', () => {
    assert.ok(
      hasAlwaysFrontMatter(readText(ARCHITECTURE)),
      'architecture.md must open with ---, inclusion: always, --- on its first three lines',
    );
  });
});

describe('ui-craft.md required phrases and literals (Requirements 4, 5, 7)', () => {
  const text = readText(UI_CRAFT);

  for (const spec of UI_CRAFT_PHRASES) {
    it(`${spec.label} (${spec.criterion})`, () => {
      assert.ok(phrasePresent(text, spec), `ui-craft.md is missing ${describeSpec(spec)}`);
    });
  }

  it('does not carry the rejected Resurrecting paper value #B45309 (6.4)', () => {
    assert.ok(!/#B45309/i.test(text), 'ui-craft.md still contains the sub-threshold value #B45309');
  });
});

describe('architecture.md required phrases and literals (Requirement 8)', () => {
  const text = readText(ARCHITECTURE);

  for (const spec of ARCHITECTURE_PHRASES) {
    it(`${spec.label} (${spec.criterion})`, () => {
      assert.ok(phrasePresent(text, spec), `architecture.md is missing ${describeSpec(spec)}`);
    });
  }

  it('uses only the canonical lww-logical-clock-audit literal (8.5)', () => {
    assert.ok(
      !text.includes('lww-logical-clock-with-audit'),
      'architecture.md contains the non-canonical literal lww-logical-clock-with-audit',
    );
  });
});

describe('ui-craft.md ink tables (Requirements 6.1, 6.2, 6.4, 6.5, 6.7, 6.8)', () => {
  it('lists exactly the two expected ink tables with all ten tokens (6.8)', () => {
    const rows = readInkRows(readText(UI_CRAFT));
    assert.deepEqual(
      rows.map((row) => row.token).sort(),
      Object.keys(EXPECTED_INK_ROWS).sort(),
    );
  });

  for (const [token, expected] of Object.entries(EXPECTED_INK_ROWS)) {
    it(`${token} carries ${expected.hex} with recomputed ratios and a Pass status (${expected.criterion})`, () => {
      assertInkRow(findInkRow(readText(UI_CRAFT), token), token, expected);
    });
  }

  for (const token of STATE_INK_TOKENS) {
    const { hex } = EXPECTED_INK_ROWS[token];
    it(`the state ink hex ${hex} appears only in the ${token} row (6.8)`, () => {
      assert.equal(
        hexOccurrences(readText(UI_CRAFT), hex),
        1,
        `${hex} should appear exactly once in ui-craft.md`,
      );
    });
  }
});

describe('steering checks reject violations (fault injection, repository unchanged)', () => {
  const uiCraft = readText(UI_CRAFT);
  const architecture = readText(ARCHITECTURE);

  it('a missing direction name fails the phrase check', () => {
    const broken = uiCraft.replace(/Tactile Field Instrument/g, 'Generic SaaS Dashboard');
    assert.ok(!phrasePresent(broken, { phrase: 'Tactile Field Instrument' }));
  });

  it('a dropped front matter line fails the front-matter check', () => {
    const broken = uiCraft.replace('inclusion: always', 'inclusion: fileMatch');
    assert.ok(!hasAlwaysFrontMatter(broken));
  });

  it('a wrong ink hex fails the ink-table check', () => {
    const broken = uiCraft.replace('#1F6A43', '#1F6A44');
    assert.throws(() => validateInkTables(broken));
  });

  it('a miscalculated ratio fails the ink-table check', () => {
    const broken = uiCraft.replace('5.73', '5.74');
    assert.throws(() => validateInkTables(broken));
  });

  it('dropping the parentheses on an off-group ratio fails the ink-table check', () => {
    const broken = uiCraft.replace('(2.81)', '2.81');
    assert.throws(() => validateInkTables(broken));
  });

  it('a non-Pass status fails the ink-table check', () => {
    const broken = uiCraft.replace('| Pass |', '| Fail |');
    assert.throws(() => validateInkTables(broken));
  });

  it('restoring the rejected #B45309 value fails both the hex and the ratio check', () => {
    const broken = uiCraft.replace('#92400E', '#B45309');
    assert.ok(/#B45309/i.test(broken));
    assert.throws(() => validateInkTables(broken));
  });

  it('a renamed policy literal fails the architecture phrase check', () => {
    const broken = architecture.replace(/lww-logical-clock-audit/g, 'lww-logical-clock-with-audit');
    assert.ok(!phrasePresent(broken, { phrase: 'lww-logical-clock-audit' }));
    assert.ok(broken.includes('lww-logical-clock-with-audit'));
  });
});

// -------------------------------------------------------------------------------------------------
// Workspace and app skeletons (Requirements 9, 10, 12, 13, 14, 31.6, 32.2; design C4, C5, C13)
// -------------------------------------------------------------------------------------------------

/** Parsed JSON of a repository file. `readText` strips the byte order mark, so manifests parse. */
function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

/**
 * Every repository-relative file path under `relativeDir`, directories in `skip` pruned by name.
 * Paths use forward slashes and never a leading `./`.
 */
function listFilesUnder(relativeDir, skip = new Set()) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(repoPath(dir), { withFileTypes: true })) {
      const child = dir === '.' ? entry.name : `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!skip.has(entry.name)) {
          walk(child);
        }
      } else {
        files.push(child);
      }
    }
  };
  walk(relativeDir);
  return files;
}

const ROOT_MANIFEST = 'package.json';
const CORE_DIR = 'packages/revenant-core';

/** The five root scripts Requirement 10 names (design C4). `test`, `check:repo`, `verify` are extra. */
const REQUIRED_ROOT_SCRIPTS = ['dev', 'dev:peti-kas', 'dev:ronda', 'typecheck', 'build'];

/** Faults in the root manifest shape: private flag, the two workspace globs, and the named scripts. */
function rootStructureFaults(manifest) {
  const faults = [];
  if (manifest.private !== true) {
    faults.push(`"private" is ${JSON.stringify(manifest.private)}, not true`);
  }
  const workspaces = manifest.workspaces;
  if (
    !Array.isArray(workspaces) ||
    workspaces.length !== 2 ||
    workspaces[0] !== 'packages/*' ||
    workspaces[1] !== 'apps/*'
  ) {
    faults.push(`"workspaces" is ${JSON.stringify(workspaces)}, not ["packages/*","apps/*"]`);
  }
  for (const name of REQUIRED_ROOT_SCRIPTS) {
    const body = manifest.scripts?.[name];
    if (typeof body !== 'string' || body.trim() === '') {
      faults.push(`missing the ${name} script`);
    }
  }
  return faults;
}

/**
 * Faults that would stop a script body from running the same in `cmd.exe` and `/bin/sh`: a single
 * quote, or an inline environment assignment at the start of the command or after `&&`, `||`, `;`.
 */
function scriptPortabilityFaults(scripts) {
  const faults = [];
  for (const [name, body] of Object.entries(scripts ?? {})) {
    if (typeof body !== 'string') {
      continue;
    }
    if (body.includes("'")) {
      faults.push(`${name}: single quote`);
    }
    if (/(?:^|&&|\|\||;)\s*[A-Za-z_][A-Za-z0-9_]*=/.test(body)) {
      faults.push(`${name}: inline environment assignment`);
    }
  }
  return faults;
}

describe('root workspace manifest (Requirements 9.1, 10.1, 10.2, 10.6, 10.7)', () => {
  it('is private, declares exactly packages/* and apps/*, and has the required scripts (9.1, 10.1, 10.2, 10.6, 10.7)', () => {
    const faults = rootStructureFaults(readJson(ROOT_MANIFEST));
    assert.deepEqual(faults, [], `root package.json: ${faults.join('; ')}`);
  });

  it('runs every root script body unchanged in cmd.exe and /bin/sh (10.5)', () => {
    const faults = scriptPortabilityFaults(readJson(ROOT_MANIFEST).scripts);
    assert.deepEqual(faults, [], `non-portable script bodies: ${faults.join('; ')}`);
  });
});

/** Repository-relative paths of every `package-lock.json` outside `node_modules` and `.git`. */
function packageLockPaths() {
  return listFilesUnder('.', new Set(['node_modules', '.git'])).filter(
    (file) => path.basename(file) === 'package-lock.json',
  );
}

describe('install layout (Requirements 9.3, 9.4)', () => {
  it('holds exactly one package-lock.json, at the repository root (9.3)', () => {
    assert.deepEqual(packageLockPaths(), ['package-lock.json']);
  });

  it('links node_modules/@revenant/core to packages/revenant-core (9.4)', () => {
    assert.equal(
      comparablePath(repoPath('node_modules/@revenant/core')),
      comparablePath(repoPath(CORE_DIR)),
      'node_modules/@revenant/core does not resolve to packages/revenant-core',
    );
  });
});

/**
 * The two app skeletons. One shape, values from the design C13 table. `surface` is the base surface,
 * `background_color`, and `theme_color`; `heading` and `subtitle` are the placeholder text.
 */
const APPS = [
  {
    name: 'Peti Kas',
    dir: 'apps/peti-kas',
    port: 5173,
    surface: '#F4EFE6',
    title: 'Peti Kas — Offline Night-Market Cashbox',
    shortName: 'Peti Kas',
    heading: 'Peti Kas',
    subtitle: 'Offline Night-Market Cashbox',
  },
  {
    name: 'Ronda',
    dir: 'apps/ronda',
    port: 5174,
    surface: '#121417',
    title: 'Ronda — Offline Neighborhood Night-Watch Log',
    shortName: 'Ronda',
    heading: 'Ronda',
    subtitle: 'Offline Neighborhood Night-Watch Log',
  },
];

/** `server.port` (a number) and `server.strictPort` (a boolean) read from a Vite config's source. */
function readViteServer(text) {
  const port = /\bport:\s*(\d+)\b/.exec(text);
  const strictPort = /\bstrictPort:\s*(true|false)\b/.exec(text);
  return {
    port: port ? Number(port[1]) : null,
    strictPort: strictPort ? strictPort[1] === 'true' : null,
  };
}

/** Faults in a Vite server block: a non-integer port, the wrong fixed port, or `strictPort` off. */
function viteServerFaults(server, expectedPort) {
  const faults = [];
  if (!Number.isInteger(server.port)) {
    faults.push(`port is ${JSON.stringify(server.port)}, not a number`);
  } else if (server.port !== expectedPort) {
    faults.push(`port is ${server.port}, not ${expectedPort}`);
  }
  if (server.strictPort !== true) {
    faults.push('strictPort is not true');
  }
  return faults;
}

/** Whether two values are integers that differ: the fixed dev ports must not collide. */
function portsDiffer(a, b) {
  return Number.isInteger(a) && Number.isInteger(b) && a !== b;
}

describe('Vite dev server ports (Requirement 10.3)', () => {
  for (const app of APPS) {
    it(`${app.name} fixes port ${app.port} with strictPort (10.3)`, () => {
      const faults = viteServerFaults(readViteServer(readText(`${app.dir}/vite.config.ts`)), app.port);
      assert.deepEqual(faults, [], `${app.dir}/vite.config.ts: ${faults.join('; ')}`);
    });
  }

  it('the two apps serve on different ports (10.3)', () => {
    const [a, b] = APPS.map((app) => readViteServer(readText(`${app.dir}/vite.config.ts`)).port);
    assert.ok(portsDiffer(a, b), `both apps use port ${a}`);
  });
});

/** Files every app skeleton must have, relative to the app directory (design C13). */
const REQUIRED_APP_FILES = [
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'index.html',
  'public/manifest.webmanifest',
  'src/main.tsx',
  'src/index.css',
  'src/App.tsx',
];

/** Faults in an app manifest's dependency lists: a missing runtime or dev dependency (design C13). */
function appDependencyFaults(manifest) {
  const faults = [];
  const dependencies = manifest.dependencies ?? {};
  const devDependencies = manifest.devDependencies ?? {};
  for (const name of ['@revenant/core', 'react', 'react-dom']) {
    if (!(name in dependencies)) {
      faults.push(`dependencies lack ${name}`);
    }
  }
  for (const name of [
    '@tailwindcss/vite',
    '@types/react',
    '@types/react-dom',
    '@vitejs/plugin-react',
    'tailwindcss',
    'vite',
  ]) {
    if (!(name in devDependencies)) {
      faults.push(`devDependencies lack ${name}`);
    }
  }
  return faults;
}

/** Faults in a Vite config's plugins: the React or Tailwind plugin not imported or not registered. */
function vitePluginFaults(text) {
  const faults = [];
  if (!text.includes('@vitejs/plugin-react')) {
    faults.push('does not import @vitejs/plugin-react');
  }
  if (!text.includes('@tailwindcss/vite')) {
    faults.push('does not import @tailwindcss/vite');
  }
  if (!/\breact\(\)/.test(text)) {
    faults.push('does not register react()');
  }
  if (!/\btailwindcss\(\)/.test(text)) {
    faults.push('does not register tailwindcss()');
  }
  return faults;
}

/** The three source extensions an app `src` tree may hold (design C13). */
const ALLOWED_SRC_EXTENSIONS = new Set(['.ts', '.tsx', '.css']);

/** The paths whose extension is not `.ts`, `.tsx`, or `.css`. Future `.ts` files keep this valid. */
function disallowedSrcFiles(paths) {
  return paths.filter((file) => !ALLOWED_SRC_EXTENSIONS.has(path.extname(file)));
}

describe('app skeleton files, dependencies, and plugins (Requirements 12.1, 12.2)', () => {
  for (const app of APPS) {
    for (const file of REQUIRED_APP_FILES) {
      it(`${app.name} has ${file} (12.1)`, () => {
        assert.ok(isFile(`${app.dir}/${file}`), `${app.dir}/${file} is missing`);
      });
    }

    it(`${app.name} declares the expected dependencies and devDependencies (12.2)`, () => {
      const faults = appDependencyFaults(readJson(`${app.dir}/package.json`));
      assert.deepEqual(faults, [], `${app.dir}/package.json: ${faults.join('; ')}`);
    });

    it(`${app.name} registers the React and Tailwind Vite plugins (12.2)`, () => {
      const faults = vitePluginFaults(readText(`${app.dir}/vite.config.ts`));
      assert.deepEqual(faults, [], `${app.dir}/vite.config.ts: ${faults.join('; ')}`);
    });

    it(`${app.name} src holds only .ts, .tsx, and .css files (12.2)`, () => {
      const stray = disallowedSrcFiles(listFilesUnder(`${app.dir}/src`));
      assert.deepEqual(stray, [], `unexpected src files: ${stray.join(', ')}`);
    });
  }
});

/** Whether `index.html` has a `<link rel="manifest">` whose href is `/manifest.webmanifest`. */
function manifestLinkPresent(html) {
  return (html.match(/<link\b[^>]*>/gi) ?? []).some(
    (tag) => /rel=["']manifest["']/.test(tag) && /href=["']\/manifest\.webmanifest["']/.test(tag),
  );
}

/** Faults in a PWA manifest against its app's expected values (design C13, Requirements 13.2 to 13.5). */
function manifestFaults(manifest, app) {
  const faults = [];
  const expected = {
    name: app.title,
    short_name: app.shortName,
    start_url: '/',
    display: 'standalone',
    background_color: app.surface,
    theme_color: app.surface,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (manifest[key] !== value) {
      faults.push(`${key} is ${JSON.stringify(manifest[key])}, not ${JSON.stringify(value)}`);
    }
  }
  const sizes = Array.isArray(manifest.icons) ? manifest.icons.map((icon) => icon?.sizes) : [];
  for (const size of ['192x192', '512x512']) {
    if (!sizes.includes(size)) {
      faults.push(`icons lack a ${size} entry`);
    }
  }
  return faults;
}

/** The 8-byte PNG file signature. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The pixel size stated in a PNG's IHDR header. Throws when the buffer is not a PNG with an IHDR. */
function readPngSize(buffer) {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('not a PNG file (bad signature)');
  }
  if (buffer.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new Error('PNG has no IHDR header');
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** Faults when a PNG's stated size differs from the manifest's declared `width`×`height`. */
function pngSizeFaults(buffer, width, height) {
  const size = readPngSize(buffer);
  const faults = [];
  if (size.width !== width) {
    faults.push(`width ${size.width} != ${width}`);
  }
  if (size.height !== height) {
    faults.push(`height ${size.height} != ${height}`);
  }
  return faults;
}

describe('PWA manifests and icons (Requirements 13.1, 13.2, 13.3, 13.4, 13.5)', () => {
  for (const app of APPS) {
    it(`${app.name} index.html links /manifest.webmanifest (13.1)`, () => {
      assert.ok(
        manifestLinkPresent(readText(`${app.dir}/index.html`)),
        `${app.dir}/index.html has no <link rel="manifest" href="/manifest.webmanifest">`,
      );
    });

    it(`${app.name} manifest parses and carries the exact values (13.2, 13.3, 13.4)`, () => {
      const faults = manifestFaults(readJson(`${app.dir}/public/manifest.webmanifest`), app);
      assert.deepEqual(faults, [], `${app.dir} manifest: ${faults.join('; ')}`);
    });

    it(`${app.name} ships 192 and 512 icons whose PNG headers match (13.5)`, () => {
      const manifest = readJson(`${app.dir}/public/manifest.webmanifest`);
      for (const icon of manifest.icons) {
        const iconPath = `${app.dir}/public${icon.src}`;
        assert.ok(isFile(iconPath), `${iconPath} is missing`);
        const [width, height] = icon.sizes.split('x').map(Number);
        const faults = pngSizeFaults(readFileSync(repoPath(iconPath)), width, height);
        assert.deepEqual(faults, [], `${iconPath}: ${faults.join('; ')}`);
      }
    });
  }
});

/** The three pictographic characters the steering allows in source (design C13: ©, ®, ™). */
const ALLOWED_PICTOGRAPHIC = new Set(['\u00A9', '\u00AE', '\u2122']);

/** Faults in UI source: an emoji (any other Extended_Pictographic), `<select`, or `rounded-xl`. */
function prohibitedContentFaults(text) {
  const faults = [];
  const seen = new Set();
  for (const ch of text) {
    if (seen.has(ch) || ALLOWED_PICTOGRAPHIC.has(ch)) {
      continue;
    }
    if (/\p{Extended_Pictographic}/u.test(ch)) {
      seen.add(ch);
      faults.push(`pictographic U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
    }
  }
  if (text.includes('<select')) {
    faults.push('<select element');
  }
  if (text.includes('rounded-xl')) {
    faults.push('rounded-xl class');
  }
  return faults;
}

/** CSS with `/* *\/` comments removed, so a color word inside a comment is not read as a value. */
function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The `#rrggbb` values of `color:` declarations (not `background-color` or `color-scheme`). */
function textColorHexes(css) {
  const hexes = [];
  for (const declaration of stripCssComments(css).split(/[{};]/)) {
    const match = /^\s*color\s*:\s*(#[0-9a-fA-F]{6})\b/.exec(declaration);
    if (match) {
      hexes.push(match[1].toUpperCase());
    }
  }
  return hexes;
}

/** The `#rrggbb` values inside `text-[#rrggbb]` arbitrary classes in a TSX source. */
function arbitraryTextHexes(tsx) {
  const hexes = [];
  for (const match of tsx.matchAll(/text-\[(#[0-9a-fA-F]{6})\]/g)) {
    hexes.push(match[1].toUpperCase());
  }
  return hexes;
}

/** The first `background-color: #rrggbb` value in a stylesheet, or `null`. */
function backgroundColorHex(css) {
  for (const declaration of stripCssComments(css).split(/[{};]/)) {
    const match = /^\s*background-color\s*:\s*(#[0-9a-fA-F]{6})\b/.exec(declaration);
    if (match) {
      return match[1].toUpperCase();
    }
  }
  return null;
}

/** The text inks that fall below 4.5:1 against `surface`, judged on the unrounded ratio. */
function textContrastFaults(hexes, surface) {
  return hexes
    .filter((hex) => contrastRatio(hex, surface) < 4.5)
    .map((hex) => `${hex} vs ${surface} is ${contrastRatio(hex, surface).toFixed(4)}:1`);
}

describe('placeholder shell content and contrast (Requirements 14.1, 14.3, 14.4, 14.5)', () => {
  for (const app of APPS) {
    it(`${app.name} App.tsx shows the app name and subtitle (14.1)`, () => {
      const app_tsx = readText(`${app.dir}/src/App.tsx`);
      assert.ok(app_tsx.includes(app.heading), `App.tsx lacks the name ${JSON.stringify(app.heading)}`);
      assert.ok(app_tsx.includes(app.subtitle), `App.tsx lacks the subtitle ${JSON.stringify(app.subtitle)}`);
    });

    it(`${app.name} index.css sets the base surface ${app.surface} (14.3)`, () => {
      assert.equal(backgroundColorHex(readText(`${app.dir}/src/index.css`)), app.surface);
    });

    it(`${app.name} text colors reach 4.5:1 against the surface (14.4)`, () => {
      const hexes = [
        ...textColorHexes(readText(`${app.dir}/src/index.css`)),
        ...arbitraryTextHexes(readText(`${app.dir}/src/App.tsx`)),
      ];
      assert.ok(hexes.length > 0, 'no text color found to check');
      const faults = textContrastFaults(hexes, app.surface);
      assert.deepEqual(faults, [], `low-contrast text: ${faults.join('; ')}`);
    });

    it(`${app.name} source and index.html carry no emoji, <select>, or rounded-xl (14.5)`, () => {
      const files = [...listFilesUnder(`${app.dir}/src`), `${app.dir}/index.html`];
      for (const file of files) {
        const faults = prohibitedContentFaults(readText(file));
        assert.deepEqual(faults, [], `${file}: ${faults.join('; ')}`);
      }
    });
  }
});

/** The exact package names of the Yjs and IndexedDB family (architecture steering, Requirement 31.6). */
const PROHIBITED_SYNC_PACKAGES = new Set(['yjs', 'idb', 'dexie', 'localforage', 'fake-indexeddb']);

/** Whether a package name belongs to the Yjs and IndexedDB family: `yjs`, `y-*`, `@y-*`, or the set. */
function isProhibitedSyncPackage(name) {
  return PROHIBITED_SYNC_PACKAGES.has(name) || /^y-/.test(name) || /^@y-/.test(name);
}

/**
 * Phase 4 lifts the ban for exactly two packages, and only for core's runtime `dependencies`: the Yjs
 * document model and its IndexedDB store. Every other member of the family stays banned everywhere.
 */
const PHASE_4_SYNC_PACKAGES = ['yjs', 'y-indexeddb'];

/** Whether a manifest may declare a family package: only core's `dependencies` may hold the Phase 4 pair. */
function allowedSyncDeclaration(manifestPath, field, name) {
  return manifestPath === `${CORE_DIR}/package.json` && field === 'dependencies' && PHASE_4_SYNC_PACKAGES.includes(name);
}

/** Packages of paid or external AI services; no workspace declares or installs one (Requirement 8.6). */
const AI_API_PACKAGE_RES = [
  /^openai$/,
  /^@openai\//,
  /^@azure\/openai$/,
  /^@anthropic-ai\//,
  /^@google\/(?:generative-ai|genai)$/,
  /^@google-cloud\/(?:vertexai|aiplatform)$/,
  /^@mistralai\//,
  /^@huggingface\/inference$/,
  /^@aws-sdk\/client-bedrock/,
  /^@ai-sdk\//,
  /^@langchain\//,
  /^(?:ai|langchain|cohere-ai|groq-sdk|replicate|together-ai)$/,
];

/** Whether a package name is a client of a paid or external AI service. */
function isAiApiPackage(name) {
  return AI_API_PACKAGE_RES.some((re) => re.test(name));
}

/** The dependency names declared across all four dependency fields of a manifest. */
function dependencyNamesInManifest(manifest) {
  const names = new Set();
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      names.add(name);
    }
  }
  return names;
}

/** The installed package names in a lockfile, read from the last `node_modules/` segment of each key. */
function lockfilePackageNames(lock) {
  const names = new Set();
  for (const key of Object.keys(lock.packages ?? {})) {
    const marker = key.lastIndexOf('node_modules/');
    if (marker === -1) {
      continue;
    }
    const name = key.slice(marker + 'node_modules/'.length);
    if (name) {
      names.add(name);
    }
  }
  return names;
}

/** The lockfile packages (by name; workspaces by path) that list `name` as a dependency of any kind. */
function lockfileDependents(lock, name) {
  return Object.entries(lock.packages ?? {})
    .filter(([, entry]) =>
      [entry.dependencies, entry.optionalDependencies, entry.peerDependencies].some((deps) => deps && name in deps),
    )
    .map(([key]) => {
      const marker = key.lastIndexOf('node_modules/');
      return marker === -1 ? key : key.slice(marker + 'node_modules/'.length);
    });
}

/**
 * `idb` is the one other family package the lockfile may hold: vite-plugin-pwa installs the Workbox
 * packages, and two of them (workbox-expiration, workbox-background-sync) depend on it. It is
 * tolerated only while Workbox packages are its sole dependents; no workspace may declare it.
 */
function lockfileSyncOffenders(lock) {
  return [...lockfilePackageNames(lock)].filter((name) => {
    if (!isProhibitedSyncPackage(name) || PHASE_4_SYNC_PACKAGES.includes(name)) {
      return false;
    }
    const dependents = lockfileDependents(lock, name);
    return !(name === 'idb' && dependents.length > 0 && dependents.every((dependent) => /^workbox-/.test(dependent)));
  });
}

/** Every manifest the sync and AI package checks read. */
const ALL_MANIFESTS = [ROOT_MANIFEST, `${CORE_DIR}/package.json`, ...APPS.map((app) => `${app.dir}/package.json`)];

/** Every `manifest: field: name` that `isBanned` flags, across all four dependency fields. */
function declaredOffenders(isBanned, isAllowed = () => false) {
  const offenders = [];
  for (const manifest of ALL_MANIFESTS) {
    const json = readJson(manifest);
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const name of Object.keys(json[field] ?? {})) {
        if (isBanned(name) && !isAllowed(manifest, field, name)) {
          offenders.push(`${manifest}: ${field}: ${name}`);
        }
      }
    }
  }
  return offenders;
}

describe('Yjs and IndexedDB packages stay inside core (Phase 4, Requirement 31.6)', () => {
  it('only core declares yjs and y-indexeddb, and no manifest declares another sync package (31.6)', () => {
    const offenders = declaredOffenders(isProhibitedSyncPackage, allowedSyncDeclaration);
    assert.deepEqual(offenders, [], `banned dependencies: ${offenders.join('; ')}`);
  });

  it('the lockfile installs no sync package beyond yjs, y-indexeddb, and the idb that Workbox uses (31.6)', () => {
    const offenders = lockfileSyncOffenders(readJson('package-lock.json'));
    assert.deepEqual(offenders, [], `banned installed packages: ${offenders.join(', ')}`);
  });
});

describe('no paid or external AI API packages (Requirement 8.6)', () => {
  it('no manifest declares an AI API client package (8.6)', () => {
    const offenders = declaredOffenders(isAiApiPackage);
    assert.deepEqual(offenders, [], `AI API dependencies: ${offenders.join('; ')}`);
  });

  it('the lockfile installs no AI API client package (8.6)', () => {
    const offenders = [...lockfilePackageNames(readJson('package-lock.json'))].filter(isAiApiPackage);
    assert.deepEqual(offenders, [], `installed AI API packages: ${offenders.join(', ')}`);
  });
});

/** A path for equality checks: resolved, forward-slashed, and lower-cased on Windows. */
function normalizeProgramPath(filePath) {
  const resolved = path.resolve(filePath).replace(/\\/g, '/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * The normalized file set of a workspace's TypeScript program, from `tsc --noEmit --listFilesOnly`.
 * `--no` stops npx from fetching a `tsc` package; `shell: true` lets Windows spawn the `.cmd` shim.
 * The command is one string because Node 24 deprecates an argument array with `shell: true`
 * (DEP0190). Every word is a fixed literal without spaces, so the shell passes them unchanged.
 */
function programFiles(workspaceDir) {
  const result = spawnSync('npx --no -- tsc --noEmit --listFilesOnly', {
    cwd: repoPath(workspaceDir),
    shell: true,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) {
    throw new Error(`npx tsc did not start in ${workspaceDir}: ${result.error.message}`);
  }
  const lines = (result.stdout ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) {
    throw new Error(`tsc --listFilesOnly printed nothing in ${workspaceDir}: ${result.stderr?.trim()}`);
  }
  return new Set(lines.map(normalizeProgramPath));
}

/** Every `.ts` and `.tsx` file of a workspace on disk, `node_modules` and `dist` pruned. */
function tsFilesOnDisk(workspaceDir) {
  return listFilesUnder(workspaceDir, new Set(['node_modules', 'dist'])).filter((file) =>
    /\.tsx?$/.test(file),
  );
}

/** The disk files a program does not list. A file left out of the `include` list shows up here. */
function filesMissingFromProgram(diskPaths, programSet) {
  return diskPaths.filter((file) => !programSet.has(normalizeProgramPath(repoPath(file))));
}

describe('TypeScript programs cover every source file (Requirement 32.2)', () => {
  for (const workspaceDir of [CORE_DIR, ...APPS.map((app) => app.dir)]) {
    it(`${workspaceDir} program lists every .ts and .tsx file on disk (32.2)`, () => {
      const missing = filesMissingFromProgram(tsFilesOnDisk(workspaceDir), programFiles(workspaceDir));
      assert.deepEqual(missing, [], `files outside the program: ${missing.join(', ')}`);
    });
  }
});

/** The class tokens of a TSX source: literal and brace-wrapped `className` values, split on spaces. */
const CLASSNAME_RE =
  /className\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)\s*\})/g;

function classTokens(tsx) {
  const tokens = new Set();
  for (const match of tsx.matchAll(CLASSNAME_RE)) {
    const template = match[5];
    // A template literal with an interpolation cannot be read statically, so it is skipped.
    const raw = match[1] ?? match[2] ?? match[3] ?? match[4] ?? (template && !template.includes('${') ? template : null);
    if (raw == null) {
      continue;
    }
    for (const token of raw.split(/\s+/)) {
      if (token) {
        tokens.add(token);
      }
    }
  }
  return [...tokens];
}

/** A CSS identifier escaped the way `CSS.escape` and Tailwind's class selectors escape it. */
function cssEscapeIdentifier(value) {
  const str = String(value);
  const first = str.charCodeAt(0);
  let out = '';
  for (let index = 0; index < str.length; index += 1) {
    const code = str.charCodeAt(index);
    if (code === 0x0000) {
      out += '\uFFFD';
    } else if (
      (code >= 0x0001 && code <= 0x001f) ||
      code === 0x007f ||
      (index === 0 && code >= 0x0030 && code <= 0x0039) ||
      (index === 1 && code >= 0x0030 && code <= 0x0039 && first === 0x002d)
    ) {
      out += `\\${code.toString(16)} `;
    } else if (index === 0 && code === 0x002d && str.length === 1) {
      out += `\\${str.charAt(index)}`;
    } else if (
      code >= 0x0080 ||
      code === 0x002d ||
      code === 0x005f ||
      (code >= 0x0030 && code <= 0x0039) ||
      (code >= 0x0041 && code <= 0x005a) ||
      (code >= 0x0061 && code <= 0x007a)
    ) {
      out += str.charAt(index);
    } else {
      out += `\\${str.charAt(index)}`;
    }
  }
  return out;
}

/**
 * Whether `css` contains `selector` as a whole class selector: the character after the match must
 * not continue a class name, so a short token does not pass on a longer selector (`.h-1` on `.h-12`).
 */
function cssHasSelector(css, selector) {
  for (let from = css.indexOf(selector); from !== -1; from = css.indexOf(selector, from + 1)) {
    const after = css[from + selector.length] ?? '';
    if (!/[A-Za-z0-9_\-\\]/.test(after)) {
      return true;
    }
  }
  return false;
}

/** The joined text of an app's built CSS bundles. Throws with a build hint when `dist` is absent. */
function appCssText(app) {
  const assetsDir = `${app.dir}/dist/assets`;
  if (statSync(repoPath(assetsDir), { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new Error(`${assetsDir} is missing; run "npm run build" before the repository checks`);
  }
  const cssFiles = readdirSync(repoPath(assetsDir)).filter((file) => file.endsWith('.css'));
  if (cssFiles.length === 0) {
    throw new Error(`${assetsDir} has no .css bundle; run "npm run build" before the repository checks`);
  }
  return cssFiles.map((file) => readText(`${assetsDir}/${file}`)).join('\n');
}

describe('built CSS carries every placeholder utility class (Requirements 12.3, 12.4)', () => {
  for (const app of APPS) {
    it(`${app.name} dist CSS has a selector for every App.tsx class token (12.3, 12.4)`, () => {
      const css = appCssText(app);
      const missing = classTokens(readText(`${app.dir}/src/App.tsx`)).filter(
        (token) => !cssHasSelector(css, `.${cssEscapeIdentifier(token)}`),
      );
      assert.deepEqual(missing, [], `classes absent from the CSS: ${missing.join(', ')}`);
    });
  }
});

describe('workspace and app skeleton checks reject violations (fault injection, repository unchanged)', () => {
  const rootManifest = readJson(ROOT_MANIFEST);
  const petiVite = readText('apps/peti-kas/vite.config.ts');
  const petiManifest = readJson('apps/peti-kas/public/manifest.webmanifest');
  const petiCss = readText('apps/peti-kas/src/index.css');
  const petiApp = readText('apps/peti-kas/src/App.tsx');
  const petiIcon = readFileSync(repoPath('apps/peti-kas/public/icons/icon-192.png'));

  it('a non-private root manifest fails the structure check', () => {
    assert.ok(rootStructureFaults({ ...rootManifest, private: false }).length > 0);
  });

  it('wrong workspace globs fail the structure check', () => {
    assert.ok(rootStructureFaults({ ...rootManifest, workspaces: ['*'] }).length > 0);
  });

  it('a dropped required script fails the structure check', () => {
    const scripts = { ...rootManifest.scripts };
    delete scripts.typecheck;
    assert.ok(rootStructureFaults({ ...rootManifest, scripts }).length > 0);
  });

  it('the real root script bodies are portable', () => {
    assert.deepEqual(scriptPortabilityFaults(rootManifest.scripts), []);
  });

  it('a single-quoted script body fails the portability check', () => {
    assert.ok(scriptPortabilityFaults({ demo: "echo 'hi'" }).length > 0);
  });

  it('an inline environment assignment fails the portability check', () => {
    assert.ok(scriptPortabilityFaults({ demo: 'NODE_ENV=production vite build' }).length > 0);
    assert.ok(scriptPortabilityFaults({ demo: 'vite build && FOO=1 node x' }).length > 0);
  });

  it('a Vite config without strictPort fails the server check', () => {
    const broken = readViteServer(petiVite.replace(/,?\s*strictPort:\s*true/, ''));
    assert.ok(viteServerFaults(broken, 5173).length > 0);
  });

  it('two equal ports are rejected', () => {
    assert.equal(portsDiffer(5173, 5173), false);
  });

  it('a missing app dependency fails the dependency check', () => {
    assert.ok(appDependencyFaults({ dependencies: { react: '*', 'react-dom': '*' }, devDependencies: {} }).length > 0);
  });

  it('a Vite config missing the Tailwind plugin fails the plugin check', () => {
    assert.ok(vitePluginFaults(petiVite.replace(/tailwindcss\(\)/, '')).length > 0);
  });

  it('a non-source file in src is caught', () => {
    assert.deepEqual(disallowedSrcFiles(['apps/x/src/App.tsx', 'apps/x/src/data.json']), ['apps/x/src/data.json']);
  });

  it('an index.html without the manifest link is caught', () => {
    assert.equal(manifestLinkPresent('<head><title>x</title></head>'), false);
    assert.equal(manifestLinkPresent(readText('apps/peti-kas/index.html')), true);
  });

  it('a wrong manifest value fails the manifest check', () => {
    assert.ok(manifestFaults({ ...petiManifest, name: 'Wrong' }, APPS[0]).length > 0);
    assert.ok(manifestFaults({ ...petiManifest, display: 'browser' }, APPS[0]).length > 0);
  });

  it('a manifest missing an icon size fails the manifest check', () => {
    const icons = petiManifest.icons.filter((icon) => icon.sizes !== '512x512');
    assert.ok(manifestFaults({ ...petiManifest, icons }, APPS[0]).length > 0);
  });

  it('a corrupt PNG signature is rejected', () => {
    const broken = Buffer.from(petiIcon);
    broken[0] = 0x00;
    assert.throws(() => readPngSize(broken));
  });

  it('a PNG whose stated size disagrees with the manifest is caught', () => {
    const broken = Buffer.from(petiIcon);
    broken.writeUInt32BE(64, 16);
    assert.ok(pngSizeFaults(broken, 192, 192).length > 0);
  });

  it('an emoji, a <select>, and a rounded-xl class are each caught (14.5)', () => {
    assert.ok(prohibitedContentFaults('const glyph = "\u{1F383}";').length > 0);
    assert.ok(prohibitedContentFaults('<select><option /></select>').length > 0);
    assert.ok(prohibitedContentFaults('<div className="rounded-xl" />').length > 0);
  });

  it('the trademark family and the em dash are allowed in source (14.5)', () => {
    assert.deepEqual(prohibitedContentFaults('\u00A9 \u00AE \u2122 Peti Kas \u2014 Cashbox'), []);
  });

  it('a low-contrast text color fails the contrast check (14.4)', () => {
    assert.ok(textContrastFaults(['#E8E8E8'], '#F4EFE6').length > 0);
    assert.deepEqual(textContrastFaults(textColorHexes(petiCss), APPS[0].surface), []);
  });

  it('a wrong base surface is caught (14.3)', () => {
    assert.notEqual(backgroundColorHex(petiCss.replace('#F4EFE6', '#FFFFFF')), APPS[0].surface);
    assert.equal(backgroundColorHex(petiCss), APPS[0].surface);
  });

  it('banned sync package names are flagged and ordinary y-packages are not (31.6)', () => {
    for (const name of ['yjs', 'y-indexeddb', '@y-rb/core', 'idb', 'dexie', 'localforage', 'fake-indexeddb']) {
      assert.ok(isProhibitedSyncPackage(name), `${name} should be flagged`);
    }
    for (const name of ['y18n', 'yargs', 'yargs-parser', '@types/node', 'react']) {
      assert.ok(!isProhibitedSyncPackage(name), `${name} should not be flagged`);
    }
  });

  it('Phase 4 allows yjs and y-indexeddb only as core runtime dependencies (31.6)', () => {
    const core = `${CORE_DIR}/package.json`;
    for (const name of ['yjs', 'y-indexeddb']) {
      assert.ok(allowedSyncDeclaration(core, 'dependencies', name), `${name} should be allowed in core dependencies`);
      assert.ok(!allowedSyncDeclaration(core, 'devDependencies', name), `${name} should not be a core devDependency`);
      assert.ok(!allowedSyncDeclaration('apps/ronda/package.json', 'dependencies', name), `${name} should not be allowed in an app`);
      assert.ok(!allowedSyncDeclaration(ROOT_MANIFEST, 'dependencies', name), `${name} should not be allowed at the root`);
    }
    for (const name of ['idb', 'dexie', 'localforage', 'fake-indexeddb', 'y-websocket', 'y-protocols', '@y-rb/core']) {
      assert.ok(!allowedSyncDeclaration(core, 'dependencies', name), `${name} should stay banned in core`);
    }
  });

  it('the lockfile tolerates idb only as a dependency of Workbox packages (31.6)', () => {
    const lockWith = (dependents, extra = {}) => ({
      packages: {
        '': {},
        'node_modules/yjs': {},
        'node_modules/y-indexeddb': {},
        'node_modules/idb': {},
        ...Object.fromEntries(dependents.map((key) => [key, { dependencies: { idb: '^7.0.1' } }])),
        ...extra,
      },
    });
    assert.deepEqual(lockfileSyncOffenders(lockWith(['node_modules/workbox-expiration', 'node_modules/workbox-background-sync'])), []);
    assert.deepEqual(lockfileSyncOffenders(lockWith(['node_modules/workbox-expiration', 'apps/ronda'])), ['idb']);
    assert.deepEqual(lockfileSyncOffenders(lockWith(['node_modules/some-other-lib'])), ['idb']);
    assert.deepEqual(lockfileSyncOffenders(lockWith([])), ['idb']);
    assert.deepEqual(
      lockfileSyncOffenders(lockWith(['node_modules/workbox-expiration'], { 'node_modules/dexie': {}, 'node_modules/y-websocket': {} })),
      ['dexie', 'y-websocket'],
    );
  });

  it('AI API client packages are flagged and look-alikes are not (8.6)', () => {
    for (const name of ['openai', '@anthropic-ai/sdk', '@google/generative-ai', '@google/genai', 'ai', '@ai-sdk/openai', 'langchain', '@langchain/core', 'cohere-ai']) {
      assert.ok(isAiApiPackage(name), `${name} should be flagged`);
    }
    for (const name of ['react', 'ajv', 'airtable', 'ai-lib', 'yjs', 'workbox-build', '@types/node']) {
      assert.ok(!isAiApiPackage(name), `${name} should not be flagged`);
    }
  });

  it('a source file missing from the program is caught (32.2)', () => {
    assert.deepEqual(
      filesMissingFromProgram(['apps/peti-kas/src/orphan.tsx'], new Set()),
      ['apps/peti-kas/src/orphan.tsx'],
    );
  });

  it('an absent class token and a prefix-only match fail the selector check (12.3, 12.4)', () => {
    assert.equal(cssHasSelector('.flex{display:flex}', `.${cssEscapeIdentifier('hidden')}`), false);
    assert.equal(cssHasSelector('.h-12{height:3rem}', `.${cssEscapeIdentifier('h-1')}`), false);
    assert.equal(cssHasSelector('.border-current\\/15{}', `.${cssEscapeIdentifier('border-current/15')}`), true);
  });
});

// -------------------------------------------------------------------------------------------------
// Engine boundary and import rules (Requirements 8.4, 11, 12.5, 12.6, 15.5, 31.1 to 31.4; design
// Dependency rules, Engine replacement path, C5, C6, C11, C13)
// -------------------------------------------------------------------------------------------------

/** The core package name: the only specifier through which apps reach core (Requirement 12.5). */
const CORE_PACKAGE = '@revenant/core';

/** Each app's package name (design C13), so that a bare specifier naming an app is recognized. */
const APP_PACKAGES = new Map([
  ['apps/peti-kas', '@revenant/peti-kas'],
  ['apps/ronda', '@revenant/ronda'],
]);

/** Characters that end a line. They also end strings, regular expressions, and line comments. */
const LINE_TERMINATORS = new Set(['\n', '\r', '\u2028', '\u2029']);

/** Keywords after which a `/` starts a regular expression literal instead of a division. */
const KEYWORDS_BEFORE_EXPRESSION = new Set([
  'await', 'case', 'delete', 'do', 'else', 'in', 'instanceof', 'new', 'of', 'return', 'throw',
  'typeof', 'void', 'yield',
]);

/** A name, a keyword, or a `#private` name at the sticky position. */
const IDENTIFIER_RE = /#?[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*/uy;

/** A numeric literal at the sticky position, read loosely: digits, letters, separators, and dots. */
const NUMBER_RE = /\.?\d[\w.]*/y;

/** The index of the first line terminator at or after `index`, or the source length. */
function lineEndOf(source, index) {
  let end = index;
  while (end < source.length && !LINE_TERMINATORS.has(source[end])) {
    end += 1;
  }
  return end;
}

/**
 * Reads template literal text from `index`, just after a backtick or after the `}` that ends a
 * substitution, up to the closing backtick (`closed: true`) or the next `${` (`closed: false`).
 */
function readTemplateText(source, index) {
  for (let at = index; at < source.length; at += 1) {
    if (source[at] === '\\') {
      at += 1;
    } else if (source[at] === '`') {
      return { text: source.slice(index, at), end: at + 1, closed: true };
    } else if (source[at] === '$' && source[at + 1] === '{') {
      return { text: source.slice(index, at), end: at + 2, closed: false };
    }
  }
  return { text: source.slice(index), end: source.length, closed: true };
}

/**
 * Where the regular expression literal that starts with the `/` at `index` ends, or -1 when that
 * `/` divides. A literal follows an operator, an opening bracket, a comma, a keyword such as
 * `return`, or nothing; a division follows a name, a literal, or a closing bracket. A literal ends
 * on its own line, so a misread `/` affects one line at most.
 */
function regexEnd(source, index, previous) {
  const startsLiteral =
    previous === undefined ||
    (previous.type === 'punct' && ![')', ']', '}'].includes(previous.value)) ||
    (previous.type === 'ident' && KEYWORDS_BEFORE_EXPRESSION.has(previous.value));
  if (!startsLiteral) {
    return -1;
  }
  let inClass = false;
  for (let at = index + 1; at < source.length; at += 1) {
    const ch = source[at];
    if (LINE_TERMINATORS.has(ch) || (ch === '\\' && LINE_TERMINATORS.has(source[at + 1]))) {
      return -1;
    }
    if (ch === '\\') {
      at += 1;
    } else if (ch === '[') {
      inClass = true;
    } else if (ch === ']') {
      inClass = false;
    } else if (ch === '/' && !inClass) {
      let end = at + 1;
      while (end < source.length && /[\p{ID_Continue}$]/u.test(source[end])) {
        end += 1;
      }
      return end;
    }
  }
  return -1;
}

/**
 * Splits JavaScript or TypeScript source into tokens and skips whitespace and comments, so text in
 * comments, strings, template literals, and regular expressions is never read as code. A token is
 * `{ type, value, start, depth, newlineBefore }`:
 * - `ident`: a name or keyword. `punct`: one punctuator character, or `${`, or `</` in TSX.
 * - `string`: a quoted string; `value` is the text between the quotes as written.
 * - `template`: template literal text; `value` is the text of a literal without substitutions and
 *   `null` for each part of one with substitutions, whose code is tokenized like any other.
 * - `number` and `regex`.
 * `depth` counts the brackets and substitutions open around the token (a bracket and its closer
 * share the outer depth); `newlineBefore` marks a line break before the token. `references` lists
 * the `/// <reference types|path="..." />` directives above the first token, the only place where
 * TypeScript reads them. JSX text is tokenized as code; a quote in it ends at the line break.
 */
function tokenize(source, { jsx = false } = {}) {
  const tokens = [];
  const references = [];
  // The closer each open bracket waits for: `)`, `]`, `}`, or a backtick for a template substitution.
  const open = [];
  let newlineBefore = false;
  let index = source.startsWith('#!') ? lineEndOf(source, 0) : 0;

  const emit = (type, value, start) => {
    tokens.push({ type, value, start, depth: open.length, newlineBefore });
    newlineBefore = false;
  };
  // Emits the template text read from `from`, opened by the backtick or `}` at `start`; returns its end.
  const templatePart = (from, start) => {
    const part = readTemplateText(source, from);
    emit('template', part.closed && source[start] === '`' ? part.text : null, start);
    if (!part.closed) {
      emit('punct', '${', part.end - 2);
      open.push('`');
    }
    return part.end;
  };

  while (index < source.length) {
    const start = index;
    const ch = source[index];
    const next = source[index + 1];
    if (LINE_TERMINATORS.has(ch)) {
      newlineBefore = true;
      index += 1;
    } else if (/\s/u.test(ch)) {
      index += 1;
    } else if (ch === '/' && next === '/') {
      index = lineEndOf(source, index);
      const directive = /^\/\/\/\s*<reference\s+(types|path)\s*=\s*(["'])(.*?)\2/.exec(source.slice(start, index));
      if (directive && tokens.length === 0) {
        references.push({ kind: directive[1], value: directive[3], start });
      }
    } else if (ch === '/' && next === '*') {
      const close = source.indexOf('*/', index + 2);
      index = close === -1 ? source.length : close + 2;
      if ([...source.slice(start, index)].some((c) => LINE_TERMINATORS.has(c))) {
        newlineBefore = true;
      }
    } else if (ch === '"' || ch === "'") {
      index += 1;
      while (index < source.length && source[index] !== ch && !LINE_TERMINATORS.has(source[index])) {
        index += source[index] === '\\' ? 2 : 1;
      }
      emit('string', source.slice(start + 1, index), start);
      if (source[index] === ch) {
        index += 1;
      }
    } else if (ch === '`') {
      index = templatePart(index + 1, start);
    } else if (ch === '}') {
      // A `}` closes the innermost brace or substitution, and any bracket left open inside it.
      const at = open.findLastIndex((closer) => closer === '}' || closer === '`');
      const closer = at === -1 ? null : open[at];
      if (at !== -1) {
        open.length = at;
      }
      if (closer === '`') {
        index = templatePart(index + 1, start);
      } else {
        emit('punct', '}', start);
        index += 1;
      }
    } else if (ch === '(' || ch === '[' || ch === '{') {
      emit('punct', ch, start);
      open.push({ '(': ')', '[': ']', '{': '}' }[ch]);
      index += 1;
    } else if (ch === ')' || ch === ']') {
      // A stray closer, which only unbalanced text produces, closes nothing.
      if (open.at(-1) === ch) {
        open.pop();
      }
      emit('punct', ch, start);
      index += 1;
    } else if (ch === '<' && next === '/' && jsx) {
      emit('punct', '</', start);
      index += 2;
    } else if (ch === '/') {
      const end = regexEnd(source, index, tokens.at(-1));
      emit(end === -1 ? 'punct' : 'regex', source.slice(start, end === -1 ? index + 1 : end), start);
      index = end === -1 ? index + 1 : end;
    } else {
      IDENTIFIER_RE.lastIndex = index;
      NUMBER_RE.lastIndex = index;
      const word = IDENTIFIER_RE.exec(source);
      const number = word ? null : NUMBER_RE.exec(source);
      const type = word ? 'ident' : number ? 'number' : 'punct';
      const text = word?.[0] ?? number?.[0] ?? ch;
      emit(type, text, start);
      index += text.length;
    }
  }
  return { tokens, references };
}

/** Whether `token` exists, has `type`, and, when `value` is given, has that value. */
function isToken(token, type, value) {
  return token !== undefined && token.type === type && (value === undefined || token.value === value);
}

/** Whether the names and punctuators from `tokens[index]` on are `words`, in order. */
function spellsAt(tokens, index, words) {
  return words.every((word, offset) => {
    const token = tokens[index + offset];
    return (isToken(token, 'ident') || isToken(token, 'punct')) && token.value === word;
  });
}

/** Whether `words` appear as consecutive tokens anywhere in `tokens`. */
function spells(tokens, words) {
  return tokens.some((_, index) => spellsAt(tokens, index, words));
}

/**
 * Whether `tokens[index]` can begin a module-level statement: outside every bracket, not after a
 * `.`, and first in the file or after `;`, `}`, or a line break. JSX text always sits inside
 * brackets, so a line of JSX text that reads like an import is not taken for one.
 */
function startsTopLevelStatement(tokens, index) {
  const previous = tokens[index - 1];
  if (tokens[index].depth !== 0 || isToken(previous, 'punct', '.')) {
    return false;
  }
  return (
    previous === undefined ||
    isToken(previous, 'punct', ';') ||
    isToken(previous, 'punct', '}') ||
    tokens[index].newlineBefore
  );
}

/**
 * The argument of the `import(` or `require(` at `tokens[index]`. A call gives `{ call: true,
 * specifier }`, where `specifier` is the string literal (or template without substitutions) or
 * `null` for any other argument. A method or function named `import` or `require` (declared with
 * `function`, or followed by a body or a return type) gives `{ call: false }`.
 */
function callArgument(tokens, index) {
  const argument = tokens[index + 2];
  const literal = isToken(argument, 'string') || (isToken(argument, 'template') && argument.value !== null);
  if (literal && (isToken(tokens[index + 3], 'punct', ')') || isToken(tokens[index + 3], 'punct', ','))) {
    return { call: true, specifier: argument.value };
  }
  const depth = tokens[index + 1].depth;
  let close = index + 2;
  while (close < tokens.length && !(isToken(tokens[close], 'punct', ')') && tokens[close].depth === depth)) {
    close += 1;
  }
  const after = tokens[close + 1];
  const declaration =
    isToken(tokens[index - 1], 'ident', 'function') || isToken(after, 'punct', '{') || isToken(after, 'punct', ':');
  return declaration ? { call: false } : { call: true, specifier: null };
}

/** The local names an import clause binds: the last name in each comma-separated group. */
function localNames(groups) {
  return groups.map((group) => group.at(-1)).filter((name) => name !== undefined);
}

/**
 * Reads the import declaration whose `import` is `tokens[index]`: its `specifier`, `form`, local
 * `bindings`, and `next`, the index after it. `specifier` is `undefined` when the declaration
 * names no module (`import x = N.y`, `import.meta`) or is malformed.
 */
function readImportDeclaration(tokens, index) {
  const first = tokens[index + 1];
  const second = tokens[index + 2];
  if (isToken(first, 'string')) {
    return { specifier: first.value, form: 'side-effect import', bindings: [], next: index + 2 };
  }
  // `import type X` is type-only, but `import type from 'x'` and `import type, { y } from 'x'`
  // bind a default import named `type`.
  const typeOnly =
    isToken(first, 'ident', 'type') &&
    !isToken(second, 'punct', ',') &&
    !isToken(second, 'punct', '=') &&
    !(isToken(second, 'ident', 'from') && isToken(tokens[index + 3], 'string'));
  const groups = [[]];
  let braces = 0;
  for (let at = index + 1; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (isToken(token, 'ident')) {
      if (braces === 0 && token.value === 'from' && isToken(tokens[at + 1], 'string')) {
        const form = typeOnly ? 'import type' : 'import';
        return { specifier: tokens[at + 1].value, form, bindings: localNames(groups), next: at + 2 };
      }
      groups.at(-1).push(token.value);
    } else if (isToken(token, 'punct', '{')) {
      braces += 1;
    } else if (isToken(token, 'punct', '}')) {
      braces -= 1;
    } else if (isToken(token, 'punct', ',')) {
      groups.push([]);
    } else if (isToken(token, 'punct', '=') && braces === 0) {
      // `import x = require('y')` names a module; `import x = N.y` aliases a namespace.
      const required =
        isToken(tokens[at + 1], 'ident', 'require') &&
        isToken(tokens[at + 2], 'punct', '(') &&
        isToken(tokens[at + 3], 'string');
      return required
        ? { specifier: tokens[at + 3].value, form: 'import = require()', bindings: localNames(groups), next: at + 4 }
        : { specifier: undefined, next: at + 1 };
    } else if (!isToken(token, 'punct', '*') && !(isToken(token, 'string') && braces > 0)) {
      return { specifier: undefined, next: at };
    }
  }
  return { specifier: undefined, next: tokens.length };
}

/**
 * Reads the export declaration whose `export` is `tokens[index]`: the `specifier` and `form` of an
 * `export ... from`, else `undefined`, and `next`, the index to continue from.
 */
function readExportFrom(tokens, index) {
  let at = index + 1;
  const typeOnly =
    isToken(tokens[at], 'ident', 'type') &&
    (isToken(tokens[at + 1], 'punct', '*') || isToken(tokens[at + 1], 'punct', '{'));
  if (typeOnly) {
    at += 1;
  }
  if (isToken(tokens[at], 'punct', '*')) {
    at += isToken(tokens[at + 1], 'ident', 'as') ? 3 : 1;
  } else if (isToken(tokens[at], 'punct', '{')) {
    const depth = tokens[at].depth;
    do {
      at += 1;
    } while (at < tokens.length && !(isToken(tokens[at], 'punct', '}') && tokens[at].depth === depth));
    at += 1;
  } else {
    return { specifier: undefined, next: index + 1 };
  }
  if (isToken(tokens[at], 'ident', 'from') && isToken(tokens[at + 1], 'string')) {
    const form = typeOnly ? 'export type from' : 'export from';
    return { specifier: tokens[at + 1].value, form, next: at + 2 };
  }
  return { specifier: undefined, next: at };
}

/**
 * Every module specifier a JavaScript or TypeScript source names, in source order, as
 * `{ specifier, form, line, bindings }`. Forms: `import` and `import type` declarations (their
 * lists may span lines), `side-effect import`, `export from` and `export type from`,
 * `dynamic import()` (which also covers TypeScript `import('x')` types), `import = require()`,
 * `require()`, and the `reference types` and `reference path` directives. Type-only forms are
 * reported like any other. `specifier` is `null` when an `import()` or `require()` argument is not
 * a string literal; `bindings` lists the local names a static import declares. Escapes stay as
 * written, so an escaped specifier never matches an allowed name.
 */
function scanModuleSpecifiers(source, { jsx = false } = {}) {
  const { tokens, references } = tokenize(source, { jsx });
  const lineOf = (offset) => source.slice(0, offset).split('\n').length;
  const found = references.map((reference) => ({
    specifier: reference.value,
    form: `reference ${reference.kind}`,
    line: lineOf(reference.start),
    bindings: [],
  }));
  const record = (token, specifier, form, bindings = []) => {
    found.push({ specifier, form, line: lineOf(token.start), bindings });
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!isToken(token, 'ident') || isToken(tokens[index - 1], 'punct', '.')) {
      continue;
    }
    if ((token.value === 'import' || token.value === 'require') && isToken(tokens[index + 1], 'punct', '(')) {
      const argument = callArgument(tokens, index);
      if (argument.call) {
        record(token, argument.specifier, token.value === 'import' ? 'dynamic import()' : 'require()');
      }
    } else if (token.value === 'import' && startsTopLevelStatement(tokens, index)) {
      const declaration = readImportDeclaration(tokens, index);
      if (declaration.specifier !== undefined) {
        record(token, declaration.specifier, declaration.form, declaration.bindings);
      }
      index = declaration.next - 1;
    } else if (token.value === 'export' && startsTopLevelStatement(tokens, index)) {
      const declaration = readExportFrom(tokens, index);
      if (declaration.specifier !== undefined) {
        record(token, declaration.specifier, declaration.form);
      }
      index = declaration.next - 1;
    }
  }
  return found;
}

/** Whether a source file holds JSX, judged by its extension. */
function isJsxSource(file) {
  return /\.[jt]sx$/.test(file);
}

/** Files Requirements 11.1 and 11.2 place in the core package, each with its criterion. */
const CORE_REQUIRED_FILES = [
  { file: 'package.json', criterion: '11.1' },
  { file: 'tsconfig.json', criterion: '11.1' },
  { file: 'src/contracts.ts', criterion: '11.2' },
  { file: 'src/mock-engine.ts', criterion: '11.2' },
];

/**
 * React, React DOM, Vite, and Tailwind CSS package names, typings and plugins included
 * (Requirement 11.4). `vitest` and `@vitest/*` are test tools, not Vite packages.
 */
const UI_FRAMEWORK_PACKAGE_RES = [
  /^(?:@types\/)?react(?:-|$)/,
  /^(?:@types\/)?vite(?:-|$)/,
  /^@vitejs\//,
  /^tailwind(?:css)?(?:-|$)/,
  /^@tailwindcss\//,
];

/** The React, React DOM, Vite, and Tailwind CSS packages a manifest declares, in any dependency field. */
function uiFrameworkPackages(manifest) {
  return [...dependencyNamesInManifest(manifest)].filter((name) =>
    UI_FRAMEWORK_PACKAGE_RES.some((re) => re.test(name)),
  );
}

/**
 * The runtime `dependencies` of a manifest beyond the two Phase 4 packages. Core's runtime
 * dependencies are exactly `yjs` and `y-indexeddb` (design C5, Phase 4); anything else is a fault.
 */
function unexpectedRuntimeDependencies(manifest) {
  return Object.keys(manifest.dependencies ?? {}).filter((name) => !PHASE_4_SYNC_PACKAGES.includes(name));
}

/** Faults in the core manifest's identity: its package name and an `exports` map with only `.` (design C5). */
function corePackageIdentityFaults(manifest) {
  const faults = [];
  if (manifest.name !== CORE_PACKAGE) {
    faults.push(`"name" is ${JSON.stringify(manifest.name)}, not ${JSON.stringify(CORE_PACKAGE)}`);
  }
  if (JSON.stringify(manifest.exports) !== JSON.stringify({ '.': './src/index.ts' })) {
    faults.push(`"exports" is ${JSON.stringify(manifest.exports)}, not {".":"./src/index.ts"}`);
  }
  return faults;
}

describe('core package files and manifest (Requirements 11.1, 11.2, 11.4)', () => {
  for (const { file, criterion } of CORE_REQUIRED_FILES) {
    it(`core has ${CORE_DIR}/${file} (${criterion})`, () => {
      assert.ok(isFile(`${CORE_DIR}/${file}`), `${CORE_DIR}/${file} is missing`);
    });
  }

  it('core package.json is named @revenant/core and exports only ./src/index.ts (11.1, 12.5)', () => {
    const faults = corePackageIdentityFaults(readJson(`${CORE_DIR}/package.json`));
    assert.deepEqual(faults, [], `${CORE_DIR}/package.json: ${faults.join('; ')}`);
  });

  it('core package.json has exactly yjs and y-indexeddb as runtime dependencies (11.4)', () => {
    const manifest = readJson(`${CORE_DIR}/package.json`);
    assert.deepEqual(
      unexpectedRuntimeDependencies(manifest),
      [],
      `${CORE_DIR}/package.json declares runtime dependencies beyond yjs and y-indexeddb`,
    );
    for (const name of PHASE_4_SYNC_PACKAGES) {
      assert.ok(name in (manifest.dependencies ?? {}), `${CORE_DIR}/package.json dependencies lack ${name}`);
    }
  });

  it('core package.json declares no React, React DOM, Vite, or Tailwind CSS package (11.4)', () => {
    const found = uiFrameworkPackages(readJson(`${CORE_DIR}/package.json`));
    assert.deepEqual(found, [], `core declares ${found.join(', ')}`);
  });
});

const CONTRACTS = `${CORE_DIR}/src/contracts.ts`;
const MOCK_ENGINE = `${CORE_DIR}/src/mock-engine.ts`;
const YJS_ENGINE = `${CORE_DIR}/src/yjs-engine.ts`;

/** Keywords that start a module-level declaration after `export` (and its modifiers). */
const DECLARATION_KEYWORDS = new Set(['class', 'const', 'enum', 'function', 'interface', 'let', 'namespace', 'type', 'var']);

/** The names that module-level `export` declarations in `tokens` declare (`export class X`, `export interface X`, ...). */
function exportedDeclarationNames(tokens) {
  const names = [];
  tokens.forEach((token, index) => {
    if (!isToken(token, 'ident', 'export') || token.depth !== 0) {
      return;
    }
    let at = index + 1;
    while (isToken(tokens[at], 'ident') && ['abstract', 'async', 'declare', 'default'].includes(tokens[at].value)) {
      at += 1;
    }
    if (isToken(tokens[at], 'ident') && DECLARATION_KEYWORDS.has(tokens[at].value)) {
      at += isToken(tokens[at + 1], 'punct', '*') ? 2 : 1;
      if (isToken(tokens[at], 'ident')) {
        names.push(tokens[at].value);
      }
    }
  });
  return names;
}

/**
 * Faults of the Data_Contract (design C6, Requirement 31.2): it must define `RevenantEngine` and
 * `EngineSnapshot`, and no name in its code may be one that `mock-engine.ts` exports or contain
 * `Mock`. Comments may mention the mock; only names in code count.
 */
function contractFaults(source, mockEngineNames) {
  const { tokens } = tokenize(source);
  const faults = [];
  for (const name of ['RevenantEngine', 'EngineSnapshot']) {
    if (!spells(tokens, ['export', 'interface', name]) && !spells(tokens, ['export', 'type', name])) {
      faults.push(`does not define ${name}`);
    }
  }
  const mockNames = new Set(
    tokens
      .filter((token) => isToken(token, 'ident') && (mockEngineNames.includes(token.value) || token.value.includes('Mock')))
      .map((token) => token.value),
  );
  if (mockNames.size > 0) {
    faults.push(`names Mock_Engine types: ${[...mockNames].join(', ')}`);
  }
  return faults;
}

/** The names in the `implements` clause of the class whose `class` keyword is `tokens[classIndex]`. */
function implementsClause(tokens, classIndex) {
  const names = [];
  let reading = false;
  let angles = 0;
  for (let at = classIndex + 2; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (isToken(token, 'punct', '<')) {
      angles += 1;
    } else if (isToken(token, 'punct', '>')) {
      angles -= 1;
    } else if (isToken(token, 'punct', '{') && angles === 0) {
      break;
    } else if (isToken(token, 'ident') && angles === 0) {
      if (token.value === 'implements') {
        reading = true;
      } else if (token.value === 'extends') {
        reading = false;
      } else if (reading && isToken(tokens[at - 1], 'punct', '.')) {
        names[names.length - 1] += `.${token.value}`;
      } else if (reading) {
        names.push(token.value);
      }
    }
  }
  return names;
}

/**
 * Faults of an engine class declaration (design C11, Phase 4): `mock-engine.ts` must declare
 * `export class MockRevenantEngine implements RevenantEngine` and `yjs-engine.ts` the same for
 * `YjsRevenantEngine`, with `RevenantEngine` imported from `./contracts`. The core Type_Check then
 * proves that the class satisfies the interface (Requirement 31.1); no type-level test can see the
 * `implements` clause itself.
 */
function engineClassFaults(source, className = 'MockRevenantEngine') {
  const { tokens } = tokenize(source);
  const at = tokens.findIndex((_, index) => spellsAt(tokens, index, ['class', className]));
  if (at === -1) {
    return [`declares no class ${className}`];
  }
  const faults = [];
  if (!isToken(tokens[at - 1], 'ident', 'export')) {
    faults.push(`${className} is not exported where it is declared`);
  }
  const names = implementsClause(tokens, at);
  if (!names.includes('RevenantEngine')) {
    faults.push(`${className} implements ${names.length > 0 ? names.join(', ') : 'nothing'}, not RevenantEngine`);
  }
  const imported = scanModuleSpecifiers(source).some(
    (entry) => entry.specifier === './contracts' && entry.bindings.includes('RevenantEngine'),
  );
  if (!imported) {
    faults.push('RevenantEngine is not imported from ./contracts');
  }
  return faults;
}

describe('data contract and mock engine declarations (Requirements 15.5, 31.1, 31.2)', () => {
  it('contracts.ts imports nothing (15.5)', () => {
    const imports = scanModuleSpecifiers(readText(CONTRACTS)).map((entry) => `${entry.form} ${entry.specifier}`);
    assert.deepEqual(imports, [], `contracts.ts imports ${imports.join(', ')}`);
  });

  it('contracts.ts defines RevenantEngine and EngineSnapshot and names no Mock_Engine type (31.2)', () => {
    const mockEngineNames = exportedDeclarationNames(tokenize(readText(MOCK_ENGINE)).tokens);
    assert.ok(
      mockEngineNames.includes('MockRevenantEngine') && mockEngineNames.includes('MockEngineConfig'),
      `mock-engine.ts exports read as ${JSON.stringify(mockEngineNames)}`,
    );
    const faults = contractFaults(readText(CONTRACTS), mockEngineNames);
    assert.deepEqual(faults, [], `contracts.ts: ${faults.join('; ')}`);
  });

  it('mock-engine.ts declares export class MockRevenantEngine implements RevenantEngine (31.1)', () => {
    const faults = engineClassFaults(readText(MOCK_ENGINE));
    assert.deepEqual(faults, [], `mock-engine.ts: ${faults.join('; ')}`);
  });

  it('yjs-engine.ts declares export class YjsRevenantEngine implements RevenantEngine (31.1)', () => {
    const faults = engineClassFaults(readText(YJS_ENGINE), 'YjsRevenantEngine');
    assert.deepEqual(faults, [], `yjs-engine.ts: ${faults.join('; ')}`);
  });

  it('contracts.ts names no Yjs_Engine type either (31.2)', () => {
    const yjsEngineNames = exportedDeclarationNames(tokenize(readText(YJS_ENGINE)).tokens);
    assert.ok(
      yjsEngineNames.includes('YjsRevenantEngine') && yjsEngineNames.includes('YjsEngineConfig'),
      `yjs-engine.ts exports read as ${JSON.stringify(yjsEngineNames)}`,
    );
    const faults = contractFaults(readText(CONTRACTS), yjsEngineNames);
    assert.deepEqual(faults, [], `contracts.ts: ${faults.join('; ')}`);
  });
});

/**
 * Faults of an app's Engine_Composition_Module (design C13, Requirement 31.3): it must declare
 * `export const engine: RevenantEngine = new ...` and import `RevenantEngine` from `@revenant/core`.
 */
function engineModuleFaults(source) {
  const { tokens } = tokenize(source);
  const faults = [];
  const at = tokens.findIndex((_, index) =>
    spellsAt(tokens, index, ['export', 'const', 'engine', ':', 'RevenantEngine', '=']),
  );
  if (at === -1) {
    faults.push('has no "export const engine: RevenantEngine = ..." declaration');
  } else if (!isToken(tokens[at + 6], 'ident', 'new')) {
    faults.push('does not create the engine instance with new');
  }
  const imported = scanModuleSpecifiers(source).some(
    (entry) => entry.specifier === CORE_PACKAGE && entry.bindings.includes('RevenantEngine'),
  );
  if (!imported) {
    faults.push(`does not import RevenantEngine from ${CORE_PACKAGE}`);
  }
  return faults;
}

/** The concrete engines an app's Engine_Composition_Module may name (Phase 4 uses the second). */
const CONCRETE_ENGINE_NAMES = ['MockRevenantEngine', 'YjsRevenantEngine'];

/** The paths among `files` (`[path, text]` pairs), other than `compositionModule`, whose text names a concrete engine. */
function concreteEngineMentions(files, compositionModule) {
  return files
    .filter(([file, text]) => file !== compositionModule && CONCRETE_ENGINE_NAMES.some((name) => text.includes(name)))
    .map(([file]) => file);
}

/** Every file of an app as a `[path, text]` pair, `node_modules` and `dist` pruned. Latin-1 reads binary files too. */
function appFilesWithText(app) {
  return listFilesUnder(app.dir, new Set(['node_modules', 'dist'])).map((file) => [
    file,
    readFileSync(repoPath(file), 'latin1'),
  ]);
}

describe('engine composition modules (Requirements 31.3, 31.4)', () => {
  for (const app of APPS) {
    const compositionModule = `${app.dir}/src/engine.ts`;

    it(`${app.name} src/engine.ts exports engine typed RevenantEngine (31.3)`, () => {
      assert.ok(isFile(compositionModule), `${compositionModule} is missing`);
      const faults = engineModuleFaults(readText(compositionModule));
      assert.deepEqual(faults, [], `${compositionModule}: ${faults.join('; ')}`);
    });

    it(`${app.name} names a concrete engine only in src/engine.ts (31.4)`, () => {
      const files = appFilesWithText(app);
      assert.ok(files.some(([file]) => file === `${app.dir}/src/App.tsx`), `no files read under ${app.dir}`);
      const mentions = concreteEngineMentions(files, compositionModule);
      assert.deepEqual(mentions, [], `a concrete engine is named in ${mentions.join(', ')}`);
    });
  }
});

/** Script extensions the import scan reads. Stylesheet `@import` rules are not module imports. */
const SCRIPT_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);

/** Script files under a repository folder, `node_modules` and `dist` pruned; empty when the folder is missing. */
function scriptFilesUnder(relativeDir) {
  if (statSync(repoPath(relativeDir), { throwIfNoEntry: false })?.isDirectory() !== true) {
    return [];
  }
  return listFilesUnder(relativeDir, new Set(['node_modules', 'dist'])).filter((file) =>
    SCRIPT_EXTENSIONS.has(path.extname(file)),
  );
}

/**
 * The import table of the design's Dependency rules, one row per area of scanned source. `own`
 * lists the folders a relative specifier may resolve into; core tests may also import their
 * support files under `test/`. `packages` lists the bare specifiers the row allows, where a
 * pattern ending in `/*` allows the package's subpaths and not its entry. `expected` holds
 * specifiers the real sources import, so a scan that finds nothing cannot pass.
 */
const IMPORT_TABLE = [
  {
    area: 'core src',
    title: 'core src imports only its own files, yjs, and y-indexeddb (8.4, 11.5)',
    workspace: CORE_DIR,
    covers: (file) => file.startsWith(`${CORE_DIR}/src/`),
    files: () => scriptFilesUnder(`${CORE_DIR}/src`),
    own: [`${CORE_DIR}/src`],
    packages: [...PHASE_4_SYNC_PACKAGES],
    expected: ['./contracts', './mock-engine', './replica-model', './yjs-engine', 'yjs', 'y-indexeddb'],
  },
  {
    area: 'core tests and vitest.config.ts',
    title: 'core tests and vitest.config.ts import only core files, vitest, fast-check, and yjs (8.4, 11.5)',
    workspace: CORE_DIR,
    covers: (file) => file.startsWith(`${CORE_DIR}/test/`) || file === `${CORE_DIR}/vitest.config.ts`,
    files: () => [...scriptFilesUnder(`${CORE_DIR}/test`), `${CORE_DIR}/vitest.config.ts`],
    own: [`${CORE_DIR}/src`, `${CORE_DIR}/test`],
    packages: ['vitest', 'vitest/config', 'fast-check', 'yjs'],
    expected: ['vitest', 'vitest/config', 'fast-check', 'yjs', '../src/index'],
  },
  ...APPS.flatMap((app) => [
    {
      area: `${app.name} src`,
      title: `${app.name} src imports only its own files, @revenant/core, and React (8.4, 12.5, 12.6)`,
      workspace: app.dir,
      covers: (file) => file.startsWith(`${app.dir}/src/`),
      files: () => scriptFilesUnder(`${app.dir}/src`),
      own: [`${app.dir}/src`],
      packages: [CORE_PACKAGE, 'react', 'react/*', 'react-dom/*'],
      expected: [CORE_PACKAGE, 'react', 'react-dom/client', './index.css', './engine'],
    },
    {
      area: `${app.name} vite.config.ts`,
      title: `${app.name} vite.config.ts imports only vite and the three Vite plugins (12.6)`,
      workspace: app.dir,
      covers: (file) => file === `${app.dir}/vite.config.ts`,
      files: () => [`${app.dir}/vite.config.ts`],
      own: [],
      packages: ['vite', '@vitejs/plugin-react', '@tailwindcss/vite', 'vite-plugin-pwa'],
      expected: ['vite', '@vitejs/plugin-react', '@tailwindcss/vite', 'vite-plugin-pwa'],
    },
  ]),
];

/** Whether a repository-relative path is `root` or lies inside it. */
function isWithin(target, root) {
  return target === root || target.startsWith(`${root}/`);
}

/** The package a bare specifier names: `react-dom/client` gives `react-dom`, `@scope/pkg/sub` gives `@scope/pkg`. */
function packageNameOf(specifier) {
  const segments = specifier.split('/');
  return (specifier.startsWith('@') ? segments.slice(0, 2) : segments.slice(0, 1)).join('/');
}

/** How a specifier resolves: `node` (a `node:` built-in), `relative`, `absolute`, `url`, or `bare` (a package). */
function specifierKind(specifier) {
  if (specifier.startsWith('node:')) {
    return 'node';
  }
  if (/^\.\.?(?:\/|$)/.test(specifier)) {
    return 'relative';
  }
  if (/^(?:[/\\]|[A-Za-z]:[/\\])/.test(specifier)) {
    return 'absolute';
  }
  return /^[A-Za-z][A-Za-z\d+.-]*:/.test(specifier) ? 'url' : 'bare';
}

/** Whether a row's package patterns allow a bare specifier: exact names, and `name/*` for subpaths only. */
function allowsBareSpecifier(patterns, specifier) {
  return patterns.some((pattern) =>
    pattern.endsWith('/*')
      ? specifier.startsWith(pattern.slice(0, -1)) && specifier.length > pattern.length - 1
      : specifier === pattern,
  );
}

/** Why `specifier`, imported by `file`, breaks the file's import table row, or `null` when the row allows it. */
function importTableViolation(file, specifier, row) {
  if (specifier === null) {
    return 'the specifier is not a string literal, so the import table cannot be checked';
  }
  const kind = specifierKind(specifier);
  if (kind === 'node') {
    return `${row.area} may not import Node built-in modules`;
  }
  if (kind === 'absolute' || kind === 'url') {
    return `${kind} specifiers are outside the import table`;
  }
  if (kind === 'relative') {
    const target = path.posix.join(path.posix.dirname(file), specifier.replace(/[?#].*$/s, ''));
    if (target === '..' || target.startsWith('../')) {
      return 'the path leaves the repository';
    }
    const app = APPS.find((candidate) => isWithin(target, candidate.dir));
    if (app && row.workspace === CORE_DIR) {
      return `core may not import an app (${app.dir})`;
    }
    if (app && app.dir !== row.workspace) {
      return `an app may not import the other app (${app.dir})`;
    }
    if (row.workspace !== CORE_DIR && isWithin(target, CORE_DIR)) {
      return `apps reach core only through "${CORE_PACKAGE}", never by a relative path`;
    }
    if (!isWithin(target, row.workspace)) {
      return `the path leaves the workspace ${row.workspace}`;
    }
    if (row.own.length === 0) {
      return isWithin(target, `${row.workspace}/src`)
        ? `${row.area} may not import app source files`
        : `${row.area} may not import relative paths`;
    }
    return row.own.some((root) => isWithin(target, root)) ? null : `${target} is outside ${row.own.join(' and ')}`;
  }
  const name = packageNameOf(specifier);
  const appDir = [...APP_PACKAGES].find(([, packageName]) => packageName === name)?.[0];
  if (name === CORE_PACKAGE && specifier !== CORE_PACKAGE) {
    return `${CORE_PACKAGE} exports only its package entry, not subpaths`;
  }
  if (appDir && row.workspace === CORE_DIR) {
    return `core may not import an app (${name})`;
  }
  if (appDir && appDir !== row.workspace) {
    return `an app may not import the other app (${name})`;
  }
  if (!allowsBareSpecifier(row.packages, specifier)) {
    return row.packages.length > 0
      ? `${row.area} may import only ${row.packages.join(', ')}`
      : `${row.area} may import no packages`;
  }
  return null;
}

/** Import table faults of one source file, as `file:line form "specifier": reason` strings. */
function importTableFaults(file, source) {
  const row = IMPORT_TABLE.find((candidate) => candidate.covers(file));
  if (!row) {
    return [`${file} is in no row of the import table`];
  }
  const faults = [];
  for (const entry of scanModuleSpecifiers(source, { jsx: isJsxSource(file) })) {
    const violation = importTableViolation(file, entry.specifier, row);
    if (violation) {
      faults.push(`${file}:${entry.line} ${entry.form} ${JSON.stringify(entry.specifier)}: ${violation}`);
    }
  }
  return faults;
}

/** Bare specifiers of one source file whose package its workspace `manifest` does not declare, in any dependency field. */
function undeclaredImportFaults(file, source, manifest) {
  const declared = dependencyNamesInManifest(manifest);
  return scanModuleSpecifiers(source, { jsx: isJsxSource(file) })
    .filter(
      (entry) =>
        entry.specifier !== null &&
        specifierKind(entry.specifier) === 'bare' &&
        !declared.has(packageNameOf(entry.specifier)),
    )
    .map(
      (entry) =>
        `${file}:${entry.line} ${entry.form} ${JSON.stringify(entry.specifier)}: ${packageNameOf(entry.specifier)} is not declared in package.json`,
    );
}

describe('import boundaries (Requirements 8.4, 11.5, 12.5, 12.6)', () => {
  for (const row of IMPORT_TABLE) {
    it(row.title, () => {
      const files = row.files();
      const seen = new Set(
        files.flatMap((file) =>
          scanModuleSpecifiers(readText(file), { jsx: isJsxSource(file) }).map((entry) => entry.specifier),
        ),
      );
      const unseen = row.expected.filter((specifier) => !seen.has(specifier));
      assert.deepEqual(unseen, [], `the scan of ${row.area} did not find ${unseen.join(', ')}`);
      const faults = files.flatMap((file) => importTableFaults(file, readText(file)));
      assert.deepEqual(faults, [], `import table violations:\n${faults.join('\n')}`);
    });
  }

  for (const workspace of [CORE_DIR, ...APPS.map((app) => app.dir)]) {
    const criterion = workspace === CORE_DIR ? '11.5' : '12.6';
    it(`${workspace} declares the package of every bare specifier its sources import (${criterion})`, () => {
      const manifest = readJson(`${workspace}/package.json`);
      const files = IMPORT_TABLE.filter((row) => row.workspace === workspace).flatMap((row) => row.files());
      const faults = files.flatMap((file) => undeclaredImportFaults(file, readText(file), manifest));
      assert.deepEqual(faults, [], `undeclared packages:\n${faults.join('\n')}`);
    });
  }
});

describe('engine boundary and import checks reject violations (fault injection, repository unchanged)', () => {
  const coreManifest = readJson(`${CORE_DIR}/package.json`);
  const petiManifest = readJson('apps/peti-kas/package.json');
  const contracts = readText(CONTRACTS);
  const mockEngine = readText(MOCK_ENGINE);
  const mockEngineNames = exportedDeclarationNames(tokenize(mockEngine).tokens);
  const petiEngine = readText('apps/peti-kas/src/engine.ts');

  /** A scan as `form specifier` strings, for compact comparisons. */
  const scanned = (source, options) =>
    scanModuleSpecifiers(source, options).map((entry) => `${entry.form} ${entry.specifier}`);

  /** Asserts that `source`, placed at `file`, breaks the import table once, for a reason matching `reason`. */
  const assertOneViolation = (file, source, reason) => {
    const faults = importTableFaults(file, source);
    assert.equal(faults.length, 1, `${file} with ${JSON.stringify(source)}: ${faults.join('; ') || 'no fault'}`);
    assert.match(faults[0], reason);
  };

  it('the scan reads every import form, multi-line lists, and type-only imports (8.4)', () => {
    const source = [
      "import fc from 'fast-check';",
      'import type {',
      '  A,',
      '  B as C,',
      "} from './types';",
      "import './side-effect.css';",
      'import x, * as ns from "./star";',
      "import { type D, e } from './mixed';",
      "export * from './all';",
      "export * as all from './all-as';",
      "export type * from './all-types';",
      "export { f, g as h } from './named';",
      "export type { I } from './named-types';",
      'export { local };',
      "const lazy = () => import('./lazy');",
      "type T = typeof import('./type-query');",
      "import j = require('./legacy');",
      "const k = require('./required');",
    ].join('\n');
    assert.deepEqual(scanned(source), [
      'import fast-check',
      'import type ./types',
      'side-effect import ./side-effect.css',
      'import ./star',
      'import ./mixed',
      'export from ./all',
      'export from ./all-as',
      'export type from ./all-types',
      'export from ./named',
      'export type from ./named-types',
      'dynamic import() ./lazy',
      'dynamic import() ./type-query',
      'import = require() ./legacy',
      'require() ./required',
    ]);
    const [, typeImport, , star, mixed] = scanModuleSpecifiers(source);
    assert.equal(typeImport.line, 2);
    assert.deepEqual(typeImport.bindings, ['A', 'C']);
    assert.deepEqual(star.bindings, ['x', 'ns']);
    assert.deepEqual(mixed.bindings, ['D', 'e']);
  });

  it('the scan reads triple-slash reference directives above the first statement only', () => {
    const source = '/// <reference types="node" />\n/// <reference path="../legacy.d.ts" />\nexport {};\n/// <reference types="react" />\n';
    assert.deepEqual(scanned(source), ['reference types node', 'reference path ../legacy.d.ts']);
  });

  it('the scan ignores import-like text in comments, strings, templates, regular expressions, and JSX text', () => {
    const source = [
      "// import a from 'node:fs';",
      "/* import b from 'react';",
      "   export * from '../../apps/ronda/src/App'; */",
      "/** @example import('node:path') */",
      `const c = "import d from 'node:os'";`,
      `const e = 'export * from "react"';`,
      "const f = `import g from 'vite' ${'and'} require('node:http')`;",
      "const h = /import i from 'node:fs'/u.test(c) ? 1 : 2 / 3;",
      "const j = `outer ${`inner import('node:net')`} tail`;",
      'export function App() {',
      '  return (',
      '    <p className="it\'s">',
      "      import k from 'node:fs'",
      "      Don't export * from 'node:fs'",
      '    </p>',
      '  );',
      '}',
    ].join('\n');
    assert.deepEqual(scanned(source, { jsx: true }), []);
  });

  it('the scan skips member calls, methods, and properties named import or require', () => {
    const source = [
      "const a = loader.import('node:dns') ?? loader?.require('node:tls');",
      'const b = { import: 1, require: 2 };',
      'class Loader {',
      '  import(name: string) { return name; }',
      '  require(id: string): string { return id; }',
      '}',
      'function require(id) { return id; }',
      'const meta = import.meta.url;',
    ].join('\n');
    assert.deepEqual(scanned(source), []);
  });

  it('subpath specifiers map to their package (11.5, 12.6)', () => {
    assert.equal(packageNameOf('react-dom/client'), 'react-dom');
    assert.equal(packageNameOf('vitest/config'), 'vitest');
    assert.equal(packageNameOf('@scope/pkg/sub/path'), '@scope/pkg');
    assert.equal(packageNameOf('@revenant/core'), '@revenant/core');
    assert.equal(packageNameOf('fast-check'), 'fast-check');
  });

  it('core src importing a package, a Node built-in, or a test file is rejected (11.5)', () => {
    const file = `${CORE_DIR}/src/injected.ts`;
    assert.deepEqual(importTableFaults(file, "import type { LedgerEntry } from './contracts';\nexport * from './errors';"), []);
    // Phase 4: yjs and y-indexeddb are the only packages core src may import.
    assert.deepEqual(importTableFaults(file, "import * as Y from 'yjs';\nimport { IndexeddbPersistence } from 'y-indexeddb';"), []);
    assertOneViolation(file, "import { useState } from 'react';", /core src may import only yjs, y-indexeddb/);
    assertOneViolation(file, "import { openDB } from 'idb';", /core src may import only yjs, y-indexeddb/);
    assertOneViolation(file, "import { WebsocketProvider } from 'y-websocket';", /core src may import only yjs, y-indexeddb/);
    assertOneViolation(file, "import { MockRevenantEngine } from '@revenant/core';", /core src may import only yjs, y-indexeddb/);
    assertOneViolation(file, "import { readFileSync } from 'node:fs';", /may not import Node built-in modules/);
    assertOneViolation(file, "import { createHarness } from '../test/support/harness';", /outside packages\/revenant-core\/src/);
  });

  it('core importing an app by package name or relative path is rejected (8.4)', () => {
    for (const file of [`${CORE_DIR}/src/injected.ts`, `${CORE_DIR}/test/injected.test.ts`, `${CORE_DIR}/vitest.config.ts`]) {
      const toApp = path.posix.relative(path.posix.dirname(file), 'apps/peti-kas/src/App');
      assertOneViolation(file, "import { App } from '@revenant/ronda';", /core may not import an app/);
      assertOneViolation(file, `import { App } from '${toApp}';`, /core may not import an app/);
    }
  });

  it('an app reaching core through a subpath or a relative path is rejected (12.5)', () => {
    const file = 'apps/ronda/src/injected.ts';
    assert.deepEqual(importTableFaults(file, "import { MockRevenantEngine, type RevenantEngine } from '@revenant/core';"), []);
    assertOneViolation(file, "import { MockRevenantEngine } from '@revenant/core/src/mock-engine';", /exports only its package entry/);
    assertOneViolation(
      file,
      "import type { RevenantEngine } from '../../../packages/revenant-core/src/contracts';",
      /only through "@revenant\/core"/,
    );
  });

  it('an app importing the other app by package name or relative path is rejected (8.4)', () => {
    assertOneViolation('apps/ronda/src/injected.ts', "import { App } from '@revenant/peti-kas';", /may not import the other app/);
    assertOneViolation(
      'apps/peti-kas/src/injected.tsx',
      "const Ronda = lazy(() => import('../../ronda/src/App'));",
      /may not import the other app/,
    );
    assertOneViolation('apps/peti-kas/vite.config.ts', "import config from '../ronda/vite.config';", /may not import the other app/);
  });

  it('app src importing node:*, a package outside the table, or a file outside src is rejected (12.6)', () => {
    const file = 'apps/peti-kas/src/injected.tsx';
    const allowed = [
      "import { StrictMode } from 'react';",
      "import { jsx } from 'react/jsx-runtime';",
      "import { createRoot } from 'react-dom/client';",
      "import './index.css';",
      "import { engine } from './engine';",
    ].join('\n');
    assert.deepEqual(importTableFaults(file, allowed), []);
    assertOneViolation(file, "import { readFileSync } from 'node:fs';", /may not import Node built-in modules/);
    assertOneViolation(
      file,
      "import { defineConfig } from 'vite';",
      /Peti Kas src may import only @revenant\/core, react, react\/\*, react-dom\/\*/,
    );
    // The table lists react-dom/* only, so the bare react-dom entry is outside it.
    assertOneViolation(file, "import { createPortal } from 'react-dom';", /may import only/);
    assertOneViolation(file, "import config from '../vite.config';", /outside apps\/peti-kas\/src/);
    assertOneViolation(file, "import icon from '/icons/icon-192.png';", /absolute specifiers/);
    assertOneViolation(file, "import kit from 'https://esm.sh/react';", /url specifiers/);
  });

  it('vite.config.ts importing app source, a Node built-in, or another package is rejected (12.6)', () => {
    const file = 'apps/ronda/vite.config.ts';
    assert.deepEqual(importTableFaults(file, readText(file)), []);
    assertOneViolation(file, "import { App } from './src/App';", /may not import app source files/);
    assertOneViolation(file, "import { fileURLToPath } from 'node:url';", /may not import Node built-in modules/);
    assertOneViolation(
      file,
      "import react from 'react';",
      /may import only vite, @vitejs\/plugin-react, @tailwindcss\/vite, vite-plugin-pwa/,
    );
    assertOneViolation(file, "import { VitePWA } from 'vite-plugin-pwa/client';", /may import only/);
  });

  it('a relative path that leaves the workspace or the repository is rejected (8.4)', () => {
    assertOneViolation(`${CORE_DIR}/src/injected.ts`, "import '../../../../outside';", /leaves the repository/);
    assertOneViolation(
      `${CORE_DIR}/src/injected.ts`,
      "import '../../../scripts/generate-placeholder-icons.mjs';",
      /leaves the workspace packages\/revenant-core/,
    );
    assertOneViolation('apps/ronda/src/injected.ts', "import '../../../package.json';", /leaves the workspace apps\/ronda/);
  });

  it('an import() or require() without a literal specifier is rejected (8.4)', () => {
    const faults = importTableFaults(
      'apps/ronda/src/injected.ts',
      'const page = await import(`./pages/${name}`);\nconst mod = require(name);',
    );
    assert.equal(faults.length, 2, faults.join('; '));
    for (const fault of faults) {
      assert.match(fault, /not a string literal/);
    }
  });

  it('type-only imports, export-from, import types, and references follow the same rules (8.4)', () => {
    for (const source of [
      "import type { App } from '@revenant/ronda';",
      "export type { App } from '@revenant/ronda';",
      "export * from '@revenant/ronda';",
      "type App = import('@revenant/ronda').App;",
      '/// <reference path="../../../apps/ronda/src/App.tsx" />\nexport {};',
    ]) {
      assertOneViolation(`${CORE_DIR}/src/injected.ts`, source, /core may not import an app/);
    }
  });

  it('a package the workspace manifest does not declare is rejected, subpaths included (11.5, 12.6)', () => {
    const file = 'apps/peti-kas/src/injected.tsx';
    const source = [
      "import { createRoot } from 'react-dom/client';",
      "import { animate } from 'motion/react';",
      "import './index.css';",
      "import 'node:fs';",
    ].join('\n');
    const faults = undeclaredImportFaults(file, source, petiManifest);
    assert.equal(faults.length, 1, faults.join('; '));
    assert.match(faults[0], /"motion\/react": motion is not declared/);
    const withoutReactDom = { ...petiManifest, dependencies: { ...petiManifest.dependencies } };
    delete withoutReactDom.dependencies['react-dom'];
    assert.match(undeclaredImportFaults(file, source, withoutReactDom).join('\n'), /"react-dom\/client": react-dom is not declared/);
    assert.deepEqual(undeclaredImportFaults(`${CORE_DIR}/vitest.config.ts`, "import { defineConfig } from 'vitest/config';", coreManifest), []);
  });

  it('a runtime dependency beyond yjs and y-indexeddb, or a React, Vite, or Tailwind CSS package, fails the core manifest checks (11.4)', () => {
    assert.deepEqual(unexpectedRuntimeDependencies(coreManifest), []);
    assert.deepEqual(unexpectedRuntimeDependencies({ ...coreManifest, dependencies: {} }), []);
    for (const name of ['react', 'idb', 'y-websocket', 'openai']) {
      assert.deepEqual(
        unexpectedRuntimeDependencies({ ...coreManifest, dependencies: { ...coreManifest.dependencies, [name]: '*' } }),
        [name],
      );
    }
    for (const [field, name] of [
      ['dependencies', 'react'],
      ['devDependencies', 'react-dom'],
      ['devDependencies', '@types/react'],
      ['peerDependencies', 'vite'],
      ['devDependencies', '@vitejs/plugin-react'],
      ['optionalDependencies', 'tailwindcss'],
      ['devDependencies', '@tailwindcss/vite'],
    ]) {
      assert.deepEqual(uiFrameworkPackages({ ...coreManifest, [field]: { ...coreManifest[field], [name]: '*' } }), [name]);
    }
    assert.deepEqual(uiFrameworkPackages(coreManifest), []);
    assert.deepEqual(
      uiFrameworkPackages({ devDependencies: { vitest: '*', '@vitest/coverage-v8': '*', 'fast-check': '*', reactive: '*' } }),
      [],
    );
  });

  it('a renamed core package or an extra exports entry fails the identity check (11.1, 12.5)', () => {
    assert.deepEqual(corePackageIdentityFaults(coreManifest), []);
    assert.ok(corePackageIdentityFaults({ ...coreManifest, name: '@revenant/kernel' }).length > 0);
    assert.ok(
      corePackageIdentityFaults({ ...coreManifest, exports: { '.': './src/index.ts', './mock-engine': './src/mock-engine.ts' } })
        .length > 0,
    );
  });

  it('an import or a Mock_Engine type in contracts.ts is caught (15.5, 31.2)', () => {
    assert.deepEqual(contractFaults(contracts, mockEngineNames), []);
    const importing = `import type { MockEngineConfig } from './mock-engine';\n${contracts}\nexport type EngineOptions = MockEngineConfig;\n`;
    assert.deepEqual(scanned(importing), ['import type ./mock-engine']);
    assert.match(contractFaults(importing, mockEngineNames).join('; '), /names Mock_Engine types: MockEngineConfig/);
    assert.match(contractFaults(`${contracts}\nexport type MockSnapshot = EngineSnapshot;\n`, mockEngineNames).join('; '), /MockSnapshot/);
    assert.match(
      contractFaults(contracts.replace('export interface RevenantEngine', 'export interface Engine'), mockEngineNames).join('; '),
      /does not define RevenantEngine/,
    );
    assert.deepEqual(contractFaults(`// Phase 1 implementation: MockRevenantEngine.\n${contracts}`, mockEngineNames), []);
  });

  it('a MockRevenantEngine without implements RevenantEngine is caught (31.1)', () => {
    assert.deepEqual(engineClassFaults(mockEngine), []);
    assert.deepEqual(
      engineClassFaults(mockEngine.replace(' implements RevenantEngine', '\n  implements\n    RevenantEngine')),
      [],
    );
    assert.match(
      engineClassFaults(mockEngine.replace(' implements RevenantEngine', '')).join('; '),
      /implements nothing, not RevenantEngine/,
    );
    assert.match(
      engineClassFaults(mockEngine.replace('export class MockRevenantEngine', 'class MockRevenantEngine')).join('; '),
      /not exported/,
    );
    assert.match(
      engineClassFaults(mockEngine.replace('  RevenantEngine,\n', '')).join('; '),
      /not imported from \.\/contracts/,
    );
  });

  it('an engine export without the RevenantEngine type or the new instance is caught (31.3)', () => {
    assert.deepEqual(engineModuleFaults(petiEngine), []);
    for (const [broken, reason] of [
      [petiEngine.replace(': RevenantEngine', ''), /no "export const engine: RevenantEngine = \.\.\." declaration/],
      [petiEngine.replace('export const engine', 'const engine'), /no "export const engine/],
      [petiEngine.replace(/= new YjsRevenantEngine\([^)]*\)/, '= createEngine()'), /does not create the engine instance with new/],
      [petiEngine.replace('type RevenantEngine', 'type RevenantEngine as Engine'), /does not import RevenantEngine from @revenant\/core/],
    ]) {
      assert.match(engineModuleFaults(broken).join('; '), reason);
    }
  });

  it('a concrete engine mention outside src/engine.ts is caught (31.4)', () => {
    const files = [
      ['apps/ronda/src/engine.ts', readText('apps/ronda/src/engine.ts')],
      ['apps/ronda/src/App.tsx', '// Renders a YjsRevenantEngine snapshot.\nexport function App() { return null; }'],
      ['apps/ronda/src/old.ts', '// Phase 1 used MockRevenantEngine.'],
      ['apps/ronda/index.html', '<title>Ronda</title>'],
    ];
    assert.deepEqual(concreteEngineMentions(files, 'apps/ronda/src/engine.ts'), [
      'apps/ronda/src/App.tsx',
      'apps/ronda/src/old.ts',
    ]);
  });
});
