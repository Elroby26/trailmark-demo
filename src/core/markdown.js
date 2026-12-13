// Renders a brief as Markdown: used for the copy button and for posting to Jira.
import { verdict } from './brief.js';

function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function briefToMarkdown(brief) {
  const lines = [];
  lines.push('h3. Context brief: ' + brief.issueKey + (brief.summary ? ' - ' + brief.summary : ''));
  lines.push('');
  lines.push('*' + verdict(brief) + '*');
  lines.push('');

  lines.push('h4. Decision trail (' + brief.trail.length + ')');
  if (brief.trail.length === 0) {
    lines.push('No decisions found in the comments yet.');
  } else {
    for (const item of brief.trail) {
      const flag = item.recorded ? '(recorded)' : '(in comments, not recorded)';
      lines.push('* ' + when(item.created) + ' - ' + item.author + ' ' + flag + ': ' + item.text);
    }
  }
  lines.push('');

  const drift = brief.drift;
  if (brief.stats.drift > 0) {
    lines.push('h4. Drift');
    for (const s of drift.stale) {
      lines.push('* The ' + s.fieldLabel.toLowerCase() + ' changed ' + s.daysAfterDecision + ' day(s) after the last decision, by ' + s.author + ' on ' + when(s.changedAt) + '.');
    }
    for (const u of drift.unrecorded) {
      lines.push('* Decision in a comment by ' + u.author + ' on ' + when(u.created) + ' was never recorded: ' + u.statement);
    }
    for (const e of drift.edited) {
      lines.push('* A recorded decision was ' + (e.type === 'edited' ? 'edited after it was recorded' : 'deleted with its comment') + ': ' + e.decisionText);
    }
    lines.push('');
  }

  if (brief.questions.length > 0) {
    lines.push('h4. Questions with no reply');
    for (const q of brief.questions) {
      lines.push('* ' + q.author + ', waiting ' + q.waitingDays + ' day(s): ' + q.text);
    }
    lines.push('');
  }

  if (brief.people.length > 0) {
    lines.push('h4. Who to ask');
    for (const p of brief.people) {
      lines.push('* ' + p.name + ' - ' + p.decisions + ' decision(s), ' + p.comments + ' comment(s)');
    }
  }
  // Posted briefs quote decision text, so they carry the same signature as the
  // recorded-decision comments: the detector skips anything Trailmark wrote.
  lines.push('');
  lines.push('_Posted by Trailmark. This brief is the app\'s own reading of the comments above._');
  return lines.join('\n');
}
