// Run from ku-life with FFmpeg (including libass) and @napi-rs/canvas installed.
// Pass ending IDs to render only those films.
// ENDING_FILM_FONT can point to a different Korean font file.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { endingFilmAudio } from './ending-film-audio.mjs';
import { ENDINGS } from '../src/atlas/endings.js';
import {
  actorSize, createEndingFilmScene, filmPlates, filmPoses, fps, frameCount, height, rasterScale, width,
} from '../src/ui/ending-film-scene.js';

const canvas = createCanvas(width * rasterScale, height * rasterScale);
const filmFrame = createCanvas(canvas.width, canvas.height);
const actor = createCanvas(actorSize * rasterScale, actorSize * rasterScale);
const font = process.env.ENDING_FILM_FONT ?? '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';
if (!GlobalFonts.registerFromPath(font, 'Ending Film Korean')) throw new Error('Korean film font could not be loaded');

async function loadArt(directory, names, extension) {
  return new Map(await Promise.all(names.map(async name => {
    const path = fileURLToPath(new URL(`${directory}/${name}.${extension}`, import.meta.url));
    return [name, await loadImage(path)];
  })));
}

const [plates, cast] = await Promise.all([
  loadArt('./ending-film-plates', filmPlates, 'png'),
  loadArt('./ending-film-actors', filmPoses, 'webp'),
]);
const { films, drawFrame } = createEndingFilmScene({
  canvas, filmFrame, actor, plates, cast, fontFamily: '"Ending Film Korean"',
});
const ctx = canvas.getContext('2d');

function* frames(id, shots) {
  const total = shots.reduce((sum, [, , , camera]) => sum + frameCount(camera), 0);
  for (let frame = 0; frame < total; frame++) {
    drawFrame(id, frame);
    yield Buffer.from(filmFrame.data());
  }
}

const subtitlePreamble = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,Noto Sans CJK KR,36,&H00C7C4EF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,66,66,13,1
Style: Beat,Noto Sans CJK KR,40,&H00A5CFE7,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,8,90,90,873,1
Style: Story,Noto Sans CJK KR,60,&H00F0F1FF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,90,90,924,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

function assTime(frame) {
  const centiseconds = Math.round(frame * 100 / fps);
  const minutes = Math.floor(centiseconds / 6000);
  const seconds = Math.floor(centiseconds / 100) % 60;
  return `0:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds % 100).padStart(2, '0')}`;
}

function wrapSubtitle(sentence) {
  ctx.font = '10px "Ending Film Korean"';
  if (ctx.measureText(sentence).width <= 275) return sentence;
  const words = sentence.split(' ');
  const mid = ctx.measureText(sentence).width / 2;
  const split = words.findIndex((_, i) => ctx.measureText(words.slice(0, i + 1).join(' ')).width >= mid) + 1;
  return words.slice(0, split).join(' ') + '\\N' + words.slice(split).join(' ');
}

function filmSubtitles(id, shots) {
  let start = 0;
  let entries = '';
  for (const [, heading, subtitle, camera = {}] of shots) {
    const end = start + frameCount(camera);
    if (heading) entries += `Dialogue: 0,${assTime(start)},${assTime(end)},Beat,,0,0,0,,${heading}\n`;
    if (subtitle) entries += `Dialogue: 0,${assTime(start)},${assTime(end)},Story,,0,0,0,,${wrapSubtitle(subtitle)}\n`;
    start = end;
  }
  const title = id === 'cafe' ? '' : `Dialogue: 0,0:00:00.00,${assTime(start)},Title,,0,0,0,,${ENDINGS[id].title}\n`;
  return subtitlePreamble + title + entries;
}

const directory = new URL('../src/assets/ending-films/', import.meta.url);
const requested = process.argv.slice(2);
if (requested.some(id => !Object.hasOwn(films, id))) throw new Error('Unknown ending film');
await mkdir(directory, { recursive: true });
const temp = await mkdtemp(join(tmpdir(), 'ku-ending-films-'));
try {
  for (const [id, shots] of Object.entries(films)) {
    if (requested.length && !requested.includes(id)) continue;
    const endingId = id.startsWith('cafe-') ? 'cafe' : id;
    const output = fileURLToPath(new URL(`${id}.mp4`, directory));
    const subtitles = `${id}.ass`;
    const audio = `${id}.wav`;
    await writeFile(join(temp, subtitles), filmSubtitles(endingId, shots));
    await writeFile(join(temp, audio), endingFilmAudio(id, shots.map(([, , , camera = {}]) => frameCount(camera) / fps)));
    const ffmpeg = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba',
      '-s', `${canvas.width}x${canvas.height}`, '-r', String(fps), '-i', 'pipe:0',
      '-i', audio, '-c:a', 'aac', '-b:a', '96k', '-shortest',
      '-vf', `scale=1920:1080:flags=neighbor,ass=${subtitles}`, '-c:v', 'libx264',
      '-profile:v', 'high', '-level', '4.0', '-preset', 'fast',
      '-pix_fmt', 'yuv420p', '-crf', '17', '-movflags', '+faststart', '-threads', '3', output,
    ], { cwd: temp, stdio: ['pipe', 'ignore', 'inherit'] });
    const [exit] = await Promise.all([once(ffmpeg, 'exit'), pipeline(Readable.from(frames(id, shots)), ffmpeg.stdin)]);
    if (exit[0] !== 0) throw new Error(`Video encoding failed for ${id}`);
    console.log(output);
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
