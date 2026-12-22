# SPEC-0001: Phase 0 baseline + KMP shared-core spike

- Status: Draft
- Date: 2026-12-18
- Related: ADR-0001
- Owners (proposed): Tech Lead (mobile), 2 engineers (Kotlin + iOS), QA, Security reviewer
- Repo: none yet (private GitLab repo to be created)

## 1. Summary

Build an evidence-backed baseline of the current Expo/RN Nightly wallet, then
prove a Kotlin Multiplatform (KMP) shared core on one chain behind a feature
flag. No UI rewrite in this phase.

## 2. Motivation

The app is slow, but "slow" is not yet located. Porting is expensive and risky
for a key-holding app; Phase 0/1 must show that the bottleneck is where a KMP
core can actually fix it, and that signing parity is provable.

## 3. Goals and success metrics

| Goal | Metric | Target |
|------|--------|--------|
| Locate bottlenecks | Baseline report per screen/flow | Top 5 costs ranked with evidence |
| Startup | Cold start to first meaningful screen | Measure, then target −40% |
| Interaction | Dropped frames / long tasks on wallet home, send, swap | Measure, then target p95 jank < 1% |
| Signing | Sign+serialize time per tx (per chain) | Measure, target ≥ 2× faster than JS path |
| Parity | Golden-vector tests old JS vs new Kotlin | 100% byte-identical tx for covered cases |
| Safety | Key material never crosses to JS after cutover | Verified by design review |

## 4. Non-goals

- Rewriting UI (stays React Native in this phase).
- Adding new chains or features.
- Shipping to users; everything behind a feature flag / internal build.
- Deciding the final architecture beyond the G1 gate.

## 5. Assumptions and unknowns (must verify)

- App size/structure is unknown to this planner: assumed 100–200k LOC TS/TSX,
  10–15 chains. **Replace with real numbers from the repo.**
- Chain SDK coverage in Kotlin/Swift/Rust is unknown per chain; the spike
  covers one chain end-to-end and documents the rest.
- Team Kotlin and iOS experience is unknown.

## 6. Architecture (brownfield)

```
React Native UI (unchanged)
        │  Expo Modules API / JSI bridge (typed, narrow)
KMP shared core (Kotlin)
 ├─ wallet-core      keys, derivation, accounts, tx assembly
 ├─ crypto           per-chain signers, hashing, secure random
 ├─ storage          encrypted store (Keystore/Secure Enclave refs)
 ├─ networking       RPC clients, retry, rate limit
 └─ chain-adapters   one adapter per chain
```

Rules:
- The bridge exposes **no key bytes**. It takes a reference/handle; signing
  happens inside the core.
- Each chain adapter is independently flag-able and can fall back to the TS
  implementation.
- No business logic is duplicated: during migration the core is the source of
  truth for any chain it covers.

## 7. Chain adapter contract (sketch)

```kotlin
interface ChainAdapter {
    val chainId: String
    suspend fun deriveAddress(account: AccountHandle, index: UInt): String
    suspend fun buildTransfer(request: TransferRequest): UnsignedTx
    suspend fun sign(tx: UnsignedTx, key: KeyHandle): SignedTx
    suspend fun broadcast(tx: SignedTx, rpc: RpcConfig): TxReceipt
    fun validateAddress(address: String): Boolean
}
```

`KeyHandle`/`AccountHandle` are opaque references into platform secure storage;
they are never serializable to JS.

## 8. Security invariants

1. Seed/private keys exist only in platform secure storage and the Kotlin core;
   never in JS heap, logs, crash reports, or analytics.
2. All signing paths are covered by golden vectors and negative tests.
3. Every diff touching crypto/signing needs a security review before merge.
4. Rollback is always possible: TS path remains until G2.

## 9. Test strategy

- **Differential testing**: same inputs through old TS and new Kotlin paths;
  compare addresses, unsigned tx bytes, signatures.
- **Golden vectors**: fixed seed (dev-only, never production), per-chain tx
  fixtures, edge cases (memo, fees, dust, nonce).
- **Fuzzing**: malformed RPC responses, address parsing, amount overflow.
- **Device matrix**: low-end Android + oldest supported iOS.
- **Benchmarks in CI**: startup, sign time, memory; fail on regression.

## 10. Deliverables

1. `BASELINE.md` — profile evidence, ranked bottlenecks, go/no-go for KMP.
2. Spike branch: one chain in KMP behind a flag, with parity tests.
3. `SPIKE-REPORT.md` — speedup, parity status, chain SDK gap list, effort per
   chain, recommendation to G1.
4. Updated ADR-0001 with measured numbers.

## 11. Timeline (8–10 weeks, 2–3 engineers)

| Week | Work |
|------|------|
| 1–3 | Instrument, baseline, repo map, security review of current key handling |
| 4–7 | KMP skeleton + bridge + one chain (pick the simplest high-volume one) |
| 8 | Differential tests, benchmarks, write spike report |
| 9–10 | G1 review buffer |

## 12. Acceptance criteria (G1)

- [ ] Baseline report ranks bottlenecks with profiler evidence.
- [ ] One chain signs byte-identical txs in Kotlin vs JS on all golden vectors.
- [ ] Measured sign-time and cold-start impact reported (even if small).
- [ ] Bridge exposes no key material (security reviewer signs off).
- [ ] Effort-per-chain estimate documented for at least 5 chains.
- [ ] Go/no-go recommendation written with numbers, not opinion.

## 13. Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| Chain SDK missing in Kotlin | High | Keep TS adapter per chain; Rust FFI where available; estimate per chain before committing |
| Crypto parity bugs | Critical | Golden vectors + differential tests + external audit |
| Slow gains don't appear | High | Baseline first; kill early if G0 says no |
| Feature freeze duration | Medium | Brownfield, per-chain flags, parallel release train |
| Team Kotlin/iOS depth | Medium | Pairing, one senior Kotlin + one senior iOS, training budget |

## 14. Open questions

1. Which chain is simplest for the spike (highest volume, simplest tx)?
2. Is there existing native code in the app (modules, keychain)?
3. What is the current release cadence and feature-freeze tolerance?
4. Where will the private repo live (GitLab namespace)?
