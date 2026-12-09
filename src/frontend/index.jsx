import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

function shortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function healthAppearance(health) {
  if (health === 'clear') return 'success';
  if (health === 'drifting') return 'warning';
  return 'information';
}

function healthTitle(health) {
  if (health === 'clear') return 'Trail is consistent';
  if (health === 'drifting') return 'Context has drifted';
  return 'Decisions are missing from the ledger';
}

function StatRow({ brief }) {
  return (
    <Inline space="space.100" shouldWrap>
      <Lozenge appearance="default">{brief.stats.decisions} decision(s)</Lozenge>
      <Lozenge appearance="success">{brief.stats.recorded} recorded</Lozenge>
      {brief.stats.unrecorded > 0 ? <Lozenge appearance="moved">{brief.stats.unrecorded} unrecorded</Lozenge> : null}
      {brief.stats.drift > 0 ? <Lozenge appearance="warning">{brief.stats.drift} drift signal(s)</Lozenge> : null}
    </Inline>
  );
}

function TrailItem({ item, onRecord, busy }) {
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={item.recorded ? 'success' : 'moved'}>{item.recorded ? 'recorded' : 'in comment'}</Lozenge>
        <Text weight="semibold">{item.author}</Text>
        <Text size="small" color="color.text.subtle">{shortDate(item.created)}</Text>
      </Inline>
      <Text>{item.text}</Text>
      {item.recorded || !item.commentId ? null : (
        <Inline>
          <Button
            appearance="subtle"
            isDisabled={busy}
            onClick={() => onRecord(item)}
          >
            Record this decision
          </Button>
        </Inline>
      )}
    </Stack>
  );
}

function Brief() {
  const [state, setState] = useState({ loading: true, error: null, brief: null, verdict: '' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const result = await invoke('getBrief');
      setState({ loading: false, error: null, brief: result.brief, verdict: result.verdict });
    } catch (error) {
      setState({ loading: false, error: String(error && error.message ? error.message : error), brief: null, verdict: '' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const record = useCallback(
    async (item) => {
      setBusy(true);
      setNotice(null);
      try {
        const result = await invoke('recordDecision', {
          text: item.text,
          commentId: item.commentId,
          sourceHash: item.sourceHash,
          author: item.author,
          created: item.created,
        });
        setState({ loading: false, error: null, brief: result.brief, verdict: result.verdict });
        setNotice('Recorded. The ledger now holds ' + result.recorded + ' decision(s) on this issue.');
      } catch (error) {
        setNotice('Could not record it: ' + String(error && error.message ? error.message : error));
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const post = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    try {
      await invoke('postBrief');
      setNotice('Brief posted as a Jira comment on this issue.');
    } catch (error) {
      setNotice('Could not post the brief: ' + String(error && error.message ? error.message : error));
    } finally {
      setBusy(false);
    }
  }, []);

  if (state.loading) return <Spinner size="medium" label="Reading the decision trail" />;

  if (state.error) {
    return (
      <SectionMessage appearance="error" title="Trailmark could not read this issue">
        <Text>{state.error}</Text>
        <Inline>
          <Button appearance="subtle" onClick={load}>Try again</Button>
        </Inline>
      </SectionMessage>
    );
  }

  const { brief, verdict } = state;
  const drift = brief.drift;

  return (
    <Stack space="space.200">
      <SectionMessage appearance={healthAppearance(brief.stats.health)} title={healthTitle(brief.stats.health)}>
        <Text>{verdict}</Text>
      </SectionMessage>

      <StatRow brief={brief} />

      {notice ? <SectionMessage appearance="information" title="Done"><Text>{notice}</Text></SectionMessage> : null}

      <Stack space="space.100">
        <Heading size="small" as="h3">Decision trail</Heading>
        {brief.trail.length === 0 ? (
          <Text color="color.text.subtle">No decision has been written on this issue yet. When someone writes "we decided ..." or "Decision: ..." in a comment, it appears here.</Text>
        ) : (
          <Stack space="space.150">
            {brief.trail.map((item) => (
              <TrailItem key={item.id} item={item} onRecord={record} busy={busy} />
            ))}
          </Stack>
        )}
      </Stack>

      {drift.stale.length > 0 ? (
        <Stack space="space.100">
          <Heading size="small" as="h3">Changed after the last decision</Heading>
          {drift.stale.map((item, index) => (
            <Text key={'stale-' + index} size="small">
              {item.fieldLabel} changed {item.daysAfterDecision} day(s) later, by {item.author} on {shortDate(item.changedAt)}.
            </Text>
          ))}
        </Stack>
      ) : null}

      {drift.unrecorded.length > 0 ? (
        <Stack space="space.100">
          <Heading size="small" as="h3">Decided in comments, never recorded</Heading>
          {drift.unrecorded.map((item) => (
            <Text key={'unrecorded-' + item.commentId} size="small">
              {item.author} on {shortDate(item.created)}: {item.statement}
            </Text>
          ))}
        </Stack>
      ) : null}

      {drift.edited.length > 0 ? (
        <Stack space="space.100">
          <Heading size="small" as="h3">Recorded decisions that moved</Heading>
          {drift.edited.map((item, index) => (
            <Text key={'edited-' + index} size="small">
              {item.type === 'edited' ? 'The source comment was edited after it was recorded' : 'The source comment was deleted'}: {item.decisionText}
            </Text>
          ))}
        </Stack>
      ) : null}

      {brief.questions.length > 0 ? (
        <Stack space="space.100">
          <Heading size="small" as="h3">Waiting on an answer</Heading>
          {brief.questions.map((item) => (
            <Text key={'q-' + item.commentId} size="small">
              {item.author}, {item.waitingDays} day(s) without a reply: {item.text}
            </Text>
          ))}
        </Stack>
      ) : null}

      {brief.people.length > 0 ? (
        <Stack space="space.100">
          <Heading size="small" as="h3">Who to ask</Heading>
          {brief.people.map((person) => (
            <Text key={person.accountId} size="small">
              {person.name}: {person.decisions} decision(s), {person.comments} comment(s)
            </Text>
          ))}
        </Stack>
      ) : null}

      <Inline space="space.100" shouldWrap>
        <Button appearance="primary" isDisabled={busy} onClick={post}>Post brief to Jira</Button>
        <Button appearance="subtle" isDisabled={busy} onClick={load}>Refresh</Button>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(<Brief />);
