---
type: Term
title: Budget
description: The approximate number of tokens the body of a repo map may take
status: draft
sources:
  - resource: crates/singularrag-core/src/map.rs
    title: Limits, fitting and footer
  - resource: crates/singularrag-core/src/tokens.rs
    title: The token approximation
  - resource: crates/singularrag-core/src/engine.rs
    title: Applies the budget to repo_map
  - resource: crates/singularrag/src/walk.rs
    title: Budget of a locate walk
---
A budget is the token limit of a `repo_map` call, counted as characters divided by four and rounded up. It defaults to `DEFAULT_BUDGET` (1024) and is clamped to the range 64 to 8192. The map takes as many top-ranked symbols as fit, counting file headers and notes but not the first line or the footer, and serves at least one symbol, when any is ranked, even if that one exceeds the limit. The footer states how many symbols were shown and, when some were cut, how many ranked below the budget and how many of those were recorded, at most 25. Tier one and locate walks take the budget as an option, and the measurement record in `eval/README.md` reports results at 1024, 2048 and 4096.

## Related

- [Retrieval](retrieval.md): stores what was served and cut
- [Symbol](symbol.md): the unit the budget admits
- [Freshness](freshness.md): the first line of the map
- [Map](../components/map.md): fits the text to it
- [Walks](../components/walks.md): a locate walk's bound
