---
eyebrow: Cost and scale
title: Many hosts and many experiments on one machine.
lede: Independent runs share only the processors and memory of the development machine, never an event. Concurrency changes the wall-clock cost of an experiment and leaves its records unchanged.
---
Callback workloads run **faster than real time**, because virtual time advances through waits. The wall-clock cost of a run consists of native computation, physics and rendering, and the control work of RS-Emu: token handoffs, system-call filtering, and event recording at each intercepted call. Only this control work is added, so the cost of an experiment grows with the number of intercepted calls it makes. Large multi-host systems run slower than real time.
