| Issue | Real failures | First (s) | Changed input | Outcome flips between | Found (s) | K = 8 (s) | Cause traced from the first divergence |
|---|---:|---:|---|---|---:|---:|---|
| Nav2 #5437 shutdown hang | {{TtrNavHits}} | {{TtrNavFirstHit}} | shutdown-trigger time | {{NavEngTwoFail}} and {{NavEngTwoPass}} ms | {{TtrNavBlind}} | {{TtrNavKeight}} | timer callback queued before shutdown takes the node mutex |
| ros2_control #2071 configure | {{TtrControlHits}} | none | competing CPU duty | {{DutyPass}} and {{DutyFail}} % | {{TtrControlBlind}} | {{TtrControlKeight}} | competing work delays progress until a retry reaches a fatal path |
| Fast DDS #842 lost response | {{TtrDiscHits}} | {{TtrDiscFirstHit}} | discovery loss probability | {{LossEngTwoPass}} and {{LossEngTwoFail}} | {{TtrDiscBlind}} | {{TtrDiscKeight}} | one {{LostPacket}} B discovery acknowledgment is missing |
| rclpy #1485 timer cancel | {{PythonNative}} | every run | timer cancellation | fails in all 20 tested inputs | {{TtrPyFound}} | {{TtrPyKeight}} | timer queued before its cancellation raises when the executor collects it |
| rclcpp #3172 cancel before spin | {{CppNative}} | every run | cancellation delay | 0 and 1 ns | {{TtrCppFound}} | {{TtrCppKeight}} | cancel completes before the spinner waits, so no wake reaches it |
