---
eyebrow: Attributable interventions
title: Change one input. Reach the failure. Trace its cause.
lede: An intervention pairs a baseline configuration with one that changes a single execution input. Every other input stays fixed, so the difference in outcome is the effect of that change.
---
A **seed search** executes one configuration under successive seeds, one at a time or K at once, until a failure appears. The failing seed then fixes the run, and an intervention around it brackets the input value where the outcome flips. The **first divergence** of the passing and failing runs shows where the changed input first alters execution.

RS-Emu reproduces **{{ProseIssues}} reported upstream ROS 2 failures**, including one that never appeared in {{ProseIssueRealRuns}} real executions. Every serial search median stays under {{AbsSearchSeconds}} s, and every median with K = {{ProseKSearch}} concurrent runs under {{AbsSearchSecondsKeight}} s, including startup and teardown.

- **Fast DDS #842.** The first divergence is a single {{LostPacket}} B discovery acknowledgment between the endpoints that exchange publication discovery data. The passing run delivers it; the failing run drops it.
- **rclcpp #3172.** A cancel that completes before the spinner thread enters its wait finds no thread to wake. Delaying the cancel by one nanosecond lets the spinner reach its wait first and flips the outcome in {{CxxCancelOneNsFlip}} executor and processor-count settings; real execution with the single-threaded executor flips the same way in {{CxxCancelOneNsNativeExit}} runs.
- **ros2_control #2071.** The flip holds at every seed, with {{DutyPassSymptom}} failing runs on the passing side and {{DutyFailSymptom}} on the failing side. With the upstream fix, the controller configures and activates at the failing input in {{DutyFixedPass}} runs.
- **Nav2 #5437.** A timer callback queued before shutdown acquires the node mutex in every failing order.
