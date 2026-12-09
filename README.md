# Trailmark

**Every decision, still attached to the work.**

Trailmark is a Forge app for Jira that rebuilds the decision trail of a work item from the data
already on it, and then tells you which of those decisions have quietly stopped being true.

Jira remembers what changed. It does not remember what was decided, and it certainly does not tell
you when a later edit made an earlier decision unsafe to rely on. Trailmark does.

## What it shows

Open any issue and the Trailmark panel gives you four things:

1. **The decision trail** - every decision found in the issue's comments, newest first, with who
   decided it and when, marked as either recorded in the ledger or still only a comment.
2. **Drift** - the part a person would otherwise miss:
   - a decision was made in a comment and never recorded;
   - a spec field (description, summary, labels, priority, due date, acceptance criteria) was
     rewritten *after* the last decision, so the decision may no longer describe the work;
   - a recorded decision's source comment was edited or deleted after it was recorded, so the
     ledger no longer matches what the comment says.
3. **Questions nobody answered** - comments that end in a question with no reply from anyone else,
   with how many days they have been waiting.
4. **Who to ask** - participants ranked by decisions made, then by comment volume.

The project page adds a **Decision ledger**: every recorded decision in the project, and a
one-click drift check across them.

## How it works

Nothing here calls an LLM. The brief is deterministic, which means it is the same for every reader
and it can be argued with.

- Decisions are detected from comment text using weighted markers (`Decision:`, `we decided`,
  `agreed:`, `settled on`, `going with`, `let's go with`, `final answer`, ...). A single weak
  signal such as the word "approved" is not enough; a labelled decision outranks a soft one.
- Drift compares timestamps: the issue changelog against the newest decision, and each recorded
  decision's stored text hash against the comment it came from today.
- Recorded decisions live in Forge's key-value store under `decision:<ISSUE-KEY>`, so the ledger is
  per site and never leaves it.
- Everything is read as the signed-in user, so Trailmark never shows anyone a decision from an issue
  they could not already open.

## The same answers for agents

The three functions behind the UI are also Forge actions, exposed three ways so a person and an
agent never get different answers:

- a **Rovo agent** ("Trailmark Keeper") that answers what was decided and what changed;
- a **`rovo:mcp` server** exposing the same actions as tools, so any MCP client can call them;
- a **`rovo:skill`** (`skills/decision-brief/SKILL.md`) that teaches an agent how to read a brief
  and when to refuse to call a decision current.

Actions: `get-decision-brief`, `record-decision`, `scan-project-drift`.

## Run it

Requires Node.js 22.23.4+ or 24.22.1+ and the Forge CLI.

```bash
npm install -g @forge/cli
npm install
forge login
forge register trailmark        # writes app.id into manifest.yml
forge deploy
forge install --product Jira --site <your-site>.atlassian.net -e development --confirm-scopes
```

Then open any Jira issue and pick **Trailmark** from the issue's apps, or open a project and choose
**Decision ledger** in the project navigation.

## Try it in two minutes

1. On an issue, add a comment: `We decided to keep the 90 day retention window.`
2. Open the Trailmark panel. The decision appears as *in comment*, and the panel says the ledger is
   missing it.
3. Press **Record this decision**. The trail is now consistent.
4. Edit the issue description. Reopen the panel: Trailmark now reports the description changed after
   the decision, and names the field, the day and the person.

## Layout

```
manifest.yml                 modules: issue panel, project page, rovo agent, mcp, skill, 3 actions
src/core/                    pure, unit-tested analysis: text, detect, brief, markdown
src/jira.js                  Jira REST access (issue, comments, changelog, comment write)
src/service.js               ledger storage and the operations the UI and agents share
src/resolvers/index.js       UI resolvers
src/rovo/actions.js          action handlers for the agent, MCP server and skill
src/frontend/                UI Kit panel and project page
skills/decision-brief/       SKILL.md for agents
test/                        node:test suite for the analysis engine
```

## Tests

```bash
npm test
```

19 tests over the analysis engine: marker detection, false-positive guards, drift comparisons in
both directions, question detection, ranking, brief assembly and the Markdown export.
