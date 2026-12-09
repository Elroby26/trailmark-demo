// All Jira REST access lives here. Everything is called as the signed-in user so
// the brief never shows data the viewer could not already open in Jira.
import api, { route } from '@forge/api';

const ISSUE_FIELDS = 'summary,status,updated,description,issuetype,priority,labels,duedate,project';

async function jiraGet(path, what) {
  const response = await api.asUser().requestJira(path, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error('Jira ' + what + ' failed with ' + response.status + (detail ? ': ' + detail.slice(0, 180) : ''));
  }
  return response.json();
}

export async function getIssue(issueKey) {
  return jiraGet(route`/rest/api/3/issue/${issueKey}?fields=${ISSUE_FIELDS}`, 'issue');
}

export async function getComments(issueKey, cap = 300) {
  const first = await jiraGet(route`/rest/api/3/issue/${issueKey}/comment?startAt=0&maxResults=100&orderBy=created`, 'comments');
  const comments = [...((first && first.comments) || [])];
  const total = (first && first.total) || comments.length;
  while (comments.length < total && comments.length < cap) {
    const page = await jiraGet(route`/rest/api/3/issue/${issueKey}/comment?startAt=${comments.length}&maxResults=100&orderBy=created`, 'comments');
    const batch = (page && page.comments) || [];
    if (batch.length === 0) break;
    comments.push(...batch);
  }
  return comments;
}

export async function getChangelog(issueKey, window = 100) {
  const head = await jiraGet(route`/rest/api/3/issue/${issueKey}/changelog?startAt=0&maxResults=1`, 'changelog');
  const total = (head && head.total) || 0;
  if (total <= 1) return (head && head.values) || [];
  const startAt = Math.max(0, total - window);
  const page = await jiraGet(route`/rest/api/3/issue/${issueKey}/changelog?startAt=${startAt}&maxResults=${window}`, 'changelog');
  return (page && page.values) || [];
}

export async function getIssueBundle(issueKey) {
  const [issue, comments, changelog] = await Promise.all([
    getIssue(issueKey),
    getComments(issueKey),
    getChangelog(issueKey),
  ]);
  return { issue, comments, changelog };
}

export async function addComment(issueKey, text) {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      body: {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error('Posting the comment failed with ' + response.status + (detail ? ': ' + detail.slice(0, 180) : ''));
  }
  return response.json();
}
