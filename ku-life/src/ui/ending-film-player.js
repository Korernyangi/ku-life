import {
  actorSize, costumePoses, createEndingFilmScene, filmPlates, filmPoses, fps, height, rasterScale, width,
} from './ending-film-scene.js';

const plateUrls = import.meta.glob('../../scripts/ending-film-plates/*.png', {
  query: '?url', import: 'default', eager: true,
});
const poseUrls = import.meta.glob('../../scripts/ending-film-actors/*.webp', {
  query: '?url', import: 'default', eager: true,
});

async function loadImages(names, urlFor) {
  return new Map(await Promise.all(names.map(async name => {
    const image = new Image();
    image.src = urlFor(name);
    await image.decode();
    return [name, image];
  })));
}

let studioImages;
const costumes = new Map();

export async function mountEndingFilm(video, filmFrame, filmId, costume) {
  studioImages ??= Promise.all([
    loadImages(filmPlates, name => plateUrls[`../../scripts/ending-film-plates/${name}.png`]),
    loadImages(filmPoses, name => poseUrls[`../../scripts/ending-film-actors/${name}.webp`]),
  ]).catch(error => {
    studioImages = undefined;
    throw error;
  });
  if (!costumes.has(costume)) {
    costumes.set(costume, loadImages(costumePoses, pose =>
      `${import.meta.env.BASE_URL}ending-film/major/${costume}/${pose}.webp`).catch(error => {
      costumes.delete(costume);
      throw error;
    }));
  }
  const [[plates, cast], protagonist] = await Promise.all([studioImages, costumes.get(costume)]);
  if (!video.isConnected) return () => {};

  const canvas = document.createElement('canvas');
  canvas.width = filmFrame.width = width * rasterScale;
  canvas.height = filmFrame.height = height * rasterScale;
  const actor = document.createElement('canvas');
  actor.width = actor.height = actorSize * rasterScale;
  const scene = createEndingFilmScene({ canvas, filmFrame, actor, plates, cast, protagonist });

  let lastFrame = -1;
  let frameRequest = null;
  const onVideoFrame = typeof video.requestVideoFrameCallback === 'function';
  const events = new AbortController();
  const paint = seconds => {
    const frame = Math.floor(seconds * fps + .01);
    if (frame === lastFrame) return;
    scene.drawFrame(filmId, frame);
    lastFrame = frame;
  };

  const tick = (_, metadata) => {
    frameRequest = null;
    if (!video.isConnected) return;
    paint(metadata?.mediaTime ?? video.currentTime);
    if (!video.paused) scheduleFrame();
  };
  const scheduleFrame = () => {
    if (frameRequest !== null) return;
    frameRequest = onVideoFrame ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
  };
  const cancelFrame = () => {
    if (frameRequest === null) return;
    if (onVideoFrame) video.cancelVideoFrameCallback(frameRequest);
    else cancelAnimationFrame(frameRequest);
    frameRequest = null;
  };

  paint(video.currentTime);
  filmFrame.hidden = false;
  filmFrame.dataset.costume = costume;
  const options = { signal: events.signal };
  video.addEventListener('play', scheduleFrame, options);
  video.addEventListener('pause', cancelFrame, options);
  video.addEventListener('seeked', () => paint(video.currentTime), options);
  if (!video.paused) scheduleFrame();

  return () => {
    cancelFrame();
    events.abort();
  };
}
