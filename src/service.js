// Shared operations used by the UI resolvers and by the Rovo actions.
import { kvs, WhereConditions } from '@forge/kvs';
import { buildBrief, verdict } from './core/brief.js';
import { briefToMarkdown } from './core/markdown.js';
import { getIssueBundle, addComment } from './jira.js';

export const LEDGER_PREFIX = 'decision:';
const MAX_RECORDED = 200;

export function projectKeyOf(issueKey) {
  return String(issueKey || '').split('-')[0];
}

export async function loadRecorded(issueKey) {
  const value = await kvs.get(LEDGER_PREFIX + issueKey);
  return Array.isArray(value) ? value : [];
}

async function saveRecorded(issueKey, list) {
  await kvs.set(LEDGER_PREFIX + issueKey, list.slice(0, MAX_RECORDED));
}

export async function buildBriefFor(issueKey, nowIso) {
  if (!issueKey) throw new Error('No Jira issue key was supplied.');
  const { issue, comments, changelog } = await getIssueBundle(issueKey);
  const recorded = await loadRecorded(issueKey);
  const brief = buildBrief({ issue, comments, changelog, recorded, now: nowIso || new Date().toISOString() });
  return { brief, verdict: verdict(brief) };
}

export async function recordDecision({ issueKey, text, author, commentId, sourceHash, created }) {
  const clean = String(text || '').trim();
  if (!issueKey) throw new Error('No Jira issue key was supplied.');
  if (!clean) throw new Error('A decision needs some text.');
  const recorded = await loadRecorded(issueKey);
  const entry = {
    id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text: clean.slice(0, 2000),
    author: author || 'Recorded in Trailmark',
    created: created || new Date().toISOString(),
    recordedAt: new Date().toISOString(),
    sourceCommentId: commentId || null,
    sourceHash: sourceHash || null,
  };
  const next = [entry, ...recorded.filter((r) => !(commentId && r.sourceCommentId === commentId))];
  await saveRecorded(issueKey, next);
  let commentPosted = false;
  try {
    await addComment(issueKey, recordedCommentBody(entry));
    commentPosted = true;
  } catch (err) {
    commentPosted = false;
  }
  return { entry, recorded: next.length, commentPosted };
}

// The issue keeps its own copy of the trail: a structured comment that names the
// app and the record. The closing line carries APP_COMMENT_MARKERS, which the
// detector uses to skip the app's own comments, so a recorded decision is never
// read back as a new unrecorded one.
function recordedCommentBody(entry) {
  const when = String(entry.recordedAt).slice(0, 10);
  const source = entry.sourceCommentId ? ' (from an earlier comment on this issue)' : '';
  return (
    'Trailmark recorded this on ' + when + source + ':\n\n' +
    '> ' + entry.text.replace(/\n/g, '\n> ') + '\n\n' +
    '_Posted by Trailmark. This copy stays on the issue even if the app is removed._'
  );
}

export async function forgetDecision(issueKey, id) {
  const recorded = await loadRecorded(issueKey);
  const next = recorded.filter((r) => r.id !== id);
  await saveRecorded(issueKey, next);
  return { recorded: next.length };
}

export async function postBrief(issueKey) {
  const { brief } = await buildBriefFor(issueKey);
  await addComment(issueKey, briefToMarkdown(brief));
  return { posted: true, issueKey };
}

async function ledgerKeys(prefix, cap = 200) {
  const keys = [];
  let cursor;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(50);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    for (const row of page.results || []) keys.push({ key: row.key, value: row.value });
    cursor = page.nextCursor;
  } while (cursor && keys.length < cap);
  return keys.slice(0, cap);
}

/** Recorded decisions for a whole project, grouped by issue. */
export async function projectLedger(projectKey) {
  if (!projectKey) throw new Error('No Jira project key was supplied.');
  const rows = await ledgerKeys(LEDGER_PREFIX + projectKey + '-');
  const byIssue = new Map();
  for (const row of rows) {
    const issueKey = row.key.slice(LEDGER_PREFIX.length);
    const list = Array.isArray(row.value) ? row.value : [];
    if (!byIssue.has(issueKey)) byIssue.set(issueKey, []);
    byIssue.get(issueKey).push(...list);
  }
  const issues = [...byIssue.entries()].map(([issueKey, decisions]) => {
    const sorted = decisions.slice().sort((a, b) => Date.parse(b.recordedAt || 0) - Date.parse(a.recordedAt || 0));
    return {
      issueKey,
      decisions: sorted.length,
      latest: sorted[0] ? sorted[0].recordedAt : null,
      latestText: sorted[0] ? sorted[0].text : '',
      latestAuthor: sorted[0] ? sorted[0].author : '',
    };
  });
  issues.sort((a, b) => Date.parse(b.latest || 0) - Date.parse(a.latest || 0));
  return { projectKey, issues, totalDecisions: issues.reduce((n, i) => n + i.decisions, 0) };
}

/** Optional heavier scan: rebuild each recorded issue's brief and count drift. */
export async function scanProject(projectKey, limit = 10) {
  const { issues } = await projectLedger(projectKey);
  const slice = issues.slice(0, limit);
  const results = [];
  for (const row of slice) {
    try {
      const { brief } = await buildBriefFor(row.issueKey);
      results.push({
        issueKey: row.issueKey,
        drift: brief.stats.drift,
        decisions: brief.stats.decisions,
        health: brief.stats.health,
        verdict: verdict(brief),
      });
    } catch (error) {
      results.push({ issueKey: row.issueKey, drift: 0, decisions: 0, health: 'unknown', verdict: String(error.message || error) });
    }
  }
  return { projectKey, scanned: results.length, results };
}
