---
type: Decision
title: Engine in Rust
description: The engine is written in Rust
status: draft
resource: src/engine.rs
tags: [engine]
---

The engine is written in Rust. The choice binds every change to the engine.

## Decision

Write the engine in Rust.

## Context

The fixture needs one source file for resources to point at.

## Alternatives set aside

TypeScript, which would mix the fixture's source with the lint's.

## Consequences

The source file is `src/engine.rs`.

## Related

- [Engine](../components/engine.md)
