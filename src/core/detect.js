// Detection rules for decision trails, drift and unanswered questions.
// Pure functions with no Forge imports so they can be unit tested outside Forge.
import { adfToText, normalizeWhitespace, splitSentences, hashText, truncate, daysBetween } from './text.js';

/** A comment must score at least this much to count as a decision. */
export const DECISION_THRESHOLD = 2;

/**
 * Phrases that only appear in comments Trailmark itself posts. The app writes a
 * copy of every recorded decision (and of a posted brief) back onto the issue, so
 * its own output must never be read back as a brand new decision or question.
 * "Recorded by Trailmark" is kept for comments written before "Posted by Trailmark"
 * became the signature.
 */
export const APP_COMMENT_MARKERS = ['Posted by Trailmark', 'Recorded by Trailmark'];

/** True for a comment Trailmark wrote itself. */
export function isAppComment(text) {
  if (typeof text !== 'string' || !text) return false;
  return APP_COMMENT_MARKERS.some((marker) => text.indexOf(marker) !== -1);
}

/**
 * Phrases that signal a decision was made. Weights let one explicit
 * "Decision:" label outrank a softer "we will use ..." in the same thread.
 */
export const DECISION_MARKERS = [
  { pattern: /(^|\n)\s*(decision|decided|resolution|outcome|final answer|agreed)\b[^\n:.]{0,48}[:\-\u2013]/i, weight: 3, label: 'labelled decision' },
  { pattern: /\bwe(?:'ve|\s+have)?\s+(?:decided|agreed)\b/i, weight: 3, label: 'team decided' },
  { pattern: /\bthe\s+decision\s+(?:is|was|has been)\s+(?:made|taken|to)\b/i, weight: 3, label: 'decision recorded in prose' },
  { pattern: /\b(?:settled on|going with|we'll go with|we will go with|let's go with|lets go with)\b/i, weight: 2, label: 'option chosen' },
  { pattern: /\b(?:final|finalised|finalized)\s+(?:decision|answer|call)\b/i, weight: 2, label: 'final call' },
  { pattern: /\b(?:we will use|we're using|we are using|we are going with|adopting)\b/i, weight: 1, label: 'approach chosen' },
  { pattern: /\b(?:approved|signed off)\b/i, weight: 1, label: 'approval' },
];

/** Issue fields whose later edits can invalidate an earlier decision. */
export const SPEC_FIELD_PATTERN = /^(description|summary|labels|duedate|priority|environment)$|acceptance|criteria|scope|requirement/i;

const FIELD_LABELS = {
  description: 'Description',
  summary: 'Summary',
  labels: 'Labels',
  duedate: 'Due date',
  priority: 'Priority',
  environment: 'Environment',
};

export function fieldLabel(field) {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  if (/^customfield_/i.test(field)) return 'a custom field';
  return field ? field.charAt(0).toUpperCase() + field.slice(1) : 'a field';
}

/** Plain text of a Jira comment, whether the body is ADF or a string. */
export function commentText(comment) {
  const body = comment && comment.body;
  if (!body) return '';
  if (typeof body === 'string') return normalizeWhitespace(body);
  return normalizeWhitespace(adfToText(body));
}

/** Score a piece of text and pull out the sentence that carries the decision. */
export function findDecision(text) {
  const clean = normalizeWhitespace(text);
  if (!clean) return { isDecision: false, score: 0, label: null, statement: '' };
  const sentences = splitSentences(clean);
  let best = { weight: 0, label: null, sentence: '' };
  for (const marker of DECISION_MARKERS) {
    if (!marker.pattern.test(clean)) continue;
    if (marker.weight <= best.weight) continue;
    const sentence = sentences.find((s) => marker.pattern.test(s)) || sentences[0] || clean;
    best = { weight: marker.weight, label: marker.label, sentence };
  }
  return {
    isDecision: best.weight >= DECISION_THRESHOLD,
    score: best.weight,
    label: best.label,
    statement: truncate(best.sentence || clean, 240),
  };
}

/** Every decision-shaped comment on an issue, newest first. */
export function detectDecisions(comments) {
  const out = [];
  for (const comment of comments || []) {
    const text = commentText(comment);
    if (!text) continue;
    if (isAppComment(text)) continue;
    const found = findDecision(text);
    if (!found.isDecision) continue;
    out.push({
      commentId: comment.id,
      author: (comment.author && comment.author.displayName) || 'Unknown',
      authorId: comment.author && comment.author.accountId,
      created: comment.created,
      statement: found.statement,
      score: found.score,
      label: found.label,
      sourceHash: hashText(text),
    });
  }
  return out.sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
}

/** Decisions found in comments that were never written into the ledger. */
export function detectUnrecorded(detected, recorded) {
  const known = new Set((recorded || []).map((r) => r.sourceCommentId).filter(Boolean));
  return (detected || []).filter((d) => !known.has(d.commentId));
}

/** Issue field edits made after the newest recorded decision. */
export function detectStaleFields(lastDecisionAt, changelog, limit = 4) {
  if (!lastDecisionAt) return [];
  const cutoff = Date.parse(lastDecisionAt);
  if (Number.isNaN(cutoff)) return [];
  const out = [];
  for (const entry of changelog || []) {
    const at = Date.parse(entry.created);
    if (!(at > cutoff)) continue;
    for (const item of entry.items || []) {
      const field = item.field || '';
      if (!SPEC_FIELD_PATTERN.test(field)) continue;
      out.push({
        type: 'stale',
        field,
        fieldLabel: fieldLabel(field),
        changedAt: entry.created,
        author: (entry.author && entry.author.displayName) || 'Unknown',
        authorId: entry.author && entry.author.accountId,
        from: truncate(item.fromString || '', 90),
        to: truncate(item.toString || '', 90),
        daysAfterDecision: daysBetween(lastDecisionAt, entry.created),
      });
    }
  }
  return out
    .sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt))
    .slice(0, limit);
}

/** Recorded decisions whose source comment changed or disappeared. */
export function detectEditedDecisions(recorded, commentsById) {
  const out = [];
  for (const rec of recorded || []) {
    if (!rec.sourceCommentId) continue;
    const comment = (commentsById || {})[rec.sourceCommentId];
    if (!comment) {
      out.push({
        type: 'orphaned',
        decisionId: rec.id,
        decisionText: truncate(rec.text, 140),
        changedAt: rec.recordedAt,
        author: rec.author,
      });
      continue;
    }
    const nowHash = hashText(commentText(comment));
    if (rec.sourceHash && rec.sourceHash !== nowHash) {
      out.push({
        type: 'edited',
        decisionId: rec.id,
        commentId: rec.sourceCommentId,
        decisionText: truncate(rec.text, 140),
        changedAt: comment.updated || comment.created,
        author: (comment.author && comment.author.displayName) || rec.author,
      });
    }
  }
  return out;
}

/** Comments that end in a question with no reply from anyone else afterwards. */
export function detectUnansweredQuestions(comments, nowIso, limit = 4) {
  const list = [...(comments || [])].sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
  const out = [];
  list.forEach((comment, index) => {
    const text = commentText(comment);
    if (!text || isAppComment(text)) return;
    if (!/\?\s*["')\]]?\s*$/.test(text)) return;
    const authorId = comment.author && comment.author.accountId;
    const answered = list
      .slice(index + 1)
      .some((later) => (later.author && later.author.accountId) !== authorId);
    if (answered) return;
    out.push({
      type: 'unanswered',
      commentId: comment.id,
      author: (comment.author && comment.author.displayName) || 'Unknown',
      authorId,
      created: comment.created,
      text: truncate(text, 180),
      waitingDays: nowIso ? daysBetween(comment.created, nowIso) : 0,
    });
  });
  return out.sort((a, b) => b.waitingDays - a.waitingDays).slice(0, limit);
}

/** Participants ranked by how much of the decision history they carry. */
export function rankPeople(comments, decisions, limit = 3) {
  const byAuthor = new Map();
  const touch = (authorId, name) => {
    if (!authorId) return null;
    if (!byAuthor.has(authorId)) {
      byAuthor.set(authorId, { accountId: authorId, name: name || 'Unknown', comments: 0, decisions: 0, lastActive: null });
    }
    const row = byAuthor.get(authorId);
    if (name && (!row.name || row.name === 'Unknown')) row.name = name;
    return row;
  };
  for (const comment of comments || []) {
    if (isAppComment(commentText(comment))) continue;
    const row = touch(comment.author && comment.author.accountId, comment.author && comment.author.displayName);
    if (!row) continue;
    row.comments += 1;
    const at = comment.created;
    if (!row.lastActive || Date.parse(at) > Date.parse(row.lastActive)) row.lastActive = at;
  }
  for (const decision of decisions || []) {
    const row = touch(decision.authorId, decision.author);
    if (row) row.decisions += 1;
  }
  return [...byAuthor.values()]
    .map((row) => ({ ...row, score: row.decisions * 3 + row.comments }))
    .filter((row) => row.comments > 0)
    .sort((a, b) => b.score - a.score || Date.parse(b.lastActive || 0) - Date.parse(a.lastActive || 0))
    .slice(0, limit);
}
