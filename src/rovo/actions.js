// Forge actions. The same functions back the Rovo agent, the MCP server and the
// skill, so an agent and a person always see the same answer.
import { buildBriefFor, recordDecision, scanProject, projectKeyOf } from '../service.js';

function requireIssueKey(payload) {
  const issueKey = payload && (payload.issueKey || payload.issue);
  if (!issueKey) throw new Error('issueKey is required, for example PAY-14.');
  return String(issueKey).trim().toUpperCase();
}

export async function getDecisionBrief(payload) {
  const issueKey = requireIssueKey(payload);
  const { brief, verdict } = await buildBriefFor(issueKey);
  return {
    issueKey: brief.issueKey,
    summary: brief.summary,
    verdict,
    stats: brief.stats,
    decisions: brief.trail.map((item) => ({
      when: item.created,
      who: item.author,
      recorded: item.recorded,
      text: item.text,
    })),
    drift: brief.drift,
    questions: brief.questions,
    whoToAsk: brief.people.map((p) => ({ name: p.name, decisions: p.decisions, comments: p.comments })),
  };
}

export async function recordDecisionAction(payload) {
  const issueKey = requireIssueKey(payload);
  const text = payload && (payload.decisionText || payload.text);
  const result = await recordDecision({
    issueKey,
    text,
    author: (payload && payload.author) || 'Recorded through Rovo',
    commentId: payload && payload.commentId,
    sourceHash: payload && payload.sourceHash,
  });
  return {
    recorded: true,
    issueKey,
    decisionId: result.entry.id,
    totalRecorded: result.recorded,
    message: 'Recorded on ' + issueKey + '. The decision trail now holds ' + result.recorded + ' recorded decision(s).',
  };
}

export async function scanProjectAction(payload) {
  const projectKey = String((payload && (payload.projectKey || payload.project)) || projectKeyOf(payload && payload.issueKey) || '').trim().toUpperCase();
  if (!projectKey) throw new Error('projectKey is required, for example PAY.');
  const result = await scanProject(projectKey, Number((payload && payload.limit) || 10));
  return {
    projectKey,
    scanned: result.scanned,
    drifting: result.results.filter((r) => r.health !== 'clear').length,
    issues: result.results,
  };
}
