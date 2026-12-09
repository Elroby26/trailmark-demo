import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  EmptyState,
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

function Ledger() {
  const [state, setState] = useState({ loading: true, error: null, ledger: null });
  const [scan, setScan] = useState(null);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const ledger = await invoke('getLedger');
      setState({ loading: false, error: null, ledger });
    } catch (error) {
      setState({ loading: false, error: String(error && error.message ? error.message : error), ledger: null });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runScan = useCallback(async () => {
    setScanning(true);
    try {
      const result = await invoke('scanDrift', { limit: 10 });
      setScan(result);
    } catch (error) {
      setScan({ error: String(error && error.message ? error.message : error) });
    } finally {
      setScanning(false);
    }
  }, []);

  if (state.loading) return <Spinner size="medium" label="Reading the decision ledger" />;
  if (state.error) {
    return (
      <SectionMessage appearance="error" title="Trailmark could not read this project">
        <Text>{state.error}</Text>
      </SectionMessage>
    );
  }

  const { ledger } = state;

  if (!ledger.issues.length) {
    return (
      <EmptyState
        header="No decisions recorded in this project yet"
        description="Open any issue, find a decision in its comments, and record it from the Trailmark panel. Recorded decisions show up here with a drift check."
      />
    );
  }

  const drifting = scan && scan.results ? scan.results.filter((r) => r.health && r.health !== 'clear') : [];

  return (
    <Stack space="space.200">
      <Heading size="medium" as="h2">Decision ledger</Heading>
      <Text>
        {ledger.totalDecisions} recorded decision(s) across {ledger.issues.length} issue(s) in {ledger.projectKey}.
      </Text>

      <Inline space="space.100" shouldWrap>
        <Button appearance="primary" isDisabled={scanning} onClick={runScan}>
          {scanning ? 'Checking drift...' : 'Check drift on these issues'}
        </Button>
        <Button appearance="subtle" isDisabled={scanning} onClick={load}>Refresh</Button>
      </Inline>

      {scan && scan.error ? (
        <SectionMessage appearance="error" title="Drift check failed"><Text>{scan.error}</Text></SectionMessage>
      ) : null}

      {scan && !scan.error ? (
        <SectionMessage
          appearance={drifting.length ? 'warning' : 'success'}
          title={drifting.length ? drifting.length + ' issue(s) have drifted' : 'Every checked issue is consistent'}
        >
          <Text>Checked {scan.scanned} issue(s).</Text>
        </SectionMessage>
      ) : null}

      <Stack space="space.150">
        {ledger.issues.map((row) => {
          const check = scan && scan.results ? scan.results.find((r) => r.issueKey === row.issueKey) : null;
          return (
            <Stack key={row.issueKey} space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Text weight="semibold">{row.issueKey}</Text>
                <Lozenge appearance="default">{row.decisions} decision(s)</Lozenge>
                {check ? (
                  <Lozenge appearance={check.health === 'clear' ? 'success' : 'warning'}>
                    {check.health === 'clear' ? 'consistent' : check.drift + ' drift'}
                  </Lozenge>
                ) : null}
                <Text size="small" color="color.text.subtle">last recorded {shortDate(row.latest)}</Text>
              </Inline>
              <Text size="small">{row.latestText}</Text>
            </Stack>
          );
        })}
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(<Ledger />);
