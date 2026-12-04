<div class="grid-4">
<div class="card"><p>Real and emulated outcomes agree</p><div class="kv">{{IdentParityAgree}} <small>configurations outside ros2_control</small></div></div>
<div class="card"><p>Succeed in both executions</p><div class="kv">{{IdentSharedSuccess}} <small>configurations</small></div></div>
<div class="card"><p>Fail in both executions</p><div class="kv">{{IdentSharedFailure}} <small>configurations</small></div></div>
<div class="card"><p>ros2_control controllers activate</p><div class="kv">{{IdentControllerActivationEmu}} <small>emulated · {{IdentControllerActivationNative}} real</small></div></div>
</div>
<p class="datasrc" style="margin-top:12px">One configuration succeeds only in real execution, and in {{IdentDiffer}} configurations one of the two real runs succeeds while no emulated run does; all stay in the denominators. The stock Gazebo of the {{IdentControllerConfigs}} ros2_control configurations does not stop on the interrupt signal at shutdown, so they are compared by controller activation.</p>
