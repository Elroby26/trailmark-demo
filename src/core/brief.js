// Assembles the context brief from raw Jira data plus the app's recorded decisions.
import {
  detectDecisions,
  detectUnrecorded,
  detectStaleFields,
  detectEditedDecisions,
  detectUnansweredQuestions,
  rankPeople,
} from './detect.js';
import { truncate } from './text.js';

const MAX_TRAIL = 12;

function trailFrom(detected, recorded) {
  const recordedByComment = new Map();
  for (const rec of recorded || []) {
    if (rec.sourceCommentId) recordedByComment.set(rec.sourceCommentId, rec);
  }
  const seen = new Set();
  const items = [];

  for (const hit of detected) {
    const rec = recordedByComment.get(hit.commentId);
    if (rec) seen.add(rec.id);
    items.push({
      id: rec ? rec.id : 'comment-' + hit.commentId,
      commentId: hit.commentId,
      text: hit.statement,
      author: hit.author,
      created: hit.created,
      recorded: Boolean(rec),
      recordedAt: rec ? rec.recordedAt : null,
      sourceHash: hit.sourceHash,
      label: hit.label,
    });
  }

  // Recorded decisions whose source comment is gone still belong in the trail.
  for (const rec of recorded || []) {
    if (seen.has(rec.id)) continue;
    if (rec.sourceCommentId && detected.some((d) => d.commentId === rec.sourceCommentId)) continue;
    items.push({
      id: rec.id,
      commentId: rec.sourceCommentId || null,
      text: truncate(rec.text, 240),
      author: rec.author || 'Unknown',
      created: rec.created || rec.recordedAt,
      recorded: true,
      recordedAt: rec.recordedAt,
      label: 'recorded',
    });
  }

  return items
    .sort((a, b) => Date.parse(b.created || 0) - Date.parse(a.created || 0))
    .slice(0, MAX_TRAIL);
}

function healthOf(stats) {
  if (stats.drift === 0 && stats.unrecorded === 0) return 'clear';
  if (stats.stale > 0 || stats.edited > 0) return 'drifting';
  return 'watch';
}

/** Build the full brief. Every input comes from the Jira API or app storage. */
export function buildBrief({ issue, comments, changelog, recorded, now, maxTrail = MAX_TRAIL }) {
  const fields = (issue && issue.fields) || {};
  const detected = detectDecisions(comments);
  const unrecorded = detectUnrecorded(detected, recorded);
  const trail = trailFrom(detected, recorded).slice(0, maxTrail);
  const lastDecisionAt = trail.length ? trail[0].created : null;

  const stale = detectStaleFields(lastDecisionAt, changelog);
  const commentsById = {};
  for (const comment of comments || []) commentsById[comment.id] = comment;
  const edited = detectEditedDecisions(recorded, commentsById);
  const questions = detectUnansweredQuestions(comments, now);
  const people = rankPeople(comments, detected);

  const stats = {
    comments: (comments || []).length,
    decisions: trail.length,
    recorded: (recorded || []).length,
    unrecorded: unrecorded.length,
    stale: stale.length,
    edited: edited.length,
    drift: unrecorded.length + stale.length + edited.length,
    questions: questions.length,
  };
  stats.health = healthOf(stats);

  return {
    issueKey: (issue && issue.key) || '',
    summary: fields.summary || '',
    status: (fields.status && fields.status.name) || '',
    updated: fields.updated || null,
    generatedAt: now || null,
    trail,
    drift: { unrecorded, stale, edited },
    questions,
    people,
    stats,
  };
}

/** One-line verdict used by the panel header, the project page and the Rovo tools. */
export function verdict(brief) {
  const s = brief.stats;
  if (s.health === 'clear') {
    return s.decisions === 0
      ? 'No decisions recorded on this work item yet.'
      : 'Decision trail is consistent. ' + s.decisions + ' decision' + (s.decisions === 1 ? '' : 's') + ' on record, nothing changed since.';
  }
  const bits = [];
  if (s.stale > 0) bits.push(s.stale + ' spec change' + (s.stale === 1 ? '' : 's') + ' after the last decision');
  if (s.unrecorded > 0) bits.push(s.unrecorded + ' decision' + (s.unrecorded === 1 ? '' : 's') + ' made in comments but never recorded');
  if (s.edited > 0) bits.push(s.edited + ' recorded decision' + (s.edited === 1 ? '' : 's') + ' changed underneath the ledger');
  return 'Context has drifted: ' + bits.join('; ') + '.';
}
