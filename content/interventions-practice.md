### Why common practice misses them

<div class="grid-3">
<div class="card reveal"><h3>Message replay</h3><p>The triggers are a signal time, processor availability, and a discovery datagram below the ROS layer, so replayed messages do not reach them. Replaying the recorded inputs of the controller case reproduces {{BpControlReplay}}.</p></div>
<div class="card reveal"><h3>Rerunning a real hang</h3><p>Reusing the shutdown offset of a real hang reproduces {{BpShutdownRerun}} runs. Real execution takes up to {{TtrDiscFirstHit}} s to show the discovery failure once, and the ros2_control failure never appears in its {{TtrAttempts}} runs.</p></div>
<div class="card reveal"><h3>Rate-based loss injection</h3><p>tc netem reproduces the discovery failure in {{BpNetemDeclared}} attempts per transport at the declared probability. The lost datagram falls at widely spread positions, so each attempt hits a different one; a declared packet decision repeats the same loss with identical records.</p></div>
</div>
