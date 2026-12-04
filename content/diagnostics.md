---
eyebrow: Resource effects
title: Real execution and RS-Emu, side by side.
lede: Each card holds one resource condition. The left column is the effect observed in real execution, the right column the effect under RS-Emu.
---
Fragments occupy receive-side memory until reassembly or expiry, so the reassembly budget decides whether delivery collapses. **All {{ProseFidnetWired}} wired configurations reproduce the real collapse or recovery**, and {{FidNetWiredPass}} also meet the numeric latency criteria; in the collapse configuration RS-Emu reproduces the collapse with {{FragmentLatencyRatio}} times the real latency. The receive-buffer model predicts the Linux drop onset in {{RcvbufModelSweep}} buffer settings and the memory limit in {{RcvbufModelLimits}}.

On the Autoware reference system, reducing two processor cores to one keeps the latency direction and executor ranking of real execution in {{NfawAgree}} comparisons at p50 and p99, and none disagrees.
