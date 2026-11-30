export function drawTiger(context, image, x, y, width, height) {
  if (!image.width || !image.height) return;
  const scale = Math.min(width / image.width, height / image.height);
  const drawnWidth = image.width * scale;
  const drawnHeight = image.height * scale;
  context.drawImage(image, x + (width - drawnWidth) / 2, y + height - drawnHeight, drawnWidth, drawnHeight);
}
