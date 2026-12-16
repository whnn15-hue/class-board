import { W, H, clamp, readObject } from './canvas-model.js';
import { objectContent } from './canvas-tools.js';

const SCALE = 2;
const filters = { grayscale:'grayscale(1)', sepia:'sepia(1)', contrast:'contrast(1.6)', blur:'blur(6px)' };

function paper(ctx, bg) {
  const dots = bg.startsWith('radial-gradient');
  if (bg.startsWith('linear-gradient(120deg')) {
    const dx = Math.cos(Math.PI / 6), dy = .5, span = (W * dx + H * dy) / 2;
    const gradient = ctx.createLinearGradient(W/2 - dx*span, H/2 - dy*span, W/2 + dx*span, H/2 + dy*span);
    gradient.addColorStop(0, '#ffebbb');
    gradient.addColorStop(.5, '#ffa6c6');
    gradient.addColorStop(1, '#b89ee7');
    ctx.fillStyle = gradient;
  } else ctx.fillStyle = dots ? '#fafafa' : bg.startsWith('#') ? bg : '#fff';
  ctx.fillRect(0, 0, W, H);
  if (dots) {
    ctx.fillStyle = '#bcbfc9';
    for (let x = 10; x < W; x += 20) for (let y = 10; y < H; y += 20) {
      ctx.beginPath();
      ctx.arc(x, y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (bg.startsWith('repeating-linear-gradient')) {
    ctx.fillStyle = '#ccd8e8';
    for (let y = 30; y < H; y += 31) ctx.fillRect(0, y, W, 1);
  } else if (bg.includes('24px 24px')) {
    ctx.fillStyle = '#c8d7e2';
    for (let x = 0; x < W; x += 24) ctx.fillRect(x, 0, 1, H);
    for (let y = 0; y < H; y += 24) ctx.fillRect(0, y, W, 1);
  }
}

// 첨부 사진은 직접 올린 래스터 파일만 읽어요. 외부 링크나 첨부 SVG는 불러오지 않아요.
async function photoSource(url) {
  if (typeof url === 'string' && /^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(url)) return url;
  const base = window.CLASS_BOARD_CONFIG?.supabaseUrl;
  if (!base || new URLSearchParams(location.search).has('demo')) throw new Error();
  const src = new URL(url);
  const uploads = new URL('/storage/v1/object/public/uploads/', base);
  if (!src.href.startsWith(uploads.href)) throw new Error();
  const response = await fetch(src, {
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok || !/^image\/(?:png|jpe?g|gif|webp)(?:;|$)/i.test(response.headers.get('content-type'))) throw new Error();
  return URL.createObjectURL(await response.blob());
}

async function artwork(ctx, o) {
  const { w, h } = o;
  const pad = 20; // 끝이 둥근 선과 화살촉이 그림의 경계에서 잘리지 않게 해요.
  let src;
  try {
    if (o.kind === 'image') src = await photoSource(o.attachment.url);
    else {
      // 그리기 도구가 숫자와 정해진 경로로 만든 도형, 선, 화살표만 SVG로 변환해요.
      const svg = objectContent(o);
      if (!svg) return;
      const inner = svg.replace('<svg', `<svg x="${pad}" y="${pad}" width="${w}" height="${h}" overflow="visible"`);
      const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="${w+2*pad}" height="${h+2*pad}">${inner}</svg>`;
      src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(frame);
    }
    const image = new Image();
    image.src = src;
    await image.decode();
    if (o.kind !== 'image') return ctx.drawImage(image, -pad, -pad, w+2*pad, h+2*pad);
    if (o.crop) {
      const [t,r,b,l] = o.crop.map(v => v / 100);
      ctx.beginPath();
      ctx.rect(l*w, t*h, (1-l-r)*w, (1-t-b)*h);
      ctx.clip();
    }
    ctx.filter = filters[o.effect] || 'none';
    const ratio = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    const dw = image.naturalWidth * ratio, dh = image.naturalHeight * ratio;
    ctx.drawImage(image, (w-dw)/2, (h-dh)/2, dw, dh);
  } catch {
    throw new Error(o.kind === 'image' ? '사진을 불러오지 못했어요. 첨부 사진과 인터넷 연결을 확인해 주세요.' : '도형을 그림으로 바꾸지 못했어요.');
  } finally {
    if (src?.startsWith('blob:')) URL.revokeObjectURL(src);
  }
}

function writing(ctx, o, font) {
  const { w, h } = o;
  if (o.kind === 'sticker') {
    const size = Math.min(w, h);
    ctx.font = `${size * .78}px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#252525';
    ctx.fillText(o.text.slice(0,16), w/2, h/2 + size * .28);
    return;
  }
  const note = o.kind === 'note', pad = note ? 14 : 5;
  const size = clamp(o.size, 10, 150), leading = size * 1.3;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, note ? 2 : 0);
  ctx.save();
  if (note) {
    ctx.shadowOffsetY = 2 * SCALE;
    ctx.shadowBlur = 5 * SCALE;
    ctx.shadowColor = '#35200620';
  }
  ctx.fillStyle = o.fill !== 'none' ? o.fill : note ? '#fff1ab' : 'transparent';
  ctx.fill();
  ctx.restore();
  ctx.clip();
  ctx.fillStyle = o.stroke === 'none' ? '#362a20' : o.stroke;
  ctx.font = `${o.bold ? 700 : 400} ${size}px ${font}`;
  ctx.textAlign = o.align;
  ctx.textBaseline = 'middle';
  const x = o.align === 'center' ? w/2 : o.align === 'right' ? w-pad : pad;
  let y = pad + leading/2;
  const segments = typeof Intl.Segmenter === 'function' && new Intl.Segmenter('ko');
  for (const paragraph of o.text.slice(0,1200).split(/\r?\n/)) {
    let line = '';
    for (const part of segments ? segments.segment(paragraph) : paragraph) {
      const char = part.segment || part;
      if (line && ctx.measureText(line + char).width > w - 2*pad) {
        ctx.fillText(line, x, y);
        y += leading;
        line = '';
      }
      if (y - leading/2 >= h) return;
      line += char;
    }
    ctx.fillText(line, x, y);
    y += leading;
  }
}

function legacyCard(p, i) {
  const text = [p.title, p.body, p.attachment?.name, p.author_name].filter(Boolean).join('\n');
  return {
    kind:'note', x:p.x ?? 40 + i%3 * 300, y:p.y ?? 40 + Math.floor(i/3)*220, w:270, h:185,
    rotation:0, text:text || '글', align:'left', fill:'#ffffff', stroke:'#161619', size:16,
  };
}

export async function saveCanvasPng(posts, background, filename) {
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('이 브라우저에서는 그림으로 저장할 수 없어요.');
  ctx.scale(SCALE, SCALE);
  paper(ctx, background);
  // 예전 캔버스 글이 화면 밖에 있으면 잘리지 않게 그림 전체를 줄여요.
  const shapes = posts.map((p, i) => readObject(p) || legacyCard(p, i));
  const fitScale = Math.min(1, W / Math.max(W, ...shapes.map(o => o.x + o.w + 40)), H / Math.max(H, ...shapes.map(o => o.y + o.h + 40)));
  if (fitScale < 1) ctx.scale(fitScale, fitScale);
  await document.fonts.ready;
  const font = getComputedStyle(document.querySelector('.layout-canvas') || document.body).fontFamily;
  for (const o of shapes) {
    ctx.save();
    ctx.translate(o.x + o.w/2, o.y + o.h/2);
    ctx.rotate(o.rotation * Math.PI / 180);
    ctx.translate(-o.w/2, -o.h/2);
    if (['note','text','sticker'].includes(o.kind)) writing(ctx, o, font);
    else await artwork(ctx, o);
    ctx.restore();
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('그림 파일을 만들지 못했어요. 다시 시도해 주세요.');
  const link = document.createElement('a');
  link.download = (filename || '샌드박스').replace(/\.png$/i, '').replace(/[\\/:*?"<>|]/g, '_') + '.png';
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
