/**
 * Markdown to HTML renderer for chat messages
 *
 * Features:
 * - Block-level isolation: errors in one block don't affect others
 * - Delimiter validation: incomplete patterns are left as raw text
 * - Graceful degradation: failed blocks show as escaped text
 *
 * Supports:
 * - Headers (h1-h4)
 * - Bold, italic, bold+italic
 * - Code blocks and inline code
 * - Links
 * - Images
 * - Ordered and unordered lists
 * - Tables
 * - Blockquotes
 * - Horizontal rules
 * - LaTeX math (via KaTeX)
 */

import katex from "katex";

// =============================================================================
// Types
// =============================================================================

interface TextBlock {
  type:
    | "codeblock"
    | "mathblock"
    | "header"
    | "list"
    | "blockquote"
    | "table"
    | "hr"
    | "paragraph";
  content: string;
  raw: string;
}

// =============================================================================
// Module State
// =============================================================================

/**
 * When true, math blocks are rendered as Zotero note-editor native format
 * (<pre class="math">$$...$$</pre> and <span class="math">$...$</span>)
 * instead of KaTeX HTML. This is needed because note.setNote() loads HTML
 * through ProseMirror's schema parser which only recognises these tags,
 * unlike the paste handler which can transform KaTeX/MathML on the fly.
 */
let zoteroNoteMode = false;

// =============================================================================
// Constants
// =============================================================================

const KATEX_OPTIONS: katex.KatexOptions = {
  throwOnError: false,
  errorColor: "#cc0000",
  strict: false,
  // Model output is untrusted. Allow only plain web links; everything else
  // that `trust` gates (\includegraphics, \htmlStyle, javascript: URLs, ...)
  // could load remote resources or restyle the panel.
  trust: (context) =>
    (context.command === "\\href" || context.command === "\\url") &&
    (context.protocol === "http" ||
      context.protocol === "https" ||
      context.protocol === "mailto"),
  macros: {
    "\\R": "\\mathbb{R}",
    "\\N": "\\mathbb{N}",
    "\\Z": "\\mathbb{Z}",
  },
};

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;",
};

// =============================================================================
// Utility Functions
// =============================================================================

/** Escape HTML special characters */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (m) => HTML_ESCAPE_MAP[m]);
}

/** Escape text for use in an HTML attribute (encode quotes and ampersands) */
function escapeAttr(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const SAFE_LINK_SCHEMES = new Set([
  "http",
  "https",
  "mailto",
  "zotero",
  "aidea-cite",
]);
const SAFE_IMAGE_SCHEMES = new Set(["http", "https"]);

/** Lower-cased URL scheme, or "" for a relative/fragment reference. */
function getUrlScheme(url: string): string {
  // Browsers ignore control characters and whitespace inside the scheme.
  // eslint-disable-next-line no-control-regex
  const compact = url.replace(/[\u0000-\u0020]/g, "");
  const match = compact.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  return match ? match[1].toLowerCase() : "";
}

function isSafeLinkUrl(url: string): boolean {
  const scheme = getUrlScheme(url);
  return !scheme || SAFE_LINK_SCHEMES.has(scheme);
}

function isSafeImageUrl(url: string): boolean {
  const scheme = getUrlScheme(url);
  if (scheme === "data") {
    return /^\s*data:image\/(?!svg\+xml\b)[a-z0-9.+-]+/i.test(url);
  }
  return !scheme || SAFE_IMAGE_SCHEMES.has(scheme);
}

function renderImage(src: string, alt: string, title?: string): string {
  const safeSrc = src.trim();
  if (!safeSrc || !isSafeImageUrl(safeSrc)) {
    return escapeHtml(`![${alt}](${src})`);
  }
  const titleAttr =
    typeof title === "string" && title.trim()
      ? ` title="${escapeAttr(title.trim())}"`
      : "";
  return `<img class="llm-markdown-image" src="${escapeAttr(safeSrc)}" alt="${escapeAttr(alt)}"${titleAttr} loading="lazy"/>`;
}

/**
 * Whether a trimmed line opens a display-math block. A line such as
 * `$$ a = b $$.` closes its math and then continues with prose; treating it
 * as an opening fence would swallow the rest of the message, so it is left
 * to the paragraph path, which renders the `$$...$$` inline.
 */
function startsMathBlock(trimmed: string, open: string, close: string) {
  if (!trimmed.startsWith(open)) return false;
  if (trimmed === open || trimmed.endsWith(close)) return true;
  return trimmed.indexOf(close, open.length) === -1;
}

/** Generate the copy button HTML for code/math blocks */
function blockCopyButton(rawText: string): string {
  return `<span role="button" tabindex="0" class="llm-block-copy-btn" data-copy-text="${escapeAttr(rawText)}" aria-label="Copy"></span>`;
}

/** Count non-overlapping occurrences of a pattern */
function countOccurrences(text: string, pattern: string | RegExp): number {
  const regex =
    typeof pattern === "string"
      ? new RegExp(escapeRegex(pattern), "g")
      : pattern;
  return (text.match(regex) || []).length;
}

/** Escape special regex characters */
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Render LaTeX to HTML using KaTeX */
function renderLatex(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex, { ...KATEX_OPTIONS, displayMode });
  } catch {
    return `<span class="math-error" title="LaTeX error">${escapeHtml(latex)}</span>`;
  }
}

