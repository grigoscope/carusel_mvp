import test from "node:test";
import assert from "node:assert/strict";
import {unpackMullerZip,isMullerZip} from "../.tmp-tests/mullerZip.js";
import {mullerWeightFromFilename,mullerStyleFromFilename} from "../.tmp-tests/fontCatalog.js";
import {fontForSpan,parseInlineMarkdown} from "../.tmp-tests/richText.js";

// Synthetic test fixture only: three small dummy files, no proprietary font bytes.
const zipFixture="UEsDBBQAAAAIAMtEXF3RUk8hggAAAIAAAAAeAAAARm9udGZhYnJpYyAtIE11bGxlclJlZ3VsYXIub3Rmc/MLCXJ1Z2BkYmZhZWPn4OTi5uHl4xcQFBIWERUTl5CUkpaRlZNXUFRSVlFVU9fQ1NLW0dXTNzA0MjYxNTO3sLSytrG1s3dwdHJ2cXVz9/D08vbx9fMPCAwKDgkNC4+IjIqOiY2LT0hMSk5JTUvPyMzKzsnNyy8oLCouKS0rr6gEAFBLAwQUAAAACADLRFxdY0QAiYIAAACAAAAAGwAAAEZvbnRmYWJyaWMgLSBNdWxsZXJCb2xkLm90ZnPzC3Hy93FhYGRiZmFlY+fg5OLm4eXjFxAUEhYRFROXkJSSlpGVk1dQVFJWUVVT19DU0tbR1dM3MDQyNjE1M7ewtLK2sbWzd3B0cnZxdXP38PTy9vH18w8IDAoOCQ0Lj4iMio6JjYtPSExKTklNS8/IzMrOyc3LLygsKi4pLSuvAABQSwMEFAAAAAgAy0RcXTvuXdiCAAAAgAAAACEAAABGb250ZmFicmljIC0gTXVsbGVyQm9sZEl0YWxpYy5vdGZz8wvxDHH08XRmYGRiZmFlY+fg5OLm4eXjFxAUEhYRFROXkJSSlpGVk1dQVFJWUVVT19DU0tbR1dM3MDQyNjE1M7ewtLK2sbWzd3B0cnZxdXP38PTy9vH18w8IDAoOCQ0Lj4iMio6JjYtPSExKTklNS8/IzMrOyc3LLygsKi4pLQMAUEsDBBQAAAAIAMtEXF3KhebKDgAAAAwAAAAuAAAATGljZW5zZXMvRm9udGZhYnJpYyBTdGFuZGFyZCBGb250IExpY2Vuc2UuaHRtbMvJTE7NK05VKEmtKAEAUEsBAhQDFAAAAAgAy0RcXdFSTyGCAAAAgAAAAB4AAAAAAAAAAAAAAIABAAAAAEZvbnRmYWJyaWMgLSBNdWxsZXJSZWd1bGFyLm90ZlBLAQIUAxQAAAAIAMtEXF1jRACJggAAAIAAAAAbAAAAAAAAAAAAAACAAb4AAABGb250ZmFicmljIC0gTXVsbGVyQm9sZC5vdGZQSwECFAMUAAAACADLRFxdO+5d2IIAAACAAAAAIQAAAAAAAAAAAAAAgAF5AQAARm9udGZhYnJpYyAtIE11bGxlckJvbGRJdGFsaWMub3RmUEsBAhQDFAAAAAgAy0RcXcqF5soOAAAADAAAAC4AAAAAAAAAAAAAAIABOgIAAExpY2Vuc2VzL0ZvbnRmYWJyaWMgU3RhbmRhcmQgRm9udCBMaWNlbnNlLmh0bWxQSwUGAAAAAAQABABAAQAAlAIAAAAA";

test("extract only Muller files from a deflated ZIP, including BoldItalic",async()=>{
  const data=Buffer.from(zipFixture,"base64");
  const file=new File([data],"Muller_Font.zip",{type:"application/zip"});
  const files=await unpackMullerZip(file);
  assert.deepEqual(files.map(x=>x.name),[
    "Fontfabric - MullerRegular.otf","Fontfabric - MullerBold.otf",
    "Fontfabric - MullerBoldItalic.otf"
  ]);
  assert.equal(files[1].bytes.byteLength,128);
  assert.equal(isMullerZip(file.name),true);
  assert.equal(isMullerZip("Muller-Bold.otf"),false);
});

test("actual bought Muller font names resolve to separate normal / italic faces",()=>{
  assert.equal(mullerWeightFromFilename("Fontfabric - MullerRegular.otf"),400);
  assert.equal(mullerWeightFromFilename("Fontfabric - MullerBold.otf"),700);
  assert.equal(mullerWeightFromFilename("Fontfabric - MullerBoldItalic.otf"),700);
  assert.equal(mullerWeightFromFilename("Fontfabric - MullerExtraBold.otf"),800);
  assert.equal(mullerWeightFromFilename("Fontfabric - MullerBlack.otf"),900);
  assert.equal(mullerStyleFromFilename("Fontfabric - MullerBoldItalic.otf"),"italic");
});

test("inline bold uses Muller weight 700, bold italic uses a 700 italic face",()=>{
  const family="'SwipeLab Muller', Arial, sans-serif";
  const text=parseInlineMarkdown("текст **жирный** и ***жирный курсив***");
  const bold=text.find(x=>x.bold&&!x.italic);
  const both=text.find(x=>x.bold&&x.italic);
  assert.ok(bold && both);
  assert.match(fontForSpan(24,400,bold,family),/^700 24px/);
  assert.match(fontForSpan(24,400,both,family),/^italic 700 24px/);
  assert.match(fontForSpan(24,800,bold,family),/^800 24px/);
  assert.match(fontForSpan(24,400,bold,"Arial, sans-serif"),/^800 24px/);
});
