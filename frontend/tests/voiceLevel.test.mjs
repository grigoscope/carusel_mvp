import test from "node:test";
import assert from "node:assert/strict";
import {voiceIntensity} from "../.tmp-tests/voiceLevel.js";

test("silent PCM byte input produces no reactive glow",()=>{
  assert.equal(voiceIntensity(new Uint8Array(1024).fill(128)),0);
  assert.equal(voiceIntensity([]),0);
});
test("halo intensity follows louder recorded samples monotonically",()=>{
  const quiet=Uint8Array.from({length:512},(_,i)=>i%2?132:124);
  const medium=Uint8Array.from({length:512},(_,i)=>i%2?150:106);
  const loud=Uint8Array.from({length:512},(_,i)=>i%2?220:36);
  assert.ok(voiceIntensity(quiet)>=0);
  assert.ok(voiceIntensity(quiet)<voiceIntensity(medium));
  assert.ok(voiceIntensity(medium)<voiceIntensity(loud));
  assert.ok(voiceIntensity(loud)<=1);
});
