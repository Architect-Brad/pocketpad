// PocketPad Intelli — Base Language Analyzer
// Every language plugin extends this class

export class LanguageAnalyzer {
  constructor(config) {
    this.id = config.id;               // 'javascript', 'python', etc.
    this.name = config.name;            // 'JavaScript', 'Python', etc.
    this.extensions = config.extensions || []; // ['.js', '.ts', '.jsx', '.tsx']
    // Alternate names the app may use for this language (lowercased).
    // e.g. the app calls it 'C++' while the analyzer id is 'cpp'.
    this.aliases = (config.aliases || []).map(a => a.toLowerCase());
    this._engine = null;
  }

  init(engine) {
    this._engine = engine;
  }

  // ─── Required: Completions ───
  getCompletions(content, position, language) { return []; }

  // ─── Required: Keywords & Builtins ───
  getKeywords() { return []; }
  getBuiltins() { return []; }

  // ─── Optional: Richer features ───
  getHover(content, position, language) { return null; }
  getDiagnostics(content, language) { return []; }
  getDefinition(content, position, language) { return null; }
  getReferences(content, position, language) { return []; }
  getSignature(content, position, language) { return null; }
  getSymbolIndex(content, language) { return []; }
}

// ─── Completion Item Builder ───
export function CompletionItem(label, kind, opts = {}) {
  return {
    label,
    kind, // 'keyword', 'builtin', 'function', 'class', 'variable', 'snippet', 'text', 'property'
    detail: opts.detail || '',
    documentation: opts.documentation || '',
    insertText: opts.insertText || label,
    sortOrder: opts.sortOrder ?? 50,
    source: opts.source || 'language',
    deprecated: opts.deprecated || false,
    ...(opts.extra || {}),
  };
}

// ─── Helper: Extract identifier at position ───
export function identifierAt(content, position) {
  const lines = content.split('\n');
  const line = lines[position.line] || '';
  const before = line.slice(0, position.ch);
  const m = before.match(/[A-Za-z_$][A-Za-z0-9_$]*$/);
  return m ? m[0] : '';
}

// ─── Helper: Blank out comments and strings (positions preserved) ───
// Returns a copy of `content` with every comment/string character replaced
// by a space (newlines kept), so line/column positions stay identical.
// Symbol extraction and bracket matching run on this cleaned copy, which
// stops `// function fake()` in a comment or "{" inside a string from
// being treated as code. opts: { lineComments: ['//'], regexLiterals: bool }
export function stripCommentsAndStrings(content, opts = {}) {
  const lineComments = opts.lineComments || ['//'];
  const out = content.split('');
  const blank = (idx) => { if (out[idx] !== '\n') out[idx] = ' '; };
  const n = content.length;
  let i = 0;
  while (i < n) {
    const c = content[i];
    // Line comments
    let isLineComment = false;
    for (const lc of lineComments) {
      if (lc && content.startsWith(lc, i)) {
        let j = i;
        while (j < n && content[j] !== '\n') { blank(j); j++; }
        i = j;
        isLineComment = true;
        break;
      }
    }
    if (isLineComment) continue;
    // Block comments
    if (c === '/' && content[i + 1] === '*') {
      blank(i); blank(i + 1); i += 2;
      while (i < n && !(content[i] === '*' && content[i + 1] === '/')) { blank(i); i++; }
      if (i < n) { blank(i); blank(i + 1); i += 2; }
      continue;
    }
    // Strings ('...' "..." `...`)
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      blank(i); i++;
      while (i < n) {
        const ch = content[i];
        if (ch === '\\') { blank(i); if (i + 1 < n) blank(i + 1); i += 2; continue; }
        if (ch === q) { blank(i); i++; break; }
        if (ch === '\n' && q !== '`') break; // unterminated single-line string
        blank(i); i++;
      }
      continue;
    }
    // Regex literals (heuristic: '/' where an operand is expected)
    if (opts.regexLiterals && c === '/') {
      let p = i - 1;
      while (p >= 0 && /\s/.test(content[p])) p--;
      const prev = p >= 0 ? content[p] : '';
      let regexAllowed = false;
      if (p < 0) regexAllowed = true;
      else if ('(=,:[!&|?;{+-*%<>^~'.includes(prev)) regexAllowed = true;
      else if (/[\w$]/.test(prev)) {
        const wm = content.slice(0, p + 1).match(/([A-Za-z_$][\w$]*)$/);
        regexAllowed = !!wm && ['return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void', 'yield', 'await', 'else', 'do'].includes(wm[1]);
      }
      if (regexAllowed) {
        blank(i); i++;
        let inClass = false;
        while (i < n) {
          const ch = content[i];
          if (ch === '\\') { blank(i); if (i + 1 < n) blank(i + 1); i += 2; continue; }
          if (ch === '\n') break;
          if (ch === '[') inClass = true;
          else if (ch === ']') inClass = false;
          else if (ch === '/' && !inClass) { blank(i); i++; break; }
          blank(i); i++;
        }
        while (i < n && /[a-z]/.test(content[i])) { blank(i); i++; } // flags
        continue;
      }
    }
    i++;
  }
  return out.join('');
}

