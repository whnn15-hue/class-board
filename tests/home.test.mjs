import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardAge, boardModifiedAt, mergeTeacherBoards } from '../web/js/dashboard.js';
import { CANVAS_STARTERS, createCanvasStarter } from '../web/js/canvas-starters.js';
import { readObject } from '../web/js/canvas-model.js';

test('선생님 목록은 기기의 최근 보드 수에 제한되지 않고 같은 주소를 한 번만 표시한다', () => {
  const managed = Array.from({ length: 135 }, (_, i) => ({
    slug: 'example-' + i, title: '관찰 일지', created_at: '2025-01-01T00:00:00Z',
  }));
  const recent = [
    { slug: 'visitor', admin: false, title: '이웃 반' },
    { slug: 'example-100', title: '처음 제목', at: 12345, coverImage: 'example' },
  ];
  const combined = mergeTeacherBoards(recent, managed);
  assert.equal(combined.length, 136);
  assert.equal(combined.filter(b => b.admin).length, 135);
  assert.equal(combined[0].admin, false);
  const updated = combined.find(b => b.slug === 'example-100');
  assert.equal(updated.title, '관찰 일지');
  assert.equal(updated.at, 12345);
  assert.equal(updated.coverImage, 'example');
  assert.equal(combined.at(-1).at, Date.parse('2025-01-01T00:00:00Z'));
  assert.equal(recent.length, 2);
  assert.equal(recent[1].title, '처음 제목');
  assert.equal(mergeTeacherBoards([], managed).length, 135);
});

test('서버 수정 시각은 마지막 열람 시각과 별개이고 서버 표지가 없을 때만 저장된 표지를 쓴다', () => {
  const lastSeen = Date.parse('2026-03-15T00:00:00Z');
  const recent = [
    { slug: 'one', at: lastSeen, coverImage: 'saved' },
    { slug: 'two', at: lastSeen - 1000, coverImage: 'old' },
  ];
  const merged = mergeTeacherBoards(recent, [
    { slug: 'one', coverImage: null, author: '봄', updated_at: '2026-03-02T00:00:00Z' },
    { slug: 'two', coverImage: 'new', author: '여름', updated_at: '2026-03-03T00:00:00Z' },
    { slug: 'three', backgroundImage: 'wallpaper', created_at: '2026-03-01T00:00:00Z' },
  ]);
  assert.equal(merged[0].at, lastSeen);
  assert.equal(merged[0].coverImage, 'saved');
  assert.equal(merged[1].coverImage, 'new');
  assert.equal(merged[1].author, '여름');
  assert.equal(merged[2].coverImage, 'wallpaper');
  assert.deepEqual(merged.sort((a, b) => boardModifiedAt(b) - boardModifiedAt(a)).map(b => b.slug),
    ['two', 'one', 'three']);
  assert.equal(boardModifiedAt(recent[0]), lastSeen);
});

test('보드 목록에서 지난 시간을 짧게 표시한다', () => {
  const now = Date.parse('2026-05-01T00:00:00Z');
  const age = seconds => boardAge(now - seconds * 1000, now);
  assert.equal(age(-5), '방금');
  assert.equal(age(60), '1분');
  assert.equal(age(3600), '1시간');
  assert.equal(age(86400), '하루');
  assert.equal(age(86400 * 29), '29일');
  assert.equal(age(86400 * 32), '1개월');
  assert.equal(age(86400 * 365), '1년');
});

test('샌드박스 양식은 카드와 편집 가능한 개체를 한 번에 만든다', async () => {
  const api = { importBoard: async data => data };
  const board = { title: '함께 생각하기', layout: 'canvas' };
  assert.equal(CANVAS_STARTERS.length, 4);
  for (const { id } of CANVAS_STARTERS) {
    const result = await createCanvasStarter(api, board, id);
    assert.equal(result.board, board);
    assert.equal(result.sections.length, id === 'presentation' ? 3 : 1);
    for (const section of result.sections) {
      const rows = result.posts.filter(p => p.section_id === section.id);
      assert.ok(rows.length);
      assert.ok(rows.every(p => readObject(p) && !readObject(p).locked));
    }
  }
  assert.throws(() => createCanvasStarter(api, board, 'unknown'), /샌드박스/);
});
