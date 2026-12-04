// SPDX-License-Identifier: Apache-2.0
// A recorded-run companion to the Studio deployment designer.
import {createReplay, classifyPending, missionAt, goalProgressAt, eventKind, eventName, eventTime, formatNs, ns} from './replay.js';
import {RecordedScene, sceneAt} from './scene.js';

const node = (tag, className = '', text) => {
  const element = document.createElement(tag); element.className = className;
  if (text !== undefined) element.textContent = text; return element;
};
const unique = values => [...new Set(values.filter(value => value !== undefined && value !== null))];
const display = value => value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const labelFor = (key, value) => key === 'delay_ms' ? `${value} ms` : key === 'loss_pct' ? `${value}%` : key === 'robots' ? `${value} robot${Number(value) === 1 ? '' : 's'}` : String(value).replace(/[_-]/g,' ');
const option = (value, text) => {const item = node('option','',text); item.value = value; return item;};
const messageId = message => `Message ${message?.id ?? '—'}`;
const classes = {send:'send',enqueue:'send',deliver:'deliver',delivery:'deliver',receive:'deliver',drop:'drop',read:'read',stale_read:'read',token:'token'};
const kindClass = event => classes[eventKind(event)] || 'other';

function safeURL(file, base) {
  const result = new URL(file, base);
  if (result.origin !== location.origin || !['http:','https:'].includes(result.protocol)) throw Error('Run data must be served with this site.');
  return result;
}
async function fetchJSON(url, signal) {
  const response = await fetch(url, {signal});
  if (!response.ok) throw Error(`The recorded run could not be loaded (${response.status}).`);
  return response.json();
}
export async function mount(element, options = {}) {
  const base = new URL(options.dataBase || '../data/playground/', import.meta.url);
  const root = node('section','rs-play'); root.setAttribute('aria-label','RS-Emu Studio recorded playground'); root.tabIndex = 0;
  element.replaceChildren(root);
  root.innerHTML = `<header class="rs-play-header"><div class="rs-play-brand"><span class="rs-play-mark" aria-hidden="true">▥</span><strong>RS-Emu Studio</strong><span class="rs-play-kicker">PLAYGROUND</span></div><span class="rs-play-recorded"><span aria-hidden="true">●</span> Replays recorded RS-Emu runs</span></header>
    <div class="rs-play-intro"><div><p class="rs-play-eyebrow">DEPLOY → STEP → INSPECT</p><h2>Follow the execution.</h2><p>Place programs on hosts, choose a recorded network, then move through the run one event at a time.</p></div><p class="rs-play-explainer">Every step comes from a recorded RS-Emu trace. Your browser replays the selected recording.</p></div>
    <nav class="rs-play-scenario-tabs" aria-label="Recorded scenarios"></nav><div class="rs-play-notice" role="status" aria-live="polite">Loading recorded configurations…</div>
    <div class="rs-play-workspace" hidden>
      <aside class="rs-play-designer"><div class="rs-play-panel-title"><span>DEPLOYMENT</span><span class="rs-play-chip">RECORDED CHOICES</span></div><div class="rs-play-fields"></div><div class="rs-play-selection"></div><div class="rs-play-how"><strong>Try this</strong><p>Step a message into the link. Keep stepping until its recorded delivery. Change the delay and compare its age.</p></div></aside>
      <div class="rs-play-main"><div class="rs-play-clockbar"><div><span class="rs-play-label">ONE VIRTUAL CLOCK</span><output class="rs-play-clock">—</output><output class="rs-play-clock-exact">—</output></div><div class="rs-play-clock-event"><span class="rs-play-label">RECORDED EVENT</span><output class="rs-play-counter">—</output></div><div class="rs-play-mode">PAUSED</div></div>
      <div class="rs-play-transport"><button type="button" data-action="start" aria-label="Return to before the first event" title="Return to start">↤</button><button type="button" data-action="back" aria-label="Previous event" title="Previous event (Left arrow)">← <span>Back</span></button><button type="button" class="rs-play-primary" data-action="play" aria-label="Play recorded events">▶ <span>Play</span></button><button type="button" data-action="next" aria-label="Next event" title="Next event (Right arrow)"><span>Step</span> →</button><label class="rs-play-speed">Speed<select aria-label="Playback speed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></label><div class="rs-play-jump-control"><select aria-label="Jump target"><option value="any">Any network event</option><option value="send">Send</option><option value="deliver">Delivery</option><option value="drop">Drop</option></select><button type="button" class="rs-play-jump" data-action="message">Jump forward ↗</button></div></div>
      <div class="rs-play-scrub"><input type="range" min="0" max="1" value="0" aria-label="Recorded event position"><div class="rs-play-scrub-labels"><span>START</span><span class="rs-play-event-position">0 events applied</span><span>END</span></div><p class="rs-play-play-mode"></p><p class="rs-play-opening" hidden></p></div><div class="rs-play-landmarks" hidden></div><div class="rs-play-mobile-transport" role="group" aria-label="Physical scene playback"><button type="button" data-action="back" aria-label="Previous event">←</button><button type="button" class="rs-play-primary" data-action="play" aria-label="Play recorded events">▶ <span>Play</span></button><button type="button" data-action="next" aria-label="Next event">Step →</button><output class="rs-play-mobile-clock" aria-label="Recorded virtual time">—</output></div><div class="rs-play-live-grid"><section class="rs-play-world-panel" hidden><div class="rs-play-panel-title"><span>RECORDED PHYSICAL SCENE</span><span>TOP VIEW · PLANT SAMPLES</span></div><div class="rs-play-world"></div><p class="rs-play-scene-caption"></p><section class="rs-play-mission" hidden><div class="rs-play-panel-title"><span>MISSION OBSERVATIONS</span><span>ACTION CLIENT RECEIPTS</span></div><div class="rs-play-mission-values"></div></section></section>
      <div class="rs-play-stage"><section class="rs-play-topology-panel"><div class="rs-play-panel-title"><span>HOSTS &amp; LINKS</span><span class="rs-play-topology-count"></span></div><div class="rs-play-hosts"></div><div class="rs-play-links"></div><div class="rs-play-legend"><span class="rs-play-legend-send">● In flight</span><span class="rs-play-legend-deliver">● Delivered</span><span class="rs-play-legend-drop">× Dropped</span></div></section><section class="rs-play-inspection"><div class="rs-play-panel-title"><span>CURRENT EVENT</span><span class="rs-play-event-type"></span></div><div class="rs-play-event-summary"></div><dl class="rs-play-event-details"></dl></section></div>
      </div><div class="rs-play-state-grid"><section class="rs-play-runtime"><div class="rs-play-panel-title"><span>EXECUTION AUTHORITY</span></div><dl class="rs-play-runtime-values"></dl><p class="rs-play-queue-note"></p></section><section class="rs-play-data"><div class="rs-play-panel-title"><span>DELIVERED DATA</span><span class="rs-play-age-label">RECORDED STATE</span></div><div class="rs-play-data-values"></div></section></div>
      <section class="rs-play-network"><div class="rs-play-panel-title"><span>MESSAGES</span><span class="rs-play-flight-count">—</span></div><div class="rs-play-packets"></div></section>
      <section class="rs-play-trace"><div class="rs-play-panel-title"><span>TRACE</span><span class="rs-play-trace-count"></span></div><div class="rs-play-trace-scroll" tabindex="0" aria-label="Recorded trace, most recent events"><table><thead><tr><th>EVENT</th><th>VIRTUAL TIME</th><th>TYPE</th><th>DETAIL</th></tr></thead><tbody></tbody></table></div></section>
      </div>
    </div><footer class="rs-play-footer"><span>Focus the playground: <kbd>←</kbd> <kbd>→</kbd> step · <kbd>Space</kbd> play / pause</span><details class="rs-play-source"><summary>Recording &amp; evidence</summary><div></div></details></footer>`;
  const $ = selector => root.querySelector(selector);
  const $$ = selector => [...root.querySelectorAll(selector)];
  const tasks=node('section','rs-play-tasks');tasks.hidden=true;tasks.innerHTML='<div class="rs-play-panel-title"><span>GOALS</span><span>EXECUTION PROGRESS</span></div><div class="rs-play-task-values"></div>';$('.rs-play-world-panel').append(tasks);
  const tokenFlight=node('span','rs-play-token-flight');tokenFlight.setAttribute('aria-hidden','true');tokenFlight.hidden=true;root.append(tokenFlight);let tokenAnimation=null;
  let catalog, scenario, variant, bundle, replay, playing = false, timer = null, generation = 0, destroyed = false, request = null, scene = null, selectedHost = null, draggedNode = null, playWall=0,playVirtual=0n;
  const cache = new Map(), controls = new Map();
  const lifetime = new AbortController();
  const on = (target, event, handler) => target.addEventListener(event, handler, {signal:lifetime.signal});
  function notice(text, error = false, retry) {
    const box = $('.rs-play-notice'); box.replaceChildren(node('span','',text)); box.classList.toggle('rs-play-error',error); box.hidden = !text;
    if (retry) {const button = node('button','','Try again'); button.type = 'button'; button.onclick = retry; box.append(button);}
  }
  function setPlaying(value) {
    playing = value; clearTimeout(timer); timer = null;
    if(!playing){tokenAnimation?.cancel();tokenFlight.hidden=true;}
    for(const button of $$('[data-action="play"]')){button.innerHTML = playing ? 'Ⅱ <span>Pause</span>' : '▶ <span>Play</span>';
    button.setAttribute('aria-label', playing ? 'Pause recorded events' : 'Play recorded events');}
    $('.rs-play-mode').textContent = playing ? 'PLAYING' : 'PAUSED';
    $('.rs-play-mode').classList.toggle('is-playing', playing);
    if (playing) {playWall=performance.now();playVirtual=ns(replay?.state.time_ns);tick();}
  }
  function tick() {
    if (!playing || !replay) return;
    timer = setTimeout(() => {
      if (replay.state.index >= bundle.events.length - 1) {setPlaying(false); return;}
      if(bundle.physical?.frames?.length){
        const target=playVirtual+BigInt(Math.floor((performance.now()-playWall)*1000000*Number($('.rs-play-speed select').value)));
        let low=replay.state.index+1,high=bundle.events.length-1,selected=replay.state.index;
        while(low<=high){const middle=Math.floor((low+high)/2);if(ns(eventTime(bundle.events[middle]))<=target){selected=middle;low=middle+1;}else high=middle-1;}
        if(selected!==replay.state.index)seek(selected,false);
      }else seek(replay.state.index + 1, false);
      if(replay.state.index>=bundle.events.length-1)setPlaying(false);else tick();
    }, bundle.physical?.frames?.length?40:420 / Number($('.rs-play-speed select').value));
  }
  function seek(index, stop = true) {
    if (!replay) return; if (stop) setPlaying(false);
    tokenAnimation?.cancel();tokenFlight.hidden=true;for(const dot of $$('.rs-play-packet-flight'))dot.remove();
    const previous=replay.state;replay.seek(index);render();animateChange(previous,replay.state);
  }
  function nextJumpIndex() {
    const target=$('.rs-play-jump-control select').value,kinds=target==='any'?['send','enqueue','deliver','delivery','drop']:target==='send'?['send','enqueue']:target==='deliver'?['deliver','delivery']:[target];
    for(let index=(replay?.state.index??-1)+1;index<(bundle?.events.length||0);index++)if(kinds.includes(eventKind(bundle.events[index])))return index;
    return -1;
  }
  function animateChange(previous,current) {
    if(options.reducedMotion||matchMedia('(prefers-reduced-motion: reduce)').matches||previous.index===current.index)return;
    const previousHost=bundle.threads?.find(item=>String(item.id)===String(previous.token??previous.lastToken))?.host,currentHost=bundle.threads?.find(item=>String(item.id)===String(current.token))?.host;
    if(previousHost&&currentHost&&previousHost!==currentHost){const cards=$$('.rs-play-host'),from=cards.find(card=>card.dataset.host===previousHost)?.querySelector('.rs-play-host-title'),to=cards.find(card=>card.dataset.host===currentHost)?.querySelector('.rs-play-host-title');if(from&&to){const base=root.getBoundingClientRect(),a=from.getBoundingClientRect(),b=to.getBoundingClientRect();tokenAnimation?.cancel();tokenFlight.hidden=false;tokenAnimation=tokenFlight.animate([{transform:`translate(${a.left-base.left+a.width/2}px,${a.top-base.top+a.height/2}px)`},{transform:`translate(${b.left-base.left+b.width/2}px,${b.top-base.top+b.height/2}px)`}],{duration:360,easing:'ease-in-out',fill:'both'});tokenAnimation.onfinish=()=>{tokenFlight.hidden=true;};}}
    const targets=[...$$('.rs-play-host.is-token-holder .rs-play-host-token'),...$$('.rs-play-node.is-token-holder'),...$$('.rs-play-network-result')];
    if(previous.time_ns!==current.time_ns)for(const clock of $$('.rs-play-clock,.rs-play-mobile-clock'))clock.animate([{color:'var(--accent)',backgroundColor:'var(--tint)'},{color:'var(--ink)',backgroundColor:'transparent'}],{duration:420,easing:'ease-out'});
    const event=current.event,message=event?.message;
    if(message&&['send','link','deliver','drop'].includes(eventKind(event))){
      const row=$$('.rs-play-link').find((item,index)=>{const link=bundle.links[index];return link.from===message.from&&link.to===message.to||link.from===message.to&&link.to===message.from;});
      if(row){const wire=row.querySelector('.rs-play-link-wire'),dot=node('span',`rs-play-packet-flight is-${eventKind(event)}`);dot.setAttribute('aria-hidden','true');wire.append(dot);const forward=bundle.links[$$('.rs-play-link').indexOf(row)].from===message.from,end=Math.max(0,wire.clientWidth-8);const animation=dot.animate([{transform:`translateX(${forward?0:end}px)`,opacity:.25},{transform:`translateX(${forward?end:0}px)`,opacity:1}],{duration:420,easing:'ease-out'});animation.onfinish=()=>dot.remove();animation.oncancel=()=>dot.remove();}
    }
    if(previous.token!==current.token||JSON.stringify(previous.queues)!==JSON.stringify(current.queues))targets.push(...$$('.rs-play-runtime-values'));
    if(current.event?.message&&['send','deliver','drop'].includes(eventKind(current.event)))targets.push(...$$('.rs-play-packet').filter(item=>item.dataset.message===String(current.event.message.id)));
    for(const target of targets)target.animate([{opacity:.35,transform:'translateY(-3px)'},{opacity:1,transform:'translateY(0)'}],{duration:260,easing:'ease-out'});
    for(const row of $$('.rs-play-link.has-flight'))row.animate([{outline:'2px solid transparent'},{outline:'2px solid var(--chart-blue)'},{outline:'2px solid transparent'}],{duration:400});
  }
  function renderScenarioTabs() {
    const tabs=$('.rs-play-scenario-tabs');tabs.replaceChildren();
    for(const item of catalog.scenarios){const button=node('button','',item.id==='nav2-motion'?'Nav2':'MoveIt');button.title=item.title;button.setAttribute('aria-label',item.title);button.type='button';button.setAttribute('aria-pressed',String(item.id===scenario.id));button.onclick=()=>selectVariant('scenario',item.id);tabs.append(button);}
  }
  function addField(key,label,values,format = value => labelFor(key,value)) {
    if (!values.length) return;
    const field = node('label','rs-play-field'), name = node('span','rs-play-label',label), select = node('select');
    select.setAttribute('aria-label',label); select.dataset.field = key;
    select.append(...values.map(value => option(String(value),format(value)))); field.append(name,select); $('.rs-play-fields').append(field); controls.set(key,select);
    on(select,'change',() => selectVariant(key,select.value));
  }
  function buildControls() {
    controls.clear(); $('.rs-play-fields').replaceChildren();
    addField('scenario','Scenario',catalog.scenarios.map(item => item.id),value => catalog.scenarios.find(item => item.id === value).title);
    controls.get('scenario').value = scenario.id;
    for (const [key,label] of [['placement','Host placement'],['robots','Robot count'],['delay_ms','Link delay'],['loss_pct','Link loss']]) {
      const values = unique(scenario.variants.map(item => item[key]));
      if (values.length) addField(key,label,values);
    }
    if (controls.size === 1) addField('variant','Configuration',scenario.variants.map(item => item.id),value => scenario.variants.find(item => item.id === value).title);
    syncControls();
  }
  function syncControls() {
    for (const [key,select] of controls) if (key !== 'scenario') select.value = String(key === 'variant' ? variant.id : variant[key] ?? '');
    const note = $('.rs-play-selection'); note.replaceChildren(node('strong','',variant.title || scenario.title),node('p','',variant.description || scenario.description || ''));
    renderScenarioTabs();
  }
  function selectVariant(key,value) {
    setPlaying(false);
    if (key === 'scenario') {const activeField=document.activeElement?.dataset.field,activeTab=document.activeElement?.closest('.rs-play-scenario-tabs');scenario = catalog.scenarios.find(item => item.id === value); variant = scenario.variants.find(item => item.id === scenario.default_variant) || scenario.variants[0]; buildControls();if(activeField==='scenario')controls.get('scenario')?.focus();else if(activeTab)$('.rs-play-scenario-tabs [aria-pressed=true]')?.focus();}
    else {
      const candidates = scenario.variants.filter(item => String(key === 'variant' ? item.id : item[key]) === value);
      if (!candidates.length) return;
      const dimensions = ['placement','robots','delay_ms','loss_pct'];
      variant = candidates.map(item => ({item,score:dimensions.reduce((score,dimension) => score + (item[dimension] === variant[dimension] ? 1 : 0),0)})).sort((a,b) => b.score-a.score)[0].item;
      syncControls();
    }
    loadVariant();
  }
  function hostLabel(id) {return bundle?.hosts?.find(item => String(item.id) === String(id))?.label || display(id);}
  function nodeLabel(id) {for (const host of bundle?.hosts || []) {const match = host.nodes?.find(item => String(item.id) === String(id)); if(match) return match.label || match.id;} return display(id);}
  function threadLabel(id, withHost = false) {
    const match=bundle?.threads?.find(item=>String(item.id)===String(id));
    if(!match)return 'Application thread';
    const known=match.node?nodeLabel(match.node):null;
    const peers=(bundle.threads||[]).filter(item=>item.node===match.node&&item.host===match.host);
    const role=match.role||`thread ${peers.indexOf(match)+1}`;
    const label=known?`${known} · ${role}`:`${hostLabel(match.host)} · application ${role}`;
    return withHost&&known?`${label} · ${hostLabel(match.host)}`:label;
  }
  function placementTarget(candidate,nodeId) {
    if(candidate.node_hosts?.[nodeId])return candidate.node_hosts[nodeId];

    return undefined;
  }
  function matchingPlacement(nodeId,hostId) {
    const current=scenario.variants.find(candidate=>candidate.id===variant.id&&placementTarget(candidate,nodeId)===hostId);if(current)return current;
    return scenario.variants.filter(candidate=>placementTarget(candidate,nodeId)===hostId).sort((a,b)=>['robots','delay_ms','loss_pct'].reduce((n,key)=>n+Number(b[key]===variant[key])-Number(a[key]===variant[key]),0))[0];
  }
  function moveNode(nodeId,hostId) {
    draggedNode=null;root.classList.remove('is-dragging');
    if(bundle.hosts?.find(host=>host.id===hostId)?.nodes?.some(item=>item.id===nodeId))return;
    const match=matchingPlacement(nodeId,hostId);if(!match){notice(`No recorded configuration places ${nodeLabel(nodeId)} on ${hostLabel(hostId)}.`);return;}
    if(match.id===variant.id)return;variant=match;syncControls();loadVariant();
  }
  function buildTopology() {
    const hosts = $('.rs-play-hosts'); hosts.replaceChildren();
    for (const host of bundle.hosts || []) {
      const card = node('article','rs-play-host'); card.dataset.host = host.id;
      const title = node('div','rs-play-host-title'); title.append(node('span','rs-play-host-icon','▤'),node('strong','',host.label || host.id),node('span','rs-play-host-active',''),node('span','rs-play-host-token','TOKEN'));
      card.append(title);
      const chips = node('div','rs-play-host-meta'); if(host.cpus) chips.append(node('span','',`${host.cpus} CPU`)); if(host.role) chips.append(node('span','',host.role)); card.append(chips);
      for (const process of host.nodes || []) {
        const item = node('div','rs-play-node'); item.dataset.node = process.id;
        const content = node('div','rs-play-node-content',process.label || process.id);
        item.append(node('span','rs-play-node-dot',''),content);
        const placements = unique(scenario.variants.map(item => item.placement));
        if (/listener/i.test(process.label || process.id) && placements.length > 1) {
          const move = node('button','rs-play-move',bundle.hosts.length === 1 ? 'Place on a separate host ↗' : 'Move beside the talker ↗'); move.type = 'button';
          move.setAttribute('aria-label',bundle.hosts.length === 1 ? 'Place listener on a separate host using a recorded configuration' : 'Move listener to the talker host using a recorded configuration');
          move.onclick = () => selectVariant('placement',String(placements.find(value => value !== variant.placement)));
          content.append(move);
        }
        const targetIds=unique(scenario.variants.map(candidate=>placementTarget(candidate,process.id)));
        item.draggable=targetIds.length>1;
        if(item.draggable){item.classList.add('is-movable');item.title='Drag to a host, or use Move to.';item.addEventListener('dragstart',event=>{draggedNode=process.id;event.dataTransfer.setData('application/x-rsemu-node',process.id);event.dataTransfer.effectAllowed='move';root.classList.add('is-dragging');});item.addEventListener('dragend',()=>{draggedNode=null;root.classList.remove('is-dragging');for(const host of $$('.rs-play-host'))host.classList.remove('is-drop-target');});}
        if(targetIds.length>1&&!/listener/i.test(process.label||process.id)){const label=node('label','rs-play-node-placement','Move to '),select=node('select');select.setAttribute('aria-label',`Move ${process.label||process.id} to host`);select.append(...targetIds.map(id=>option(id,hostLabel(id))));select.value=host.id;select.onchange=()=>moveNode(process.id,select.value);label.append(select);content.append(label);}
        card.append(item);
      }
      card.append(node('div','rs-play-host-queue'));
      card.addEventListener('dragover',event=>{if(draggedNode&&matchingPlacement(draggedNode,host.id)){event.preventDefault();event.dataTransfer.dropEffect='move';card.classList.add('is-drop-target');}});card.addEventListener('dragleave',()=>card.classList.remove('is-drop-target'));card.addEventListener('drop',event=>{event.preventDefault();card.classList.remove('is-drop-target');const id=event.dataTransfer.getData('application/x-rsemu-node')||draggedNode;if(id)moveNode(id,host.id);draggedNode=null;root.classList.remove('is-dragging');});
      hosts.append(card);
    }
    // A recorded alternative host is a real drop target even while its current
    // configuration has no process on it.
    const knownHosts=new Set((bundle.hosts||[]).map(item=>item.id));
    for(const id of unique(scenario.variants.flatMap(candidate=>Object.values(candidate.node_hosts||{}))).filter(id=>!knownHosts.has(id))){const target=node('div','rs-play-drop-zone',`Move to ${hostLabel(id)}`);target.dataset.host=id;target.addEventListener('dragover',event=>{if(draggedNode&&matchingPlacement(draggedNode,id)){event.preventDefault();target.classList.add('is-drop-target');}});target.addEventListener('dragleave',()=>target.classList.remove('is-drop-target'));target.addEventListener('drop',event=>{event.preventDefault();target.classList.remove('is-drop-target');const nodeId=event.dataTransfer.getData('application/x-rsemu-node')||draggedNode;if(nodeId)moveNode(nodeId,id);});hosts.append(target);}
    if(bundle.hosts?.length===1&&/talker|listener/i.test(scenario.id)){const target=node('div','rs-play-drop-zone','Drop listener here → Host B');target.dataset.host='host-b';target.addEventListener('dragover',event=>{if(draggedNode==='listener'){event.preventDefault();target.classList.add('is-drop-target');}});target.addEventListener('dragleave',()=>target.classList.remove('is-drop-target'));target.addEventListener('drop',event=>{event.preventDefault();target.classList.remove('is-drop-target');moveNode('listener','host-b');});hosts.append(target);}
    $('.rs-play-topology-count').textContent = `${bundle.hosts?.length || 0} host${bundle.hosts?.length===1?'':'s'}`;
    const links = $('.rs-play-links'); links.replaceChildren();
    for (const link of bundle.links || []) {
      const row = node('div','rs-play-link'); row.dataset.link = link.id || '';
      const endpoints = node('div','rs-play-link-endpoints'),wire=node('span','rs-play-link-wire','→');wire.append(node('canvas','rs-play-link-packets'));endpoints.append(node('span','',hostLabel(link.from ?? link.a)),wire,node('span','',hostLabel(link.to ?? link.b)));
      const detail = node('div','rs-play-link-detail');
      if (link.delay_ns !== undefined) detail.append(node('span','',`${formatNs(link.delay_ns)} delay`));
      if (link.loss_pct !== undefined) detail.append(node('span','',`${link.loss_pct}% configured loss`));
      if (link.label) detail.append(node('span','',link.label));
      row.append(endpoints,detail,node('div','rs-play-link-activity')); links.append(row);
    }
    links.hidden=!bundle.links?.length;$('.rs-play-legend').hidden=!bundle.links?.length;root.classList.toggle('has-network',!!bundle.links?.length);
  }
  function detailRow(list,label,value,className = '') {if(value===undefined||value===null||value==='')return;list.append(node('dt','',label),node('dd',className,display(value)));}
  function sourceDetails() {
    const container = $('.rs-play-source > div'); container.replaceChildren();
    const p = bundle.provenance || {}, list = node('dl','rs-play-source-list');
    for (const [label,key] of [['Workload','workload'],['Scope','scope'],['Trace SHA-256','canonical_trace_sha256'],['Canonical hash','canonical_hash'],['Decoded events SHA-256','decoded_events_sha256'],['Publisher log SHA-256','publisher_log_sha256'],['Listener log SHA-256','listener_log_sha256'],['Source SHA-256','source_sha256'],['Recorded events','exported_event_count'],['Repeat equality','repeat_equal'],['Repeat count','repeat_count'],['Native preflight','native_pass']]) if (p[key] !== undefined) detailRow(list,label,p[key]);
    if(p.excerpt)container.append(node('p','',`The displayed trace selects ${p.exported_event_count.toLocaleString('en-US')} events from ${Number(p.source_record_count||p.source_event_count).toLocaleString('en-US')} source records. Each step applies one selected event; snapshots use the complete source prefix.`));
    if (p.note) container.append(node('p','',p.note));
    if (bundle.description) container.append(node('p','',bundle.description));
    container.append(list);
    if (bundle.recorded_fields?.length) container.append(node('p','',`Captured fields: ${bundle.recorded_fields.join(', ')}.`));
    if (bundle.observation_semantics) container.append(node('p','',bundle.observation_semantics));
    if(bundle.mission_observation_provenance){const mission=node('dl','rs-play-source-list');detailRow(mission,'Mission time basis',bundle.mission_observation_provenance.time_basis);for(const source of bundle.mission_observation_provenance.sources||[])if(source.sha256)detailRow(mission,'Mission source SHA-256',source.sha256);container.append(mission);}
    if(bundle.task_summary){const summary=node('dl','rs-play-source-list');detailRow(summary,'Task summary scope','Entire recording');for(const [label,key]of [['Recorded goals','goal_count'],['Successful goals','succeeded_goals'],['Successful controller executions','controller_successful_goals']])if(bundle.task_summary[key]!==undefined)detailRow(summary,label,bundle.task_summary[key]);container.append(summary);}
    if(bundle.task_observation_provenance){const task=node('dl','rs-play-source-list');for(const [label,key]of [['Task time basis','time_basis'],['Task clock meaning','clock_description'],['Task clock mapping','clock_mapping'],['Task source SHA-256','source_sha256']])if(bundle.task_observation_provenance[key]!==undefined)detailRow(task,label,bundle.task_observation_provenance[key]);for(const source of bundle.task_observation_provenance.sources||[])if(source.sha256)detailRow(task,'Task source SHA-256',source.sha256);container.append(task);}
    if(bundle.physical?.provenance){const physical=node('dl','rs-play-source-list');for(const [label,key]of [['Physical time basis','time_basis'],['Physical clock meaning','clock_description'],['Physical sampling','sampling'],['Physical geometry','geometry_description'],['Kinematics basis','kinematics'],['Source model SHA-256','model_sha256'],['Physical source SHA-256','source_sha256'],['Exported physical frames','exported_frame_count']])if(bundle.physical.provenance[key]!==undefined)detailRow(physical,label,bundle.physical.provenance[key]);container.append(physical);}
    if(bundle.physical?.kind==='mobile')container.append(node('p','','The 3D world uses the source collision floor surface and the full recorded robot orientation. Robot view follows the measured position; World shows the complete environment.'));
    if(bundle.physical?.planned_path_provenance){const planned=node('dl','rs-play-source-list');detailRow(planned,'Task goal markers','Recorded planned endpoints; filled markers follow successful execution receipts.');detailRow(planned,'Gripper','Measured left slider; right slider follows the source model joint equality.');detailRow(planned,'Floor','Declared source plane at z = 0 m.');detailRow(planned,'Recorded planned paths',bundle.physical.planned_paths.length);detailRow(planned,'Plan source topic',bundle.physical.planned_path_provenance.topic);detailRow(planned,'Planned geometry',bundle.physical.planned_path_provenance.geometry);detailRow(planned,'Plan receipt clock',bundle.physical.planned_path_provenance.time_basis);detailRow(planned,'Plan source SHA-256',bundle.physical.planned_path_provenance.source_sha256);container.append(planned);}
    for(const object of bundle.physical?.objects||[])if(object.geometry)container.append(node('p','',`${object.label||object.id}: ${object.geometry}`));
    container.append(node('p','','Modeled arrival time is a network outcome. A packet is marked delivered only when its socket delivery event is recorded.'));
    if (bundle.notes?.length) for (const note of bundle.notes) container.append(node('p','',note));
    const link = node('a','','Download this recorded bundle'); link.href = safeURL(variant.file,base); link.download = variant.file.split('/').at(-1); container.append(link);
  }
  async function loadVariant() {
    const ticket = ++generation; request?.abort(); request = new AbortController(); setPlaying(false);
    replay = null; $('.rs-play-main').hidden = true; $('.rs-play-workspace').hidden = false;
    $('.rs-play-source > div').replaceChildren(); $('.rs-play-source').open = false;
    root.setAttribute('aria-busy','true'); notice('Loading the selected recording…');
    $('.rs-play-workspace').classList.add('is-loading');
    try {
      let value = cache.get(variant.file);
      if (!value) value = await fetchJSON(safeURL(variant.file,base),request.signal);
      if (destroyed || ticket !== generation) return;
      if (!Array.isArray(value.events) || !value.events.length) throw Error('This configuration has no recorded events to replay.');
      cache.set(variant.file,value); if (cache.size > 3) cache.delete(cache.keys().next().value);
      bundle = value; replay = createReplay(bundle);
      selectedHost=null;
      const hasPhysical=!!bundle.physical?.frames?.length,isArm=bundle.physical?.kind==='manipulator';root.classList.toggle('has-physical',hasPhysical);root.classList.toggle('has-arm',isArm);$('.rs-play-world-panel').hidden=!hasPhysical;
      $('.rs-play-world-panel > .rs-play-panel-title > span:last-child').textContent=isArm?'MEASURED JOINTS':'RECORDED WORLD';
      $('.rs-play-how p').textContent=hasPhysical?'Press Play to follow the recorded robot motion. Pause, step, or jump to a delivery to inspect the host, token and message state.':'Step a message into the link. Keep stepping until its recorded delivery. Change the delay and compare its age.';
      $('.rs-play-play-mode').textContent=`Play: ${hasPhysical?'recorded virtual time':'event by event'} · Step: one ${bundle.provenance?.excerpt?'exported':'canonical'} event.`;
      if(hasPhysical){if(!scene)scene=new RecordedScene($('.rs-play-world'),{reducedMotion:options.reducedMotion,onSelect:object=>{selectedHost=object?.host||null;if(replay)render();}});scene.setData(bundle.physical,bundle.id);$('.rs-play-scene-caption').textContent=bundle.physical.label||(isArm?'Link-frame positions from measured joints and the source model. Lines connect the recorded kinematic parents.':'Recorded plant positions at the current virtual time. Select a robot to locate its host.');$('.rs-play-intro h2').textContent=isArm?'Manipulation':'Navigation';}
      else{$('.rs-play-intro h2').textContent='Follow the execution.';scene?.setData(null);}
      buildTopology(); sourceDetails();
      const landmarks = $('.rs-play-landmarks'); landmarks.replaceChildren(node('span','','JUMP TO'));
      const priorityLandmark=mark=>isArm?mark.label===(variant.default_landmark||scenario.default_landmark):mark.label.startsWith('Navigation ');
      const orderedLandmarks=hasPhysical?[...(bundle.landmarks||[]).filter(priorityLandmark),...(bundle.landmarks||[]).filter(mark=>!priorityLandmark(mark))]:(bundle.landmarks||[]);
      for (const mark of orderedLandmarks.slice(0,4)) {
        const index = bundle.events.findIndex(item => item.seq === mark.seq);
        if (index < 0) continue;
        const button = node('button','',mark.label); button.type = 'button'; button.onclick = () => seek(index); landmarks.append(button);
      }
      landmarks.hidden = landmarks.children.length < 2;
      const opening=$('.rs-play-opening');opening.hidden=true;opening.textContent='';
      if(hasPhysical){
        const requested=variant.default_landmark||scenario.default_landmark,mark=bundle.landmarks?.find(item=>item.label===requested);
        const openingIndex=mark?bundle.events.findIndex(item=>String(item.seq)===String(mark.seq)):bundle.events.findIndex(item=>sceneAt(bundle.physical,eventTime(item),item.source_seq??item.seq).index>=0);
        if(openingIndex>=0){replay.seek(openingIndex);opening.hidden=false;opening.textContent=`Starting point: ${mark?mark.label:'first recorded physical sample'}. Use ↤ to inspect startup.`;}
      }
      $('.rs-play-scrub input').max = bundle.events.length;
      $('.rs-play-workspace').hidden = false; $('.rs-play-main').hidden = false; render(); notice('');
    } catch (error) {
      if (error.name !== 'AbortError' && ticket === generation) {replay = null; $('.rs-play-workspace').hidden = false; notice(error.message,true,loadVariant); $$('[data-action]').forEach(button => button.disabled = true);}
    } finally {if (ticket === generation) {root.removeAttribute('aria-busy'); $('.rs-play-workspace').classList.remove('is-loading');}}
  }
  function render() {
    const state = replay.state, event = state.event, kind = eventKind(event), pending = classifyPending(state);
    $('.rs-play-clock').textContent = formatNs(state.time_ns);
    $('.rs-play-mobile-clock').textContent = formatNs(state.time_ns);
    $('.rs-play-clock').title = `${state.time_ns} ns`;
    $('.rs-play-clock-exact').textContent = `${ns(state.time_ns).toLocaleString('en-US')} ns`;
    $('.rs-play-counter').textContent = `${state.index + 1} / ${bundle.events.length}`;
    $('.rs-play-scrub input').value = state.index + 1;
    $('.rs-play-scrub input').setAttribute('aria-valuetext',`${state.index + 1} of ${bundle.events.length} recorded events applied; virtual time ${formatNs(state.time_ns)}`);
    $('.rs-play-event-position').textContent = `${state.index + 1} events applied`;
    for(const button of $$('[data-action="start"],[data-action="back"]'))button.disabled = state.index < 0;
    for(const button of $$('[data-action="next"]'))button.disabled = state.index >= bundle.events.length - 1;
    for(const button of $$('[data-action="play"]'))button.disabled = !bundle.events.length;
    $('[data-action="message"]').disabled = nextJumpIndex()<0;
    const tokenThread=bundle.threads?.find(item=>String(item.id)===String(state.token)),tokenHost=tokenThread?.host;
    for (const card of $$('.rs-play-host')) {const active = event && String(event.host) === card.dataset.host;card.classList.toggle('is-active',!!active);card.classList.toggle('is-selected',selectedHost===card.dataset.host);card.classList.toggle('is-token-holder',state.token!==null&&String(tokenHost)===card.dataset.host);const activeLabel=card.querySelector('.rs-play-host-active');if(activeLabel)activeLabel.textContent=active?'CURRENT EVENT':'';}
    for(const card of $$('.rs-play-host')){const queue=card.querySelector('.rs-play-host-queue'),members=state.queues?.[card.dataset.host];queue.replaceChildren();if(Array.isArray(members)&&members.length){queue.append(node('span','rs-play-queue-count',`${members.length} observed runnable`));for(const id of members.slice(0,4)){const chip=node('span','rs-play-thread-chip',threadLabel(id));chip.title=threadLabel(id);queue.append(chip);}if(members.length>4)queue.append(node('span','rs-play-thread-chip',`+${members.length-4}`));}}
    const goalProgress=goalProgressAt(bundle.task_summary?.goal_count||0,bundle.task_observations,state.time_ns,event?.source_seq??event?.seq);
    if(bundle.physical?.frames?.length)scene?.update(state.time_ns,selectedHost||tokenHost,event?.source_seq??event?.seq,goalProgress);
    const mission=$('.rs-play-mission'),missionValues=$('.rs-play-mission-values');mission.hidden=!bundle.mission_observations?.length;missionValues.replaceChildren();
    if(!mission.hidden){
      const observed=missionAt(bundle.mission_observations,state.time_ns,event?.source_seq??event?.seq);
      mission.hidden=!observed.length;
      for(const observation of observed){
        const object=bundle.physical?.objects?.find(item=>item.id===observation.robot),row=node('div','rs-play-mission-row');
        row.append(node('strong','',`${object?.label||observation.robot} · ${observation.result?(observation.result.status===4?'Succeeded · result observed':`Result observed · status ${observation.result.status}`):'Navigating'}`));
        if(observation.goal)row.append(node('p','',`Goal receipt ${formatNs(observation.goal.time_ns)}${observation.goal.goal_y!==undefined?` · goal y ${observation.goal.goal_y} m`:''}`));
        if(observation.result)row.append(node('p','',`Result receipt ${formatNs(observation.result.time_ns)}`));
        if(observation.duration_ns!==null){
          const duration=node('p','rs-play-mission-duration');duration.title=`${observation.duration_ns} ns between recorded goal and result receipts`;duration.append(node('strong','',formatNs(observation.duration_ns)),node('span','','goal-to-result receipt interval'));row.append(duration);
          const comparisons=scenario.variants.filter(candidate=>candidate.placement==='Nav2 stack on robot'&&[1,100].includes(Number(candidate.delay_ms))&&candidate.mission?.result_status===4).sort((a,b)=>a.delay_ms-b.delay_ms);
          if(comparisons.length===2){
            const strip=node('div','rs-play-comparison');strip.setAttribute('aria-label','1 ms vs 100 ms link goal-to-result comparison');
            strip.append(node('p','rs-play-label','1 ms vs 100 ms link'));
            for(const candidate of comparisons){const cell=node('div','rs-play-comparison-cell');cell.dataset.delay=String(candidate.delay_ms);cell.append(node('span','',`${candidate.delay_ms} ms link`),node('strong','',`${(Number(ns(candidate.mission.goal_to_result_ns))/1e9).toFixed(3)} s`));strip.append(cell);}
            strip.append(node('p','rs-play-comparison-caption','Robot placement · goal → result · recorded intervals'));row.append(strip);
          }
        }
        missionValues.append(row);
      }
    }
    const taskValues=$('.rs-play-task-values');tasks.hidden=!goalProgress.length;taskValues.replaceChildren();
    if(!tasks.hidden){
      taskValues.dataset.succeeded=String(goalProgress.filter(goal=>goal.status==='succeeded').length);
      taskValues.dataset.observed=String(goalProgress.filter(goal=>goal.status!=='pending').length);
      const progress=node('ol','rs-play-goal-progress');progress.setAttribute('aria-label','Recorded goal progress');
      for(const goal of goalProgress){
        const item=node('li',`rs-play-goal-step is-${goal.status}`),button=node('button','');item.dataset.goal=goal.goal_id;item.dataset.state=goal.status;
        button.type='button';button.setAttribute('aria-label',`${goal.label} · ${goal.status}`);
        if(goal.status==='executing')button.setAttribute('aria-current','step');
        button.append(node('span','rs-play-goal-number',goal.status==='succeeded'?'✓':String(goal.number)),node('strong','',goal.label),node('span','rs-play-goal-state',goal.status[0].toUpperCase()+goal.status.slice(1)));
        const receipt=bundle.task_observations.find(row=>row.goal_id===goal.goal_id&&row.kind==='goal-accepted');
        button.disabled=!receipt;button.onclick=()=>{if(!receipt)return;const index=bundle.events.findIndex(row=>ns(eventTime(row))>ns(receipt.time_ns));if(index>=0)seek(index);};
        if(goal.task?.latest)button.title=`${goal.label} · ${goal.status} · receipt ${formatNs(goal.task.latest.time_ns)}`;
        item.append(button);progress.append(item);
      }
      taskValues.append(progress);
    }
    for (const process of $$('.rs-play-node')) {process.classList.toggle('is-active',!!event&&String(event.node)===process.dataset.node);process.classList.toggle('is-token-holder',!!tokenThread?.node&&String(tokenThread.node)===process.dataset.node);}
    for (const [i,row] of $$('.rs-play-link').entries()) {
      const link = bundle.links[i], from = link.from ?? link.a, to = link.to ?? link.b;
      const matches = packet => packet.from === from && packet.to === to || packet.from === to && packet.to === from;
      const flights = pending.inflight.filter(matches), awaiting = pending.awaitingDelivery.filter(matches);
      row.classList.toggle('has-flight',!!flights.length);row.querySelector('.rs-play-link-activity').textContent = [flights.length ? `${flights.length} recorded message${flights.length === 1 ? '' : 's'} in flight` : '',awaiting.length ? `${awaiting.length} awaiting delivery` : ''].filter(Boolean).join(' · ');
      const canvas=row.querySelector('.rs-play-link-packets'),width=canvas.parentElement.clientWidth,dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.max(1,Math.round(width*dpr));canvas.height=24*dpr;const context=canvas.getContext('2d');context.setTransform(dpr,0,0,dpr,0,0);context.clearRect(0,0,width,24);context.fillStyle=getComputedStyle(root).getPropertyValue('--chart-blue').trim();for(const packet of flights.slice(0,8)){if(packet.sent_ns===undefined||packet.sent_ns===null)continue;const total=ns(packet.delivery_ns)-ns(packet.sent_ns);let fraction=total>0n?Number((ns(state.time_ns)-ns(packet.sent_ns))*10000n/total)/10000:0;fraction=Math.min(1,Math.max(0,fraction));if(packet.from===to)fraction=1-fraction;context.beginPath();context.arc(4+fraction*Math.max(0,width-8),12,3.5,0,Math.PI*2);context.fill();}canvas.setAttribute('aria-label',`${flights.length} recorded packets on modeled link at the current event time`);
    }
    $('.rs-play-event-type').textContent = event ? kind.replace(/_/g,' ').toUpperCase() : 'READY';
    $('.rs-play-event-type').className = `rs-play-event-type rs-play-kind-${kindClass(event)}`;
    $('.rs-play-event-summary').textContent = event?.summary || (event ? eventName(event).replace(/_/g,' ') : 'A deployment, ready to inspect.');
    const details = $('.rs-play-event-details'); details.replaceChildren();
    if (event) {
      detailRow(details,'Trace record',event.seq ?? state.index);
      if(event.host !== undefined) detailRow(details,'Host',hostLabel(event.host));
      if(event.node !== undefined) detailRow(details,'Program',nodeLabel(event.node));
      if(event.thread !== undefined){const thread=bundle.threads?.find(item=>String(item.id)===String(event.thread)),program=event.node||thread?.node;detailRow(details,'Thread',`${program?nodeLabel(program):hostLabel(thread?.host)+' application'} · ${event.thread}`);}
      detailRow(details,'Boundary operation family',event.call);
      if(event.message) {detailRow(details,'Message',event.message.id); if(event.message.bytes !== undefined) detailRow(details,'Payload',`${event.message.bytes} bytes`);}
    } else details.append(node('p','rs-play-empty','Press Step to apply the first recorded event.'));
    const runtime = $('.rs-play-runtime-values'); runtime.replaceChildren();
    detailRow(runtime,'Token holder',state.token !== null ? threadLabel(state.token,true) : state.tokenKnown ? 'Between grants' : null);
    if (state.queues) for (const [host,threads] of Object.entries(state.queues)) if(Array.isArray(threads)&&threads.length)detailRow(runtime,`${hostLabel(host)} runnable`,threads.map(id=>threadLabel(id)).join(', '));
    else detailRow(runtime,'Runnable threads',null);
    $('.rs-play-queue-note').hidden=true;$('.rs-play-runtime').hidden=!runtime.children.length;
    const data = $('.rs-play-data-values'); data.replaceChildren();
    if (bundle.observations?.length) {
      const now = ns(state.time_ns), observations = bundle.observations;
      const published = observations.filter(item => item.published_ns !== undefined && ns(item.published_ns) <= now).sort((a,b) => ns(a.published_ns) < ns(b.published_ns) ? -1 : 1).at(-1);
      const received = observations.filter(item => item.received_ns !== undefined && ns(item.received_ns) <= now).sort((a,b) => ns(a.received_ns) < ns(b.received_ns) ? -1 : 1).at(-1);
      $('.rs-play-age-label').textContent = 'APPLICATION LOGS';
      if (received) {
        const row = node('div','rs-play-data-age'); row.append(node('strong','',formatNs(now-ns(received.published_ns))),node('span','','publication age · latest listener observation'));data.append(row);
        data.append(node('p','',`Listener: sample ${received.sequence} · latest published: ${published?.sequence ?? received.sequence}`));
        data.append(node('p','',`Received at ${formatNs(received.received_ns)} · delivery age ${formatNs(received.latency_ns)}`));
      } else data.append(node('p','rs-play-empty',published ? `Sample ${published.sequence} has been published. The listener has not received a sample yet.` : 'No application sample has been published yet.'));
      if (published && published.sequence !== received?.sequence) data.append(node('p','rs-play-waiting',`Waiting for sample ${published.sequence}${received ? ` · latest listener observation: sample ${received.sequence}` : ''}`));
      data.append(node('p','rs-play-empty','Publish and receive observations follow the recorded application logs.'));
    } else if (state.lastDelivery) {
      $('.rs-play-age-label').textContent = 'NETWORK STATE';
      const packet = state.lastDelivery, age = packet.sent_ns !== undefined && packet.sent_ns !== null ? ns(state.time_ns) - ns(packet.sent_ns) : null;
      const row = node('div','rs-play-data-age'); row.append(node('strong','',age === null ? '—' : formatNs(age)),node('span','','age of last delivered message')); data.append(row);
      data.append(node('p','',`${messageId(packet)} · delivered at ${formatNs(packet.delivered_ns)}`));
      if(packet.value !== undefined) data.append(node('p','',`Recorded value: ${display(packet.value)}`));
      data.append(node('p','rs-play-empty','Age = current virtual time − recorded send time.'));
    }
    $('.rs-play-data').hidden=!data.children.length;
    if (state.lastRead && !bundle.observations?.length) {
      const read = state.lastRead; data.append(node('p',eventKind(read) === 'stale_read' ? 'rs-play-stale' : '',read.summary || `Socket read at ${formatNs(read.time_ns)}`));
    }
    $('.rs-play-flight-count').textContent = `${pending.inflight.length} in flight${pending.awaitingDelivery.length ? ` · ${pending.awaitingDelivery.length} pending delivery` : ''} · ${state.deliveries} delivered · ${state.drops} dropped`;
    const packets = $('.rs-play-packets'); packets.replaceChildren();
    for (const packet of state.inflight.slice(-12)) {
      const waiting = pending.awaitingDelivery.includes(packet), card = node('div',`rs-play-packet${waiting ? ' is-awaiting' : ''}`);card.dataset.message=packet.id;card.append(node('strong','',messageId(packet)),node('span','',`${hostLabel(packet.from)} → ${hostLabel(packet.to)}`));
      if (waiting) card.append(node('strong','rs-play-awaiting-label','Awaiting delivery'));
      const age = packet.sent_ns !== undefined && packet.sent_ns !== null ? ns(state.time_ns) - ns(packet.sent_ns) : null;
      if(age!==null)card.append(node('span','',`Age ${formatNs(age)}`));
      if(packet.delivery_ns !== undefined && packet.delivery_ns !== null) {card.append(node('span','',`Modeled arrival ${formatNs(packet.delivery_ns)}${waiting ? ' · time passed' : ''}`)); if(!waiting && packet.sent_ns !== undefined && packet.sent_ns !== null) {const bar = node('progress','rs-play-flight-progress'); const total = ns(packet.delivery_ns)-ns(packet.sent_ns); const percent = total > 0n ? Math.min(100,Math.max(0,Number((ns(state.time_ns)-ns(packet.sent_ns))*10000n/total)/100)) : 0; bar.max=100;bar.value=percent;bar.setAttribute('aria-label',`${messageId(packet)} modeled link progress`);card.append(bar);}}
      packets.append(card);
    }
    if (!state.inflight.length) packets.append(node('p','rs-play-empty',state.index < 0 ? 'Messages appear here when their send event is applied.' : 'No recorded message is in flight at this event.'));
    if (state.inflight.length > 12) packets.append(node('p','rs-play-empty',`Showing the latest 12 of ${state.inflight.length} pending messages.`));
    if (event && ['deliver','delivery','drop'].includes(kind)) {const result = node('p',`rs-play-network-result rs-play-kind-${kindClass(event)}`,`${kind === 'drop' ? '× Dropped' : '✓ Delivered'} ${messageId(event.message).toLowerCase()} at ${formatNs(eventTime(event))}`); packets.prepend(result);}
    renderTrace(state);
  }
  function renderTrace(state) {
    const body = $('.rs-play-trace tbody'); body.replaceChildren();
    $('.rs-play-trace-count').textContent = `${state.index + 1} events applied`;
    if (state.index < 0) {const row = node('tr'), cell = node('td','rs-play-empty','The trace grows with each event.'); cell.colSpan = 4; row.append(cell); body.append(row); return;}
    for (let i = Math.max(0,state.index-7); i <= state.index; i++) {
      const event = bundle.events[i], row = node('tr',i === state.index ? 'is-current' : ''), first = node('td'), button = node('button','rs-play-trace-seek',String(event.seq ?? i));
      button.type = 'button'; button.setAttribute('aria-label',`Seek to trace event ${event.seq ?? i}`); button.onclick = () => seek(i); first.append(button);
      row.append(first,node('td','',formatNs(eventTime(event))),node('td',`rs-play-kind-${kindClass(event)}`,eventName(event)),node('td','',event.summary || [event.thread?threadLabel(event.thread):null,event.message?.id !== undefined ? messageId(event.message) : null].filter(Boolean).join(' · ') || '—')); body.append(row);
    }
  }
  on(root,'click',event => {
    const button = event.target.closest('[data-action]'); if (!button || !replay) return;
    switch(button.dataset.action) {
      case 'start': seek(-1); break;
      case 'back': seek(replay.state.index-1); break;
      case 'next': seek(replay.state.index+1); break;
      case 'play': if (!playing && replay.state.index === bundle.events.length-1) seek(-1); setPlaying(!playing); break;
      case 'message': {const index=nextJumpIndex();if(index>=0)seek(index);break;}
    }
  });
  on($('.rs-play-scrub input'),'input',event => seek(Number(event.target.value)-1));
  on($('.rs-play-speed select'),'change',() => {if(playing)setPlaying(true);});
  on($('.rs-play-jump-control select'),'change',()=>{setPlaying(false);if(replay)render();});
  on(root,'keydown',event => {
    if (event.target.closest('button,input,select,textarea,a,summary') || event.ctrlKey || event.metaKey || event.altKey || !replay) return;
    const focusArea = event.target.closest('[tabindex]'); if(focusArea && focusArea !== root) return;
    if(event.key === 'ArrowLeft') {event.preventDefault();seek(replay.state.index-1);}
    if(event.key === 'ArrowRight') {event.preventDefault();seek(replay.state.index+1);}
    if(event.key === ' ') {event.preventDefault();if(!playing && replay.state.index === bundle.events.length-1)seek(-1);setPlaying(!playing);}
    if(event.key === 'Home') {event.preventDefault();seek(-1);}
    if(event.key === 'End') {event.preventDefault();seek(bundle.events.length-1);}
  });
  on(document,'visibilitychange',() => {if(document.hidden)setPlaying(false);});
  const redrawTheme=()=>{if(replay)render();},themeObserver=new MutationObserver(redrawTheme),colorPreference=matchMedia('(prefers-color-scheme: dark)');themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});colorPreference.addEventListener('change',redrawTheme);
  async function loadCatalog() {
    notice('Loading recorded configurations…'); root.setAttribute('aria-busy','true');
    try {
      catalog = await fetchJSON(safeURL('catalog.json',base),lifetime.signal);
      if (destroyed) return;
      catalog.scenarios = (catalog.scenarios || []).filter(item => item.variants?.length);
      if (!catalog.scenarios.length) throw Error('No recorded configurations are available yet.');
      scenario = catalog.scenarios[0]; variant = scenario.variants.find(item => item.id === scenario.default_variant) || scenario.variants[0]; buildControls(); await loadVariant();
    } catch (error) {if(error.name !== 'AbortError')notice(error.message,true,loadCatalog);}
    finally {root.removeAttribute('aria-busy');}
  }
  await loadCatalog();
  return {destroy() {destroyed = true;setPlaying(false);request?.abort();lifetime.abort();cache.clear();scene?.destroy();tokenAnimation?.cancel();themeObserver.disconnect();colorPreference.removeEventListener('change',redrawTheme);},getState() {return replay?.state;}};
}