function findPreviousNonSpace(text: string, index: number): string {
  for (let i = index - 1; i >= 0; i--) {
    const ch = text[i];
    if (!/\s/.test(ch)) return ch;
  }
  return "";
}

function findNextNonSpace(text: string, index: number): string {
  for (let i = index + 1; i < text.length; i++) {
    const ch = text[i];
    if (!/\s/.test(ch)) return ch;
  }
  return "";
}

function findTopLevelEqualsIndex(text: string): number {
  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (
      ch === "=" &&
      braceDepth === 0 &&
      bracketDepth === 0 &&
      parenDepth === 0
    ) {
      return i;
    }
  }
  return -1;
}

function splitTopLevelAdditiveTerms(text: string): string[] {
  const terms: string[] = [];
  let start = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;

  const isBinaryAdditiveOperator = (index: number): boolean => {
    const ch = text[index];
    if (ch !== "+" && ch !== "-") return false;
    const prev = findPreviousNonSpace(text, index);
    const next = findNextNonSpace(text, index);
    if (!prev || !next) return false;
    if ("=+-*/^_({[,".includes(prev)) return false;
    if ("=+-*/^_)}],".includes(next)) return false;
    return true;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);

    if (
      braceDepth === 0 &&
      bracketDepth === 0 &&
      parenDepth === 0 &&
      isBinaryAdditiveOperator(i)
    ) {
      const term = text.slice(start, i).trim();
      if (term) terms.push(term);
      start = i;
    }
  }

  const last = text.slice(start).trim();
  if (last) terms.push(last);
  return terms;
}

function shouldAttemptDisplayWrap(math: string): boolean {
  const compact = math.replace(/\s+/g, " ").trim();
  if (compact.length < 120) return false;
  if (/\\begin\{[^}]+\}/.test(compact)) return false;
  if (/\\\\/.test(compact)) return false;
  if (/\\tag\{/.test(compact)) return false;
  return true;
}

function buildWrappedDisplayMath(math: string): string | null {
  if (!shouldAttemptDisplayWrap(math)) return null;

  const eqIndex = findTopLevelEqualsIndex(math);
  if (eqIndex >= 0) {
    const lhs = math.slice(0, eqIndex).trim();
    const rhs = math.slice(eqIndex + 1).trim();
    if (!lhs || !rhs) return null;
    const rhsTerms = splitTopLevelAdditiveTerms(rhs);
    if (rhsTerms.length < 2) return null;
    const lines = [
      `${lhs} &= ${rhsTerms[0]}`,
      ...rhsTerms.slice(1).map((term) => `& ${term}`),
    ];
    return `\\begin{aligned}${lines.join(" \\\\ ")}\\end{aligned}`;
  }

  const terms = splitTopLevelAdditiveTerms(math);
  if (terms.length < 3) return null;
  const lines = [`& ${terms[0]}`, ...terms.slice(1).map((term) => `& ${term}`)];
  return `\\begin{aligned}${lines.join(" \\\\ ")}\\end{aligned}`;
}

