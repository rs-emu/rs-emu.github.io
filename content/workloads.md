---
eyebrow: Workloads and coverage
title: Stock robot software, from the official demos to a ten-vehicle swarm.
lede: RS-Emu runs unmodified software at every layer of the stack: two ROS 2 distributions, three middleware implementations, three transports, four frameworks, two physics engines, and in-host, wired, and Wi-Fi links.
---
- **Official ROS 2 demos.** Each of the {{DemoTotal}} Jazzy entry points repeats its event trace under Fast DDS, Cyclone DDS, and Zenoh. In Humble, all eligible entry points repeat under the three implementations ({{DemoHumbleTotal}}).
- **Aerial swarm.** {{ProseSwarmVehicles}} stock PX4 vehicles, their companion computers, and a ground station run on {{SwarmHosts}} emulated hosts with {{SwarmProcesses}} processes over one Gazebo world. In each of {{SwarmRuns}} runs, {{SwarmEmu}} vehicles complete the mission, and the runs repeat their traces.
- **Research code.** Of {{ZooTotal}} screened research repositories, {{ZooNative}} run in real execution, and the code of four published papers among them forms the research-code workload.{{#if ZooWorkloadPapers}} All {{ZooWorkloadPapers}} pass their functional check in both real runs and in both emulated repeats, and the emulated repeats have identical event traces.{{/if}}
- **Interface matrix.** Publish/subscribe and service interfaces cross three middleware implementations and two transports. The {{ApiFunctional}} configurations of stock executables, each checked in two real runs, work in all {{ApiCoreRuns}} emulated runs, with {{ApiCoreRepeats}} identical repeat pairs.
