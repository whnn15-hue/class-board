// 외부 링크는 자동으로 열지 않아요. 비공개 파일은 화면에 사용 중인 서명 주소 그대로 읽어요.
function canPreview(url) {
  if (/^data:application\/pdf;base64,/i.test(url)) return true;
  const base = window.CLASS_BOARD_CONFIG?.supabaseUrl?.replace(/\/$/, '');
  if (!base || new URLSearchParams(location.search).has('demo')) return false;
  return url.startsWith(base + '/functions/v1/drive-media/file/') ||
    url.startsWith(base + '/storage/v1/object/public/uploads/');
}

async function firstPage(job) {
  if (!job.cards.size) return;
  const pdf = await import('../assets/pdfjs/pdf.min.mjs');
  if (!job.cards.size) return;
  const assets = new URL('../assets/pdfjs/', import.meta.url).href;
  pdf.GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.min.mjs';
  const task = job.task = pdf.getDocument({
    url: job.url, cMapUrl: assets + 'cmaps/', wasmUrl: assets + 'wasm/',
    disableStream: true, disableAutoFetch: true, rangeChunkSize: 512 * 1024,
    maxImageSize: 32000000, canvasMaxAreaInBytes: 16777216,
    stopAtErrors: true, verbosity: 0,
  });
  const timer = setTimeout(() => task.destroy().catch(() => {}), 30000);
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(640 / width, 900 / height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport, annotationMode: pdf.AnnotationMode.DISABLE }).promise;
    const image = canvas.toDataURL('image/webp', .92);
    for (const card of job.cards) card.showPage(image);
    job.image = image;
  } finally {
    clearTimeout(timer);
    job.task = null;
    if (!task.destroyed) await task.destroy();
  }
}

// 화면 가까이 온 PDF만 하나씩 그려요. 실시간으로 같은 카드를 다시 그릴 때는 표지를 재사용해요.
const jobs = new Map();
let queue = Promise.resolve();
const visible = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    const job = target.job;
    if (!isIntersecting || !job) continue;
    visible.unobserve(target);
    if (job.started) continue;
    job.started = true;
    queue = queue.then(() => firstPage(job)).catch(() => { /* 열 수 없는 문서는 기존 파일 링크로 표시 */ });
  }
}, { rootMargin: '160px' });

customElements.define('pdf-thumbnail', class extends HTMLElement {
  connectedCallback() {
    const url = this.querySelector('a')?.href;
    if (!url || !this.closest('article.post') || !canPreview(url)) return;
    const job = this.job = jobs.get(url) || { url, cards: new Set() };
    jobs.set(url, job);
    job.cards.add(this);
    if (job.image) this.showPage(job.image);
    else if (!job.started) visible.observe(this);
  }

  disconnectedCallback() {
    visible.unobserve(this);
    const job = this.job;
    if (!job) return;
    this.job = null;
    job.cards.delete(this);
    queueMicrotask(() => {
      if (job.cards.size) return;
      jobs.delete(job.url);
      job.task?.destroy().catch(() => {});
    });
  }

  showPage(src) {
    if (this.classList.contains('pdf-attachment')) return;
    const link = this.querySelector('a');
    const image = new Image();
    image.src = src;
    image.alt = '';
    image.draggable = false;
    link.title = link.download || 'PDF';
    link.setAttribute('aria-label', link.querySelector('.fc-text').innerText.replace(/\n/g, ' '));
    link.replaceChildren(image);
    link.classList.add('pdf-cover');
    this.classList.replace('file-att', 'pdf-attachment');
    const name = link.download.replace(/\.pdf$/i, '').trim();
    if (this.hasAttribute('data-caption') && name && !/^(첨부\s*파일|파일|media|attachment|file|[\da-f-]{32,})$/i.test(name)) {
      const caption = document.createElement('span');
      caption.className = 'pdf-caption';
      caption.textContent = name;
      this.append(caption);
    }
  }
});