function renderDisplayLatex(latex: string): string {
  const wrapped = buildWrappedDisplayMath(latex);
  if (wrapped) {
    const wrappedHtml = renderLatex(wrapped, true);
    if (!wrappedHtml.includes('class="math-error"')) {
      return wrappedHtml;
    }
  }
  return renderLatex(latex, true);
}

// =============================================================================
// Delimiter Validation
// =============================================================================

/** Check if paired delimiters are balanced */
function isDelimiterBalanced(text: string, delimiter: string): boolean {
  return countOccurrences(text, delimiter) % 2 === 0;
}

/** Check if inline delimiters are balanced (for $, `, **, etc.) */
function hasBalancedInlineDelimiter(text: string, delimiter: string): boolean {
  return isDelimiterBalanced(text, delimiter);
}

// =============================================================================
// Block Splitting
// =============================================================================

/** Split text into independent blocks for isolated rendering */
function splitIntoBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];

  // First, extract completed fenced code blocks (they're atomic)
  const codeBlockRegex = /```([^\s`]*)\n?([\s\S]*?)```/g;
  const codeBlockMatches: {
    match: string;
    index: number;
    lang: string;
    code: string;
  }[] = [];

  let match;
  while ((match = codeBlockRegex.exec(text)) !== null) {
    codeBlockMatches.push({
      match: match[0],
      index: match.index,
      lang: match[1],
      code: match[2],
    });
  }

  // Split around completed code blocks
  let lastEnd = 0;
  for (const cb of codeBlockMatches) {
    if (cb.index > lastEnd) {
      const beforeText = text.slice(lastEnd, cb.index);
      blocks.push(...splitTextBlocks(beforeText));
    }
    blocks.push({
      type: "codeblock",
      content: cb.code,
      raw: cb.match,
    });
    lastEnd = cb.index + cb.match.length;
  }

  // Text after last completed code block; preserve prior rendered blocks if
  // an unclosed trailing fence is still streaming in.
  if (lastEnd < text.length) {
    const afterText = text.slice(lastEnd);
    const openFenceIdx = afterText.indexOf("```");
    if (openFenceIdx >= 0) {
      if (openFenceIdx > 0) {
        blocks.push(...splitTextBlocks(afterText.slice(0, openFenceIdx)));
      }
      const unclosed = afterText.slice(openFenceIdx);
      const unclosedMatch = unclosed.match(/^```([^\s`]*)\n?([\s\S]*)$/);
      blocks.push({
        type: "codeblock",
        content: unclosedMatch ? unclosedMatch[2] : unclosed.slice(3),
        raw: unclosed,
      });
    } else {
      blocks.push(...splitTextBlocks(afterText));
    }
  }

  return blocks;
}

