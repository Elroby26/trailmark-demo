---
name: decision-brief
description: Rebuild the decision trail of a Jira issue and report what has changed since each decision, before acting on the work.
allowed-tools: get-decision-brief record-decision
---

# Decision brief

Use this when someone asks what was decided on a Jira issue, why a piece of work looks the way it
does, who to ask about it, or whether an earlier decision still holds.

## Steps

1. Call `get-decision-brief` with the issue key. Do not answer from memory or from the issue
   description alone.
2. Read the `verdict` first. It is a single sentence and it tells you whether the trail is
   consistent or has drifted.
3. Report, in this order:
   - the decisions, newest first, each with the person and the date;
   - anything in `drift`, because that is the part a person would otherwise miss;
   - any question in `questions` that nobody replied to;
   - the people in `whoToAsk`.
4. Never present a decision that the tool did not return. If the tool returns no decisions, say
   that no decision has been written on the issue yet.

## Drift, in plain terms

- `drift.stale` means an issue field was edited after the last decision. The decision may no
  longer describe the work. Say which field, how many days later, and who changed it.
- `drift.unrecorded` means a decision exists only in a comment. It is real, but nothing is checking
  it. Offer to record it.
- `drift.edited` means a recorded decision's source comment changed after it was recorded. The text
  in the ledger is no longer what the comment says.

## Recording a decision

Only record a decision the user has seen and agreed to. Quote the exact sentence first, then call
`record-decision` with the issue key and that sentence, plus `commentId` when the decision came
from a specific comment.

## Do not

- Do not summarise the issue description as if it were a decision.
- Do not claim a decision is still valid when `drift.stale` is non-empty.
- Do not record more than one decision per call.
