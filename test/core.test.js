import test from 'node:test';
import assert from 'node:assert/strict';
import { adfToText, splitSentences, hashText, truncate } from '../src/core/text.js';
import {
  findDecision,
  detectDecisions,
  detectUnrecorded,
  detectStaleFields,
  detectEditedDecisions,
  detectUnansweredQuestions,
  rankPeople,
  isAppComment,
} from '../src/core/detect.js';
import { buildBrief, verdict } from '../src/core/brief.js';
import { briefToMarkdown } from '../src/core/markdown.js';

const doc = (text) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const comment = (id, accountId, displayName, created, body) => ({
  id,
  author: { accountId, displayName },
  created,
  body: typeof body === 'string' ? doc(body) : body,
});

test('adfToText flattens paragraphs, mentions and lists', () => {
  const adf = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Hello ' }, { type: 'mention', attrs: { text: '@Sara' } }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] }] },
    ],
  };
  const text = adfToText(adf);
  assert.match(text, /Hello @Sara/);
  assert.match(text, /- one/);
});

test('splitSentences does not break on abbreviations', () => {
  const parts = splitSentences('We used Postgres, e.g. version 16. It works.');
  assert.equal(parts.length, 2);
  assert.equal(parts[1], 'It works.');
});

test('hashText is stable and changes with the text', () => {
  assert.equal(hashText('abc'), hashText('abc'));
  assert.notEqual(hashText('abc'), hashText('abd'));
});

test('truncate keeps short text and cuts long text', () => {
  assert.equal(truncate('short'), 'short');
  const long = truncate('word '.repeat(100), 40);
  assert.ok(long.length <= 41);
});

test('findDecision recognises explicit and soft decisions', () => {
  assert.equal(findDecision('We decided to go with Postgres for the audit log.').isDecision, true);
  assert.equal(findDecision('Decision: ship behind a feature flag.').isDecision, true);
  assert.equal(findDecision('Agreed: retention stays at 90 days.').isDecision, true);
  assert.equal(findDecision("Let's go with option B, it is simpler.").isDecision, true);
});

test('findDecision ignores questions, opinions and single weak signals', () => {
  assert.equal(findDecision('Can you review this?').isDecision, false);
  assert.equal(findDecision('I approved the design.').isDecision, false);
  assert.equal(findDecision('Thanks, looks good.').isDecision, false);
  assert.equal(findDecision('').isDecision, false);
});

test('findDecision pulls the sentence that carries the decision', () => {
  const result = findDecision('Thanks for the notes. We decided to drop the S3 export. I will update the doc.');
  assert.match(result.statement, /drop the S3 export/);
  assert.doesNotMatch(result.statement, /Thanks for the notes/);
});

test('detectDecisions returns only decisions, newest first', () => {
  const comments = [
    comment('1', 'a1', 'Sara', '2026-11-20T09:00:00Z', 'We decided to go with Postgres.'),
    comment('2', 'a2', 'Omar', '2026-11-21T09:00:00Z', 'Looks good to me.'),
    comment('3', 'a1', 'Sara', '2026-11-25T09:00:00Z', 'Decision: retention stays at 90 days.'),
  ];
  const found = detectDecisions(comments);
  assert.equal(found.length, 2);
  assert.equal(found[0].commentId, '3');
  assert.ok(found[0].sourceHash);
});

test('detectUnrecorded returns decisions with no ledger entry', () => {
  const detected = [{ commentId: '1' }, { commentId: '2' }];
  const recorded = [{ id: 'r1', sourceCommentId: '1' }];
  assert.deepEqual(detectUnrecorded(detected, recorded).map((d) => d.commentId), ['2']);
});

test('detectStaleFields reports spec edits made after the last decision only', () => {
  const changelog = [
    { created: '2026-11-21T09:00:00Z', author: { displayName: 'Lina' }, items: [{ field: 'description' }] },
    { created: '2026-11-28T09:00:00Z', author: { displayName: 'Lina' }, items: [{ field: 'description', fromString: 'a', toString: 'b' }] },
    { created: '2026-11-29T09:00:00Z', author: { displayName: 'Omar' }, items: [{ field: 'status' }] },
  ];
  const stale = detectStaleFields('2026-11-25T09:00:00Z', changelog);
  assert.equal(stale.length, 1);
  assert.equal(stale[0].field, 'description');
  assert.equal(stale[0].daysAfterDecision, 3);
});

test('detectStaleFields matches acceptance criteria custom fields', () => {
  const changelog = [
    { created: '2026-11-28T09:00:00Z', author: { displayName: 'Lina' }, items: [{ field: 'Acceptance Criteria' }] },
    { created: '2026-11-28T09:00:00Z', author: { displayName: 'Lina' }, items: [{ field: 'customfield_10042' }] },
  ];
  const stale = detectStaleFields('2026-11-25T09:00:00Z', changelog);
  assert.equal(stale.length, 1);
  assert.match(stale[0].fieldLabel, /acceptance/i);
});

