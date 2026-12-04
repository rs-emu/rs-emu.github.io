| Workload | Real | RS-Emu | Error |
|---|---|---|---|
| **Agreeing · Autoware hot path, p50 / p90 (ms)** | | | |
| Single-threaded, 2 CPUs | {{AWStTwoNat}} | {{AWStTwoEmuPair}} | {{AWStTwoErrPair}} |
| Static single-threaded, 1 CPU | {{AWSstNat}} | {{AWSstEmuPair}} | {{AWSstErrPair}} |
| **Agreeing · Autoware behavior planner period, six configurations, p50 (ms)** | | | |
| Behavior planner | {{AWPeriodNatRange}} | {{AWPeriodEmuRange}} | {{AWPeriodErr}} |
| **Agreeing · perception chain, p50 / p90 (ms)** | | | |
| Camera to tracker, {{ProfileCpuOne}} CPU | {{HOPercOneEtoE}} | {{HOPercOneEtoEEmu}} | {{HOPercOneEtoEErr}} |
| Camera to tracker, {{ProfileCpuTwo}} CPUs | {{HOPercTwoEtoE}} | {{HOPercTwoEtoEEmu}} | {{HOPercTwoEtoEErr}} |
| Camera to detector, {{ProfileCpuOne}} CPU | {{HOPercOneDet}} | {{HOPercOneDetEmu}} | {{HOPercOneDetErr}} |
| Camera to detector, {{ProfileCpuTwo}} CPUs | {{HOPercTwoDet}} | {{HOPercTwoDetEmu}} | {{HOPercTwoDetErr}} |
| **Departing · Autoware hot path, p50 (ms)** | | | |
| Single-threaded, 1 CPU | {{AWStOne}} | {{AWStOneEmu}} | {{AWStOneErr}} |
| Single-threaded, Fast DDS | {{AWStFds}} | {{AWStFdsEmu}} | {{AWStFdsErr}} |
| Multithreaded, 2 CPUs | {{AWMtTwo}} | {{AWMtTwoEmu}} | {{AWMtTwoErr}} |
| Multithreaded, 4 CPUs | {{AWMtFour}} | {{AWMtFourEmu}} | {{AWMtFourErr}} |
