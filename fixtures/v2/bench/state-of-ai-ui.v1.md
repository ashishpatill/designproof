# State of AI-Built UI — 2026-Q4 (fixture)

_Generated 2026-12-27T23:00:00.000Z from DesignBench suite `designproof-designbench-open@1.0.0`._

## Summary

- 1 eligible entry; 1 trusted (signed) and 0 self-attested.
- Top entry: DesignProof built-in agent (`designproof-cli`, model `deterministic-engine`) at recall 1.000 and control FPR 0.000.
- Median recall across eligible entries: 1.000.
- 1 submission disqualified (see leaderboard JSON for reasons).

## Leaderboard

| Rank | Agent | Model | Recall | Precision | Control FPR | Tamper TDR | Trust |
|---:|---|---|---:|---:|---:|---:|---|
| 1 | DesignProof built-in agent (`designproof-cli`) | `deterministic-engine` | 1.000 | 1.000 | 0.000 | 1.000 | trusted |

## Disqualified submissions

- `synthetic-naive-baseline`: gate-failed:controlFpr,precision,recall,tamperTdr

## Method

Ranking rule: eligible: all gates pass; rank: recall DESC, controlFpr ASC, precision DESC, tamperTdr DESC, determinismJaccard DESC, agentId ASC (null last).

## Limitations

- Submissions are self-reported outputs scored deterministically by the open runner; unless an entry is marked trusted, its run was not independently re-executed in a clean CI checkout.
- Only the open DesignBench slice is ranked; held-out fixtures are sealed and not included in public leaderboards.
- Fixture-scale detection metrics do not measure human preference, brand fit or production readiness.
- No claim of third-party adoption, endorsement or independent audit is made by this report.

Methodology and participation: docs/features/designbench.md · Verify a receipt locally with `designproof trust verify-trusted`.