/** Split non-code text into blocks by blank lines and structure */
function splitTextBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  const lines = text.split(/\r?\n/);

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Skip empty lines
    if (!trimmed) {
      i++;
      continue;
    }

    // Display math block ($$...$$)
    if (startsMathBlock(trimmed, "$$", "$$")) {
      const mathLines: string[] = [line];
      i++;

      // If $$ is on its own line, collect until closing $$
      if (trimmed === "$$" || !trimmed.endsWith("$$")) {
        while (i < lines.length) {
          mathLines.push(lines[i]);
          if (lines[i].trim().endsWith("$$")) {
            i++;
            break;
          }
          i++;
        }
      }

      const raw = mathLines.join("\n");
      blocks.push({ type: "mathblock", content: raw, raw });
      continue;
    }

    // Display math block (\[...\])
    if (startsMathBlock(trimmed, "\\[", "\\]")) {
      const mathLines: string[] = [line];
      i++;

      // If \[ is on its own line, collect until closing \]
      if (trimmed === "\\[" || !trimmed.endsWith("\\]")) {
        while (i < lines.length) {
          mathLines.push(lines[i]);
          if (lines[i].trim().endsWith("\\]")) {
            i++;
            break;
          }
          i++;
        }
      }

      const raw = mathLines.join("\n");
      blocks.push({ type: "mathblock", content: raw, raw });
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      blocks.push({ type: "hr", content: trimmed, raw: line });
      i++;
      continue;
    }

    // Header
    if (/^#{1,4}\s+/.test(trimmed)) {
      blocks.push({ type: "header", content: trimmed, raw: line });
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i]);
        i++;
      }
      const raw = quoteLines.join("\n");
      blocks.push({ type: "blockquote", content: raw, raw });
      continue;
    }

    // Table (starts with |)
    if (trimmed.includes("|") && i + 1 < lines.length) {
      const nextTrimmed = lines[i + 1]?.trim() || "";
      if (/^[\s|:-]+$/.test(nextTrimmed) && nextTrimmed.includes("-")) {
        const tableLines: string[] = [line, lines[i + 1]];
        i += 2;
        while (i < lines.length && lines[i].trim().includes("|")) {
          tableLines.push(lines[i]);
          i++;
        }
        const raw = tableLines.join("\n");
        blocks.push({ type: "table", content: raw, raw });
        continue;
      }
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const listLines: string[] = [];
      while (i < lines.length) {
        const listLine = lines[i].trim();
        if (/^\d+\.\s+/.test(listLine)) {
          listLines.push(lines[i]);
          i++;
          continue;
        }

        // Allow blank lines between list items when the next non-empty line
        // is still an ordered list item.
        if (!listLine) {
          let next = i + 1;
          while (next < lines.length && !lines[next].trim()) {
            next++;
          }
          if (next < lines.length && /^\d+\.\s+/.test(lines[next].trim())) {
            i = next;
            continue;
          }
        }
        break;
      }
      const raw = listLines.join("\n");
      blocks.push({ type: "list", content: raw, raw });
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const listLines: string[] = [];
      while (i < lines.length) {
        const listLine = lines[i].trim();
        if (/^[-*]\s+/.test(listLine)) {
          listLines.push(lines[i]);
          i++;
          continue;
        }

        // Allow blank lines between list items when the next non-empty line
        // is still an unordered list item.
        if (!listLine) {
          let next = i + 1;
          while (next < lines.length && !lines[next].trim()) {
            next++;
          }
          if (next < lines.length && /^[-*]\s+/.test(lines[next].trim())) {
            i = next;
            continue;
          }
        }
        break;
      }
      const raw = listLines.join("\n");
      blocks.push({ type: "list", content: raw, raw });
      continue;
    }

    // Paragraph (collect until blank line or structural element)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^>/.test(lines[i].trim()) &&
      !/^---+$/.test(lines[i].trim()) &&
      !startsMathBlock(lines[i].trim(), "$$", "$$") &&
      !startsMathBlock(lines[i].trim(), "\\[", "\\]")
    ) {
      paraLines.push(lines[i]);
      i++;
    }

    if (paraLines.length > 0) {
      const raw = paraLines.join("\n");
      blocks.push({ type: "paragraph", content: raw, raw });
    }
  }

  return blocks;
}

// =============================================================================
// Block Rendering
// =============================================================================

/** Render a single block to HTML */
function renderBlock(block: TextBlock): string {
  switch (block.type) {
    case "codeblock":
      return renderCodeBlock(block.content, block.raw);
    case "mathblock":
      return renderMathBlock(block.content);
    case "header":
      return renderHeader(block.content);
    case "list":
      return renderList(block.content);
    case "blockquote":
      return renderBlockquote(block.content);
    case "table":
      return renderTable(block.content);
    case "hr":
      return "<hr/>";
    case "paragraph":
      return renderParagraph(block.content);
    default:
      return `<p>${escapeHtml(block.raw)}</p>`;
  }
}

