// SPDX-License-Identifier: Apache-2.0
// State follows recorded event order. No clock ticks or deliveries are synthesized.
export const ns = value => {
  try { return BigInt(value ?? 0); } catch { return 0n; }
};
export function formatNs(value) {
  if (value === undefined || value === null) return '';
  const n = ns(value), negative = n < 0n, absolute = negative ? -n : n;
  const units = [[1000000000n, 's'], [1000000n, 'ms'], [1000n, 'µs']];
  for (const [scale, label] of units) if (absolute >= scale) {
    const fraction = String((absolute % scale) * 1000n / scale).padStart(3, '0').replace(/0+$/, '');
    return `${negative ? '−' : ''}${absolute / scale}${fraction ? '.' + fraction : ''} ${label}`;
  }
  return `${n} ns`;
}
export const eventTime = event => event?.time_ns ?? event?.t_ns ?? event?.t ?? 0;
export const eventKind = event => String(event?.kind ?? event?.raw_kind ?? 'event').toLowerCase();
export const eventName = event => String(event?.raw_kind ?? event?.call ?? event?.kind ?? 'event');
const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
export function initialState(bundle) {
  return {index:-1, time_ns:bundle.start_ns ?? bundle.events?.[0]?.time_ns ?? '0', token:bundle.initial_state?.token ?? null,
    lastToken:bundle.initial_state?.token ?? null,
    tokenKnown:!bundle.provenance?.excerpt && Object.hasOwn(bundle.initial_state || {},'token'),
    queues:copy(bundle.initial_state?.queues) ?? null, call:null, inflight:copy(bundle.initial_state?.messages) ?? [], delivered:[], dropped:[], lastRead:null, lastDelivery:null,
    sends:0, deliveries:0, drops:0, event:null};
}
// A modeled arrival is distinct from a recorded socket delivery. Unresolved
// packets remain pending; a passed arrival never manufactures a terminal event.
export function classifyPending(state) {
  const inflight = [], awaitingDelivery = [], timingUnknown = [];
  for (const message of state.inflight) {
    if (message.delivery_ns === undefined || message.delivery_ns === null) timingUnknown.push(message);
    else if (ns(message.delivery_ns) < ns(state.time_ns)) awaitingDelivery.push(message);
    else inflight.push(message);
  }
  return {inflight,awaitingDelivery,timingUnknown};
}

