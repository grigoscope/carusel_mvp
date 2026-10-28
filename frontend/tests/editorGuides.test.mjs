import test from "node:test";
import assert from "node:assert/strict";
import {snapObjectCenter} from "../.tmp-tests/editorGuides.js";
import {isUserFontId,userFontFamily} from "../.tmp-tests/userFonts.js";
import {isFontId,fontFamilyFor} from "../.tmp-tests/fontCatalog.js";

test("center guides snap only when both axes are within a gentle threshold",()=>{
  const near=snapObjectCenter(438,445,200,140,1080,1080,10);
  assert.deepEqual(near,{x:440,y:445,vertical:true,horizontal:false});
  const both=snapObjectCenter(437,466,200,140,1080,1080,10);
  assert.deepEqual(both,{x:440,y:470,vertical:true,horizontal:true});
  const far=snapObjectCenter(400,350,200,140,1080,1080,10);
  assert.equal(far.vertical,false);
  assert.equal(far.horizontal,false);
});

test("Alt disables snapping so guides never block precise manual movement",()=>{
  const result=snapObjectCenter(439,469,200,140,1080,1080,10,true);
  assert.deepEqual(result,{x:439,y:469,vertical:false,horizontal:false});
});

test("custom fonts use an allowlisted stable ID, never arbitrary CSS",()=>{
  const id="userfont-0123456789abcdef0123456789abcdef";
  assert.equal(isUserFontId(id),true);
  assert.equal(isFontId(id),true);
  assert.equal(isFontId("userfont-hello"),false);
  assert.equal(isFontId("userfont-a');color:red;--"),false);
  assert.equal(fontFamilyFor(id),userFontFamily(id));
  assert.equal(fontFamilyFor("arial"),"Arial, sans-serif");
});
