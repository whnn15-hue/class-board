import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyText, cleanObject, objectPayload, readObject, W, H } from '../web/js/canvas-model.js';
import { objectContent } from '../web/js/canvas-tools.js';

test('본문이 있는 일반 글과 잘못된 메타데이터는 그대로 둔다', () => {
  for (const body of ['한 줄\n두 줄', '<!--cb:canvas:1 not-json-->', '<!--cb:canvas:1 {"kind":"constructor"}-->', '<!--cb:canvas:2 {}-->']) {
    assert.equal(readObject({ body }), null);
    assert.equal(bodyText({ body }), body);
  }
  assert.equal(readObject(null), null);
  assert.equal(readObject({ body: 23 }), null);
});

test('개체 종류별로 저장 후 다시 읽었을 때 모양과 위치를 유지한다', () => {
  const samples = [
    { kind:'note', text:'민들레\n관찰', fill:'#fff1ab', bold:true, align:'center' },
    { kind:'text', text:'생각 모으기', size:33, locked:true, link:'https://example.org/' },
    { kind:'draw', points:[[0,0],[280,150],[999,999]], size:5 },
    { kind:'shape', shape:'hex', dash:'dashed', group:'abcd123' },
    { kind:'arrow', flipX:true, head:'both' },
    { kind:'sticker', text:'🌱' },
    { kind:'image', attachment:{type:'image', url:'https://example.org/plant.png'}, crop:[20,0,5,0], effect:'sepia' },
  ];
  for (const sample of samples) {
    const input = { ...sample, x:103, y:87.6, w:180, h:152, rotation:-16 };
    const p = objectPayload(input);
    assert.deepEqual(readObject(p), cleanObject(input));
    assert.equal(bodyText(p), sample.text || '');
    assert.equal(p.body.includes('plant.png'), false);
    assert.equal(readObject({ ...p, x:8 }).x, 8);
  }
});

test('위치와 색상, 링크, 첨부 형식을 검사하고 텍스트는 이스케이프한다', () => {
  const o = cleanObject({kind:'note', x:-18, y:900, w:W+3, h:30, stroke:'red;left:1px', link:'javascript:void(0)', text:'<b>안녕</b>'});
  assert.deepEqual([o.x,o.y,o.w,o.stroke,o.link], [0,H-30,W,'#252525',undefined]);
  assert.match(objectContent(o), /&lt;b&gt;안녕/);
  assert.equal(objectContent({kind:'image',attachment:{url:'data:text/html,foo'}}), '');
  assert.equal(cleanObject({kind:'image', attachment:{type:'link'}}), null);
});

test('5000자가 넘는 본문은 저장 직전에 중단한다', () => {
  assert.throws(() => objectPayload({kind:'text', text:'가'.repeat(5000)}), /너무 길어요/);
});
