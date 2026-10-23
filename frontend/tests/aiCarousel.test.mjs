import test from "node:test";
import assert from "node:assert/strict";
import {shouldShowAiHint,validAiInput} from "../.tmp-tests/aiCarousel.js";

test("promotion appears on exactly 10% of uniform refresh outcomes",()=>{
  const values=Array.from({length:1000},(_,i)=>i/1000);
  assert.equal(values.filter(shouldShowAiHint).length,100);
  assert.equal(shouldShowAiHint(0),true);
  assert.equal(shouldShowAiHint(.09999),true);
  assert.equal(shouldShowAiHint(.1),false);
  assert.equal(shouldShowAiHint(1),false);
  assert.equal(shouldShowAiHint(NaN),false);
});
test("AI form accepts 3-12 total cards and sufficiently detailed prompts",()=>{
  const payload={prompt:"Сделай карусель про FastAPI для новичков",slideCount:6,mode:"auto"};
  assert.equal(validAiInput(payload),true);
  for(const count of [2,13,5.2,Infinity]) assert.equal(validAiInput({...payload,slideCount:count}),false);
  assert.equal(validAiInput({...payload,prompt:"кратко"}),false);
  assert.equal(validAiInput({...payload,prompt:"x".repeat(3001)}),false);
  assert.equal(validAiInput({...payload,mode:"unknown"}),false);
  for(const mode of ["steps","case","list"])assert.equal(validAiInput({...payload,mode}),true);
});
