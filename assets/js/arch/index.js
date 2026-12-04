/*! RS-Emu architecture explainer (ARCH). Vanilla JS, no dependencies. Illustrative.
 *
 * On the site (core present, loaded through assets/js/core/plugins.json) this file registers:
 *   RSEmu.register("arch", ...)            layered drill-down (experiment -> host -> process -> thread)
 *   RSEmu.register("arch:principle", ...)  step-by-step walkthrough (one publication, link delay d vs d')
 *   RSEmu.register("arch:layers", ...)     execution-gap illustration (Problem section)
 *   aliases: "arch:drill", "arch:walk", "arch:gap", "arch:full" (drill-down + walkthrough stacked)
 *   It injects assets/css/arch.css itself if the page does not link it.
 * Standalone (no core, e.g. demo.html) it auto-mounts on DOMContentLoaded; idempotent:
 *   <div data-mount="arch"></div>                    drill-down + walkthrough (stacked)
 *   <div data-mount="arch" data-view="drill"></div>  drill-down only
 *   <div data-mount="arch" data-view="walk"></div>   walkthrough only
 *   <div data-mount="arch-gap"></div>                execution-gap illustration (Problem section)
 * Optional attributes: data-macros="data/macros.json" (defaults to <site root>/data/macros.json).
 * JS API: window.RSEmuArch.mount(el, {view}) | mountAll(root) | goto(view, target)
 * Events: bubbles DOM CustomEvents "arch:select" {path,id}, "arch:step" {index,total,config},
 *         "arch:ready" {view}; mirrored to window.RSEMU.bus.emit(type, detail) when present.
 *         Listens for document "arch:goto" {view:"drill"|"walk", id|step}.
 * Terminology follows the manuscript (execution contract sections 3-4): emulated host, token,
 * intercepted call, event queue, virtual time, modeled processor, CPU cost (profile), link model,
 * run configuration, event trace, trace hash, decision hash, first divergence.
 * No numeric results appear here; symbolic times only (t1, c, d).
 */
