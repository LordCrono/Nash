import test from "node:test";
import assert from "node:assert/strict";
import { normalizeInventorySnapshot } from "../src/multiverse-inventory.js";
test("normalizes candidates, sorts and deduplicates capabilities", () => {
 const result=normalizeInventorySnapshot({candidates:[{id:"z",platform:"windows",checkedAt:1000,detected:true,available:true,authorized:true,free:true,running:true,capabilities:["gpu","gpu","python"]},{id:"a",platform:"linux",checkedAt:1000,detected:false,capabilities:["shell"]}]},2000);
 assert.equal(result.status,"ok"); assert.deepEqual(result.candidates.map(x=>x.platform),["linux","windows"]); assert.deepEqual(result.candidates[1].capabilities,["gpu","python"]); assert.equal(result.candidates[1].fresh,true);
});
test("rejects unknown platforms, missing ids and invalid timestamps",()=>{const result=normalizeInventorySnapshot({candidates:[{id:"x",platform:"macos",checkedAt:1000},{platform:"linux",checkedAt:1000},{id:"y",platform:"android",checkedAt:"invalid"}]},1000);assert.deepEqual(result.candidates,[]);});
test("stale or future timestamps are not fresh",()=>{const result=normalizeInventorySnapshot({candidates:[{id:"old",platform:"linux",checkedAt:-600000},{id:"future",platform:"android",checkedAt:5000}]},1000);assert.equal(result.candidates[0].fresh,false);assert.equal(result.candidates[1].fresh,false);});
test("invalid snapshot shape fails closed",()=>{assert.deepEqual(normalizeInventorySnapshot(null),{status:"invalid_snapshot",candidates:[]});});
