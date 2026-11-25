import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateSnapshot } from '../src/multiverse-normalized-coordinator.js';
const t=1000000; const eligible={id:'linux-1',platform:'linux',checkedAt:t,detected:true,available:true,authorized:true,free:true,running:true,capabilities:['python']};
test('normalized snapshot selects without execution',()=>{const r=coordinateSnapshot({snapshot:{candidates:[eligible]},mission:'test',requiredCapabilities:['python'],now:t+10});assert.equal(r.status,'selected_not_executed');assert.equal(r.selected,'linux');assert.equal(r.executionStarted,false);assert.equal(r.freshCandidateCount,1);});
test('stale candidate blocked',()=>{const r=coordinateSnapshot({snapshot:{candidates:[{...eligible,checkedAt:t-600000}]},mission:'test',now:t});assert.equal(r.status,'blocked');assert.equal(r.freshCandidateCount,0);});
test('invalid snapshot fails closed',()=>{const r=coordinateSnapshot({snapshot:null,mission:'test',now:t});assert.equal(r.status,'invalid');assert.equal(r.executionStarted,false);});
test('unauthorized candidate blocked',()=>{const r=coordinateSnapshot({snapshot:{candidates:[{...eligible,authorized:false}]},mission:'test',now:t});assert.equal(r.status,'blocked');});