/** Render fenced code block */
function renderCodeBlock(code: string, raw: string): string {
  // Extract language from raw if present
  const langMatch = raw.match(/^```([^\s`]*)/);
  const lang = (langMatch?.[1] || "").replace(/[^a-zA-Z0-9_+#.-]/g, "");
  const langClass = lang ? ` class="lang-${escapeAttr(lang)}"` : "";
  const trimmedCode = code.trim();
  const copyBtn = zoteroNoteMode ? "" : blockCopyButton(trimmedCode);
  return `<pre${langClass}>${copyBtn}<code>${escapeHtml(trimmedCode)}</code></pre>`;
}

/** Render display math block */
function renderMathBlock(content: string): string {
  // Remove $$ or \[...\] delimiters (including unclosed trailing blocks)
  let math = content.trim();
  if (math.startsWith("$$")) {
    math = math.slice(2);
    if (math.endsWith("$$")) math = math.slice(0, -2);
  } else {
    if (math.startsWith("\\[")) math = math.slice(2);
    if (math.endsWith("\\]")) math = math.slice(0, -2);
  }
  math = math.trim();

  if (zoteroNoteMode) {
    // Zotero note-editor expects <pre class="math">$$LaTeX$$</pre>
    return `<pre class="math">$$${escapeHtml(math)}$$</pre>`;
  }

  const rendered = renderDisplayLatex(math);
  const copyBtn = blockCopyButton(`$$${math}$$`);
  return `<div class="math-display">${copyBtn}${rendered}</div>`;
}

/** Render header */
function renderHeader(content: string): string {
  const trimmed = content.trim();
  if (trimmed.startsWith("#### ")) {
    return `<h5>${renderInline(trimmed.slice(5))}</h5>`;
  }
  if (trimmed.startsWith("### ")) {
    return `<h4>${renderInline(trimmed.slice(4))}</h4>`;
  }
  if (trimmed.startsWith("## ")) {
    return `<h3>${renderInline(trimmed.slice(3))}</h3>`;
  }
  if (trimmed.startsWith("# ")) {
    return `<h2>${renderInline(trimmed.slice(2))}</h2>`;
  }
  return `<p>${renderInline(trimmed)}</p>`;
}

/** Render list (ordered or unordered) */
function renderList(content: string): string {
  const lines = content.split(/\r?\n/).filter((l) => l.trim());
  const orderedMatch = lines[0]?.trim().match(/^(\d+)\.\s+/);
  const isOrdered = Boolean(orderedMatch);
  const tag = isOrdered ? "ol" : "ul";
  const start = orderedMatch ? parseInt(orderedMatch[1], 10) : 1;

  const items = lines.map((line) => {
    const text = line.trim().replace(/^(\d+\.)\s+|^[-*]\s+/, "");
    return `<li>${renderInline(text)}</li>`;
  });

  if (isOrdered && Number.isFinite(start) && start > 1) {
    return `<${tag} start="${start}">${items.join("")}</${tag}>`;
  }
  return `<${tag}>${items.join("")}</${tag}>`;
}

/** Render blockquote */
function renderBlockquote(content: string): string {
  const lines = content.split(/\r?\n/);
  const innerLines = lines.map((l) => {
    const trimmed = l.trim();
    return trimmed.startsWith(">") ? trimmed.slice(1).trim() : trimmed;
  });
  return `<blockquote>${innerLines.map((l) => renderInline(l)).join("<br/>")}</blockquote>`;
}

const TABLE_CELL_GUARDS = new Set(["`", "$", '"', "'"]);

/**
 * Split a table row on `|`, skipping pipes inside code / math / quoted
 * spans. A guard char pushes onto the stack when flanked like an opener
 * (space/edge on the left, non-space on the right) and pops when it
 * matches the top and is flanked like a closer. `|` splits only when
 * the stack is empty; apostrophes inside words (`don't`) fail both
 * flanking tests and don't enter the stack.
 */
function splitTableRow(row: string): string[] {
  const cells: string[] = [];
  const stack: string[] = [];
  let current = "";

  for (let i = 0; i < row.length; i++) {
    const ch = row[i];

    if (TABLE_CELL_GUARDS.has(ch)) {
      const leftFree = i === 0 || /\s/.test(row[i - 1]);
      const rightFree = i === row.length - 1 || /\s/.test(row[i + 1]);
      const top = stack[stack.length - 1];

      if (top === ch && !leftFree && rightFree) {
        stack.pop();
      } else if (top === undefined && leftFree && !rightFree) {
        stack.push(ch);
      }
      current += ch;
    } else if (ch === "|" && stack.length === 0) {
      cells.push(current);
      current = "";
    } else {
      current += ch;
    }
  }

  cells.push(current);
  return cells;
}

/** Render table */
function renderTable(content: string): string {
  const lines = content.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) {
    return `<p>${escapeHtml(content)}</p>`;
  }

  const readCells = (row: string) =>
    splitTableRow(row)
      .map((cell) => cell.trim())
      .filter((cell, idx, arr) => {
        const isEdge = (idx === 0 || idx === arr.length - 1) && cell === "";
        return !isEdge;
      });

  const headerCells = readCells(lines[0]);
  // Skip divider line (lines[1])
  const bodyRows = lines.slice(2).map((line) => readCells(line));

  const headerHtml = `<tr>${headerCells.map((c) => `<th>${renderInline(c)}</th>`).join("")}</tr>`;
  const bodyHtml = bodyRows
    .map(
      (cells) =>
        `<tr>${cells.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`,
    )
    .join("");

  return `<table><thead>${headerHtml}</thead><tbody>${bodyHtml}</tbody></table>`;
}

