import { drawTiger } from './tiger-art.js';

const majorsByCostume = {
  arch: ['architecture', 'civil-engineering', 'geography-education'],
  biz: ['business', 'industrial', 'home-economics', 'public-admin', 'health-policy'],
  campus: ['interdisciplinary', 'undergraduate', 'physical-education', 'global-open'],
  chem: ['chemistry', 'chemical-engineering', 'life-science', 'biotech', 'food-science', 'ecology', 'biosystems'],
  cs: ['computer-science', 'artificial-intelligence', 'communications', 'cyber-defense', 'smart-security'],
  econ: ['economics', 'food-economics'],
  eng: ['english', 'korean', 'german', 'french', 'chinese', 'russian', 'japanese', 'spanish',
    'linguistics', 'english-education', 'korean-education'],
  history: ['history', 'korean-history', 'classical-chinese', 'history-education', 'global-korea'],
  math: ['math', 'math-education'],
  med: ['medicine', 'nursing', 'biomedical', 'health-environment'],
  media: ['media', 'entertainment', 'design'],
  phil: ['philosophy', 'education'],
  physics: ['physics', 'earth-science', 'engineering-open', 'materials', 'mechanical', 'electrical', 'semiconductor', 'energy', 'mobility'],
  psy: ['psychology'],
  soc: ['sociology', 'politics', 'international'],
  stats: ['statistics', 'data-science'],
};

export const tigerCostumes = new Map(Object.entries(majorsByCostume)
  .flatMap(([costume, majors]) => majors.map(major => [major, costume])));

const portraitImages = new Map();

export function tigerCostume(majorId) {
  return tigerCostumes.get(majorId) ?? 'campus';
}

export function tigerUrl(majorId) {
  return `${import.meta.env.BASE_URL}characters/${tigerCostume(majorId)}.webp`;
}

function loadTiger(majorId, upperBody) {
  const costume = tigerCostume(majorId);
  const url = upperBody ? `${import.meta.env.BASE_URL}characters/portraits/${costume}.webp` : tigerUrl(majorId);
  if (!portraitImages.has(url)) {
    const image = new Image();
    image.src = url;
    portraitImages.set(url, image);
  }
  return portraitImages.get(url);
}

export function paintTigerPortrait(canvas, majorId, { upperBody = false } = {}) {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  context.fillStyle = '#d9e5e8';
  context.fillRect(0, 0, width, height);

  const image = loadTiger(majorId, upperBody);
  const paint = () => {
    if (upperBody) drawTiger(context, image, 5, 7, width - 10, height - 7);
    else drawTiger(context, image, 6, 6, width - 12, height - 12);
  };
  if (image.naturalWidth) {
    paint();
    return Promise.resolve();
  }
  return image.decode().then(paint, () => {});
}
