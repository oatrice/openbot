# ADR-0001: Kotlin port strategy for Nightly wallet

- Status: Proposed
- Date: 2026-12-18
- Owners: Board Advisor (author), Tech Lead + Mobile engineers (implementation owners)
- Supersedes: none

## Context

The Nightly wallet is an Expo/React Native multichain app (TypeScript), with
per-chain SDK glue for roughly 10–15 chains. The current app feels slow. A full
port to Kotlin/Native has been floated, but:

- Kotlin/Native is a compiler target, not a replacement for Expo: moving from
  Expo means changing the app shell, UI layer, and every chain integration.
- Most chain SDKs (Aptos, Sui, Solana, IOTA, WalletConnect, …) are
  TypeScript-first. Only some have Kotlin/Swift/Rust equivalents.
- The wallet holds keys. A rewrite is the riskiest possible change for a key-
  holding product; the failure mode is lost funds, not a slow screen.
- No public evidence exists that the Nightly team plans this; the public
  discussion channel is their Discord, which is gated.

## Options

| # | Option | What changes | Time (M) | Risk | Perf ceiling |
|---|--------|--------------|----------|------|--------------|
| A | Optimize current RN app | New Architecture, Hermes, lists, images, network waterfall | 1–2 months | Low | Medium |
| B | Hybrid native modules | Keep Expo UI; Kotlin/Swift modules for crypto, signing, heavy work | 2–4 months | Low–medium | Medium–high |
| C | KMP shared core, keep RN UI | Move wallet core, crypto, storage, networking, models to Kotlin Multiplatform; UI stays RN | 9–14 months | Medium | High |
| D | KMP core + native UI | C plus Compose (Android) and SwiftUI/Compose iOS | 18–24 months | High | Highest |
| E | Full rewrite Kotlin/Native + Compose Multiplatform | Everything new | 18–24 months | Very high | Highest |

## Decision

1. **Approve Phase 0 now**: measure the real bottlenecks before choosing.
2. **Default target is Option C** (brownfield KMP shared core), with Option B
   allowed as a bridging step for the hottest native paths.
3. **Option D is a Phase-2 decision**, taken only if the Phase 0 baseline shows
   the UI/JS thread is the dominant cost after cheap fixes.
4. **Reject Option E for now.** Revisit only after C ships and the chain SDK
   gap is proven solvable.
5. Any decision that touches key material or signing goes through the security
   reviewer, not just the mobile team.

## Consequences

Positive:
- Kotlin core is shared by Android and iOS; coroutines make crypto/storage work
  easier to move off the UI thread.
- Keeps the existing UI and release train during migration; can roll back per
  feature flag.
- Chain adapters stay replaceable: TS adapters can remain during transition.

Negative:
- Two runtimes (JS + Kotlin) during migration: bridge surface, debugging cost.
- Needs iOS depth (Swift) even with KMP.
- Per-chain SDK work is the biggest unknown; some chains may stay in TS longer.

## Gates

- **G0 (after Phase 0):** baseline report shows where time goes (startup, JS
  stalls, crypto, network, rendering). Go/no-go for C.
- **G1 (after spike):** KMP core proves crypto/signing parity with golden
  vectors and measurable speedup on one chain. Go/no-go for full core port.
- **G2:** core parity, all wallet unit tests green on both platforms.
- **G4:** security audit signed off; rollback plan rehearsed.
