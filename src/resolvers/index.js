// Resolvers called by the UI Kit frontend through @forge/bridge invoke().
import { makeResolver } from '@forge/resolver';
import {
  buildBriefFor,
  recordDecision,
  forgetDecision,
  postBrief,
  projectLedger,
  scanProject,
  projectKeyOf,
} from '../service.js';

// @forge/resolver 2.x exposes the Resolver class only as a CJS default export,
// which the Forge bundler hands back as a namespace object. Build the
// definitions through the named makeResolver export instead of calling `new`.
const definitions = {};
const resolver = {
  define(key, fn) {
    definitions[key] = fn;
    return resolver;
  },
  getDefinitions() {
    return makeResolver(definitions);
  },
};

function issueKeyFrom(payload, context) {
  const fromContext = context && context.extension && context.extension.issue && context.extension.issue.key;
  return (payload && payload.issueKey) || fromContext || null;
}

function projectKeyFrom(payload, context) {
  const fromContext = context && context.extension && context.extension.project && context.extension.project.key;
  const explicit = (payload && payload.projectKey) || fromContext;
  if (explicit) return explicit;
  const issueKey = issueKeyFrom(payload, context);
  return issueKey ? projectKeyOf(issueKey) : null;
}

resolver.define('getBrief', async ({ payload, context }) => buildBriefFor(issueKeyFrom(payload, context)));

resolver.define('recordDecision', async ({ payload, context }) => {
  const issueKey = issueKeyFrom(payload, context);
  const result = await recordDecision({
    issueKey,
    text: payload && payload.text,
    author: payload && payload.author,
    commentId: payload && payload.commentId,
    sourceHash: payload && payload.sourceHash,
    created: payload && payload.created,
  });
  const fresh = await buildBriefFor(issueKey);
  return { ...result, ...fresh };
});

resolver.define('forgetDecision', async ({ payload, context }) => {
  const issueKey = issueKeyFrom(payload, context);
  await forgetDecision(issueKey, payload && payload.id);
  return buildBriefFor(issueKey);
});

resolver.define('postBrief', async ({ payload, context }) => postBrief(issueKeyFrom(payload, context)));

resolver.define('getLedger', async ({ payload, context }) => projectLedger(projectKeyFrom(payload, context)));

resolver.define('scanDrift', async ({ payload, context }) => scanProject(projectKeyFrom(payload, context), (payload && payload.limit) || 10));

export const handler = resolver.getDefinitions();
