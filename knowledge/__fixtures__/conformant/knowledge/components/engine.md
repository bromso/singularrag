---
type: Component
title: Engine
description: Runs the fixture
status: stable
verified:
  - { by: human:jonas, at: 2026-10-30 }
resource: src/engine.rs
tags: [fixture, engine]
---

The engine runs the fixture. It exists so the lint has a Component to check.

## Responsibility

Run.

## Interface

`run()`.

## Depends on

Nothing.

## Invariants

It returns.

## Related

- [Run shape](../schemas/run-shape.md)
- [Engine run](../interfaces/engine-run.md)
- [Run it](../runbooks/run-it.md)
- [Engine in Rust](../decisions/engine-in-rust.md)
- [Run](../terms/run.md)
