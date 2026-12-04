---
eyebrow: Repeatable experiments
title: Same inputs, same run.
lede: Once computation and communication are declared, variation on the development machine no longer enters thread progress or packet delivery.
---
The repeat matrix crosses {{ProseFamilies}} workload families, each in {{ProseVariants}} configuration variants, with {{ProseDistros}} ROS 2 distributions and {{ProseRmws}} middleware implementations: **{{AbsConfigs}} configurations**. Each configuration runs twice at each of {{ProseSeeds}} seeds, and **all {{AbsRepeatPairs}} repeat pairs produce the same event trace and decision hash**.

The **trace hash** summarizes the sequence of model decisions and intercepted events with their order and virtual times; the **decision hash** summarizes only the scheduling decisions, so a difference in it shows that scheduling itself changed. Application messages, plant states, and sensor bytes are compared separately after incidental metadata is removed.

A repeated result counts only for a valid run. The runtime rejects a run when it detects an unsupported operation or a violation of the declared conditions, and the rejected run keeps its reason. Application errors and missed deadlines in virtual time count as outcomes.

Parallel execution of emulated hosts gives the same records as serial execution for every worker count and machine environment. Concurrent independent runs exceed the {{ConcHostCPUs}} logical CPUs available to these experiments from K = 20 on, and every run still matches the single-run reference up to K = {{ConcKMax}}.
