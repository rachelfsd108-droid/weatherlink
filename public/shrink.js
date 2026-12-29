// Phones take huge pictures, so the browser shrinks them first. This also drops location data hidden in the file.
async function shrink(file) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  for (const [side, quality] of [[1600, 0.82], [1400, 0.72], [1100, 0.65], [800, 0.6]]) {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const canvas = el('canvas', null, { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length * 0.75 < 650_000) return data;
  }
  throw new Error('התמונה גדולה מדי.');
}
