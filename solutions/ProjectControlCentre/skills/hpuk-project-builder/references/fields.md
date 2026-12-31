# What a brief can hold

Generated. `*` needed, `[note]` long text, `[date]` YYYY-MM-DD, `[num]`, `[money]` and `[pct]` plain numbers.

```
Needed: name, objective, area, sponsor, pm, start, finish (YYYY-MM-DD), budget (number, 0 if not known)
Choices: type = Business change | Infrastructure | Migration | Supplier-led implementation | Operational improvement
         approach = Stage-gated | Hybrid | Iterative
         tier = Light | Standard | Complex
         classification = Public | Internal | Confidential | Highly confidential
Optional: why, scopeIn, scopeOut, users, service, supplier, contingency (percent), benefit, measure, sponsorEmail, pmEmail, serviceEmail
rows: extra items per register, e.g. {"raid":[{"title":"...","type":"Risk","prob":4,"impact":4}]}

  plan: title*, phase, kind*(Task/Milestone/Gate), owner, start*[date], end*[date], deps[deps], pct[pct], status*(Not started/In progress/Complete), notes[note]
  raid: type*(Risk/Assumption/Issue/Dependency), title*, desc[note], prob[num], impact[num], rag(Red/Amber/Green), owner, due[date], mitigation[note], status*(Open/In progress/Closed)
  actions: title*, owner*, due*[date], raised, related, status*(Open/In progress/Blocked/Completed), notes[note]
  decisions: title*, status*(Decision Required/Decision Made), forum*(Executive Board/Steering Committee/PMO/Workstream), owner, due[date], options[note], recommend[note], outcome[note]
  changes: title*, type*(Scope/Budget/Timeline/Multiple), desc[note], why[note], effect[note], cost[money], days[num], owner, status*(Submitted/Under review - PMO/Under review - Steering Committee/Approved/Rejected/Withdrawn), by, on[date], note[note]
  budget: title*, cat(People/Supplier/Software/Hardware/Training/Contingency/Other), base*[money], actual[money], togo[money], owner, notes[note]
  benefits: title*, measure, base, target, actual, owner, due[date], status*(Planned/On track/At risk/Realised/Not realised)
  suppliers: title*, deliv, contract, value[money], contact, owner, due[date], status*(Not contracted/Contracted/Delivered/Accepted), notes[note]
  stakeholders: title*, role, influence(High/Medium/Low), interest(High/Medium/Low), stance(Champion/Supportive/Neutral/Resistant/Not yet known), need[note], owner
  comms: title*, audience, channel, freq(Once/Weekly/Fortnightly/Monthly/At each gate), owner, due[date], status*(Planned/Active/Done)
  raci: title*, r, a*, c, i
  resources: title*, owner, alloc[pct], start[date], end[date], status*(Requested/Confirmed/Released)
  reqs: title*, pri(Must/Should/Could/Won't this time), test[note], owner, status*(Agreed/Built/Passed/Failed/Accepted), evidence
  gates: gate*(G0 Start approved/G1 Plan approved/G2 Ready to test/G3 Ready to go live/G4 Project closed), title*, owner, evidence, status*(Open/Met/Not applicable)
  handover: title*, owner, due[date], evidence, status*(Open/Ready/Accepted/Not applicable)
  lessons: title*, kind(Went well/Do differently), cause[note], advice[note], owner
  reports: date*[date], rag*(Red/Amber/Green), title*[note], done[note], next[note], needs[note]
```