/** Render paragraph */
function renderParagraph(content: string): string {
  const lines = content.split(/\r?\n/);
  const rendered = lines.map((l) => renderInline(l)).join("<br/>");
  return `<p>${rendered}</p>`;
}

// =============================================================================
// Inline Rendering (with delimiter validation)
// =============================================================================

/** Recognize local math pairs without treating every dollar sign as math. */
function renderInlineMath(
  text: string,
  render: (math: string, display: boolean) => string,
): string {
  let result = "";
  let i = 0;
  while (i < text.length) {
    let open: string;
    let close: string;
    if (text.startsWith("\\(", i) || text.startsWith("\\[", i)) {
      open = text.slice(i, i + 2);
      close = open === "\\(" ? "\\)" : "\\]";
    } else if (text[i] === "\\") {
      // Escaped dollars outside math are literal; skip escaped backslashes
      // together so the next character cannot become a false delimiter.
      result += text[i + 1] === "$" ? "$" : text.slice(i, i + 2);
      i += 2;
      continue;
    } else if (text[i] === "$") {
      open = close = text.startsWith("$$", i) ? "$$" : "$";
    } else {
      result += text[i++];
      continue;
    }

    const start = i + open.length;
    let end = start;
    while (end < text.length) {
      if (text.startsWith(close, end) || text[end] === "\n") break;
      // Keep LaTeX escapes inside the formula intact, including \$.
      end += text[end] === "\\" ? 2 : 1;
    }
    const inner = text.slice(start, end);
    const isSingleDollar = open === "$";
    const valid =
      end < text.length &&
      text.startsWith(close, end) &&
      inner.trim().length > 0 &&
      // Code placeholders must not be swallowed into a neighboring formula.
      !inner.includes("@@PROTECTED") &&
      (!isSingleDollar ||
        (!/\s/.test(text[start]) &&
          !/\s/.test(text[end - 1]) &&
          !/[\d$]/.test(text[end + 1] || "")));

    if (!valid) {
      // A price or unfinished stream must not disable other complete pairs.
      result += open;
      i = start;
      continue;
    }

    result += render(inner.trim(), open === "$$" || open === "\\[");
    i = end + close.length;
  }
  return result;
}

