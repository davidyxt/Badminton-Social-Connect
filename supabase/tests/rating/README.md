# Rating engine checks

Exploratory checks from building the singles rating engine (October 2026).
They are not an automated suite. Run them only against a disposable, seeded
local stack.

| File | Checks |
|---|---|
| `ref_check.py` | The SQL engine's ratings against a reference implementation. Needs NumPy; expects the local Docker database container |
| `rd_sim.py` | How rating uncertainty (RD) falls with play |
| `e2e.sql` | The result flow end to end, inside a transaction that rolls back. Some steps fail on purpose |

How ratings work: [docs/FEATURES.md](../../../docs/FEATURES.md#results-and-rankings-m2).