test('detectStaleFields is empty when there is no decision', () => {
  assert.deepEqual(detectStaleFields(null, [{ created: '2026-11-28T09:00:00Z', items: [{ field: 'description' }] }]), []);
});

test('detectEditedDecisions flags edited and deleted source comments', () => {
  const recorded = [
    { id: 'r1', text: 'Decision: retention 90 days', sourceCommentId: '1', sourceHash: 'not-the-real-hash' },
    { id: 'r2', text: 'Decision: use Postgres', sourceCommentId: 'gone' },
  ];
  const commentsById = { 1: comment('1', 'a1', 'Sara', '2026-11-25T09:00:00Z', 'Decision: retention 30 days') };
  const drift = detectEditedDecisions(recorded, commentsById);
  assert.equal(drift.length, 2);
  assert.equal(drift.find((d) => d.type === 'edited').decisionId, 'r1');
  assert.equal(drift.find((d) => d.type === 'orphaned').decisionId, 'r2');
});

test('detectUnansweredQuestions finds questions nobody replied to', () => {
  const comments = [
    comment('1', 'a1', 'Sara', '2026-11-20T09:00:00Z', 'Can we keep the S3 export?'),
    comment('2', 'a2', 'Omar', '2026-11-21T09:00:00Z', 'Yes, keep it for now.'),
    comment('3', 'a1', 'Sara', '2026-11-22T09:00:00Z', 'Should the retention be 90 or 30 days?'),
  ];
  const questions = detectUnansweredQuestions(comments, '2026-12-08T21:00:00Z');
  assert.equal(questions.length, 1);
  assert.equal(questions[0].commentId, '3');
  assert.equal(questions[0].waitingDays, 17);
});

test('rankPeople weighs decisions above raw comments', () => {
  const comments = [
    comment('1', 'a1', 'Sara', '2026-11-20T09:00:00Z', 'We decided to go with Postgres.'),
    comment('2', 'a2', 'Omar', '2026-11-21T09:00:00Z', 'Nice.'),
    comment('3', 'a2', 'Omar', '2026-11-22T09:00:00Z', 'Also nice.'),
  ];
  const people = rankPeople(comments, detectDecisions(comments));
  assert.equal(people[0].name, 'Sara');
  assert.equal(people[0].score, 4);
  assert.equal(people[1].score, 2);
});

test('buildBrief ties the signals together and grades health', () => {
  const issue = { key: 'PAY-14', fields: { summary: 'Switch audit log store', status: { name: 'In Progress' } } };
  const comments = [
    comment('1', 'a1', 'Sara', '2026-11-20T09:00:00Z', 'We decided to go with Postgres for the audit log.'),
    comment('2', 'a2', 'Omar', '2026-11-21T09:00:00Z', 'Can we keep the S3 export?'),
  ];
  const changelog = [{ created: '2026-11-28T09:00:00Z', author: { displayName: 'Lina' }, items: [{ field: 'description' }] }];
  const brief = buildBrief({ issue, comments, changelog, recorded: [], now: '2026-12-08T21:00:00Z' });
  assert.equal(brief.issueKey, 'PAY-14');
  assert.equal(brief.stats.decisions, 1);
  assert.equal(brief.stats.unrecorded, 1);
  assert.equal(brief.stats.stale, 1);
  assert.equal(brief.stats.health, 'drifting');
  assert.equal(brief.questions.length, 1);
  assert.match(verdict(brief), /drifted/);
});

test('buildBrief is clear when nothing drifted', () => {
  const issue = { key: 'PAY-1', fields: { summary: 'Thing', status: { name: 'Done' } } };
  const comments = [comment('1', 'a1', 'Sara', '2026-11-20T09:00:00Z', 'We decided to ship it.')];
  const recorded = [{ id: 'r1', text: 'We decided to ship it.', author: 'Sara', created: '2026-11-20T09:00:00Z', recordedAt: '2026-11-20T10:00:00Z', sourceCommentId: '1', sourceHash: hashText('We decided to ship it.') }];
  const brief = buildBrief({ issue, comments, changelog: [], recorded, now: '2026-12-08T21:00:00Z' });
  assert.equal(brief.stats.health, 'clear');
  assert.equal(brief.trail.length, 1);
  assert.equal(brief.trail[0].recorded, true);
  assert.match(verdict(brief), /consistent/);
});

