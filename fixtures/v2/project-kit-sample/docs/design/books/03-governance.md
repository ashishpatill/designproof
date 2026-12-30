# Governance

- Exceptions are scoped, justified and time-boxed; expired exceptions are ignored by playbooks.
- Decisions and swap-test results append to the local memory ledger (`.designproof/memory/ledger.jsonl`).
- Episodes are written locally to `.designproof/episodes/outbox/` and never committed.
- `verifyKit` fails on copied token literals, lock drift or tampered bundles.