// Mission observations are separate source receipts, not invented trace steps.
export function missionAt(observations, cursor, sourceSeq) {
  const now=ns(cursor), states=new Map();
  for(const observation of observations||[]){
    const time=ns(observation.time_ns);
    if(time>now||time===now&&!(observation.source_seq!==undefined&&sourceSeq!==undefined&&ns(observation.source_seq)<=ns(sourceSeq)))continue;
    const state=states.get(observation.robot)||{robot:observation.robot,goal:null,result:null,duration_ns:null};
    if(observation.kind==='goal-sent'){state.goal=observation;state.result=null;state.duration_ns=null;}
    if(observation.kind==='goal-result'){state.result=observation;state.duration_ns=state.goal&&time>=ns(state.goal.time_ns)?String(time-ns(state.goal.time_ns)):null;}
    states.set(observation.robot,state);
  }
  return [...states.values()];
}
// Task status receipts are separate observations, keyed by the recorded goal.
// A status receipt is never treated as the time at which a command was sent.
export function taskAt(observations, cursor, sourceSeq) {
  const now=ns(cursor), states=new Map();
  for(const observation of observations||[]){
    const time=ns(observation.time_ns);
    if(time>now||time===now&&!(observation.source_seq!==undefined&&sourceSeq!==undefined&&ns(observation.source_seq)<=ns(sourceSeq)))continue;
    if(!['goal-accepted','execution-result'].includes(observation.kind))continue;
    const state=states.get(observation.goal_id)||{goal_id:observation.goal_id,accepted:null,result:null,latest:null,duration_ns:null};
    if(observation.kind==='goal-accepted'&&!state.accepted)state.accepted=observation;
    if(observation.kind==='execution-result')state.result=observation;
    if(state.accepted&&state.result?.status===4&&ns(state.result.time_ns)>=ns(state.accepted.time_ns))state.duration_ns=String(ns(state.result.time_ns)-ns(state.accepted.time_ns));
    state.latest=observation;states.set(observation.goal_id,state);
  }
  return [...states.values()];
}
// Goal slots are the recorded task schedule; status follows only eligible receipts.
export function goalProgressAt(count, observations, cursor, sourceSeq) {
  const observed=new Map(taskAt(observations,cursor,sourceSeq).map(task=>[task.goal_id,task]));
  return Array.from({length:count},(_,index)=>{
    const goal_id=`goal${index+1}`,task=observed.get(goal_id);
    return {goal_id,number:index+1,label:`Goal ${index+1}`,status:task?.result?.status===4?'succeeded':task?.accepted?'executing':'pending',task:task||null};
  });
}
export function applyEvent(previous, event, index) {
  const state = {...previous, index, time_ns:eventTime(event), event,
    inflight:[...previous.inflight], delivered:[...previous.delivered], dropped:[...previous.dropped]};
  const kind = eventKind(event), message = event.message ? {...event.message} : null;
  if (Object.hasOwn(event,'token')) {state.token = copy(event.token);state.tokenKnown=true;if(event.token!==null)state.lastToken=copy(event.token);}
  if (Object.hasOwn(event,'queues')) state.queues = copy(event.queues);
  state.call = event.call ?? null;
  if (message && ['send','enqueue','message_send','net_send'].includes(kind)) {
    const packet = {...message, sent_ns:message.sent_ns ?? eventTime(event)};
    state.inflight = state.inflight.filter(item => item.id !== packet.id);
    state.inflight.push(packet); state.sends++;
  }
  if (message && ['link','link_result'].includes(kind)) {
    state.inflight = state.inflight.map(item => item.id === message.id ? {...item,...message} : item);
  }
  if (message && ['deliver','delivery','receive','message_deliver','net_deliver'].includes(kind)) {
    const sent = state.inflight.find(item => item.id === message.id);
    const packet = {...sent, ...message, delivered_ns:eventTime(event)};
    state.inflight = state.inflight.filter(item => item.id !== message.id);
    state.delivered.push(packet); state.delivered = state.delivered.slice(-8);
    state.lastDelivery = packet; state.deliveries++;
  }
  if (message && ['drop','message_drop','net_drop'].includes(kind)) {
    const packet = {...state.inflight.find(item => item.id === message.id), ...message, dropped_ns:eventTime(event)};
    state.inflight = state.inflight.filter(item => item.id !== message.id);
    state.dropped.push(packet); state.dropped = state.dropped.slice(-8); state.drops++;
  }
  if (['read','stale_read'].includes(kind)) state.lastRead = {...event, time_ns:eventTime(event)};
  return state;
}
export function stateAt(bundle, requestedIndex) {
  const events = bundle.events || [], index = Math.max(-1, Math.min(events.length - 1, Math.trunc(requestedIndex)));
  let state = initialState(bundle);
  for (let i = 0; i <= index; i++) state = applyEvent(state, events[i], i);
  return state;
}
// Checkpoints keep scrub cost bounded without retaining every intermediate state.
export function createReplay(bundle) {
  const checkpoints = new Map([[-1,initialState(bundle)]]);
  let current = initialState(bundle);
  return {
    get state() { return current; },
    seek(requested) {
      const index = Math.max(-1, Math.min(bundle.events.length - 1, Math.trunc(requested)));
      if (index === current.index) return current;
      const block = Math.floor((index + 1) / 128) * 128 - 1;
      let start = current.index <= index ? current : checkpoints.get(-1);
      for (const [key,value] of checkpoints) if (key <= block && key > start.index) start = value;
      for (let i = start.index + 1; i <= index; i++) {
        start = applyEvent(start, bundle.events[i], i);
        if ((i + 1) % 128 === 0) checkpoints.set(i, start);
      }
      current = start; return current;
    }
  };
}
