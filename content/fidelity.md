---
eyebrow: Deployment conditions
title: Measured profiles preserve the conclusions of real execution.
lede: Declared processor and link models, with CPU cost profiles measured on each machine, reproduce the effects of deployment resources that the development machine cannot supply.
---
RS-Emu reconstructs **{{ExecutorStudyCount}} published executor studies** on stock Jazzy code: a queue-depth study (input loss and sink latency), a dynamic-priority study (chain means under default, fixed chain-priority, and EDF policies), and a timer-release study (missed releases against utilization). Each study runs in real execution on four machines, an i5-13600KF development machine, a ThinkPad X1 Carbon (X1), a ThinkPad P52 (P52), and a Jetson Orin Nano (Orin). Each profile is measured once under the default policy and reused unchanged for the other policies, queue depths, and core counts.

**All {{AbsExecAgree}} conclusions agree with real execution:** {{AbsExecEeight}} queue-depth cells, {{AbsExecEsix}} dynamic-priority rankings, and {{AbsExecEnine}} timer-release rankings. Every chain that starves in real execution also starves under RS-Emu. Missed releases of the default and static executors rise with utilization, and policies based on RM or EDF stay near zero, in both executions.

The {{ReproThreeCells}} reconstructed configurations repeat equal records over {{ReproThreeRuns}} runs, including interventions that change registration order, chain deadline, or modeled CPU count. Halving the deadline of the second chain reverses the EDF ordering of the two chain means, with the same stock binary and one declared input changed.
