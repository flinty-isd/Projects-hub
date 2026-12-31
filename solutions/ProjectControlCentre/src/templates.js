/* Starter content for a new project: plan, risks, budget split, requirements, gates and handover.
   Plan entries are [title, weight, alongside?]; alongside runs at the same time as the one before. */
const TYPES = {
  'Business change': {
    deliver: [['Map current and future process', 3], ['Impact assessment', 2, 1], ['Design new process and roles', 4], ['Build procedures and guidance', 4], ['Train the trainers', 2, 1], ['Pilot with one team', 4]],
    risks: [['Teams keep using the old process', 3, 4, 'Name a change lead in each team and track use weekly after go-live'], ['Key people not released for workshops', 3, 3, 'Agree time with line managers before the plan is approved']],
    split: { People: 55, Training: 20, Software: 10, Other: 5 }, reqs: ['Every affected role has a documented procedure', 'All affected staff are trained before go-live'] },
  'Infrastructure': {
    deliver: [['Site and network survey', 3], ['Technical design', 4], ['Procure equipment', 6], ['Prepare environment and power', 3, 1], ['Install and configure', 5], ['Security hardening and build checks', 2]],
    risks: [['Equipment lead times move the install date', 3, 4, 'Order as soon as the design is approved and hold a written delivery date'], ['Installation disrupts live operations', 2, 5, 'Work in agreed outage windows with a tested back-out plan']],
    split: { Hardware: 45, Supplier: 25, People: 15, Other: 5 }, reqs: ['The service meets the agreed availability and performance figures', 'Back-out has been tested before the live change'] },
  'Migration': {
    deliver: [['Inventory and data owners confirmed', 4], ['Target design and permissions model', 3, 1], ['Clean up and classify content', 4], ['Build and secure target', 3], ['Pilot migration', 3], ['Migration waves', 8]],
    risks: [['Content or permissions are wrong after the move', 3, 5, 'Reconcile counts and permissions for every wave before sign-off'], ['Owners do not clean up content in time', 4, 3, 'Set a cut-off date for each wave and archive what is not claimed']],
    split: { Supplier: 35, People: 35, Software: 15, Training: 5 }, reqs: ['Migrated items reconcile to the source inventory', 'Permissions match the approved access model'] },
  'Supplier-led implementation': {
    deliver: [['Tender and evaluation', 5], ['Contract and data protection review', 3], ['Supplier mobilisation', 2], ['Solution design sign-off', 3], ['Supplier build and configuration', 7], ['Integration with existing systems', 4, 1]],
    risks: [['Supplier misses a contracted milestone', 3, 4, 'Link payment to accepted milestones and review progress weekly'], ['Scope gaps between contract and requirement', 3, 4, 'Trace every Must requirement to a contract deliverable before signature']],
    split: { Supplier: 60, People: 15, Software: 10, Training: 5 }, reqs: ['Every contracted deliverable is accepted in writing', 'Supplier support terms are in place from go-live'] },
  'Operational improvement': {
    deliver: [['Measure the current position', 2], ['Find causes and choose the fix', 3], ['Design and approve the fix', 2], ['Trial on one shift or area', 3], ['Roll out', 4]],
    risks: [['Gains fade after the project team leaves', 3, 4, 'Give the measure an operational owner and review it monthly'], ['Operational peaks stop the trial', 3, 3, 'Plan the trial around the operational calendar']],
    split: { People: 60, Training: 15, Hardware: 10, Other: 5 }, reqs: ['The measure improves by the agreed amount for four weeks', 'Safety and operating procedures are updated'] },
};
const APPROACHES = {
  'Stage-gated': 'Each phase finishes and is approved before the next starts.',
  'Hybrid': 'Gates control the project; delivery work runs in short iterations.',
  'Iterative': 'Delivery runs as a series of iterations, each ending with a review.',
};
const CLASSES = ['Public', 'Internal', 'Confidential', 'Highly confidential'];
const COMMON_RISKS = [
  ['Key people are not available when needed', 3, 4, 'Confirm names and allocation in the resource register before the plan is approved'],
  ['Scope grows without approval', 3, 3, 'Route every change through the change register'],
  ['The service team is not ready to take over', 3, 4, 'Bring the service owner in from the design stage and track the handover list'],
];
const GATE_CRITERIA = {
  0: ['Business case agreed by the sponsor', 'Project manager and sponsor named', 'Funding source confirmed'],
  1: ['PID approved by the sponsor', 'Plan and budget baselined', 'RAID log reviewed with owners', 'Team and time commitments confirmed'],
  2: ['Design approved', 'Build complete and checked', 'Test plan and testers agreed', 'Security and data protection review complete'],
  3: ['All Must requirements passed', 'No open Red issue', 'Go-live and back-out plan approved', 'Users told and trained', 'Support in place for day one'],
  4: ['Service owner has accepted the handover', 'Final cost reconciled with finance', 'Lessons recorded and shared', 'Benefit reviews scheduled with owners', 'Contracts, access and records closed or transferred'],
};
const HANDOVER = ['Service description and support model', 'Named service owner and support contacts', 'Operating procedures and known errors', 'Access, licences and supplier contracts transferred', 'Monitoring and backup confirmed', 'Early life support complete'];
const TIER_GATES = { Light: [1, 3, 4], Standard: [1, 2, 3, 4], Complex: [0, 1, 2, 3, 4] };

function planShape(o) {
  const t = TYPES[o.type], g = TIER_GATES[o.tier], out = [];
  const phase = (name, items, gate) => {
    items.forEach(([title, w, par]) => out.push({ title, w, par: !!par, phase: name, kind: w ? 'Task' : 'Milestone' }));
    if (gate != null && g.includes(gate)) out.push({ title: GATES[gate], w: 0, phase: name, kind: 'Gate', sponsor: 1 });
  };
  phase('Start up', o.tier === 'Light' ? [['Agree brief and hold kick-off', 1]] : [['Write business case', 2], ['Name team and hold kick-off', 1]], 0);
  phase('Plan', o.tier === 'Light' ? [['Agree scope, plan and budget', 2]] : [['Agree requirements and scope', 3], ['Engage stakeholders', 2, 1], ['Write PID, plan and budget', 2]], 1);
  if (o.approach === 'Iterative') {
    const total = t.deliver.reduce((a, d) => a + (d[2] ? 0 : d[1]), 0), n = o.tier === 'Light' ? 3 : o.tier === 'Standard' ? 4 : 6;
    phase('Deliver', [['Set up backlog and definition of done', 1], ...Array.from({ length: n }, (_, i) => ['Iteration ' + (i + 1) + (i === n - 1 ? ' and release candidate' : ''), total / n])], 2);
  } else phase('Deliver', t.deliver, 2);
  phase('Test and accept', [['Test against requirements', 3], ['Train users and prepare support', 2, 1], ['Fix and retest', 2]], 3);
  phase('Go live', [['Go live', 0], ['Early life support', 4]]);
  phase('Close', [['Hand over to BAU', 2], ['Lessons and closure report', 1, 1]], 4);
  return out;
}
