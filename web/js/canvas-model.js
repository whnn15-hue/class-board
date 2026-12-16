// 도형도 하나의 게시물입니다. 게시물 본문 끝에 버전을 붙인 그리기 정보를
// 보관해 기존 권한, 실시간 동기화, 보관함과 복원 경로를 그대로 사용합니다.
// 첨부 파일과 좌표는 기존 필드에만 저장합니다.
const marker = '<!--cb:canvas:1 ';
const kinds = { text: '텍스트', note: '메모', sticker: '스티커', image: '이미지', arrow: '화살표', draw: '그림', shape: '도형' };
export const W = 1118, H = 630;
export const clamp = (n, low, high) => Math.min(high, Math.max(low, Number.isFinite(n) ? n : low));
const color = (c, fallback) => typeof c === 'string' && /^(#[a-f0-9]{6}|none)$/i.test(c) ? c : fallback;

export function cleanObject(input) {
  if (!input || typeof input.kind !== 'string' || !Object.hasOwn(kinds, input.kind)) return null;
  const w = clamp(input.w, 4, W), h = clamp(input.h, 4, H);
  const obj = {
    kind: input.kind, w, h,
    x: clamp(input.x, 0, W - w), y: clamp(input.y, 0, H - h),
    rotation: clamp(input.rotation ?? 0, -360, 360),
    stroke: color(input.stroke, '#252525'), fill: color(input.fill, 'none'),
    size: clamp(input.size ?? (['text','note'].includes(input.kind) ? 26 : 4), 1, 260),
    bold: !!input.bold, align: ['left','center','right'].includes(input.align) ? input.align : 'left',
    text: typeof input.text === 'string' ? input.text : '',
  };
  if (obj.kind === 'image') {
    if (input.attachment?.type !== 'image') return null;
    obj.attachment = input.attachment;
    if (['grayscale','sepia','contrast','blur'].includes(input.effect)) obj.effect = input.effect;
    if (Array.isArray(input.crop) && input.crop.length === 4) obj.crop = input.crop.map(v => clamp(v, 0, 45));
  }
  if (typeof input.shape === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(input.shape)) obj.shape = input.shape;
  if (['end','both','none'].includes(input.head)) obj.head = input.head;
  if (['dashed','dotted','solid'].includes(input.dash)) obj.dash = input.dash;
  for (const k of ['flipX','flipY','locked']) if (input[k]) obj[k] = true;
  if (typeof input.group === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(input.group)) obj.group = input.group;
  if (obj.kind === 'draw' && Array.isArray(input.points)) {
    obj.points = input.points.slice(0, 350).filter(Array.isArray).map(([x,y]) => [clamp(x,0,1000),clamp(y,0,1000)]);
  }
  if (typeof input.link === 'string' && /^https?:\/\//i.test(input.link)) {
    try { obj.link = new URL(input.link).href; } catch { /* 잘못된 링크 무시 */ }
  }
  return obj;
}

export function readObject(p) {
  const body = typeof p?.body === 'string' ? p.body : '';
  const idx = body.lastIndexOf(marker);
  if (idx < 0 || !body.endsWith('-->')) return null;
  try {
    const meta = JSON.parse(body.slice(idx + marker.length, -3));
    return cleanObject({ ...meta, text: body.slice(0, idx).trimEnd(), x: p.x, y: p.y, attachment: p.attachment });
  } catch { return null; }
}

export function bodyText(p) {
  return readObject(p)?.text ?? p?.body ?? '';
}

export function objectPayload(input) {
  const o = cleanObject(input);
  if (!o) throw new Error('개체를 확인해 주세요.');
  const { x, y, text, attachment, ...meta } = o;
  const body = (text ? text + '\n' : '') + marker + JSON.stringify(meta) + '-->';
  if (body.length > 5000) throw new Error('글이나 선이 너무 길어요. 둘로 나눠 주세요.');
  return { title: kinds[o.kind], body, x, y, ...(attachment ? { attachment } : {}) };
}
