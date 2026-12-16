import { objectPayload } from './canvas-model.js';

export const CANVAS_STARTERS = [
  { id: 'brainstorm', title: '브레인스토밍 웹', desc: '가운데 주제와 연결되는 생각을 적어요.' },
  { id: 'presentation', title: '프레젠테이션', desc: '카드에 발표할 내용을 차례대로 담아요.' },
  { id: 'venn', title: '벤 다이어그램', desc: '같은 점은 두 원이 겹치는 곳에 적어요.' },
  { id: 'question', title: '오늘의 질문', desc: '오늘의 질문을 적고 친구들의 답을 모아요.' },
];

const text = (value, x, y, w, size, stroke, bold = false) => ({
  kind: 'text', text: value, x, y, w, h: Math.ceil(size * 1.3) + 14, size, stroke, bold, align: 'center',
});
const shape = (name, x, y, w, h, stroke, fill = 'none') => ({
  kind: 'shape', shape: name, x, y, w, h, stroke, fill, size: 6,
});
const line = (x, y, dx, dy, stroke) => ({
  kind: 'arrow', head: 'none', x: x - 6, y: y - 6, w: dx + 12, h: dy + 12, stroke, size: 6,
});

function brainstorm() {
  const orange = '#f59a60';
  const objects = [
    line(210, 315, 698, 0, orange), line(559, 100, 0, 430, orange),
    shape('ellipse', 415, 230, 288, 170, orange, '#fff2e6'),
    text('주제', 449, 284, 220, 38, '#873a1a', true),
  ];
  for (const [x, y] of [[559, 100], [908, 315], [559, 530], [210, 315]]) {
    objects.push(
      shape('round', x - 158, y - 78, 316, 156, orange, '#ffffff'),
      text('생각', x - 123, y - 26, 246, 31, '#783817'),
    );
  }
  return objects;
}

function presentation() {
  return ['발표 제목', '주요 내용', '마무리'].map((title, i) => ({
    title,
    objects: [
      text(String(i + 1), 76, 85, 90, 55, '#915100', true),
      line(190, 127, 850, 0, '#f8c84c'),
      text(title, 110, 244, 898, 60, '#342817', true),
      text(i ? '내용을 입력하세요' : '발표자 이름', 110, 355, 898, 32, '#6a5941'),
    ],
  }));
}

function venn() {
  return [
    shape('ellipse', 12, 18, 660, 594, '#70cf76'),
    shape('ellipse', 446, 18, 660, 594, '#43c3ae'),
    text('첫 번째', 100, 280, 320, 42, '#216928', true),
    text('공통점', 472, 286, 174, 34, '#323e38', true),
    text('두 번째', 698, 280, 320, 42, '#176459', true),
  ];
}

function question() {
  return [
    text('?', 459, 25, 200, 130, '#ac49d1', true),
    text('오늘의 질문', 79, 200, 960, 52, '#562473', true),
    { kind: 'note', text: '내 생각', align: 'center', x: 419, y: 350, w: 280, h: 205,
      size: 30, stroke: '#51365d', fill: '#f1dffa' },
  ];
}

// 카드와 그 안의 개체를 한 번에 저장해 연결이 끊겨도 일부만 만들어지지 않게 해요.
export function createCanvasStarter(api, board, starterId) {
  const starter = CANVAS_STARTERS.find(item => item.id === starterId);
  if (!starter || board.layout !== 'canvas') throw new Error('샌드박스 형식을 확인해 주세요.');
  const pages = starterId === 'presentation'
    ? presentation()
    : [{ title: starter.title, objects: { brainstorm, venn, question }[starterId]() }];
  const sections = pages.map(({ title }, i) => ({ id: String(i + 1), title, position: i + 1 }));
  const posts = pages.flatMap(({ objects }, i) => objects.map((obj, j) => ({
    ...objectPayload(obj), section_id: sections[i].id, position: j + 1,
  })));
  return api.importBoard({ board, sections, posts });
}