(function () {
  'use strict';
  if (window.RSEmuArch) return;

  var SCRIPT = document.currentScript;
  var SITE_ROOT = (function () {
    try { return new URL('../../../', SCRIPT && SCRIPT.src ? SCRIPT.src : location.href); } catch (e) { return null; }
  })();
  (function injectCSS() {
    try {
      if (document.querySelector('link[href$="arch.css"]') || !SCRIPT || !SCRIPT.src) return;
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('../../css/arch.css', SCRIPT.src).href;
      document.head.appendChild(l);
    } catch (e) {}
  })();
  var RMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function reduced() { return !!RMQ.matches; }

  function el(html) { var t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
  function $(root, sel) { return root.querySelector(sel); }
  function $$(root, sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  // Never leave an element stuck mid-animation (e.g. when the tab throttles animation frames).
  function settle(an, ms) { if (an && an.cancel) setTimeout(function () { try { an.cancel(); } catch (e) {} }, ms || 700); return an; }
  function strip(html) { var d = document.createElement('div'); d.innerHTML = html; return d.textContent || ''; }

  var ILLUS = '<span class="arch-illus" title="Schematic explanation, not measured data">Illustrative</span>';
  var IC = {
    play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>',
    pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>',
    prev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h2v11H3zM13 2.5v11L6 8z"/></svg>',
    next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11 2.5h2v11h-2zM3 2.5v11L10 8z"/></svg>',
    restart: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3a5 5 0 1 1-4.6 3H1.8A6.5 6.5 0 1 0 8 1.5V0L4.8 2.3 8 4.6z"/></svg>',
    up: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3 2.5 8.5l1.1 1.1L7.2 6V13h1.6V6l3.6 3.6 1.1-1.1z"/></svg>'
  };

  /* ---------------- event bus bridge ---------------- */
  function emit(node, type, detail) {
    try { node.dispatchEvent(new CustomEvent('arch:' + type, { bubbles: true, detail: detail })); } catch (e) {}
    var bus = (window.RSEmu && window.RSEmu.bus) || (window.RSEMU && window.RSEMU.bus);
    if (bus && typeof bus.emit === 'function') { try { bus.emit('arch:' + type, detail); } catch (e) {} }
  }

  /* ---------------- macros (numbers only from data/macros.json) ---------------- */
  var macroCache = {};
  function loadMacros(url) {
    var R = window.RSEMU;
    var p;
    if (R && R.macros && typeof R.macros.then === 'function') p = R.macros;
    else if (R && R.macros && typeof R.macros === 'object') p = Promise.resolve(R.macros);
    else if (R && typeof R.loadMacros === 'function') { try { p = Promise.resolve(R.loadMacros()); } catch (e) { p = null; } }
    if (!p) {
      if (!url) return Promise.resolve({});
      if (!macroCache[url]) macroCache[url] = fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
      p = macroCache[url];
    }
    return p.then(function (m) {
      m = m || {};
      var flat = m.macros && typeof m.macros === 'object' ? m.macros : m;
      var out = {};
      Object.keys(flat).forEach(function (k) {
        var v = flat[k];
        if (v && typeof v === 'object') v = v.display != null ? v.display : (v.text != null ? v.text : v.value);
        if (v != null && (typeof v === 'string' || typeof v === 'number')) out[k.replace(/^\\/, '')] = String(v);
      });
      return out;
    }).catch(function () { return {}; });
  }
  function fillMacros(root, M) {
    $$(root, '[data-arch-macro]').forEach(function (n) {
      var v = M[n.getAttribute('data-arch-macro')];
      var holder = n.closest('[data-arch-needs-macro]') || n;
      if (v == null) { holder.hidden = true; return; }
      n.textContent = v; holder.hidden = false;
    });
  }

  /* ======================================================================
   * 1. DRILL-DOWN: experiment -> emulated host -> process -> thread
   * ====================================================================== */

  var SRC3 = 'Manuscript Section 3, Execution as an Experimental Variable';
  var SRC4 = 'Manuscript Section 4, Controlling Computation and Communication';
  var HOSTS = {
    A: { name: 'Host A', role: 'sensor host', proc: 'sensor process' },
    B: { name: 'Host B', role: 'controller host', proc: 'control process' }
  };

  // Detail texts. Keys with "*." apply to both hosts.
  var D = {
    'exp': { k: 'Experiment', t: 'One experiment, one timeline', src: SRC3,
      b: '<p>RS-Emu runs a distributed robot system as <span class="ad-term">emulated hosts</span> on one development machine. Native computation decides <em>what</em> the software does, declared models decide <em>when</em> that work completes, and computation and communication share one timeline.</p><p>Select any part for its role. Boxes marked <b>open</b> go one layer deeper: host, process, thread.</p>' },
    'cfg': { k: 'Input', t: 'Run configuration', src: SRC3,
      b: '<p>The complete declaration of a run. It fixes the program, its dependencies, and its external inputs, such as goals and parameters, with their virtual release times.</p><p>It also fixes the <span class="ad-term">execution inputs</span>:</p><ul><li>processor resources and CPU cost profiles</li><li>link and channel models with any scheduled changes</li><li>the seeds of the random choices in the models</li><li>the initial plant state</li><li>the rule that orders simultaneous events</li></ul><p>Load on the development machine lies outside the configuration. An <span class="ad-term">intervention</span> pairs a baseline configuration with one that changes a single execution input.</p>' },
    'dev': { k: 'Physical machine', t: 'Development machine', src: SRC3,
      b: '<p>The development machine physically runs the experiment, and its speed never enters virtual time: slow native computation delays the experiment in wall-clock time and leaves its modeled timing unchanged.</p><p>Independent runs are separate RS-Emu processes with separate event queues. They share only the processors and memory of the development machine and never an event, so concurrency changes only the wall-clock cost of an experiment.</p><p data-arch-needs-macro hidden>Up to <span data-arch-macro="ConcKMax"></span> concurrent runs each match the single-run reference.</p>' },
    'host': { k: 'Emulated host', t: 'Emulated host', src: SRC3,
      b: '<p>An emulated host represents one computer with its processes, threads, processors, synchronization objects, and sockets. Each emulated host has its own <span class="ad-term">token</span>, modeled processors, and clock, and all hosts follow one common event order.</p><p>Open it to see its processes, the interposition library, the token, and its modeled processors.</p>' },
    'link': { k: 'Network model', t: 'Link model', src: SRC4,
      b: '<p>A link accepts a send after the sender\'s CPU service completes and applies declared <b>queue capacity, bandwidth, delay, loss</b>, and scheduled changes. Its delivery enters the event queue of the receiving host.</p><ul><li>Each link draws from its own seeded stream, so a changed delay on one link leaves the other links untouched.</li><li>UDP datagrams meet modeled delay and loss one at a time; a TCP model represents byte-stream progress and recovery after loss.</li><li>Wireless deliveries come from ns-3 channel models on the same timeline. ns-3 advances only when RS-Emu grants it a time bound that no pending software event can precede with a new send.</li><li>The minimum delay of a link is its <span class="ad-term">lookahead</span>: a new message arrives no earlier than the sender\'s virtual time plus this delay.</li></ul><p>Discovery, acknowledgments, and retransmissions run in the original middleware and pass through these models.</p>' },
    'more': { k: 'Distributed scale', t: 'More emulated hosts', src: SRC4,
      b: '<p>Emulated hosts are declared parts of one experiment, and their number changes its workload and communication. All hosts follow one common event order.</p><p><b>Serial execution</b> processes this order on one core of the development machine. <b>Parallel execution</b> advances each host on its own core up to the earliest virtual time at which an unresolved event from another host could affect it, bounded by link lookahead, and produces the serial event order. Zero-delay links between hosts leave no lookahead and exclude parallel execution.</p><p data-arch-needs-macro hidden>Systems of up to <span data-arch-macro="GalleryHosts"></span> emulated hosts repeat their records.</p>' },
    'queue': { k: 'One timeline', t: 'Event queue and virtual time', src: SRC3 + '; ' + SRC4,
      b: '<p>One event queue orders thread progress, processor service completion, link delivery, timers, and plant progress by <span class="ad-term">virtual time</span>, the modeled time of the experiment, in integer nanoseconds. One queue serves both computation and communication, because each decides the timing of the other.</p><p>Virtual time advances only through CPU costs and the declared models.</p><p>The <span class="ad-term">event ordering rule</span> resolves simultaneous events by virtual time, a fixed priority for each type of event, emulated-host identity, and a host-local sequence number. Each model draws its random choices from a seeded stream of its own, so timing on the development machine enters no decision.</p>' },
    'plant': { k: 'Plant', t: 'Plant and physics bound', src: SRC4,
      b: '<p>The robot body and its world, advanced by a physics engine. The threads of a simulator such as Gazebo run under the token; MuJoCo advances through a plugin that steps its world only when RS-Emu permits.</p><p>The <span class="ad-term">physics bound g</span> is the virtual time up to which the next command is already decided. For plant time t<sub>p</sub> and step size h, the next physics step completes only when t<sub>p</sub>&nbsp;+&nbsp;h&nbsp;&le;&nbsp;g.</p><p>A command becomes eligible when its delivery and processing complete; the original controller and plant adapter decide which eligible command a step applies.</p>' },
    'ext': { k: 'External service', t: 'External service', src: SRC4,
      b: '<p>An external service, such as a learned policy on a GPU, computes its replies natively, and its CPU cost profile supplies the processing durations. It keeps its state and answers the requests that the software sends.</p><p>The round trip of a request runs from its submission to the availability of its reply and combines both transfers with queueing and processing at the service. GPU rendering that proceeds on its own stays outside control and out of the repeatable observations.</p>' },
    'trace': { k: 'Output', t: 'Event trace and hashes', src: SRC3,
      b: '<p>The <span class="ad-term">event trace</span> of a run is the sequence of model decisions and intercepted events with their order and virtual times.</p><ul><li>A <b>trace hash</b> summarizes this sequence.</li><li>A <b>decision hash</b> summarizes only the scheduling decisions of the runtime, so a difference in it shows that scheduling itself changed.</li><li><b>Hash-only recording</b> keeps the hashes; re-executing the configuration regenerates any trace needed for inspection.</li></ul><p>Application messages, plant states, and sensor bytes are compared separately after incidental metadata is removed. Comparing two traces locates their <span class="ad-term">first divergence</span>, the earliest event at which they differ.</p><p>The runtime rejects a run when it detects an unsupported operation or a violation of the declared conditions, and the rejected run keeps the reason. A repeated result counts only for a valid run.</p>' },

    '*.lib': { k: 'RS-Emu runtime', t: 'Interposition library', src: SRC3 + '; ' + SRC4,
      b: '<p>The RS-Emu runtime is a library loaded into every process of the experiment. It intercepts the POSIX library calls at which a thread waits, wakes, sends, or receives, and at each such call it can hold the thread and coordinate its progress with modeled resources.</p><p>Each intercepted call returns a modeled result, a documented error, or a rejection of the run with its reason. An optional seccomp filter traps system calls that bypass the library, and an optional trap emulates reads of the processor\'s time-stamp counter.</p><p>RS-Emu runs unmodified software on x86-64 Linux with dynamically linked libraries.</p>' },
    '*.c.clock': { k: 'Intercepted call', t: 'Clock read', src: SRC4,
      b: '<p>Software on an emulated host reads its own clock, which differs from virtual time by a declared offset and drift. Clock reads follow the event queue, never the development machine.</p>' },
    '*.c.sleep': { k: 'Intercepted call', t: 'Sleep, timer', src: SRC4,
      b: '<p>Sleeps and timers follow the event queue. Every deadline is compared in the clock that set it, so a timer set by one host expires at the instant that host\'s clock reaches the deadline.</p>' },
    '*.c.wait': { k: 'Intercepted call', t: 'Wait, lock', src: SRC4,
      b: '<p>Blocking synchronization waits block and wake threads in model queues; a blocking operation releases the token. Mutexes, condition variables, and other synchronization objects keep the conditions under which a thread resumes, and the event queue orders every change to these conditions.</p><p>The readiness calls poll, select, and epoll share one readiness model.</p>' },
    '*.c.send': { k: 'Intercepted call', t: 'Send, receive', src: SRC3 + '; ' + SRC4,
      b: '<p>A send is held until the CPU cost of the send has been served, then the link model decides when it arrives. A delivered packet makes a receive thread ready.</p><p>Datagrams between processes on one emulated host follow Linux loopback delivery, which completes on the sending processor. Shared-memory transfer within a host stays ordered by the token and charges copying, notification, and waking as service.</p>' },
    '*.c.life': { k: 'Intercepted call', t: 'Process start, exit', src: SRC4,
      b: '<p>Lifecycle inputs, such as startup, exit, restart, or a declared crash, are execution inputs that enter the event order at declared virtual times. RS-Emu runs the unmodified ros2 launch tool.</p>' },
    '*.tok': { k: 'Execution control', t: 'Token', src: SRC4,
      b: '<p>Each emulated host has one <span class="ad-term">token</span>, a permission to run native code that one thread of the host holds at a time. The thread holding the token runs from one intercepted call to the next.</p><p>Native memory writes happen while a thread holds the token, so a synchronized thread observes them in token order.</p><p>Several modeled processors serve eligible work concurrently while the token runs the native code of a host one thread at a time.</p>' },
    '*.rq': { k: 'Scheduling', t: 'Run queue', src: SRC4,
      b: '<p>A modeled wake makes a waiting thread eligible for a modeled processor, and the blocked interval consumes no processor service. A declared wakeup delay postpones eligibility without occupying a processor.</p><p>Processor count, priorities, affinity, and a selection policy such as arrival order, time sharing, fixed priority, or earliest deadline decide which eligible work receives service.</p>' },
    '*.cpu': { k: 'Modeled processors', t: 'Processor service', src: SRC3 + '; ' + SRC4,
      b: '<p><span class="ad-term">Processor service</span> is the execution of work on a modeled processor. Uninterrupted service of CPU cost c that begins at virtual time t<sub>s</sub> completes at t<sub>s</sub>&nbsp;+&nbsp;c; waiting for a processor or preemption extends the elapsed interval.</p><p>Sending, receiving, synchronization, timer processing, and wakeup consume service. Native computation without an assigned cost advances no virtual time.</p>' },
    '*.clock': { k: 'Host clock', t: 'Host clock', src: SRC4,
      b: '<p>Software on an emulated host reads its own clock, which differs from virtual time by a declared offset and drift. Every deadline is compared in the clock that set it.</p>' },
    '*.sock': { k: 'Receive resources', t: 'Socket buffers and receive cost', src: SRC4,
      b: '<p>A delivery enters the event queue of the receiving host. There, fragment reassembly, socket buffers, kernel receive processing, and middleware reception consume finite memory and processor service.</p><p>Slow receive processing can therefore keep buffers occupied longer and change drops while the loss input of the link stays fixed.</p>' },
    '*.prof': { k: 'Execution input', t: 'CPU cost profile', src: SRC3 + '; ' + SRC4,
      b: '<p>The CPU cost of a call, or of the computation between two calls, is the processor time that this work occupies, measured on the machine that the profile represents. A profile gives both the amount of computation and its place along the execution path.</p><ul><li>An uninstrumented real run supplies the total CPU time of each thread.</li><li>A separate run measures the cost of each intercepted operation, such as a send or a lock, by payload size; these costs are charged where the operations occur.</li><li>The rest of a thread\'s total is scaled to keep the measured total and placed before the first outward send or write in each interval.</li></ul><p>The profile stays fixed during a run.</p>' },

    '*.p.node': { k: 'Native code', t: 'ROS 2 node and callback', src: SRC3,
      b: '<p>The node and its callbacks are unmodified. Native code between two intercepted calls decides what the software computes, which protocol bytes it sends, and how it reacts to received data.</p>' },
    '*.p.part': { k: 'Middleware', t: 'DDS participant', src: SRC4,
      b: '<p>The original middleware (DDS or Zenoh) runs inside the process with its own threads. Discovery, acknowledgments, and retransmissions run in the original middleware and pass through the processor and link models, so their timing follows the same models as the application.</p>' },
    'A.p.dw': { k: 'Middleware object', t: 'DataWriter', src: SRC4,
      b: '<p>The DDS object that sends the samples of a topic. A publication passes from the callback through the DataWriter to an intercepted send.</p>' },
    'B.p.dr': { k: 'Middleware object', t: 'DataReader', src: SRC4,
      b: '<p>The DDS object that receives the samples of a topic. The executor takes a sample from it once receive service has made the sample available.</p>' },
    '*.p.sync': { k: 'Synchronization objects', t: 'Mutexes and condition variables', src: SRC4,
      b: '<p>Mutexes, condition variables, and other synchronization objects keep the conditions under which a thread resumes, such as lock availability, notification, and completion of another thread. The event queue orders every change to these conditions.</p>' },

    'seg.native': { k: 'Native code', t: 'Native code runs with the token', src: SRC3 + '; ' + SRC4,
      b: '<p>Between two intercepted calls the code runs natively, so it computes and sends what it would on its own. It runs while the thread holds its host\'s token.</p><p>The CPU cost of this computation, from the CPU cost profile, is served on a modeled processor; it decides <em>when</em> the next intercepted call completes, not <em>what</em> the code computes.</p>' },
    'seg.window': { k: 'Busy loop', t: 'Declared code window', src: SRC4,
      b: '<p>Some loops wait busily without reaching an intercepted call. The flow controller of the Fast DDS middleware, for example, spins while it paces outgoing data. A declared code window marks such a loop, and RS-Emu makes a thread yield the token only inside these windows.</p><p>A watchdog rejects a run whose thread spins elsewhere without reaching an intercepted call.</p>' },
    'seg.thread': { k: 'Thread', t: 'Thread', src: SRC4,
      b: '<p>Native code runs with the token until its thread reaches an intercepted call, where a blocking operation releases the token. A modeled wake later makes the waiting thread eligible for a modeled processor.</p><p>Repeatability follows from two premises: native code between two intercepted calls repeats under equal state and inputs, and each intercepted call produces an equal next state, so the ordering rule selects the same next operation at every step.</p>' }
  };
  var CALL_DETAIL = { wait: '*.c.wait', timer: '*.c.sleep', send: '*.c.send', recv: '*.c.send', clock: '*.c.clock' };

  // Threads of each process (illustrative call sequences).
  var THREADS = {
    'A.p.exec': { n: 'executor', kind: 'program thread', segs: [['call', 'wait', 'wait set'], ['nat', 'sensor callback: read, serialize + write'], ['call', 'send', 'send()'], ['nat', 'return to executor'], ['call', 'wait', 'wait set']] },
    'A.p.worker': { n: 'worker', kind: 'program thread', segs: [['call', 'wait', 'wait, lock'], ['nat', 'process a work item'], ['call', 'wait', 'unlock, notify'], ['call', 'wait', 'wait']] },
    'A.p.event': { n: 'event', kind: 'middleware thread', mw: true, segs: [['call', 'timer', 'sleep until period'], ['nat', 'build heartbeat'], ['call', 'send', 'send()'], ['call', 'timer', 'sleep until period']] },
    'A.p.writer': { n: 'writer', kind: 'middleware thread', mw: true, segs: [['call', 'wait', 'wait for data'], ['win', 'pacing loop (declared code window)'], ['call', 'send', 'send()'], ['call', 'wait', 'wait for data']] },
    'A.p.listener': { n: 'listener', kind: 'middleware thread', mw: true, segs: [['call', 'recv', 'receive()'], ['nat', 'discovery: match endpoints'], ['call', 'wait', 'lock'], ['call', 'recv', 'receive()']] },
    'B.p.exec': { n: 'executor', kind: 'program thread', segs: [['call', 'wait', 'wait set'], ['nat', 'take + control callback'], ['call', 'send', 'send() command'], ['call', 'wait', 'wait set']] },
    'B.p.timer': { n: 'timer thread', kind: 'program thread', segs: [['call', 'timer', 'sleep until deadline'], ['call', 'clock', 'clock read'], ['nat', 'timer expiry'], ['call', 'wait', 'notify executor'], ['call', 'timer', 'sleep until deadline']] },
    'B.p.rxd': { n: 'receive (data)', kind: 'middleware thread', mw: true, segs: [['call', 'recv', 'receive()'], ['nat', 'deserialize + notify'], ['call', 'wait', 'notify'], ['call', 'recv', 'receive()']] },
    'B.p.rxs': { n: 'receive (discovery)', kind: 'middleware thread', mw: true, segs: [['call', 'recv', 'receive()'], ['nat', 'discovery: match endpoints'], ['call', 'recv', 'receive()']] },
    'B.p.event': { n: 'event', kind: 'middleware thread', mw: true, segs: [['call', 'timer', 'sleep until period'], ['nat', 'heartbeats, acknowledgments'], ['call', 'send', 'send()'], ['call', 'timer', 'sleep until period']] }
  };

  function detailFor(id) {
    if (D[id]) return D[id];
    var g = id.replace(/^[AB]\./, '*.');
    if (D[g]) return D[g];
    if (/^host[AB]$/.test(id)) return hostDetail(id.slice(4));
    if (/^[AB]\.proc$/.test(id)) return procDetail(id[0]);
    if (THREADS[id]) return threadDetail(id);
    var m = /^seg:(.+):(\d+)$/.exec(id);
    if (m) return segDetail(m[1], +m[2]);
    return { k: '', t: id, b: '' };
  }
  function hostDetail(h) {
    var H = HOSTS[h], base = D.host;
    return { k: 'Emulated host', t: H.name + ' · ' + H.role, src: base.src, b: base.b };
  }
  function procDetail(h) {
    return { k: 'Process', t: HOSTS[h].proc + ' on ' + HOSTS[h].name, src: SRC3,
      b: '<p>An unmodified ROS 2 process. The RS-Emu runtime is loaded into it, so every program thread and middleware thread reaches the runtime at its intercepted calls.</p><p>Open a thread to follow its native code and intercepted calls.</p>' };
  }
  function threadDetail(id) {
    var T = THREADS[id], b = D['seg.thread'];
    return { k: T.kind, t: thrName(id), src: b.src, b: b.b };
  }
  function segDetail(tid, i) {
    var s = THREADS[tid].segs[i];
    if (s[0] === 'nat') { var d = D['seg.native']; return { k: d.k, t: s[1], src: d.src, b: d.b }; }
    if (s[0] === 'win') { var w = D['seg.window']; return { k: w.k, t: s[1], src: w.src, b: w.b }; }
    var c = D[CALL_DETAIL[s[1]]];
    return { k: 'Intercepted call', t: s[2], src: c.src, b: c.b + '<p>Here the thread is held; declared models decide when the call completes.</p>' };
  }

  // Tree for breadcrumbs.
  function parentOf(id) {
    if (id === 'exp') return null;
    if (/^host[AB]$/.test(id)) return 'exp';
    if (/^[AB]\.proc$/.test(id)) return 'host' + id[0];
    if (THREADS[id]) return id[0] + '.proc';
    return null;
  }
  function labelOf(id) {
    if (id === 'exp') return 'Experiment';
    if (/^host[AB]$/.test(id)) return HOSTS[id.slice(4)].name;
    if (/^[AB]\.proc$/.test(id)) return HOSTS[id[0]].proc;
    if (THREADS[id]) return thrName(id);
    return id;
  }
  function thrName(id) { var n = THREADS[id].n; return /thread$/.test(n) ? n : n + ' thread'; }
  function isLevel(id) { return id === 'exp' || /^host[AB]$/.test(id) || /^[AB]\.proc$/.test(id) || !!THREADS[id]; }

  function box(id, title, sub, cls) {
    var drill = isLevel(id) && id !== 'exp';
    return '<button type="button" class="ad-box ' + (cls || '') + (drill ? ' is-drill' : '') + '" data-node="' + id + '" aria-pressed="false"' +
      (drill ? ' aria-label="' + strip(title) + ', open"' : '') + '><span class="ad-t">' + title + '</span>' + (sub ? '<span class="ad-s">' + sub + '</span>' : '') + '</button>';
  }
  function hostMini(h) {
    var thr = h === 'A' ? ['executor', 'worker', 'writer'] : ['executor', 'timer', 'receive'];
    return '<span class="ad-mini"><span>' + HOSTS[h].proc + '</span>' + thr.map(function (t) { return '<span>' + t + '</span>'; }).join('') +
      '<span class="arch-tok" aria-hidden="true">T</span><span class="m-cpu">CPU0</span><span class="m-cpu">CPU1</span></span>';
  }

  var LEVELS = {
    exp: function () {
      return '<div class="ad-exp">' +
        '<div class="ad-exp-io">' + box('cfg', 'Run configuration', 'hosts, links, plants, processes, CPU costs, seeds', 'is-doc') +
        '<span class="ad-io-arrow" aria-hidden="true">→</span></div>' +
        '<div class="ad-frame is-dev"><button type="button" class="ad-box is-ghost" data-node="dev" aria-pressed="false" style="width:auto;display:inline-block;padding:2px 8px;margin:0 0 8px;font-size:.7rem;letter-spacing:.07em;text-transform:uppercase;font-weight:600">Development machine</button>' +
          '<div class="ad-hosts">' +
            '<button type="button" class="ad-box is-host is-drill" data-node="hostA" aria-pressed="false" aria-label="Host A, sensor host, open"><span class="ad-t">Host A</span><span class="ad-s">sensor host · emulated</span>' + hostMini('A') + '</button>' +
            '<button type="button" class="ad-box ad-link" data-node="link" aria-pressed="false"><span class="ad-t">link</span><span class="ad-wire" aria-hidden="true"></span><span class="ad-s">delay, loss, queue<br>or ns-3 channel</span></button>' +
            '<button type="button" class="ad-box is-host is-drill" data-node="hostB" aria-pressed="false" aria-label="Host B, controller host, open"><span class="ad-t">Host B</span><span class="ad-s">controller host · emulated</span>' + hostMini('B') + '</button>' +
          '</div>' +
          '<div class="ad-stack" style="margin-top:8px">' +
            '<button type="button" class="ad-box is-band" data-node="queue" aria-pressed="false"><span class="ad-t" style="display:flex;align-items:center;gap:8px"><span class="ad-clock" aria-hidden="true"></span>One event queue · virtual time</span>' +
            '<span class="ad-queue" style="margin-top:6px"><span class="q">t<sub>1</sub> timer</span><span class="q is-hl">t<sub>2</sub> send</span><span class="q">t<sub>3</sub> deliver</span><span class="q">t<sub>4</sub> step</span><span class="ad-s" style="margin:0">t<sub>1</sub> &lt; t<sub>2</sub> &lt; t<sub>3</sub> &lt; t<sub>4</sub>, shared by all hosts</span></span></button>' +
            '<div class="ad-row">' + box('plant', 'Plant', 'MuJoCo, Gazebo · step h, bound g') + box('ext', 'External service', 'e.g. learned policy on a GPU') +
              box('more', '+ more emulated hosts', 'one common event order', 'is-ghost') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ad-exp-io"><span class="ad-io-arrow" aria-hidden="true">→</span>' + box('trace', 'Event trace', 'ordered, hashed · first divergence', 'is-doc is-out') + '</div>' +
        '</div>';
    },
    host: function (h) {
      var p = h + '.';
      return '<div class="ad-frame" style="border:1.6px dashed var(--a-ink)"><span class="ad-cap">' + HOSTS[h].name + ' · ' + HOSTS[h].role + ' · emulated host</span>' +
        '<div class="ad-row">' + box(p + 'proc', HOSTS[h].proc, h === 'A' ? 'node: sensor callback · executor, worker · DDS threads' : 'node: control callback · executor, timer thread · DDS threads') +
          (h === 'A' ? '' : '') + '</div>' +
        '<div class="ad-frame is-part" style="margin-top:8px">' + box(p + 'lib', 'Interposition library (RS-Emu runtime)', 'loaded into every process · intercepts POSIX library calls', 'is-band') +
          '<div class="ad-row" style="margin-top:8px;justify-content:flex-start">' +
            box(p + 'c.clock', 'clock read', '', 'is-pill ad-none') + box(p + 'c.sleep', 'sleep, timer', '', 'is-pill ad-none') +
            box(p + 'c.wait', 'wait, lock', '', 'is-pill ad-none') + box(p + 'c.send', 'send, receive', '', 'is-pill ad-none') +
            box(p + 'c.life', 'process start, exit', '', 'is-pill ad-none') +
          '</div></div>' +
        '<div class="ad-row" style="margin-top:8px;align-items:stretch">' +
          '<button type="button" class="ad-box" data-node="' + p + 'tok" aria-pressed="false" style="flex:0 0 auto;width:auto;display:flex;align-items:center;gap:8px"><span class="arch-tok" aria-hidden="true">T</span><span><span class="ad-t">token</span><span class="ad-s">one thread runs native code</span></span></button>' +
          box(p + 'rq', 'run queue', 'eligible threads') +
          '<button type="button" class="ad-box" data-node="' + p + 'cpu" aria-pressed="false"><span class="ad-t">modeled processors</span><span class="ad-mini" style="margin-top:4px"><span class="m-cpu">CPU0</span><span class="m-cpu">CPU1</span><span>charge c</span></span></button>' +
          box(p + 'clock', 'host clock', 'offset, drift') +
        '</div>' +
        '<div class="ad-row" style="margin-top:8px">' + box(p + 'sock', 'socket buffers', 'receive cost') + box(p + 'prof', 'CPU cost profile', 'measured on the represented machine') + '</div>' +
        '</div>';
    },
    proc: function (h) {
      var p = h + '.p.';
      var prog = h === 'A' ? [['exec', 'executor'], ['worker', 'worker']] : [['exec', 'executor'], ['timer', 'timer thread']];
      var mw = h === 'A' ? [['event', 'event'], ['writer', 'writer'], ['listener', 'listener']] : [['rxd', 'receive (data)'], ['rxs', 'receive (discovery)'], ['event', 'event']];
      return '<div class="ad-frame"><span class="ad-cap">' + HOSTS[h].proc + ' · ' + HOSTS[h].name + '</span>' +
        box(p + 'node', h === 'A' ? 'node: sensor callback' : 'node: control callback', 'unmodified ROS 2 code', 'is-native') +
        '<p class="ad-cap" style="margin:10px 0 6px;font-size:.7rem;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--a-muted)">Program threads</p>' +
        '<div class="ad-row">' + prog.map(function (t) { return box(p + t[0], t[1], 'program thread'); }).join('') + box(p + 'sync', 'mutex, condition variable', 'synchronization objects', 'is-ghost') + '</div>' +
        '<div class="ad-frame is-part" style="margin-top:10px"><span class="ad-cap">DDS participant (original middleware)</span>' +
          '<div class="ad-row" style="margin-bottom:8px">' + box(p + 'part', 'participant', 'discovery, acks, retransmissions') + (h === 'A' ? box('A.p.dw', 'DataWriter', 'sends samples of a topic') : box('B.p.dr', 'DataReader', 'receives samples of a topic')) + '</div>' +
          '<div class="ad-row">' + mw.map(function (t) { return box(p + t[0], t[1], 'middleware thread', 'is-mw'); }).join('') + '</div>' +
        '</div>' +
        '<div class="ad-legend"><span><i class="l-native"></i>native code</span><span><i></i>program thread</span><span><i class="l-mw"></i>middleware thread</span></div>' +
        '</div>';
    },
    thread: function (id) {
      var T = THREADS[id], h = id[0];
      var parts = T.segs.map(function (s, i) {
        var sid = 'seg:' + id + ':' + i;
        if (s[0] === 'call') return box(sid, s[2], 'intercepted · held until models decide', 'ad-seg is-pill');
        return '<button type="button" class="ad-box ad-seg is-native" data-node="' + sid + '" aria-pressed="false"><span class="ad-t">' + s[1] + '</span><span class="ad-s">' + (s[0] === 'win' ? 'yields the token only here' : 'runs natively') + '</span>' +
          '<span class="ad-tokbar"><span class="arch-tok" aria-hidden="true">T</span>holds the ' + HOSTS[h].name + ' token</span><span class="ad-foot">CPU cost c → processor service</span></button>';
      });
      return '<div class="ad-frame' + (T.mw ? '" style="border-style:dashed"' : '"') + '><span class="ad-cap">' + thrName(id) + ' · ' + T.kind + ' · ' + HOSTS[h].proc + '</span>' +
        '<div class="ad-lane" role="list">' + parts.join('<span class="ad-arrow" aria-hidden="true"></span>') + '</div>' +
        '<div class="ad-legend"><span><i class="l-native"></i>native code: decides what</span><span><i class="l-call"></i>intercepted call: models decide when</span><span><i class="l-tok"></i>token held</span></div>' +
        '<p class="ad-s" style="margin:10px 0 0;font-size:.8rem;color:var(--a-muted)">A blocked interval consumes no processor service; a modeled wake makes the thread eligible again.</p>' +
        '</div>';
    }
  };
  function levelHTML(id) {
    if (id === 'exp') return LEVELS.exp();
    if (/^host[AB]$/.test(id)) return LEVELS.host(id.slice(4));
    if (/^[AB]\.proc$/.test(id)) return LEVELS.proc(id[0]);
    if (THREADS[id]) return LEVELS.thread(id);
    return '';
  }

  function Drill(root, opts) {
    this.root = root; this.opts = opts || {};
    this.level = 'exp'; this.sel = 'exp';
    root.innerHTML =
      '<div class="arch-head"><div><h3 class="arch-title">How RS-Emu is layered</h3><p class="arch-sub">Experiment → emulated host → process → thread. Click a box; <b>open</b> goes one layer deeper.</p></div>' + ILLUS + '</div>' +
      '<div class="ad"><div class="ad-nav"><button type="button" class="arch-btn" data-act="up" aria-label="Up one layer">' + IC.up + '<span>Up</span></button>' +
      '<ol class="ad-crumbs" aria-label="Layer path"></ol><span class="ad-hint"><span class="arch-kbd">Esc</span> up a layer</span></div>' +
      '<div class="ad-canvas" role="group" aria-label="Architecture layer"></div>' +
      '<aside class="ad-detail" aria-live="polite"></aside></div>';
    this.canvas = $(root, '.ad-canvas'); this.detail = $(root, '.ad-detail'); this.crumbs = $(root, '.ad-crumbs');
    this.upBtn = $(root, '[data-act="up"]');
    var self = this;
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-node]');
      if (b && root.contains(b)) { self.activate(b.getAttribute('data-node'), b); return; }
      var c = e.target.closest('[data-crumb]');
      if (c) { self.go(c.getAttribute('data-crumb')); return; }
      if (e.target.closest('[data-act="up"]')) self.up();
    });
    root.addEventListener('keydown', function (e) {
      if ((e.key === 'Escape' || e.key === 'Backspace') && self.level !== 'exp' && !/INPUT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); self.up(true); }
    });
    this.go('exp', null, true);
  }
  Drill.prototype.activate = function (id, btn) {
    if (isLevel(id) && id !== this.level) this.go(id, btn);
    else this.select(id);
  };
  Drill.prototype.up = function (focus) {
    var p = parentOf(this.level); if (!p) return;
    var from = this.level;
    this.go(p, null);
    var b = $(this.canvas, '[data-node="' + from + '"]');
    if (b) { this.select(from, true); if (focus) b.focus(); }
  };
  Drill.prototype.go = function (id, srcBtn, initial) {
    var self = this, canvas = this.canvas;
    var from = srcBtn ? srcBtn.getBoundingClientRect() : null, cr = canvas.getBoundingClientRect();
    this.level = id;
    var lv = el('<div class="ad-level">' + levelHTML(id) + '</div>');
    canvas.innerHTML = ''; canvas.appendChild(lv);
    canvas.setAttribute('aria-label', 'Layer: ' + labelOf(id));
    if (!initial && !reduced()) {
      if (from && lv.animate) {
        var sx = Math.max(from.width / cr.width, .05), sy = Math.max(from.height / cr.height, .05);
        var an = lv.animate([{ transform: 'translate(' + (from.left - cr.left) + 'px,' + (from.top - cr.top) + 'px) scale(' + sx + ',' + sy + ')', opacity: .2 },
          { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' });
        settle(an);
      } else lv.classList.add('is-enter');
    }
    // breadcrumbs
    var path = [], n = id; while (n) { path.unshift(n); n = parentOf(n); }
    this.crumbs.innerHTML = path.map(function (p, i) {
      return i === path.length - 1 ? '<li><span aria-current="location">' + labelOf(p) + '</span></li>' : '<li><button type="button" data-crumb="' + p + '">' + labelOf(p) + '</button></li>';
    }).join('');
    this.upBtn.disabled = id === 'exp';
    this.select(id, true);
    if (!initial) {
      var first = $(canvas, '[data-node]'); if (first && srcBtn) first.focus({ preventScroll: true });
    }
    emit(this.root, 'select', { view: 'drill', id: id, path: path });
  };
  Drill.prototype.select = function (id, silent) {
    this.sel = id;
    $$(this.canvas, '[data-node]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-node') === id ? 'true' : 'false'); });
    var d = detailFor(id);
    var actions = '';
    if (isLevel(id) && id !== this.level) actions = '<div class="ad-actions"><button type="button" class="arch-btn is-primary" data-node="' + id + '">Open ' + labelOf(id) + '</button></div>';
    this.detail.innerHTML = '<div class="ad-kind">' + (d.k || '') + '</div><h4>' + d.t + '</h4>' + d.b + actions + (d.src ? '<div class="ad-src">Source: ' + d.src + '</div>' : '');
    fillMacros(this.detail, this.macros || {});
    if (!silent) emit(this.root, 'select', { view: 'drill', id: id, level: this.level });
  };
  Drill.prototype.setMacros = function (M) { this.macros = M; fillMacros(this.detail, M); };
  Drill.prototype.goto = function (id) {
    if (isLevel(id)) this.go(id);
    else { var p = /^[AB]\./.test(id) ? 'host' + id[0] : 'exp'; if (/^[AB]\.p\./.test(id)) p = id[0] + '.proc'; if (/^seg:/.test(id)) p = id.split(':')[1]; this.go(p); this.select(id); }
  };

  /* ======================================================================
   * 2. WALKTHROUGH: one publication through the token, processors, link
   * ====================================================================== */

  // Symbolic times. Numeric values only position marks on the axis; they are never displayed.
  var TV = { T1: 1, CS: .7, CR: .8, TC: 4.3, CX: .9, Dd: 1.2, Dl: 3.1, MIN: .4, MAX: 6.6 };
  var TL = { T1: 't<sub>1</sub>', T2: 't<sub>2</sub>', T3: 't<sub>3</sub>', T4: 't<sub>4</sub>', TC: 't<sub>c</sub>', T0: '0' };

  function buildSteps(cfg) {
    var D = cfg === 'long' ? TV.Dl : TV.Dd, dl = cfg === 'long' ? 'd′' : 'd';
    var T = { T1: TV.T1, T2: TV.T1 + TV.CS, TC: TV.TC };
    T.T3 = T.T2 + D; T.T4 = T.T3 + TV.CR;
    var steps = [];
    var s = {
      vt: 'T0', q: [{ k: 'T1', x: 'timer', h: 'A' }, { k: 'TC', x: 'timer', h: 'B' }],
      tok: { A: null, B: null }, th: { sA: 'blocked', rB: 'blocked', xB: 'blocked' },
      cpu: { A0: '', A1: '', B0: '', B1: '' }, pkt: 'none', sample: 'old', read: '', trace: [], blk: [], ticks: [], hl: [], fresh: []
    };
    function step(mut, n) { s = clone(s); s.hl = []; s.fresh = []; mut(s); s.n = n; steps.push(s); }
    function pop(st, k) { st.q = st.q.filter(function (e) { return e.k !== k; }); st.vt = k; if (st.ticks.indexOf(k) < 0) st.ticks.push(k); }
    function add(st, e) { st.q.push(e); st.fresh.push(e.k); }
    function tr(st, k, x, dec) { st.trace.push({ k: k, x: x, d: !!dec }); }

    step(function () {}, { k: 'Declared inputs', t: 'Every thread waits at an intercepted call',
      w: 'The run configuration declares two emulated hosts, a link with delay ' + dl + ', the CPU cost profiles, and the seeds of the models. Two timer events wait in the event queue. Every thread is blocked at an intercepted call, so nothing runs until the queue releases it.',
      y: 'Fix the inputs of a comparison: load on the development machine is not one of them.' });
    step(function (st) { pop(st, 'T1'); st.th.sA = 'eligible'; st.hl = ['q', 'hostA']; tr(st, 'T1', 'timer fires on Host A; sensor thread eligible'); },
      { k: 'One timeline', t: 'The earliest event fires at ' + TL.T1,
        w: 'Virtual time advances to ' + TL.T1 + ', the time of the earliest event in the queue. The timer wakes the sensor thread on Host A, which becomes eligible for a modeled processor.',
        y: 'Virtual time advances only through CPU costs and the declared models, never with the speed of the development machine.' });
    step(function (st) { st.tok.A = 'sA'; st.th.sA = 'running'; st.hl = ['hostA']; tr(st, 'T1', 'token of Host A → sensor thread', true); },
      { k: 'Token', t: 'Host A grants its token to the sensor thread',
        w: 'The token is the permission to run native code that one thread of a host holds at a time. The sensor thread now runs natively: it serializes the laser scan and writes it, exactly as the unmodified software would.',
        y: 'Native code decides what is computed and which bytes are sent.' });
    step(function (st) {
      st.th.sA = 'held'; st.cpu.A0 = 'c<sub>s</sub> serialize + write'; add(st, { k: 'T2', x: 'service done', h: 'A' });
      st.blk.push({ l: 'A0', a: 'T1', b: 'T2', x: 'c<sub>s</sub>' }); st.hl = ['hostA'];
      tr(st, 'T1', 'send() intercepted and held; CPU 0 serves c_s', true);
    }, { k: 'Intercepted call', t: 'send() is intercepted and held',
      w: 'The thread reaches send(), an intercepted POSIX call. The runtime holds it while modeled CPU 0 serves the CPU cost c<sub>s</sub> from the CPU cost profile, so the send takes effect at ' + TL.T2 + ' = ' + TL.T1 + ' + c<sub>s</sub>.',
      y: 'Declared models decide when each held call completes.' });
    step(function (st) {
      pop(st, 'T2'); st.th.sA = 'blocked'; st.tok.A = null; st.cpu.A0 = ''; st.pkt = 'link';
      add(st, { k: 'T3', x: 'deliver', h: 'B' }); st.blk.push({ l: 'L', a: 'T2', b: 'T3', x: dl, link: true }); st.hl = ['link', 'q'];
      tr(st, 'T2', 'send takes effect; link accepts datagram'); tr(st, 'T2', 'link: no loss (seeded draw); deliver at t2 + ' + (cfg === 'long' ? "d'" : 'd'));
    }, { k: 'Link model', t: 'The send takes effect and the link schedules delivery',
      w: 'At ' + TL.T2 + ' the link accepts the datagram and applies its declared queue capacity, bandwidth, delay, and loss, drawing from its own seeded stream. Delivery is scheduled for ' + TL.T3 + ' = ' + TL.T2 + ' + ' + dl + ' and enters the event queue of Host B. The sensor thread returns to a blocking wait and releases the token.',
      y: 'Computation and communication share one event queue, because each decides the timing of the other.' });

    function deliver(late) {
      step(function (st) {
        pop(st, 'T3'); st.pkt = 'buffer'; st.tok.B = 'rB'; st.th.rB = 'running'; st.cpu.B0 = 'c<sub>r</sub> deserialize + notify';
        add(st, { k: 'T4', x: 'service done', h: 'B' }); st.blk.push({ l: 'B0', a: 'T3', b: 'T4', x: 'c<sub>r</sub>' }); st.hl = ['hostB', 'sock'];
        tr(st, 'T3', 'delivery enters Host B; receive thread ready'); tr(st, 'T3', 'token of Host B → receive thread; CPU 0 serves c_r', true);
      }, { k: 'Delivery', t: 'Delivery at ' + TL.T3 + ' wakes the receive thread',
        w: 'Virtual time reaches ' + TL.T3 + '. The datagram enters the socket buffers of Host B and makes the DDS receive thread ready. Host B grants it the token, and it deserializes the sample natively while CPU 0 serves its receive cost c<sub>r</sub>.' + (late ? ' The control callback of this period has already run.' : ''),
        y: 'Reception is work on the receiving host: socket buffers, kernel receive processing, and middleware reception consume modeled memory and processor service.' });
      step(function (st) {
        pop(st, 'T4'); st.pkt = 'none'; st.sample = 'new'; st.tok.B = null; st.th.rB = 'blocked'; st.cpu.B0 = ''; st.hl = ['reader'];
        tr(st, 'T4', 'receive service done; new sample in DataReader');
      }, { k: 'Service completes', t: 'The new sample is ready at ' + TL.T4,
        w: 'Receive service completes at ' + TL.T4 + ' = ' + TL.T3 + ' + c<sub>r</sub>. The sample is now available in the DataReader' + (late ? ', one timer period too late for the callback that already ran.' : ', and the receive thread blocks again at its intercepted receive call.'),
        y: 'A delivered packet makes a receive thread ready, and the service of that thread decides when the data can be read.' });
    }
    function callback(fresh) {
      step(function (st) {
        pop(st, 'TC'); st.tok.B = 'xB'; st.th.xB = 'running'; st.read = st.sample; st.cpu.B1 = 'c<sub>x</sub> take + callback';
        st.blk.push({ l: 'B1', a: 'TC', b: 'TCX', x: 'c<sub>x</sub>' }); st.hl = ['hostB', 'reader'];
        tr(st, 'TC', 'timer fires on Host B; executor eligible'); tr(st, 'TC', 'token of Host B → executor; CPU 1 serves c_x', true);
        tr(st, 'TC', 'control callback reads ' + st.sample + ' sample');
      }, { k: 'Control callback', t: 'The control timer fires at ' + TL.TC + ' and the callback reads the ' + (fresh ? 'new' : 'old') + ' sample',
        w: fresh ? 'At ' + TL.TC + ' the timer wakes the executor thread. It takes the token and runs take + control callback natively. It reads the <b>new</b> sample, because receive service completed at ' + TL.T4 + ', before ' + TL.TC + '. CPU 1 serves its cost c<sub>x</sub>.'
          : 'With the longer declared delay ' + dl + ', the datagram is still on the link at ' + TL.TC + '. The executor thread takes the token of Host B, and its control callback reads the <b>old</b> sample. CPU 1 serves its cost c<sub>x</sub>.',
        y: fresh ? 'Which sample the controller reads follows from the declared models, not from the development machine.'
          : 'Only the link delay changed. Processor resources, CPU costs, and timer inputs stay fixed, so the changed outcome is the effect of the delay.' });
    }
    if (cfg === 'long') { callback(false); deliver(true); } else { deliver(false); callback(true); }
    step(function (st) { st.tok.B = null; st.th.xB = 'blocked'; st.cpu.B1 = ''; st.final = true; st.hl = ['trace']; st.vt = 'END'; },
      { k: 'Recorded', t: 'The run is an event trace',
        w: 'Every model decision and intercepted event is recorded with its order and virtual time. The trace hash summarizes the sequence; the decision hash summarizes only the scheduling decisions. The same run configuration gives equal hashes on every run.',
        y: 'Switch the link delay and replay: the two traces share a prefix, and the comparison marks their first divergence, where the changed input first alters execution.' });
    steps.T = T; steps.dl = dl;
    return steps;
  }

  function fnv(str, seed) { var h = seed >>> 0; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function fpBars(str) {
    if (!str) return '<i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>';
    var a = fnv(str, 2166136261), b = fnv(str, 0x9e3779b9), out = '';
    for (var i = 0; i < 16; i++) {
      var nib = ((i < 8 ? a : b) >>> ((i % 8) * 4)) & 15;
      out += '<i style="background:color-mix(in srgb,var(--a-acc) ' + (12 + nib * 5.5) + '%,var(--a-bg))"></i>';
    }
    return out;
  }
  function traceKey(e) { return e.k + '|' + e.x; }

  function Walk(root, opts) {
    this.root = root; this.opts = opts || {};
    this.cfg = 'short'; this.i = 0; this.timer = null; this.runs = { short: 0, long: 0 };
    this.steps = { short: buildSteps('short'), long: buildSteps('long') };
    var trS = this.steps.short[this.steps.short.length - 1].trace, trL = this.steps.long[this.steps.long.length - 1].trace, k = 0;
    while (k < trS.length && k < trL.length && traceKey(trS[k]) === traceKey(trL[k])) k++;
    this.divIdx = k;
    root.classList.add('aw'); root.tabIndex = 0;
    root.setAttribute('aria-roledescription', 'step-by-step animation');
    root.setAttribute('aria-label', 'Walkthrough: one sensor publication under RS-Emu. Use left and right arrows to step, space to play or pause.');
    root.innerHTML =
      '<div class="arch-head"><div><h3 class="arch-title">One publication, step by step</h3><p class="arch-sub">A laser scan from a sensor thread on Host A to a control callback on Host B over a declared link.</p></div>' + ILLUS + '</div>' +
      '<div class="aw-top"><div class="aw-vt">virtual time <b data-r="vt">0</b></div><div class="aw-vt" style="color:var(--a-muted);font-size:.8rem" data-r="count"></div>' +
        '<div class="aw-cfg"><span class="aw-cfg-l" id="awcfg">Declared link delay</span><span class="arch-seg" role="group" aria-labelledby="awcfg">' +
        '<button type="button" class="arch-btn" data-cfg="short" aria-pressed="true">d (shorter)</button><button type="button" class="arch-btn" data-cfg="long" aria-pressed="false">d′ (longer)</button></span></div></div>' +
      '<div class="aw-queue" data-r="queue" aria-label="Event queue"></div>' +
      '<div class="aw-stage" data-r="stage">' +
        '<div class="aw-host" data-hl="hostA"><div class="aw-host-h"><b>Host A</b><span>sensor host</span></div>' +
          '<div class="aw-thr" data-th="sA"><span class="aw-slot"></span><span class="n">sensor thread<small>program thread · CPU 0</small></span><span class="aw-state">blocked</span></div>' +
          '<div class="aw-cpus"><div class="aw-cpu" data-cpu="A0">CPU 0<span>idle</span><i></i></div><div class="aw-cpu" data-cpu="A1">CPU 1<span>idle</span><i></i></div></div>' +
          '<div class="aw-aux"><div class="aw-box" data-tokhome="A"><span class="aw-slot" style="width:22px;height:22px"></span>token free</div></div>' +
        '</div>' +
        '<div class="aw-link" data-hl="link"><b>link model</b><small>queue, bandwidth, delay <span data-r="dl">d</span>, loss · seeded stream</small><div class="aw-track"><span class="aw-pkt" data-r="pkt"></span></div><small>delivery enters the event queue of Host B</small></div>' +
        '<div class="aw-host" data-hl="hostB"><div class="aw-host-h"><b>Host B</b><span>controller host</span></div>' +
          '<div class="aw-thr is-mw" data-th="rB"><span class="aw-slot"></span><span class="n">receive thread<small>DDS middleware · CPU 0</small></span><span class="aw-state">blocked</span></div>' +
          '<div class="aw-thr" data-th="xB"><span class="aw-slot"></span><span class="n">executor thread<small>control callback · CPU 1</small></span><span class="aw-state">blocked</span></div>' +
          '<div class="aw-cpus"><div class="aw-cpu" data-cpu="B0">CPU 0<span>idle</span><i></i></div><div class="aw-cpu" data-cpu="B1">CPU 1<span>idle</span><i></i></div></div>' +
          '<div class="aw-aux"><div class="aw-box" data-hl="sock"><span class="aw-pkt-dock" data-r="dock"></span>socket buffers</div><div class="aw-box" data-hl="reader">DataReader <span class="aw-sample" data-r="sample">old</span></div>' +
          '<div class="aw-box" data-tokhome="B"><span class="aw-slot"></span>token free</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="aw-lanes" aria-hidden="true"><div class="aw-lanes-h"><span>Modeled service and delivery on one virtual-time axis</span></div>' +
        ['A0|<b>Host A</b> sensor thread · CPU 0', 'L|<b>link</b> delivery', 'B0|<b>Host B</b> receive thread · CPU 0', 'B1|<b>Host B</b> executor · CPU 1'].map(function (r) {
          var p = r.split('|'); return '<div class="aw-lrow"><span class="ll">' + p[1] + '</span><div class="aw-ltrack" data-lane="' + p[0] + '"><span class="aw-now"></span></div></div>';
        }).join('') +
        '<div class="aw-axis" data-r="axis"><span class="aw-now" style="top:0;height:10px"></span><span class="aw-axis-l">virtual time →</span></div></div>' +
      '<div class="aw-lower"><div class="aw-narr" aria-live="polite" data-r="narr"></div>' +
        '<div class="aw-trace" data-hl="trace"><div class="aw-trace-h"><span>Event trace</span><span data-r="tcount"></span></div><ol data-r="trace"></ol>' +
        '<div class="aw-hash"><span>trace hash</span><span class="aw-fp" data-r="fpT"></span><span>decision hash</span><span class="aw-fp" data-r="fpD"></span></div>' +
        '<p class="ad-s" style="margin:6px 0 0;font-size:.7rem;color:var(--a-muted)" data-r="runs"></p></div></div>' +
      '<div class="aw-ctrl"><button type="button" class="arch-btn" data-act="restart" aria-label="Restart">' + IC.restart + '</button>' +
        '<button type="button" class="arch-btn" data-act="prev" aria-label="Previous step">' + IC.prev + '</button>' +
        '<button type="button" class="arch-btn is-primary" data-act="play" aria-label="Play">' + IC.play + '<span>Play</span></button>' +
        '<button type="button" class="arch-btn" data-act="next" aria-label="Next step">' + IC.next + '</button>' +
        '<div class="aw-prog" data-r="prog" role="group" aria-label="Steps"></div>' +
        '<span class="aw-keys"><span class="arch-kbd">←</span> <span class="arch-kbd">→</span> step · <span class="arch-kbd">Space</span> play</span></div>' +
      '<details class="aw-all"' + (reduced() ? ' open' : '') + '><summary>All steps as text</summary><ol data-r="all"></ol></details>';
    this.r = {}; var self = this;
    $$(root, '[data-r]').forEach(function (n) { self.r[n.getAttribute('data-r')] = n; });
    this.tokens = { A: el('<span class="arch-tok" aria-hidden="true">T</span>'), B: el('<span class="arch-tok" aria-hidden="true">T</span>') };
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || !root.contains(b)) return;
      var a = b.getAttribute('data-act'), c = b.getAttribute('data-cfg'), g = b.getAttribute('data-go');
      if (a === 'restart') { self.stop(); self.show(0); }
      else if (a === 'prev') { self.stop(); self.show(self.i - 1); }
      else if (a === 'next') { self.stop(); self.show(self.i + 1); }
      else if (a === 'play') self.toggle();
      else if (c) self.setCfg(c);
      else if (g != null) { self.stop(); self.show(+g); }
    });
    root.addEventListener('keydown', function (e) {
      if (e.target.closest && e.target.closest('summary')) return;
      var k = e.key;
      if (k === 'ArrowRight') { self.stop(); self.show(self.i + 1); }
      else if (k === 'ArrowLeft') { self.stop(); self.show(self.i - 1); }
      else if (k === 'Home') { self.stop(); self.show(0); }
      else if (k === 'End') { self.stop(); self.show(self.cur().length - 1); }
      else if ((k === ' ' || k === 'k') && (e.target === root)) self.toggle();
      else return;
      e.preventDefault();
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { es.forEach(function (x) { if (!x.isIntersecting) self.stop(); }); }, { threshold: 0 }).observe(root);
    }
    this.renderAll(); this.renderProg(); this.show(0, true);
  }
  Walk.prototype.cur = function () { return this.steps[this.cfg]; };
  Walk.prototype.pos = function (k) {
    var T = this.cur().T, v;
    if (k === 'T0') v = TV.MIN; else if (k === 'END') v = TV.MAX; else if (k === 'TCX') v = TV.TC + TV.CX; else v = T[k];
    return Math.max(0, Math.min(100, (v - TV.MIN) / (TV.MAX - TV.MIN) * 100));
  };
  Walk.prototype.setCfg = function (c) {
    if (c === this.cfg) return;
    this.stop(); this.cfg = c;
    $$(this.root, '[data-cfg]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-cfg') === c ? 'true' : 'false'); });
    this.r.dl.textContent = this.cur().dl;
    $$(this.root, '.aw-ltrack .aw-blk').forEach(function (b) { b.remove(); });
    this.r.axis.querySelectorAll('.aw-tick').forEach(function (t) { t.remove(); });
    this.renderAll(); this.renderProg(); this.show(0, true);
    emit(this.root, 'step', { view: 'walk', index: 0, total: this.cur().length, config: c });
  };
  Walk.prototype.toggle = function () { if (this.timer) this.stop(); else this.play(); };
  Walk.prototype.play = function () {
    var self = this;
    if (this.i >= this.cur().length - 1) this.show(0);
    var b = $(this.root, '[data-act="play"]'); b.innerHTML = IC.pause + '<span>Pause</span>'; b.setAttribute('aria-label', 'Pause');
    this.timer = setInterval(function () {
      if (self.i >= self.cur().length - 1) { self.stop(); return; }
      self.show(self.i + 1);
    }, reduced() ? 4200 : 3400);
  };
  Walk.prototype.stop = function () {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    var b = $(this.root, '[data-act="play"]'); if (b) { b.innerHTML = IC.play + '<span>Play</span>'; b.setAttribute('aria-label', 'Play'); }
  };
  Walk.prototype.renderProg = function () {
    var n = this.cur().length, h = '';
    for (var i = 0; i < n; i++) h += '<button type="button" data-go="' + i + '" aria-label="Step ' + (i + 1) + ': ' + strip(this.cur()[i].n.t) + '"></button>';
    this.r.prog.innerHTML = h;
  };
  Walk.prototype.renderAll = function () {
    this.r.all.innerHTML = this.cur().map(function (s) { return '<li><b>' + s.n.k + ': ' + s.n.t + '</b>' + s.n.w + ' <span style="color:var(--a-muted)">' + s.n.y + '</span></li>'; }).join('');
  };
  Walk.prototype.flip = function (node, newParent) {
    var first = node.isConnected ? node.getBoundingClientRect() : null;
    newParent.appendChild(node);
    if (!first || reduced() || !node.animate) return;
    var last = node.getBoundingClientRect(), dx = first.left - last.left, dy = first.top - last.top;
    if (Math.abs(dx) + Math.abs(dy) < 1) return;
    settle(node.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.4,0,.2,1)' }));
  };
  Walk.prototype.show = function (i, initial) {
    var steps = this.cur(); i = Math.max(0, Math.min(steps.length - 1, i));
    var prev = this.i, s = steps[i], self = this, root = this.root, back = i < prev;
    this.i = i;
    // virtual time
    this.r.vt.innerHTML = s.vt === 'T0' ? '0' : s.vt === 'END' ? 'end' : TL[s.vt];
    this.r.count.textContent = 'step ' + (i + 1) + ' of ' + steps.length;
    // queue
    var q = s.q.slice().sort(function (a, b) { return steps.T[a.k] - steps.T[b.k]; });
    this.r.queue.innerHTML = '<span class="aw-queue-l">Event queue</span>' + (q.length ? q.map(function (e, j) {
      return '<span class="aw-q' + (j === 0 ? ' is-head' : '') + (!back && s.fresh.indexOf(e.k) >= 0 ? ' is-new' : '') + '"><b>' + TL[e.k] + '</b>' + e.x + '<span class="h">Host ' + e.h + '</span></span>';
    }).join('') : '<span class="aw-q-empty">empty</span>') +
      '<span class="aw-q-empty" style="margin-left:auto">ordered by virtual time</span>';
    // threads
    var names = { blocked: 'blocked', eligible: 'eligible', running: 'running', held: 'held' };
    $$(root, '[data-th]').forEach(function (r) {
      var st = s.th[r.getAttribute('data-th')], badge = $(r, '.aw-state');
      badge.className = 'aw-state s-' + st; badge.textContent = names[st];
      r.classList.toggle('is-running', st === 'running' || st === 'held');
    });
    ['A', 'B'].forEach(function (h) {
      var holder = s.tok[h], tgt = holder ? $(root, '[data-th="' + holder + '"] .aw-slot') : $(root, '[data-tokhome="' + h + '"] .aw-slot');
      var home = $(root, '[data-tokhome="' + h + '"]');
      home.lastChild.textContent = holder ? 'token in use' : 'token free';
      if (initial) tgt.appendChild(self.tokens[h]); else self.flip(self.tokens[h], tgt);
    });
    // cpus
    Object.keys(s.cpu).forEach(function (c) {
      var n = $(root, '[data-cpu="' + c + '"]'); n.classList.toggle('is-busy', !!s.cpu[c]);
      $(n, 'span').innerHTML = s.cpu[c] || 'idle';
    });
    // packet
    var pk = this.r.pkt, oldPkt = prev !== i && steps[prev] ? steps[prev].pkt : 'none';
    if (s.pkt === 'link') {
      var T = steps.T, now = s.vt === 'T2' ? T.T2 : (s.vt === 'TC' ? T.TC : T.T2);
      var f = Math.max(0, Math.min(1, (now - T.T2) / (T.T3 - T.T2)));
      pk.classList.add('is-on'); pk.style.left = (4 + f * 92) + '%';
    } else { pk.classList.remove('is-on'); pk.style.left = s.pkt === 'buffer' ? '100%' : '0%'; }
    this.r.dock.style.background = s.pkt === 'buffer' ? 'var(--a-acc)' : '';
    this.r.dock.style.borderStyle = s.pkt === 'buffer' ? 'solid' : '';
    if (!initial && !back && oldPkt === 'link' && s.pkt === 'buffer') this.fly(pk, this.r.dock);
    // sample
    this.r.sample.textContent = s.sample; this.r.sample.classList.toggle('is-new', s.sample === 'new');
    // highlights
    $$(root, '[data-hl]').forEach(function (n) { n.classList.toggle('is-hl', s.hl.indexOf(n.getAttribute('data-hl')) >= 0); });
    $(root, '.aw-queue').style.borderColor = s.hl.indexOf('q') >= 0 ? 'var(--a-acc)' : '';
    // lanes
    $$(root, '.aw-ltrack').forEach(function (tk) {
      var lane = tk.getAttribute('data-lane'), want = s.blk.filter(function (b) { return b.l === lane; });
      var have = $$(tk, '.aw-blk');
      if (have.length !== want.length) {
        have.forEach(function (b) { b.remove(); });
        want.forEach(function (b, j) {
          var a = self.pos(b.a), z = self.pos(b.b);
          var n = el('<span class="aw-blk' + (b.link ? ' is-link' : '') + '" style="left:' + a + '%;width:' + (z - a) + '%"><span>' + b.x + '</span></span>');
          if (back || initial) n.style.animation = 'none';
          tk.appendChild(n);
        });
      }
    });
    var nowPos = this.pos(s.vt);
    $$(root, '.aw-now').forEach(function (n) { n.style.left = nowPos + '%'; n.style.opacity = s.vt === 'T0' ? '.35' : '1'; });
    var ax = this.r.axis, haveT = $$(ax, '.aw-tick');
    if (haveT.length !== s.ticks.length) {
      haveT.forEach(function (t) { t.remove(); });
      s.ticks.forEach(function (k) { var t = el('<span class="aw-tick" style="left:' + self.pos(k) + '%">' + TL[k] + '</span>'); if (back || initial) t.style.animation = 'none'; ax.appendChild(t); });
    }
    // narration
    this.r.narr.innerHTML = '<div class="k">Step ' + (i + 1) + ' · ' + s.n.k + '</div><h4>' + s.n.t + '</h4><p>' + s.n.w + '</p><p class="why">' + s.n.y + '</p>';
    // trace
    var div = s.final ? this.divIdx : -1;
    this.r.trace.innerHTML = s.trace.map(function (e, j) {
      return '<li class="' + (e.d ? 'is-dec' : '') + (j === div ? ' is-div' : '') + '"' + (j < (steps[prev] && !back ? steps[prev].trace.length : s.trace.length) ? ' style="animation:none"' : '') + '><span class="t">' + TL[e.k] + '</span><span class="x">' + e.x.replace(/_(\w)/g, '<sub>$1</sub>').replace(/t(\d)/g, 't<sub>$1</sub>') + '</span></li>';
    }).join('');
    this.r.trace.scrollTop = this.r.trace.scrollHeight;
    this.r.tcount.textContent = s.trace.length ? s.trace.length + ' events' : 'no events yet';
    var all = s.trace.map(traceKey).join('\n'), dec = s.trace.filter(function (e) { return e.d; }).map(traceKey).join('\n');
    this.r.fpT.innerHTML = fpBars(all); this.r.fpD.innerHTML = fpBars(dec);
    if (s.final && !initial && prev !== i) this.runs[this.cfg]++;
    var other = this.cfg === 'short' ? 'long' : 'short';
    this.r.runs.innerHTML = s.final
      ? 'Runs of this configuration: ' + Math.max(1, this.runs[this.cfg]) + ', all with these hashes. Against the run with link delay ' + (other === 'long' ? 'd\u2032' : 'd') + ', the first divergence is event ' + (this.divIdx + 1) + '.'
      : 'Hashes summarize the trace so far.';
    // progress
    $$(this.r.prog, 'button').forEach(function (b, j) { b.classList.toggle('is-done', j < i); if (j === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    $(root, '[data-act="prev"]').disabled = i === 0;
    $(root, '[data-act="next"]').disabled = i === steps.length - 1;
    if (!initial) emit(root, 'step', { view: 'walk', index: i, total: steps.length, config: this.cfg, title: strip(s.n.t) });
  };
  Walk.prototype.fly = function (from, to) {
    if (reduced()) return;
    var host = this.r.stage, hr = host.getBoundingClientRect();
    var a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    if (!a.width && !a.height) { var tr = $(this.root, '.aw-track').getBoundingClientRect(); a = { left: tr.right - 14, top: tr.top, width: 14, height: 10 }; }
    host.style.position = 'relative';
    var f = el('<span class="aw-fly"></span>');
    f.style.cssText = 'left:' + (a.left - hr.left) + 'px;top:' + (a.top - hr.top) + 'px;width:14px;height:10px;border-radius:2px';
    host.appendChild(f);
    if (!f.animate) { f.remove(); return; }
    var an = f.animate([{ transform: 'none' }, { transform: 'translate(' + (b.left - a.left) + 'px,' + (b.top - a.top) + 'px)' }], { duration: 650, easing: 'cubic-bezier(.4,0,.2,1)' });
    an.onfinish = function () { f.remove(); };
    setTimeout(function () { if (f.isConnected) f.remove(); }, 900);
  };

  /* ======================================================================
   * 3. EXECUTION GAP: same code, different interleavings vs one controlled order
   * ====================================================================== */
  function Gap(root) {
    this.root = root; this.delay = 'long'; this.round = 0;
    // receive service start, as a fraction of the track; the timer read sits at TM.
    this.TM = .62; this.W = .22;
    this.native = [.43, .30, .47, .52];  // run 1..4: old, new, old, old (as in the manuscript figure)
    root.innerHTML =
      '<div class="arch-head"><div><h3 class="arch-title">The execution gap</h3><p class="arch-sub">Same code and inputs, four runs each. Which sample does the control callback read at its timer?</p></div>' + ILLUS + '</div>' +
      '<div class="ag-grid">' +
        '<div class="ag-panel"><div class="ag-ph"><b>Native on a development machine</b><span>its scheduler decides</span></div><div data-r="nat"></div><p class="ag-sub">The development machine schedules both the ready receive thread and the controller timer, so their order can change from run to run.</p></div>' +
        '<div class="ag-panel is-emu"><div class="ag-ph"><b>Under RS-Emu</b><span>declared models decide</span></div><div data-r="emu"></div>' +
          '<p class="ag-sub" id="agd">Declared link delay</p><span class="arch-seg" role="group" aria-labelledby="agd"><button type="button" class="arch-btn" data-d="long" aria-pressed="true">d′ (longer)</button><button type="button" class="arch-btn" data-d="short" aria-pressed="false">only shortened to d</button></span></div>' +
      '</div>' +
      '<div class="ag-legend"><span><i></i>receive thread: deserialize + notify</span><span><i class="l-tm"></i>controller timer reads the DataReader</span><span><span class="aw-sample">old</span> / <span class="aw-sample is-new">new</span> sample read</span></div>' +
      '<div class="ag-foot"><p class="ag-note">On the development machine, a ready receive thread can run before or after the controller timer, so equal inputs leave the order free to vary. Under RS-Emu every run takes the order that the declared models decide, and changing only the link delay changes every run the same way.</p>' +
        '<button type="button" class="arch-btn" data-act="rerun">' + IC.restart + '<span>Run four more times</span></button></div>' +
      '<p class="arch-sr" aria-live="polite" data-r="live"></p>';
    this.nat = $(root, '[data-r="nat"]'); this.emu = $(root, '[data-r="emu"]'); this.live = $(root, '[data-r="live"]');
    var self = this;
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.getAttribute('data-act') === 'rerun') self.rerun();
      var d = b.getAttribute('data-d');
      if (d) { self.delay = d; $$(root, '[data-d]').forEach(function (x) { x.setAttribute('aria-pressed', x.getAttribute('data-d') === d ? 'true' : 'false'); }); self.render(); }
    });
    this.render(true);
  }
  Gap.prototype.rows = function (box, starts, base) {
    var self = this, html = '';
    var existing = $$(box, '.ag-run:not(.ag-hdr)');
    if (existing.length === starts.length) {
      starts.forEach(function (x, j) {
        var r = existing[j], rx = $(r, '.ag-rx'), out = $(r, '.ag-out'), isNew = x + self.W <= self.TM;
        rx.style.left = (x * 100) + '%'; out.textContent = isNew ? 'new' : 'old'; out.classList.toggle('is-new', isNew);
        $(r, '.ag-rl').textContent = 'run ' + (base + j + 1);
        r.setAttribute('aria-label', 'run ' + (base + j + 1) + ': callback reads ' + (isNew ? 'new' : 'old') + ' sample');
      });
      return;
    }
    html = '<div class="ag-run ag-hdr" aria-hidden="true"><span></span><div class="ag-tr is-hdr"><span class="ag-tm-l" style="left:' + (self.TM * 100) + '%">controller timer</span></div><span class="ag-rl" style="text-align:center">reads</span></div>';
    starts.forEach(function (x, j) {
      var isNew = x + self.W <= self.TM;
      html += '<div class="ag-run" role="img" aria-label="run ' + (base + j + 1) + ': callback reads ' + (isNew ? 'new' : 'old') + ' sample"><span class="ag-rl">run ' + (base + j + 1) + '</span>' +
        '<div class="ag-tr" aria-hidden="true"><span class="ag-rx" style="left:' + (x * 100) + '%;width:' + (self.W * 100) + '%">receive</span><span class="ag-tm" style="left:' + (self.TM * 100) + '%"></span></div>' +
        '<span class="ag-out' + (isNew ? ' is-new' : '') + '" aria-hidden="true">' + (isNew ? 'new' : 'old') + '</span></div>';
    });
    box.innerHTML = html;
  };
  Gap.prototype.render = function () {
    var base = this.round * 4;
    this.rows(this.nat, this.native, base);
    var e = this.delay === 'long' ? .52 : .27;
    this.rows(this.emu, [e, e, e, e], base);
  };
  Gap.prototype.rerun = function () {
    this.round++;
    // Native interleavings vary from run to run (illustrative draw).
    var n = [], self = this;
    for (var i = 0; i < 4; i++) n.push(.24 + Math.random() * .34);
    if (n.every(function (x) { return x + self.W <= self.TM; }) || n.every(function (x) { return x + self.W > self.TM; })) n[Math.floor(Math.random() * 4)] = n[0] + self.W <= self.TM ? .5 : .3;
    this.native = n;
    this.render();
    var newN = n.filter(function (x) { return x + self.W <= self.TM; }).length;
    this.live.textContent = 'Native: ' + newN + ' of 4 runs read the new sample. RS-Emu: all 4 runs read the ' + (this.delay === 'long' ? 'old' : 'new') + ' sample.';
    if (!reduced()) $$(this.emu, '.ag-out').forEach(function (o) { o.animate && o.animate([{ opacity: .3 }, { opacity: 1 }], { duration: 400 }); });
  };

  /* ======================================================================
   * mounting
   * ====================================================================== */
  function macrosUrl(node) {
    var a = node.getAttribute('data-macros');
    if (a) return a;
    return SITE_ROOT ? new URL('data/macros.json', SITE_ROOT).href : null;
  }
  function mount(node, opts) {
    if (!node || node.__arch) return node && node.__arch;
    opts = opts || {};
    var kind = node.getAttribute('data-mount');
    var view = opts.view || node.getAttribute('data-view') || (kind === 'arch-gap' ? 'gap' : 'full');
    node.classList.add('arch');
    if (opts.ctx) node.classList.add('arch--embed');
    if (reduced()) node.classList.add('is-static');
    var api = { view: view };
    node.innerHTML = '';
    if (view === 'gap') {
      var g = el('<section class="arch-block" aria-label="Execution gap, illustrative"></section>'); node.appendChild(g); api.gap = new Gap(g);
    } else {
      if (view === 'full' || view === 'drill') { var d = el('<section class="arch-block" aria-label="Layered architecture, illustrative"></section>'); node.appendChild(d); api.drill = new Drill(d); }
      if (view === 'full' || view === 'walk') { var w = el('<section class="arch-block" aria-label="Walkthrough, illustrative"></section>'); node.appendChild(w); api.walk = new Walk(w); }
      if (api.drill) {
        if (opts.ctx && opts.ctx.macro) {
          var M = {};
          ['GalleryHosts', 'ConcKMax'].forEach(function (k) { var m = opts.ctx.macro(k); if (m) M[k] = String(m.text != null ? m.text : m.value); });
          api.drill.setMacros(M);
        } else loadMacros(macrosUrl(node)).then(function (M) { api.drill.setMacros(M); });
      }
    }
    node.__arch = api;
    emit(node, 'ready', { view: view });
    return api;
  }
  function mountAll(root) {
    $$(root || document, '[data-mount="arch"],[data-mount="arch-gap"]').forEach(function (n) { mount(n); });
  }
  function goto(view, target) {
    $$(document, '[data-mount="arch"]').forEach(function (n) {
      var a = n.__arch; if (!a) return;
      if (view === 'drill' && a.drill && target) a.drill.goto(target);
      if (view === 'walk' && a.walk) { a.walk.stop(); a.walk.show(+target || 0); }
    });
  }
  document.addEventListener('arch:goto', function (e) { var d = e.detail || {}; goto(d.view, d.id != null ? d.id : d.step); });
  if (RMQ.addEventListener) RMQ.addEventListener('change', function () { $$(document, '.arch').forEach(function (n) { n.classList.toggle('is-static', reduced()); }); });

  window.RSEmuArch = { mount: mount, mountAll: mountAll, goto: goto, version: '1' };

  var VIEWS = [['arch', 'drill'], ['arch:principle', 'walk'], ['arch:layers', 'gap'],
    ['arch:drill', 'drill'], ['arch:walk', 'walk'], ['arch:gap', 'gap'], ['arch:full', 'full']];
  function factory(view) {
    return function (node, ctx) { node.__arch = null; return mount(node, { view: view, ctx: ctx || {} }); };
  }
  if (window.RSEmu && typeof window.RSEmu.register === 'function') {
    VIEWS.forEach(function (v) { window.RSEmu.register(v[0], factory(v[1])); });
  } else if (window.RSEmuQueue && typeof window.RSEmuQueue.push === 'function') {
    VIEWS.forEach(function (v) { window.RSEmuQueue.push([v[0], factory(v[1])]); });
  } else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { if (!window.RSEmu) mountAll(); });
  else mountAll();
})();