test('buildBrief keeps recorded decisions whose comment disappeared', () => {
  const issue = { key: 'PAY-2', fields: { summary: 'Thing', status: { name: 'Open' } } };
  const recorded = [{ id: 'r1', text: 'Decision: keep the old index.', author: 'Sara', created: '2026-11-20T09:00:00Z', recordedAt: '2026-11-20T10:00:00Z', sourceCommentId: 'deleted' }];
  const brief = buildBrief({ issue, comments: [], changelog: [], recorded, now: '2026-12-08T21:00:00Z' });
  assert.equal(brief.trail.length, 1);
  assert.equal(brief.trail[0].recorded, true);
  assert.equal(brief.drift.edited.length, 1);
});

test('briefToMarkdown renders every section it is given', () => {
  const issue = { key: 'PAY-14', fields: { summary: 'Switch audit log store', status: { name: 'In Progress' } } };
  const comments = [
    comment('1', 'a1', 'Sara', '2026-11-20T09:00:00Z', 'We decided to go with Postgres.'),
    comment('2', 'a2', 'Omar', '2026-11-21T09:00:00Z', 'Can we keep the S3 export?'),
  ];
  const brief = buildBrief({ issue, comments, changelog: [], recorded: [], now: '2026-12-08T21:00:00Z' });
  const md = briefToMarkdown(brief);
  assert.match(md, /Context brief: PAY-14/);
  assert.match(md, /Decision trail \(1\)/);
  assert.match(md, /Questions with no reply/);
  assert.match(md, /Who to ask/);
});

test('isAppComment recognises the comments Trailmark writes itself', () => {
  assert.equal(isAppComment('_Posted by Trailmark. This copy stays on the issue._'), true);
  assert.equal(isAppComment('Trailmark recorded this on 2026-12-08:\n\n_Recorded by Trailmark. This copy stays on the issue._'), true);
  assert.equal(isAppComment('We decided to ship the spec.'), false);
  assert.equal(isAppComment(''), false);
});

test('detectDecisions ignores the copy Trailmark posts when it records a decision', () => {
  const comments = [
    comment('1', 'u1', 'Ahmed', '2026-12-13T10:00:00Z', 'We decided the retention window stays at 90 days for the first release.'),
    comment(
      '2',
      'u1',
      'Ahmed',
      '2026-12-13T10:01:00Z',
      'Trailmark recorded this on 2026-12-13 (from an earlier comment on this issue):\n\n> We decided the retention window stays at 90 days for the first release.\n\n_Posted by Trailmark. This copy stays on the issue even if the app is removed._'
    ),
  ];
  const found = detectDecisions(comments);
  assert.equal(found.length, 1);
  assert.equal(found[0].commentId, '1');
});

test('recording a decision does not report the app copy as unrecorded', () => {
  const source = 'We decided the retention window stays at 90 days for the first release.';
  const comments = [
    comment('1', 'u1', 'Ahmed', '2026-12-13T10:00:00Z', source),
    comment(
      '2',
      'u1',
      'Ahmed',
      '2026-12-13T10:01:00Z',
      'Trailmark recorded this on 2026-12-13 (from an earlier comment on this issue):\n\n> ' + source + '\n\n_Posted by Trailmark. This copy stays on the issue even if the app is removed._'
    ),
  ];
  const recorded = [{ id: 'd1', text: source, author: 'Ahmed', created: '2026-12-13T10:00:00Z', recordedAt: '2026-12-13T10:01:00Z', sourceCommentId: '1', sourceHash: hashText(source) }];
  const issue = { key: 'SAM1-10', fields: { summary: 'Docs', status: { name: 'In Review' }, updated: '2026-12-13T10:01:00Z' } };
  const brief = buildBrief({ issue, comments, changelog: [], recorded, now: '2026-12-13T10:02:00Z' });
  assert.equal(brief.stats.unrecorded, 0);
  assert.equal(brief.stats.decisions, 1);
  assert.equal(brief.stats.drift, 0);
  assert.equal(brief.stats.health, 'clear');
  assert.match(verdict(brief), /^Decision trail is consistent/);
});

test('detectUnansweredQuestions ignores questions inside a posted brief', () => {
  const comments = [
    comment('1', 'u1', 'Ahmed', '2026-12-13T10:00:00Z', 'Do the manuals need an Arabic translation for the first release?'),
    comment(
      '2',
      'u1',
      'Ahmed',
      '2026-12-13T10:01:00Z',
      'h4. Questions with no reply\n* Ahmed, waiting 1 day(s): Do the manuals need an Arabic translation?\n\n_Posted by Trailmark. This brief is the app own reading of the comments above._'
    ),
  ];
  const questions = detectUnansweredQuestions(comments, '2026-12-13T12:00:00Z');
  assert.equal(questions.length, 1);
  assert.equal(questions[0].commentId, '1');
});
