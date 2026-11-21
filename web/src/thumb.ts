// Thumbnail → small JPEG (base64) for the model. YouTube thumbnails (i.ytimg.com) allow CORS,
// so the engine page can fetch them without extra extension permissions; data: URLs work too.
export async function thumbnailJpeg(url: string, maxWidth = 448): Promise<string> {
  const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!r.ok) throw new Error(`thumbnail ${r.status}`);
  const bmp = await createImageBitmap(await r.blob());
  const scale = Math.min(1, maxWidth / bmp.width);
  const canvas = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