function applyItalics(input: string): string {
  let out = input.replace(
    /(^|[\s(])\*([^\s*][^*]*?[^\s*])\*(?=[\s).,!?:;]|$)/g,
    "$1<em>$2</em>",
  );
  out = out.replace(/(^|[\s(])\*([^\s*])\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
  out = out.replace(
    /(^|[\s(])_([^\s_][^_]*?[^\s_])_(?=[\s).,!?:;]|$)/g,
    "$1<em>$2</em>",
  );
  out = out.replace(/(^|[\s(])_([^\s_])_(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
  return out;
}

/** Render inline elements within a line/block */
function renderInline(text: string): string {
  let result = text;

  // Store protected content using a per-call random token prefix so untrusted
  // markdown text cannot collide with placeholders and break out of attributes.
  const nonce = Math.random().toString(36).slice(2, 10);
  const tokenPrefix = `@@P${nonce}_`;
  const tokenPattern = new RegExp(`@@P${nonce}_\\d+@@`);
  const protectedBlocks: string[] = [];
  const protect = (html: string): string => {
    protectedBlocks.push(html);
    return `${tokenPrefix}${protectedBlocks.length - 1}@@`;
  };

  // 1. Protect code before interpreting any math delimiters inside it.
  if (hasBalancedInlineDelimiter(result, "`")) {
    result = result.replace(/`([^`]+)`/g, (_match, code) => {
      return protect(`<code>${escapeHtml(code)}</code>`);
    });
  }

  // 2. Images ![alt](url) and ![alt](url "title"). These run before math so
  // rendered math markup can never end up inside an alt/src attribute.
  result = result.replace(
    /!\[([^\]]*)\]\((\S+?)(?:\s+["']([^"']+)["'])?\)/g,
    (_m, alt, src, title) => protect(renderImage(src, alt, title)),
  );

  // 3. Numeric content is valid math. Distinguish prices by delimiter
  // boundaries (as in Pandoc tex_math_dollars), not by the formula's value.
  result = renderInlineMath(result, (math, display) => {
    if (zoteroNoteMode) {
      return protect(`<span class="math">$${escapeHtml(math)}$</span>`);
    }
    const rendered = display
      ? renderDisplayLatex(math)
      : renderLatex(math, false);
    const className = display ? "math-display-inline" : "math-inline";
    return protect(`<span class="${className}">${rendered}</span>`);
  });

  // 5. HTML escape (after protecting code, math, and images)
  result = escapeHtml(result);

  // 6. Bold+Italic (***...***)  - only if balanced
  if (hasBalancedInlineDelimiter(result, "***")) {
    result = result.replace(/\*\*\*(.+?)\*\*\*/g, (_m, inner) => {
      return protect(`<strong><em>${inner}</em></strong>`);
    });
  }

  // 7. Bold (**...**) - only if balanced
  if (hasBalancedInlineDelimiter(result, "**")) {
    result = result.replace(/\*\*(.+?)\*\*/g, (_m, inner) => {
      return protect(`<strong>${inner}</strong>`);
    });
  }

  // 8. Bold (__...__) - only if balanced
  if (hasBalancedInlineDelimiter(result, "__")) {
    result = result.replace(/__(.+?)__/g, (_m, inner) => {
      return protect(`<strong>${inner}</strong>`);
    });
  }

  // 9. Links [text](url) before italics so * / _ inside URLs are never mangled.
  // The URL is already HTML-escaped (step 5). Unsafe schemes (javascript:,
  // file:, data:, ...) and URLs containing protected markup stay plain text.
  result = result.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (match, linkText, url) => {
      if (tokenPattern.test(url) || !isSafeLinkUrl(url)) return match;
      return protect(
        `<a href="${url}" target="_blank" rel="noopener">${applyItalics(linkText)}</a>`,
      );
    },
  );

  // 9b. Bare HTTP(S) URLs outside code/math/images/markdown-links.
  // Input is already HTML-escaped (step 5), so preserve `&amp;` entities while
  // trimming trailing sentence punctuation and unmatched closing brackets.
  result = result.replace(
    /(^|[\s(>（【《「『：:，,；;])((?:https?:\/\/)[^\s<>"'`，。！？；：、（）【】《》「」『』]+)/gi,
    (fullMatch, prefix: string, rawUrl: string) => {
      if (tokenPattern.test(rawUrl)) return fullMatch;
      let cleanUrl = rawUrl;
      let suffix = "";
      while (cleanUrl.length > 0) {
        if (cleanUrl.endsWith("&quot;") || cleanUrl.endsWith("&#039;")) {
          const entLen = 6;
          suffix = cleanUrl.slice(-entLen) + suffix;
          cleanUrl = cleanUrl.slice(0, -entLen);
          continue;
        }
        if (cleanUrl.endsWith("&lt;") || cleanUrl.endsWith("&gt;")) {
          const entLen = 4;
          suffix = cleanUrl.slice(-entLen) + suffix;
          cleanUrl = cleanUrl.slice(0, -entLen);
          continue;
        }
        const last = cleanUrl[cleanUrl.length - 1];
        // Do not strip `;` that closes an HTML entity such as `&amp;`.
        if (last === ";" && /&[a-z0-9#]+;$/i.test(cleanUrl)) {
          break;
        }
        if (/[.,;:!?，。！？；：、》」』】）]/.test(last)) {
          suffix = last + suffix;
          cleanUrl = cleanUrl.slice(0, -1);
          continue;
        }
        if (last === ")") {
          const opens = (cleanUrl.match(/\(/g) || []).length;
          const closes = (cleanUrl.match(/\)/g) || []).length;
          if (closes > opens) {
            suffix = last + suffix;
            cleanUrl = cleanUrl.slice(0, -1);
            continue;
          }
        }
        if (last === "]") {
          const opens = (cleanUrl.match(/\[/g) || []).length;
          const closes = (cleanUrl.match(/\]/g) || []).length;
          if (closes > opens) {
            suffix = last + suffix;
            cleanUrl = cleanUrl.slice(0, -1);
            continue;
          }
        }
        break;
      }
      if (!/^https?:\/\/[^/\s]+/i.test(cleanUrl) || !isSafeLinkUrl(cleanUrl)) {
        return fullMatch;
      }
      return `${prefix}${protect(
        `<a href="${cleanUrl}" target="_blank" rel="noopener">${cleanUrl}</a>`,
      )}${suffix}`;
    },
  );

  // 10. Italic (*...* and _..._ outside words)
  result = applyItalics(result);

  // 11. Restore protected blocks.
  // Reverse order is important for nested placeholders such as **$x$**:
  // bold wrapping can protect a token that itself points to rendered math.
  for (let i = protectedBlocks.length - 1; i >= 0; i--) {
    const token = `${tokenPrefix}${i}@@`;
    if (result.includes(token)) {
      result = result.split(token).join(protectedBlocks[i]);
    }
  }

  return result;
}

// =============================================================================
// Main Export
// =============================================================================

/**
 * Convert markdown text to HTML with LaTeX math support
 *
 * Features graceful degradation:
 * - Each block is rendered independently
 * - Failed blocks show as escaped text
 * - Incomplete delimiters are left as raw text
 */
export function renderMarkdown(text: string): string {
  // Handle empty input
  if (!text || !text.trim()) {
    return "";
  }

  // Split into blocks
  const blocks = splitIntoBlocks(text);

  // Render each block independently (errors isolated)
  const renderedBlocks = blocks.map((block) => {
    try {
      return renderBlock(block);
    } catch (err) {
      // Graceful fallback: show raw text
      console.warn("Markdown block render error:", err);
      return `<div class="render-fallback">${escapeHtml(block.raw)}</div>`;
    }
  });

  return renderedBlocks.join("\n");
}

/**
 * Render markdown to HTML suitable for Zotero note-editor.
 *
 * Math is emitted as the editor's native format
 * (`<pre class="math">$$…$$</pre>` for display,
 *  `<span class="math">$…$</span>` for inline)
 * so that `note.setNote(html)` loads correctly through ProseMirror's
 * schema parser, matching what happens when the user pastes into a note.
 */
export function renderMarkdownForNote(text: string): string {
  zoteroNoteMode = true;
  try {
    return renderMarkdown(text);
  } finally {
    zoteroNoteMode = false;
  }
}
