// Plain-text helpers. Pure functions, no Forge imports, so they can be unit tested.

/** Flatten an Atlassian Document Format node into plain text. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join('');
  const { type, text, content, attrs } = node;
  if (typeof text === 'string') return text;
  const inner = (content || []).map(adfToText).join('');
  switch (type) {
    case 'paragraph':
    case 'heading':
    case 'blockquote':
    case 'panel':
    case 'codeBlock':
      return inner + '\n';
    case 'listItem':
      return '- ' + inner + '\n';
    case 'hardBreak':
      return '\n';
    case 'mention': {
      const label = (attrs && (attrs.text || attrs.displayName)) || 'someone';
      return label.startsWith('@') ? label : '@' + label;
    }
    case 'emoji':
      return (attrs && attrs.text) || '';
    case 'inlineCard':
    case 'blockCard':
      return (attrs && attrs.url) || '';
    case 'tableRow':
      return inner + '\n';
    case 'tableCell':
    case 'tableHeader':
      return inner + ' ';
    case 'rule':
      return '\n';
    default:
      return inner;
  }
}

export function normalizeWhitespace(s) {
  return String(s || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Split prose into sentences without breaking on common abbreviations. */
export function splitSentences(text) {
  const clean = normalizeWhitespace(text).replace(/\n+/g, ' ');
  if (!clean) return [];
  const guarded = clean.replace(/\b(e\.g|i\.e|etc|vs|Mr|Mrs|Dr|No)\./gi, (m) => m.replace(/\./g, '\u0000'));
  return guarded
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/\u0000/g, '.').trim())
    .filter(Boolean);
}

/** Short, stable, dependency-free hash used to notice that a comment was edited. */
export function hashText(s) {
  const str = String(s || '');
  let h = 5381;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

export function truncate(s, max = 280) {
  const str = normalizeWhitespace(s);
  if (str.length <= max) return str;
  const cut = str.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd() + '…';
}

export function daysBetween(fromIso, toIso) {
  const a = Date.parse(fromIso);
  const b = Date.parse(toIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}