// ─── Helper: Bracket-balance diagnostics on comment/string-stripped code ───
export function bracketDiagnostics(content, opts = {}) {
  const clean = stripCommentsAndStrings(content, opts);
  const pairs = { ')': '(', ']': '[', '}': '{' };
  const opens = { '(': ')', '[': ']', '{': '}' };
  const stack = [];
  const diags = [];
  let line = 0, ch = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (c === '\n') { line++; ch = 0; continue; }
    if (opens[c]) {
      stack.push({ c, line, ch });
    } else if (pairs[c]) {
      const top = stack[stack.length - 1];
      if (top && top.c === pairs[c]) {
        stack.pop();
      } else {
        diags.push({
          range: { start: { line, character: ch }, end: { line, character: ch + 1 } },
          severity: 'error',
          message: `Unmatched "${c}"`,
          source: 'intelli',
        });
        // Recover: if the matching opener is deeper in the stack, pop to it.
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s].c === pairs[c]) { stack.length = s; break; }
        }
      }
    }
    ch++;
  }
  for (const open of stack.slice(0, 3)) {
    diags.push({
      range: { start: { line: open.line, character: open.ch }, end: { line: open.line, character: open.ch + 1 } },
      severity: 'error',
      message: `Missing closing "${opens[open.c]}" for "${open.c}" opened here`,
      source: 'intelli',
    });
  }
  return diags.slice(0, 10);
}

// ─── Helper: Precise occurrences of a token (comments/strings excluded) ───
export function findTokenOccurrences(content, token, opts = {}) {
  const clean = stripCommentsAndStrings(content, opts);
  const lines = clean.split('\n');
  const esc = String(token).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${esc}\\b`, 'g');
  const occ = [];
  lines.forEach((ln, i) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(ln)) !== null) {
      occ.push({ line: i, character: m.index, end: m.index + m[0].length });
    }
  });
  return occ;
}

// ─── Helper: Find all identifiers in content (comments/strings excluded) ───
export function allIdentifiers(content, opts = {}) {
  const clean = stripCommentsAndStrings(content, opts);
  const ids = new Map();
  const re = /\b([A-Za-z_$][A-Za-z0-9_$]*)\b/g;
  let m;
  re.lastIndex = 0;
  while ((m = re.exec(clean)) !== null) {
    const name = m[1];
    if (!ids.has(name)) ids.set(name, 0);
    ids.set(name, ids.get(name) + 1);
  }
  return ids;
}

// ─── Helper: Extract function names from patterns ───
// Patterns may be a RegExp (name = group 1, params = group 2) or an object
// { pattern, nameGroup, paramsGroup } for languages whose capture-group
// layout differs (e.g. C++ puts the return type in group 1).
export function extractFunctions(content, patterns, opts = {}) {
  const funcs = [];
  const seen = new Set();
  // Match against the stripped copy (no comment/string false positives);
  // report the raw line as the signature for hover display.
  const lines = stripCommentsAndStrings(content, opts).split('\n');
  const rawLines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const entry of patterns) {
      const isRegExp = entry instanceof RegExp;
      const pat = isRegExp ? entry : entry.pattern;
      const nameGroup = isRegExp ? 1 : (entry.nameGroup ?? 1);
      const paramsGroup = isRegExp ? 2 : (entry.paramsGroup ?? 2);
      const m = lines[i].match(pat);
      if (m) {
        const name = m[nameGroup];
        if (!name) continue;
        // The same declaration can match several patterns — keep one entry.
        const key = `${i}:${name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        funcs.push({
          name,
          line: i,
          signature: rawLines[i] ? rawLines[i].trim() : m[0],
          params: m[paramsGroup] || '',
        });
      }
    }
  }
  return funcs;
}

// ─── Helper: Extract class names ───
export function extractClasses(content, patterns, opts = {}) {
  const classes = [];
  const lines = stripCommentsAndStrings(content, opts).split('\n');
  const rawLines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const pat of patterns) {
      const m = lines[i].match(pat);
      if (m) {
        classes.push({
          name: m[1],
          line: i,
          declaration: rawLines[i] ? rawLines[i].trim() : m[0],
        });
      }
    }
  }
  return classes;
}

// ─── Helper: Simple diagnostics from patterns ───
export function patternDiagnostics(content, rules) {
  const diags = [];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const rule of rules) {
      const pattern = rule.pattern;
      // A /g regex carries lastIndex between calls to .test() and would fire
      // on alternating lines — clone it so every line is tested from the start.
      const re = pattern.global ? new RegExp(pattern.source, pattern.flags.replace('g', '')) : pattern;
      const m = re.exec(line);
      if (m) {
        // Point at the offending match rather than the whole line.
        const start = m.index;
        const end = start + (m[0] ? m[0].length : line.length);
        diags.push({
          range: { start: { line: i, character: start }, end: { line: i, character: end } },
          severity: rule.severity || 'warning',
          message: rule.message(line, i),
          source: rule.source || 'intelli',
        });
      }
    }
  }
  return diags;
}
