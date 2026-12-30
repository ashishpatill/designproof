---
name: Field Notes
description: Field notes site for carbon removal procurement teams comparing durable suppliers by price and delivery risk.
grammar: marketing
grammars: [marketing, mobile-native]
scales:
  spacing: [0, 4, 8, 16, 24]
  radius: [0, 4, 8]
components:
  DataRow:
    variant: default
    tone: muted
  PrimaryButton:
    props: [variant, size]
    states: [default, hover, focus-visible, disabled]
ruleIds: [raw-hex, alias-flattening]
---

# Field Notes

## Overview

Field notes site for carbon removal procurement teams comparing durable suppliers by price and delivery risk. This contract is the single source of truth for the `marketing` grammar.

## Contract references

Resolved values live in `design-tokens.json` and compile into `.designproof/contract/bundle.<grammar>.json`.
Docs and components reference them as `var(--token)` — never copy literal values into prose or code.

## Colours

Reference semantic colour tokens (`var(--color-*)`). Raw hex values are forbidden outside `design-tokens.json`.

## Typography

Use the contract type tokens (`var(--font-body)`, `var(--font-display)`, `var(--font-mono)`) and the type scale.

## Spacing, radius & motion

Use spacing, radius and motion tokens (`var(--space-*)`, `var(--radius-*)`, `var(--motion-*)`). Stay within the grammar motion budget.

## Components

- **DataRow** — declared in the front matter; all states use contract tokens.
- **PrimaryButton** — declared in the front matter; all states use contract tokens.

## Exceptions

No exceptions. If one is needed it must name a rule, scope, rationale and expiry date.
