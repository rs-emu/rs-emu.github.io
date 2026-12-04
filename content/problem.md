---
eyebrow: The execution gap
title: Simulators model the robot. Its software still runs on the development machine.
lede: Executors, middleware, kernel, and links decide when computation and communication complete. On a development machine they decide differently in every run, and differently from the robot.
---
A ROS 2 system runs its modules as separate processes, often spread over several computers. Each module's work passes through the application, ROS 2, a middleware such as DDS or Zenoh, and the operating system that shares processors among threads and sends packets over the network. **Each layer decides the timing of its own work.**

Sim-to-real research models the physical gap in dynamics, contact, and sensing. The software is not modeled: it runs on the development machine, whose processors, scheduler, and network differ from those of the robot and change with the load of each run. This **execution gap** decides when sensor data reach the software and when its commands reach the robot.

Existing tools each control one part of execution: simulated time, packet delivery, or a recorded run. Combining them still leaves the gap open, because computation and communication decide each other's timing. A delivered packet makes a receive thread ready, and the processor service of that thread decides when the next packet leaves. Every layer has to follow **one timeline**.
