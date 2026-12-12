import { captionAt, captionAlpha, CAPTION_DELAY_MS, CAPTION_FADE_MS, CAPTION_HOLD_MS } from './RangeCaption.js';
import { pixelGrid, pixelUnit } from '../render/PixelRenderPolicy.js';
import { pixelFontText, measurePixelText, drawPixelText, PIXEL_ADVANCE, PIXEL_LINE_ADVANCE } from './PixelFont.js';

export function captionAccessibleText(caption) {
  if (!caption) return '';
  return [caption.biome?.title, caption.biome?.ecoregion,
    ...(caption.rows || []).map(row => [row.label, row.name, row.region].filter(Boolean).join(' · ')),
    caption.stats, caption.credit].filter(Boolean).join('\n');
}
function wrap(text, maxChars) {
  const words = pixelFontText(String(text).trim().replace(/\s+/gu, ' ')).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!word) continue;
    if (line && [...`${line} ${word}`].length <= maxChars) { line += ` ${word}`; continue; }
    if (line) lines.push(line);
    const chars = [...word];
    while (chars.length > maxChars) lines.push(chars.splice(0, maxChars).join(''));
    line = chars.join('');
  }
  if (line) lines.push(line);
  return lines;
}
/** Layout in native grid space. All required names/credits survive pagination. */
export function layoutPixelCaption(caption, { grid = pixelGrid(), localMs = 0 } = {}) {
  if (!caption) return null;
  const unit = Math.round(pixelUnit(grid)), padding = 6 * unit;
  const maxWidth = grid.width - padding * 2;
  const maxChars = Math.floor((maxWidth / unit + 1) / PIXEL_ADVANCE);
  const required = [...(caption.rows || []).filter(row => row.name).map(row => [row.label, row.name].filter(Boolean).join(': ')), caption.credit].filter(Boolean);
  const textLines = required.flatMap(text => wrap(text, maxChars));
  if (!textLines.length) return null;
  if (caption.biome?.title) {
    const title = wrap(caption.biome.title, maxChars);
    if (textLines.length + title.length <= 6) textLines.unshift(...title);
  }
  const pageCount = Math.ceil(textLines.length / 6);
  const holdStart = CAPTION_DELAY_MS + CAPTION_FADE_MS;
  const progress = Math.max(0, Math.min(1, (localMs - holdStart) / CAPTION_HOLD_MS));
  const pageIndex = Math.min(pageCount - 1, Math.floor(progress * pageCount));
  const visible = textLines.slice(pageIndex * 6, (pageIndex + 1) * 6);
  const width = Math.max(...textLines.map(line => measurePixelText(line, unit)));
  const height = visible.length * PIXEL_LINE_ADVANCE * unit;
  const bounds = { x: grid.width - padding - width, y: grid.height - padding - height, width, height };
  const lines = visible.map((text, i) => ({ text, x: bounds.x, y: bounds.y + unit + i * PIXEL_LINE_ADVANCE * unit, width: measurePixelText(text, unit) }));
  return { lines, pageIndex, pageCount, bounds, accessibleText: captionAccessibleText(caption) };
}
/** Called after effects, on the captured composition, before quantization. */
export function drawPixelCaption(ctx, captions, songMs, { grid = pixelGrid(), compact = false } = {}) {
  const up = captionAt(captions, songMs);
  if (!up) return null;
  const alpha = captionAlpha(up.localMs);
  if (!(alpha > 0)) return null;
  // On the moving landscape keep a single place name. The complete,
  // selectable provenance and elevation credits live in the details panel.
  const caption = up.caption;
  const place = caption.rows?.at(-1)?.name || caption.biome?.title;
  const display = compact && place ? { rows: [{ name: place }] } : caption;
  const layout = layoutPixelCaption(display, { grid, localMs: up.localMs });
  if (!layout) return null;
  const unit = Math.round(pixelUnit(grid));
  ctx.save();
  const plate = alpha * (compact ? .44 : .72);
  ctx.globalAlpha = plate;
  ctx.fillStyle = '#000000';
  const b = layout.bounds;
  ctx.fillRect(b.x, b.y, b.width, b.height);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#f2f0f8';
  for (const line of layout.lines) drawPixelText(ctx, line.text, line.x, line.y, unit);
  ctx.restore();
  // `plate`: the box's opacity, for layers composited over the frame later
  // (the Landscape cast) to show through it as they would beneath it.
  return { ...layout, plate, accessibleText: captionAccessibleText(caption) };
}
const detailsCaptions = new WeakMap();
export function setCaptionDetails(element, caption) {
  if (!element || detailsCaptions.has(element) && detailsCaptions.get(element) === caption) return;
  detailsCaptions.set(element, caption);
  element.hidden = !caption;
  const body = element.querySelector('p');
  if (body) body.textContent = captionAccessibleText(caption);
}
