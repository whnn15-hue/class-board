// 가져온 단색 배경도 사진 파일로 저장돼요. 배경 한 장을 그대로 표시하고
// 밝은 바탕이면 제목과 도구의 글자색만 바꿔요.
function lightBackdrop(image) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 12;
  const context = tile.getContext('2d');
  if (!context) return false;
  context.drawImage(image, 0, 0, 12, 12);
  const { data } = context.getImageData(0, 0, 12, 12);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250 || data[i] * .213 + data[i + 1] * .715 + data[i + 2] * .072 < 180) return false;
  }
  return true;
}

export function renderColumnWallpaper(page, url) {
  const current = page.querySelector('.column-wallpaper');
  if (url && current?.getAttribute('src') === url) {
    page.classList.toggle('dark', !current.classList.contains('light'));
    return;
  }
  current?.remove();
  if (!url) return;
  const image = new Image();
  image.alt = '';
  image.className = 'column-wallpaper';
  image.crossOrigin = 'anonymous';
  image.referrerPolicy = 'no-referrer';
  image.onload = () => {
    if (image.parentNode === page && lightBackdrop(image)) {
      image.classList.add('light');
      page.classList.remove('dark');
    }
  };
  // 외부 서버가 색상 읽기를 허용하지 않으면 기존 어두운 머리글로 표시해요.
  image.onerror = () => {
    if (image.parentNode !== page) return;
    image.onload = image.onerror = null;
    image.removeAttribute('crossorigin');
    image.src = url;
  };
  page.prepend(image);
  image.src = url;
}
