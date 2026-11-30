import { inject } from '@vercel/analytics';
import { injectSpeedInsights } from '@vercel/speed-insights';

import { drawPixelBackground } from '../ui/pixel-backgrounds.js';
import { paintTigerPortrait, tigerCostume } from '../ui/major-tigers.js';
import { drawFestivalPhoto } from '../ui/ending-clues.js';
import { AtlasGame } from './game.js';
import { EXPERIENCES, ITEMS, LEGACY_ENDINGS, RULES, STATS, STATUSES, cashText } from './config.js';
import { ENDINGS, archiveEndingInfo, careerOptions, endingChoices, endingScore, majorEnding, normalizeEnding } from './endings.js';
import { employmentForEnding } from './employment.js';
import { findMajor } from './majors.js';
import { openAdmission } from './admission.js';
import { showEndingProfile } from './ending-profile.js';
import { createEndingPreview } from './ending-preview.js';
import { cafeFilmPlan } from './cafe-film.js';
import familyFilm from '../assets/ending-films/family.mp4?url';
import recoveryFilm from '../assets/ending-films/recovery.mp4?url';
import cafeFilm from '../assets/ending-films/cafe.mp4?url';
import cafeShortFilm from '../assets/ending-films/cafe-short.mp4?url';
import cafeRestFilm from '../assets/ending-films/cafe-rest.mp4?url';
import newspaperFilm from '../assets/ending-films/newspaper.mp4?url';
import clawFilm from '../assets/ending-films/claw.mp4?url';
import { itemSprite, paintSprites, paintTrophy, statSprite } from './sprites.js';
import { animateArcade, arcadeMenu, arcadeScreen, mountClaw } from './arcade-ui.js';
import { currentPlayer, openAccount, openAccountCallback, openLandingAccount, playerAccessToken, watchPlayer } from './auth.js';
import { availableRewindSemesters, firstChangedChoice, recordSemesterStart, rewindStateAt } from './rewind.js';
import { createRewindAccess, readRewindStorage } from './rewind-access.js';
import { rewindCheckoutPreview, rewindComparisonMarkup, rewindPicker } from './rewind-ui.js';
import { createRewindPreview } from './rewind-preview.js';
import './atlas.css';
import './arcade.css';

// Initialize Vercel Web Analytics
inject();

// Initialize Vercel Speed Insights
injectSpeedInsights();

const root = document.querySelector('#atlas');
const storageKey = 'ku-life:atlas:v1';
const termCount = RULES.termEvents.length;
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const signed = value => value > 0 ? `+${value}` : `−${Math.abs(value)}`;
const signedCash = value => `${value > 0 ? '+' : '−'}${cashText(Math.abs(value))}`;
const gpaText = value => value == null ? '미산출' : `${value.toFixed(2)} / 4.50`;
const typeName = { consumable: '소모형', permanent: '영구형', conditional: '조건형' };
const eventType = { fixed: '학기 일정', special: '특별 이벤트', campus: '학교 행사', random: '일상', conditional: '조건부', chain: '후속 사건', crisis: '위기', academic: '학업', fallback: '일상' };
const savedPhase = { event: '이벤트 진행 중', result: '선택 결과', term: '학기 결산', career: '졸업 진로 선택', ended: '플레이 완료' };
const endingEntries = Object.entries(ENDINGS);
const basicEndings = endingEntries.filter(([, ending]) => !ending.hidden);
const hiddenEndings = endingEntries.filter(([, ending]) => ending.hidden);
const endingFilms = new Map([
  ['family', familyFilm], ['recovery', recoveryFilm], ['cafe', cafeFilm],
  ['newspaper', newspaperFilm], ['claw', clawFilm],
]);
const cafeFilmCuts = { full: cafeFilm, short: cafeShortFilm, rest: cafeRestFilm };
const endingStorageKey = 'ending:';
const variantStorageKey = 'ending-major:';
const unlockedEndings = new Set();
const endingVariants = new Map(endingEntries.map(([id]) => [id, new Map()]));
const rewindPage = new URLSearchParams(location.search).get('rewind');
const rewindPreview = import.meta.env.VITE_REWIND_PREVIEW === '1'
  && ['preview', 'preview-checkout', 'preview-return'].includes(rewindPage);
const rewindClient = createRewindAccess(playerAccessToken, rewindPreview ? sessionStorage : null);
const previewId = import.meta.env.VITE_ENDING_PREVIEW === '1'
  ? new URLSearchParams(window.location.search).get('ending-preview') : null;
const clawPreview = (import.meta.env.DEV || import.meta.env.VITE_CLAW_PREVIEW === '1')
  && (window.location.protocol === 'file:' || new URLSearchParams(window.location.search).get('preview') === 'claw');
let game = rewindPreview ? createRewindPreview() : previewId ? createEndingPreview(previewId) : null;
if (clawPreview && !rewindPreview) {
  const { state } = new AtlasGame();
  game = new AtlasGame({ ...state, phase: 'term' });
  game.beginArcade('claw');
}
const inPreview = Boolean(game);
const rewindPreviewSource = rewindPreview ? game.state : null;
let screen = inPreview ? 'game' : 'title';
let notice = '';
let storageNotice = '';
let saved;
let accountId = null;
let challengeRun = null;
let challengeBusy = false;
let rewindPanel = null;
let rewindSession = null;
let rewindPlaying = false;

function accountStorageKey(part) {
  return `${storageKey}:${accountId}:${part}`;
}

function loadSave() {
  saved = undefined;
  storageNotice = '';
  if (!accountId) return;
  try {
    const data = JSON.parse(localStorage.getItem(accountStorageKey('game')) || 'null');
    if (data?.version === 1 && Object.hasOwn(savedPhase, data.phase) && data.stats && data.inventory && Array.isArray(data.history)) saved = data;
  } catch {
    storageNotice = '이 브라우저에서 저장 기록을 읽을 수 없습니다.';
  }
}

function persist() {
  if (rewindPlaying) {
    rewindSession.state = game.state;
    try {
      (rewindPreview ? sessionStorage : localStorage).setItem(rewindStorageKey('branch'), JSON.stringify(rewindSession));
      storageNotice = '';
    } catch {
      storageNotice = '이 브라우저에서 치팅모드 회차를 저장하지 못했어요.';
    }
    return;
  }
  if (inPreview || !accountId || challengeRun) return;
  if (!game.event?.ending) recordSemesterStart(game.state);
  saved = game.state;
  try {
    localStorage.setItem(accountStorageKey('game'), JSON.stringify(saved));
    storageNotice = '';
  } catch {
    storageNotice = '브라우저 저장소에 기록을 남길 수 없습니다.';
  }
}

function present(message = '') {
  notice = message;
  persist();
  if (openNewEndingFilm()) return;
  render(true);
}

function termLabel(semester) {
  return `${Math.ceil(semester / 2)}학년 ${semester % 2 ? '1' : '2'}학기`;
}

function rewindStorageKey(part) {
  return rewindPreview ? `ku-life:rewind-preview:${part}` : accountStorageKey(`rewind:${part}`);
}

function rewindSource() {
  return rewindPreviewSource ?? saved;
}

function loadRewindBranch() {
  rewindSession = rewindPreview || accountId
    ? readRewindStorage(rewindPreview ? sessionStorage : localStorage, rewindStorageKey('branch')) : null;
}

function hasRewindBranch() {
  const source = rewindSource();
  return source?.phase === 'ended' && rewindSession?.sourceId === source.id
    && rewindSession.state?.version === 1 && Object.hasOwn(savedPhase, rewindSession.state.phase);
}

function readRewindDraft() {
  const draft = readRewindStorage(sessionStorage, rewindStorageKey('draft'));
  return draft && draft.sourceId === rewindSource()?.id && availableRewindSemesters(rewindSource()).includes(draft.semester)
    ? draft : null;
}

function saveRewindDraft(semester) {
  const previous = readRewindDraft();
  if (previous?.semester === semester) return previous;
  const draft = { sourceId: rewindSource().id, semester, requestId: crypto.randomUUID() };
  sessionStorage.setItem(rewindStorageKey('draft'), JSON.stringify(draft));
  return draft;
}

function clearRewindQuery() {
  const url = new URL(location.href);
  if (rewindPreview) url.searchParams.set('rewind', 'preview');
  else url.searchParams.delete('rewind');
  history.replaceState(history.state, '', url);
}

async function refreshRewindAccess({ focus = false } = {}) {
  const panel = rewindPanel;
  panel.busy = true;
  panel.message = '이용권을 확인하는 중이에요.';
  render(focus);
  try {
    panel.status = await rewindClient.access();
    panel.message = panel.returning && panel.status === 'purchase_required'
      ? '결제 확인 중이에요. 잠시 뒤 이용권을 다시 확인해 주세요.' : '';
    if (panel.status === 'unlimited') panel.returning = false;
  } catch (error) {
    panel.message = error.message;
  } finally {
    panel.busy = false;
    if (rewindPanel === panel && screen === 'rewind-picker') render(focus);
  }
}

function openRewindPicker(returning = false) {
  const source = rewindSource();
  const semesters = availableRewindSemesters(source);
  if (!semesters.length) return;
  rewindPlaying = false;
  rewindPanel = { semester: readRewindDraft()?.semester ?? semesters.at(-1), status: null, returning };
  screen = 'rewind-picker';
  void refreshRewindAccess({ focus: true });
}

function showOriginalEnding() {
  const source = rewindSource();
  if (!source || rewindPanel?.busy) return;
  rewindPlaying = false;
  rewindPanel = null;
  game = new AtlasGame(source);
  screen = 'game';
  notice = '';
  render(true);
}

function resumeRewindBranch() {
  if (!hasRewindBranch()) return;
  rewindPlaying = true;
  rewindPanel = null;
  game = new AtlasGame(rewindSession.state);
  screen = 'game';
  notice = '';
  render(true);
}

async function startRewind() {
  const panel = rewindPanel;
  if (!panel || panel.busy || !panel.status || (panel.returning && panel.status === 'purchase_required')) return;
  const source = rewindSource();
  const state = rewindStateAt(source, panel.semester);
  if (!state) return;
  panel.busy = true;
  panel.message = panel.status === 'purchase_required' ? '결제창을 여는 중이에요.' : '학기 시작 상태를 불러오는 중이에요.';
  render();
  try {
    const draft = saveRewindDraft(panel.semester);
    if (panel.status === 'purchase_required') {
      const { checkoutUrl, status } = await rewindClient.checkout();
      if (rewindPanel !== panel) return;
      if (checkoutUrl) {
        location.assign(checkoutUrl);
      } else {
        panel.status = status;
        panel.message = '';
      }
      return;
    }
    const { branchId } = await rewindClient.start(draft);
    if (rewindPanel !== panel) return;
    if (!branchId) {
      panel.status = 'purchase_required';
      panel.message = '';
      return;
    }
    rewindSession = { branchId, sourceId: source.id, semester: panel.semester, state };
    resumeRewindBranch();
    persist();
    if (storageNotice) render(true);
    else sessionStorage.removeItem(rewindStorageKey('draft'));
  } catch (error) {
    panel.message = error.message;
  } finally {
    panel.busy = false;
    if (rewindPanel === panel && screen === 'rewind-picker') render();
  }
}

function statIcons(key, value) {
  return Array.from({ length: Math.ceil(RULES.statMax / 2) }, (_, index) => {
    const fill = Math.min(2, Math.max(0, value - index * 2));
    return statSprite(key, ['empty', 'half', 'full'][fill]);
  }).join('');
}

function statusIcons(ids) {
  if (!ids.length) return '';
  return `<ul class="status-icons" aria-label="현재 상태이상">${ids.map(id => {
    const { name, detail, icon } = STATUSES[id];
    const descriptionId = `status-description-${id}`;
    return `<li class="status-marker">
      <button type="button" class="status-toggle" aria-label="${escape(name)}" aria-describedby="${descriptionId}" aria-expanded="false"><span aria-hidden="true">${icon}</span></button>
      <span class="status-tooltip" id="${descriptionId}" role="tooltip"><strong>${escape(name)}</strong>
        ${escape(detail)}${id === 'depression' ? '<small>이 설명은 게임 규칙이며 의학적 진단에 해당하지 않습니다.</small>' : ''}
      </span>
    </li>`;
  }).join('')}</ul>`;
}

function statPanel() {
  const { stats, cash, boosts, phase, receipt, majorId } = game.state;
  const major = findMajor(majorId);
  const rows = Object.entries(STATS).map(([key, { name }]) => {
    const delta = ['result', 'ended'].includes(phase) ? receipt?.stats[key] : 0;
    const motion = delta > 0 ? ' increased' : delta < 0 ? ' decreased' : '';
    return `
    <div class="stat-row${motion}">
      <div><dt>${name}</dt><dd>${stats[key]} <span>/ ${RULES.statMax}</span></dd></div>
      <div class="sprite-meter">${statIcons(key, stats[key])}</div>
    </div>`;
  }).join('');
  return `
    <aside class="player-panel" aria-labelledby="player-title">
      <canvas class="student-photo" width="96" height="112" role="img" aria-label="${escape(major ? major.name + ' 호랑이 캐릭터' : '호랑이 캐릭터')}"></canvas>
      <h2 id="player-title">학생 상태</h2>
      ${major ? `<p class="student-major">${escape(major.name)}</p>` : ''}
      <dl class="stat-list">${rows}</dl>
      <dl class="balances">
        <div><dt>보유 자금</dt><dd data-balance>${cashText(cash)}</dd></div>
        <div><dt>누적 평점</dt><dd>${gpaText(game.gpa)}</dd></div>
      </dl>
      ${boosts.nextGpa ? '<p class="active-item">다음 학기 평점에 전공 족보 적용 예정</p>' : ''}
      ${boosts.chance ? '<p class="active-item">다음 확률형 선택에 행운의 부적 적용 예정</p>' : ''}
      ${statusIcons(game.statuses)}
    </aside>`;
}

function titleScreen() {
  loadEndings();
  if (saved?.phase === 'ended') {
    const id = normalizeEnding(saved.ending)?.id;
    unlockEnding(id, saved.majorId, employmentForEnding(saved, id)?.id);
  }
  const major = findMajor(saved?.majorId);
  return `
    <main class="landing">
      <div class="landing-art"><canvas class="scene-canvas" width="640" height="360" aria-hidden="true"></canvas></div>
      <button type="button" class="landing-account secondary" data-action="account">
        <strong>${currentPlayer() ? '내 계정' : '로그인'}</strong>
      </button>
      <div class="landing-layout">
      <section class="landing-card">
        <p class="context-label">고려대학교 대학생활 전략 시뮬레이션</p>
        <h1 tabindex="-1">KU-LIFE</h1>
        <p>공부, 사람, 생활비 사이에서 무엇을 우선할지 정하며 졸업까지 걸어가세요.</p>
      </section>
      <section class="entry-panel" aria-label="게임 시작">
        ${saved ? `<button type="button" class="entry-button entry-primary" data-action="resume" aria-labelledby="resume-label" aria-describedby="resume-details">
          <canvas class="save-portrait" width="96" height="112" aria-hidden="true"></canvas>
          <span><strong id="resume-label">${saved.phase === 'ended' ? '지난 결과 보기' : '이어하기'}</strong><small id="resume-details">${major ? escape(major.name) + ' · ' : ''}${termLabel(saved.semester)} · ${savedPhase[saved.phase]}</small></span><span aria-hidden="true">→</span>
        </button>` : ''}
        ${hasRewindBranch() ? `<button type="button" class="entry-button" data-action="rewind-resume">
          <span><strong>치팅모드 ${rewindSession.state.phase === 'ended' ? '결과 보기' : '이어하기'}</strong><small>${termLabel(rewindSession.semester)}에서 시작한 회차</small></span>
        </button>` : ''}
        <button type="button" class="entry-button ${saved ? '' : 'entry-primary'}" data-action="new" aria-labelledby="new-label" aria-describedby="new-details">
          <span><strong id="new-label">입학하기</strong><small id="new-details">학과를 골라 1학년부터 시작</small></span><span aria-hidden="true">→</span>
        </button>
        <button type="button" class="entry-button" data-action="challenge-open">
          <span><strong>도전모드</strong><small>${accountId ? '무작위 학과 · 낮은 초기 스탯과 자금' : '무작위 학과 · 로그인 필요'}</small></span><span aria-hidden="true">→</span>
        </button>
        <p class="challenge-status notice" role="status"></p>
        ${storageNotice ? `<p class="notice" role="status">${escape(storageNotice)}</p>` : ''}
        <div class="entry-footer">
          <button type="button" class="entry-archive" data-action="archive" aria-labelledby="archive-label" aria-describedby="archive-count">
            <strong id="archive-label">엔딩 도감</strong><span id="archive-count">${unlockedEndings.size} / ${endingEntries.length}</span>
          </button>
          <button type="button" class="entry-trophy" data-action="ranking" aria-label="도전 순위표" title="도전 순위표">
            <canvas width="16" height="16" aria-hidden="true"></canvas>
          </button>
        </div>
      </section>
      </div>
    </main>`;
}

function gameHeader() {
  const { semester, phase, termEvents, history, grades } = game.state;
  const total = RULES.termEvents[semester - 1];
  const solved = termEvents.length - Number(phase === 'event');
  const remaining = RULES.termEvents.slice(semester).reduce((sum, amount) => sum + amount, 0);
  const overall = history.length + (grades.length >= semester ? 0 : Math.max(0, total - solved)) + remaining;
  const progressLabel = phase === 'event' && game.event.ending ? '마지막 선택'
    : phase === 'event' || phase === 'result' ? `이벤트 ${termEvents.length} / ${total}` : `${semester} / ${termCount}학기`;
  return `
    <header class="atlas-header game-header">
      <button class="wordmark" data-action="title" aria-label="KU-LIFE 시작 화면">KU-LIFE</button>
      <div class="progress-panel">
        <strong>${challengeRun ? '도전모드 · ' : rewindPlaying ? '치팅모드 · ' : ''}${termLabel(semester)}</strong><span>${progressLabel}</span>
        <progress max="${overall}" value="${history.length}" aria-label="전체 이벤트 진행도"></progress>
      </div>
      <nav aria-label="기록 및 도구">
        ${rewindPlaying ? '<button data-action="rewind-original">원래 엔딩</button>' : ''}
        ${screen !== 'game' ? '<button data-action="game">게임으로</button>' : ''}
        <button data-action="inventory" aria-current="${screen === 'inventory' ? 'page' : 'false'}">인벤토리</button>
        <button data-action="grades" aria-current="${screen === 'grades' ? 'page' : 'false'}">학점 기록</button>
      </nav>
    </header>`;
}

function sceneMarkup() {
  return '<div class="event-art"><canvas class="scene-canvas" width="640" height="360" aria-hidden="true"></canvas></div>';
}

const festivalPhotoLabels = { ipselenti: '입실렌티 사진', koyeonjeon: '고연전 사진' };

function festivalPhotos(ids) {
  return `<div class="festival-photos">${ids.map(id => `
    <figure>
      <canvas width="96" height="56" data-festival-photo="${id}" role="img" aria-label="행사 사진 구석에 앉은 주황색 고양이"></canvas>
      <figcaption>${festivalPhotoLabels[id]}</figcaption>
    </figure>`).join('')}</div>`;
}

function showEvent() {
  const event = game.event;
  return `${sceneMarkup()}
    <article class="panel event-panel${event.kind === 'special' || event.ending ? ' special-event' : ''}">
      <p class="context-label">${event.ending ? '마지막 선택' : eventType[event.kind]}</p>
      <h1 tabindex="-1">${escape(event.title)}</h1>
      <p class="event-description">${escape(event.description)}</p>
      ${event.id === 'newspaper_extra' ? festivalPhotos(Object.keys(festivalPhotoLabels)) : ''}
      <ul class="choices">${event.choices.map((choice, index) => {
        const reasons = game.choiceReasons(choice);
        return `<li><button data-action="choose" data-value="${index}" data-token="${game.eventToken}" ${reasons.length ? 'disabled' : ''}>${escape(choice.text)}${choice.chance ? '<small>결과가 달라질 수 있어요</small>' : ''}${reasons.length ? `<small class="lock-reason">${reasons.map(escape).join(' · ')}</small>` : ''}</button></li>`;
      }).join('')}</ul>
    </article>`;
}

function changeChips(changes) {
  return Object.entries(changes).map(([key, value]) => {
    const stat = STATS[key];
    const color = value > 0 ? 'gain' : 'loss';
    if (stat) {
      return `<li class="${color} stat-chip" title="${stat.name}">${statSprite(key)}<span class="sr-only">${stat.name} </span>${signed(value)}</li>`;
    }
    return `<li class="${color}">${escape(ITEMS[key]?.name ?? key)} ${signed(value)}</li>`;
  }).join('');
}

function receiptList(receipt) {
  const changes = changeChips(receipt.stats) + changeChips(receipt.items);
  const cash = receipt.cash ? `<li class="${receipt.cash > 0 ? 'gain' : 'loss'}">자금 ${signedCash(receipt.cash)}</li>` : '';
  const status = receipt.gained.map(id => `<li class="loss">발생 · ${escape(STATUSES[id].name)}</li>`).join('')
    + receipt.cleared.map(id => `<li class="gain">해제 · ${escape(STATUSES[id].name)}</li>`).join('');
  const content = changes + cash + status;
  return content ? `<ul class="changes">${content}</ul>` : '<p class="muted">기록에 남는 수치 변화가 없어요.</p>';
}

function showReceipt() {
  const receipt = game.state.receipt;
  const lastEvent = game.state.termEvents.length === RULES.termEvents[game.state.semester - 1];
  const firstFestivalVisit = Object.hasOwn(festivalPhotoLabels, receipt.eventId) && receipt.flags?.includes(receipt.eventId);
  return `${sceneMarkup()}
    <article class="panel">
      <p class="context-label">선택 결과${receipt.chance ? ` · ${receipt.chance.won ? '성공' : '실패'}` : ''}</p>
      <h1 tabindex="-1">${escape(receipt.title)}</h1>
      <p class="subline">${escape(receipt.choice)}</p>
      <p class="event-description">${escape(receipt.message)}</p>
      ${firstFestivalVisit ? festivalPhotos([receipt.eventId]) : ''}
      ${receiptList(receipt)}
      <div class="actions"><button class="primary" data-action="next-event">${lastEvent ? '학기 평점 확인' : '다음 이벤트'}</button></div>
    </article>`;
}

function showTerm() {
  const { semester, grades, gradeNotes, minigame } = game.state;
  if (minigame?.kind) return arcadeScreen(minigame);
  if (minigame) return `
    <article class="panel">
      <p class="context-label">학기 말 활동</p>
      <h1 tabindex="-1">미니게임</h1>
      <p class="event-description">전달한 보유 자금 <strong>${cashText(minigame.balance)}</strong></p>
      <p class="muted">현재 연결된 미니게임이 없으면 아래 버튼으로 상점에 돌아갈 수 있습니다.</p>
      <div class="actions"><button class="primary" data-action="exit-minigame">상점으로 돌아가기</button></div>
    </article>`;
  if (screen === 'arcade') return arcadeMenu(game);
  const stock = game.stock().map(id => {
    const item = ITEMS[id];
    return `<li data-shop-item="${id}"><div class="item-info">${itemSprite(id)}
        <div><h3 tabindex="-1">${escape(item.name)}</h3><p class="subline">${typeName[item.type]} · ${cashText(item.price)}</p><p>${escape(item.detail)}</p></div>
      </div>
      <div class="shop-item-actions">
        <div class="shop-quantity">
          <input type="number" min="1" step="1" ${item.type === 'consumable' ? '' : 'max="1" readonly'} value="1" required inputmode="numeric" aria-label="${escape(item.name)} 구매 수량">
          <button type="button" class="secondary" data-action="buy" data-value="${id}"></button>
        </div>
        <div class="shop-message"><small class="lock-reason"></small><small class="shop-feedback" role="status"></small></div>
      </div></li>`;
  }).join('');
  const effects = changeChips(gradeNotes.stats);
  const adjustment = changeChips(gradeNotes.adjustment ?? {});
  const gradeFactors = [
    gradeNotes.intelligence != null && `학기 말 지능 ${gradeNotes.intelligence} / ${RULES.statMax}`,
    gradeNotes.bonus > 0 && `아이템 가산 +${gradeNotes.bonus.toFixed(2)}`,
    gradeNotes.penalty > 0 && `컨디션 감점 −${gradeNotes.penalty.toFixed(2)}`,
  ].filter(Boolean);
  return `
    <article class="panel">
      <p class="context-label">${termLabel(semester)} 종료</p>
      <h1 tabindex="-1">학기 정산</h1>
      <dl class="term-grades">
        <div><dt>학기 평점</dt><dd>${gpaText(grades.at(-1))}</dd></div>
        <div><dt>누적 평점</dt><dd>${gpaText(game.gpa)}</dd></div>
      </dl>
      <p class="muted">지능이 높을수록 높은 평점이 나올 확률이 커집니다.</p>
      ${gradeFactors.length ? `<p class="muted grade-factors">${gradeFactors.join(' · ')}</p>` : ''}
      ${adjustment ? `<p class="muted">학기 종료 스탯 조정</p><ul class="changes">${adjustment}</ul>` : ''}
      ${effects ? `<ul class="changes">${effects}</ul>` : ''}
      <div class="term-actions actions"><button class="primary" data-action="next-term">${semester !== termCount ? '다음 학기' : game.gpa < RULES.graduationGpa ? '최종 결과 보기' : '졸업 후 진로 선택'}</button><button class="secondary" data-action="arcade-menu" ${game.arcadePlayed ? 'disabled' : ''}>${game.arcadePlayed ? '미니게임 완료' : '미니게임'}</button></div>
      <section class="shop" aria-labelledby="shop-title">
        <h2 id="shop-title">학기 말 상점</h2>
        <ul class="items">${stock}</ul>
      </section>
    </article>`;
}

function shopQuantity(input) {
  const quantity = input.valueAsNumber;
  return Number.isSafeInteger(quantity) && quantity >= 1 && input.validity.valid ? quantity : null;
}

function updateShop(shop) {
  for (const row of shop.querySelectorAll('[data-shop-item]')) {
    const id = row.dataset.shopItem;
    const input = row.querySelector('input[type="number"]');
    const button = row.querySelector('button');
    const quantity = shopQuantity(input);
    const reason = quantity === null ? '1 이상의 정수를 입력해 주세요.' : game.buyReason(id, quantity);
    input.disabled = Boolean(game.buyReason(id));
    button.disabled = Boolean(reason);
    button.textContent = quantity === null ? '구매' : `${quantity}개 구매`;
    button.setAttribute('aria-label', `${ITEMS[id].name} ${button.textContent}`);
    row.querySelector('.lock-reason').textContent = reason;
  }
}

function purchaseFromShop(button, id) {
  const shop = button.closest('.shop');
  const row = button.closest('[data-shop-item]');
  const input = row.querySelector('input[type="number"]');
  const quantity = shopQuantity(input);
  if (quantity === null || !game.buy(id, quantity)) return;

  persist();
  clearShopFeedback(shop);
  input.value = 1;
  root.querySelector('[data-balance]').textContent = cashText(game.state.cash);
  const message = `${ITEMS[id].name} ${quantity}개 구매 완료.`;
  row.querySelector('.shop-feedback').textContent = [message, storageNotice].filter(Boolean).join(' ');
  updateShop(shop);
  if (button.disabled) row.querySelector('h3').focus({ preventScroll: true });
}

function clearShopFeedback(shop) {
  for (const status of shop.querySelectorAll('.shop-feedback:not(:empty)')) status.textContent = '';
}

function showInventory() {
  const list = Object.entries(game.state.inventory).map(([id, count]) => {
    const item = ITEMS[id];
    const reason = game.useReason(id);
    return `<li><div class="item-info">${itemSprite(id)}
      <div><h3>${escape(item.name)} <span>×${count}</span></h3><p class="subline">${typeName[item.type]}</p><p>${escape(item.detail)}</p></div>
    </div>
      ${item.type === 'consumable' ? `<div><button class="secondary" data-action="use" data-value="${id}" ${reason ? 'disabled' : ''}>사용<span class="sr-only"> ${escape(item.name)}</span></button>${reason ? `<small class="lock-reason">${escape(reason)}</small>` : ''}</div>` : ''}</li>`;
  }).join('');
  return `<article class="panel"><h1 tabindex="-1">인벤토리</h1>
    ${list ? `<ul class="items">${list}</ul>` : '<p class="event-description">보유 아이템이 없습니다. 학기 말 상점에서 구매할 수 있어요.</p>'}
    <div class="actions"><button class="primary" data-action="game">게임으로 돌아가기</button></div></article>`;
}

function showGrades() {
  const rows = game.state.grades.map((grade, index) => `<tr><th scope="row">${termLabel(index + 1)}</th><td>${gpaText(grade)}</td></tr>`).join('');
  return `<article class="panel"><h1 tabindex="-1">학점 기록</h1>
    ${rows ? `<table><thead><tr><th scope="col">학기</th><th scope="col">평점</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row">누적</th><td>${gpaText(game.gpa)}</td></tr></tfoot></table>` : '<p class="event-description">첫 학기를 마치면 학점이 여기에 표시됩니다.</p>'}
    <div class="actions"><button class="primary" data-action="game">게임으로 돌아가기</button></div></article>`;
}

function summaryList(title, values) {
  return `<section class="summary"><h2>${title}</h2>${values.length ? `<ul>${values.map(value => `<li>${escape(value)}</li>`).join('')}</ul>` : '<p class="muted">기록 없음</p>'}</section>`;
}

function showCareer() {
  const { majorId } = game.state;
  const major = findMajor(majorId);
  const options = careerOptions(game.state, game.gpa);
  const routes = options.map(({ id, route, reasons }) => {
    const ending = majorEnding(id, majorId, employmentForEnding(game.state, id));
    const suggested = id === route && major?.routes.includes(route);
    const description = ending.title !== ENDINGS[id].title ? `<small>${escape(ending.title)}</small>` : '';
    const status = reasons.length
      ? `<small class="lock-reason"><span aria-hidden="true">🔒 </span>잠김 · ${reasons.map(escape).join(' / ')}</small>`
      : '<small>선택 가능</small>';
    return `<li><button type="button" data-action="career" data-value="${id}" data-route="${route}" ${reasons.length ? 'disabled' : ''}>
      ${ending.icon} ${escape(ENDINGS[id].title)}${suggested ? ' <span class="major-route">전공 추천</span>' : ''}
      ${description}${status}
    </button></li>`;
  }).join('');
  return `${sceneMarkup()}<article class="panel">
    <h1 tabindex="-1">${major?.terms ? '여덟 학기 이후의 길' : '졸업 후 어디로 갈까요?'}</h1>
    <p class="event-description">${major ? escape(major.name) + ' · ' : ''}지금까지 쌓은 경험과 최종 스탯으로 열린 진로를 골라보세요.</p>
    ${major?.terms ? `<p class="subline">이 학과의 ${major.terms}학기 과정 중 게임은 8학기까지 진행돼요. 이후 진로는 후일담으로 이어져요.</p>` : ''}
    <ul class="choices career-choices">${routes}</ul>
  </article>`;
}

function recordEndingVariant(id, majorId, employerId) {
  const variants = endingVariants.get(id);
  if (!variants || (majorId && !findMajor(majorId))) return null;
  const employer = employmentForEnding({ majorId, ending: { id, employerId } }, id);
  if ((employerId && employer?.id !== employerId) || (!majorId && !employer)) return null;
  const key = employer ? `${majorId ?? ''}:${employer.id}` : majorId;
  if (variants.has(key)) return null;
  variants.set(key, { majorId, employer });
  return key;
}

function loadEndings() {
  if (!accountId || inPreview) return;
  const variants = accountStorageKey(variantStorageKey);
  try {
    for (const [id] of endingEntries) {
      if (localStorage.getItem(accountStorageKey(endingStorageKey + id)) === '1') unlockedEndings.add(id);
    }
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(variants)) continue;
      const [id, majorId, employerId] = key.slice(variants.length).split(':');
      if (recordEndingVariant(id, majorId, employerId)) unlockedEndings.add(id);
    }
  } catch {
    // Discovered endings are still available for the current session.
  }
}

function unlockEnding(id, majorId, employerId) {
  if (!endingVariants.has(id)) return;
  const firstEnding = !unlockedEndings.has(id);
  const newVariant = recordEndingVariant(id, majorId, employerId);
  unlockedEndings.add(id);
  if (inPreview || !accountId) return;
  try {
    if (firstEnding) localStorage.setItem(accountStorageKey(endingStorageKey + id), '1');
    if (newVariant) localStorage.setItem(accountStorageKey(variantStorageKey + id + ':' + newVariant), '1');
  } catch {
    // The main save path reports unavailable browser storage.
  }
}

function openArchive() {
  loadEndings();
  const groups = [
    { title: '기본 엔딩', entries: basicEndings },
    { title: '히든 엔딩', entries: hiddenEndings },
  ];
  const dialog = document.createElement('dialog');
  dialog.className = 'atlas-dialog ending-archive';
  dialog.setAttribute('aria-labelledby', 'archive-title');
  dialog.innerHTML = `<button type="button" class="secondary dialog-close" data-action="close-dialog" aria-label="엔딩 도감 닫기" autofocus>×</button>
    <h2 id="archive-title">엔딩 도감</h2>
    ${groups.map(({ title, entries }) => {
      const count = entries.filter(([id]) => unlockedEndings.has(id)).length;
      return `<section><h3>${title} <span>${count} / ${entries.length}</span></h3><ul>${entries.map(([id, ending]) => {
        const unlocked = unlockedEndings.has(id);
        const { icon, title, description } = archiveEndingInfo(ending, unlocked);
        const variants = unlocked ? [...endingVariants.get(id).values()].map(({ majorId, employer }) => {
          const major = findMajor(majorId);
          const variant = majorEnding(id, majorId, employer);
          const label = employer ? [major?.name, variant.title].filter(Boolean).join(' · ') : major.name;
          const heading = employer ? '' : `<p><strong>${escape(variant.title)}</strong></p>`;
          return `<details><summary>${escape(label)}</summary>${heading}<p>${escape(variant.description)}</p></details>`;
        }).join('') : '';
        return `<li class="${unlocked ? '' : 'locked'}"><span aria-hidden="true">${icon}</span><div>
          <strong>${escape(title)}</strong> <span class="archive-state">${unlocked ? '발견' : '미발견'}</span>
          ${description ? `<p>${escape(description)}</p>` : ''}${variants ? `<div class="archive-variants">${variants}</div>` : ''}
        </div></li>`;
      }).join('')}</ul></section>`;
    }).join('')}`;
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  root.append(dialog);
  dialog.showModal();
}

function currentEnding(playthrough = game) {
  const { ending, majorId } = playthrough.state;
  const legacy = !Object.hasOwn(ending, 'route');
  const info = (legacy ? LEGACY_ENDINGS.find(item => item.id === ending.id)
    : majorEnding(ending.id, majorId, employmentForEnding(playthrough.state, ending.id))) ?? ENDINGS.ordinary;
  if (!legacy && ending.id === 'ordinary' && !ending.route) {
    return {
      ...info, id: ending.id, legacy, major: findMajor(majorId)?.name,
      description: '졸업 사정표를 보니 누적 평점이 졸업 기준에 못 미쳤다. 학사지원팀에 연락해 다음 학기에 어떤 과목을 다시 들을지 정했다.',
      keepsake: { label: '다음 학기 메모', text: '재수강 가능한 과목과 정정 기간부터 확인하기.' },
    };
  }
  return { ...info, id: ending.id, legacy, major: findMajor(majorId)?.name };
}

function openNewEndingFilm() {
  return screen === 'game' && game?.state.phase === 'ended' && openEndingFilm(currentEnding());
}

function festivalFilmMemory(endingId, history) {
  if (endingId !== 'newspaper') return '';
  const memories = Object.keys(festivalPhotoLabels).map(id => history.find(receipt =>
    receipt.eventId === id && receipt.flags?.includes(id)
    && Number.isInteger(receipt.semester) && receipt.semester >= 1 && receipt.semester <= termCount));
  if (memories.some(receipt => !receipt)) return '';
  return `<div class="film-memory" aria-label="이번 플레이의 축제 관람 기록">${memories.map(receipt => `
    <span>${termLabel(receipt.semester)} · ${festivalPhotoLabels[receipt.eventId]}</span>`).join('')}</div>`;
}

function openEndingFilm(ending) {
  const cafeCut = ending.id === 'cafe' ? cafeFilmPlan(game.state.history) : null;
  const url = cafeCut ? cafeFilmCuts[cafeCut.cut] : endingFilms.get(ending.id);
  if (!url) return false;
  const filmId = cafeCut && cafeCut.cut !== 'full' ? `cafe-${cafeCut.cut}` : ending.id;
  const majorId = game.state.majorId;
  const costume = tigerCostume(majorId);
  const personalize = costume !== 'campus';
  root.innerHTML = `<main class="ending-cinema" aria-labelledby="film-title">
    <h1 id="film-title" tabindex="-1">${escape(ending.title)}</h1>
    <div class="film-frame">
      <video src="${escape(url)}" muted playsinline preload="metadata" aria-label="픽셀 엔딩 영상"></video>
      <canvas class="film-scene" aria-hidden="true" hidden></canvas>
      ${festivalFilmMemory(ending.id, game.state.history)}
      ${cafeCut ? '<p class="cafe-film-date" hidden></p>' : ''}
    </div>
    <div class="film-actions">
      <button type="button" class="secondary" data-film-play ${personalize ? 'disabled' : ''}>재생</button>
      <input type="range" min="0" max="1" step=".1" value="0" aria-label="영상 재생 위치" disabled>
      <span class="film-time" aria-hidden="true">0:00</span>
      <button type="button" class="secondary" data-film-sound>소리 켜기</button>
      <button type="button" class="secondary" data-film-expand aria-label="전체 화면" title="전체 화면" hidden>⛶</button>
      <button type="button" class="secondary" data-film-finish>결과 보기</button>
    </div>
    <p class="film-status" role="status" ${personalize ? '' : 'hidden'}>${personalize ? '학과 캐릭터를 불러오는 중…' : ''}</p>
  </main>`;
  const video = root.querySelector('video');
  video.muted = true;
  const cinema = root.querySelector('.ending-cinema');
  const frameCanvas = root.querySelector('.film-scene');
  const filmStatus = root.querySelector('.film-status');
  let unmountScene;
  const playback = root.querySelector('[data-film-play]');
  const sound = root.querySelector('[data-film-sound]');
  const memory = root.querySelector('.film-memory');
  const date = root.querySelector('.cafe-film-date');
  const datedBeats = cafeCut?.beats.map(beat => ({
    ...beat, text: beat.semester ? `${termLabel(beat.semester)} · ${beat.label}` : beat.label,
  }));
  const expand = root.querySelector('[data-film-expand]');
  const position = root.querySelector('.film-actions input');
  const time = root.querySelector('.film-time');
  const play = () => { void video.play().catch(() => {}); };
  const timeText = value => `${Math.floor(value / 60)}:${String(Math.floor(value) % 60).padStart(2, '0')}`;
  const updatePlayback = () => {
    playback.textContent = video.paused ? '재생' : '일시정지';
    if (memory) memory.hidden = video.currentTime >= 3.2;
    if (date) {
      const beat = datedBeats.find(({ start, end }) => video.currentTime >= start && video.currentTime < end);
      date.hidden = !beat;
      if (beat && date.textContent !== beat.text) date.textContent = beat.text;
    }
    if (Number.isFinite(video.duration) && video.duration > 0) {
      position.disabled = false;
      position.max = video.duration;
      position.value = video.currentTime;
      const elapsed = timeText(video.currentTime);
      time.textContent = elapsed;
      position.setAttribute('aria-valuetext', `${timeText(video.duration)} 중 ${elapsed}`);
    }
  };
  const finish = (message = '') => {
    if (!root.contains(video)) return;
    video.pause();
    unmountScene?.();
    notice = message;
    render(true);
  };
  playback.addEventListener('click', () => video.paused ? play() : video.pause());
  sound.addEventListener('click', () => { video.muted = !video.muted; });
  video.addEventListener('volumechange', () => {
    sound.textContent = video.muted ? '소리 켜기' : '음소거';
  });
  position.addEventListener('input', () => { video.currentTime = position.valueAsNumber; });
  if (document.fullscreenEnabled && cinema.requestFullscreen) {
    expand.hidden = false;
    expand.addEventListener('click', () => {
      const request = document.fullscreenElement === cinema ? document.exitFullscreen() : cinema.requestFullscreen();
      void request.catch(() => {});
    });
  } else if (personalize) {
    expand.hidden = false;
    expand.setAttribute('aria-pressed', 'false');
    expand.addEventListener('click', () => {
      expand.setAttribute('aria-pressed', String(cinema.classList.toggle('film-expanded')));
    });
  } else if (video.webkitEnterFullscreen) {
    expand.hidden = false;
    if (datedBeats && typeof window.VTTCue === 'function') {
      const dates = video.addTextTrack('captions', '장면 시간', 'ko');
      dates.mode = 'hidden';
      for (const { start, end, text } of datedBeats) {
        const cue = new window.VTTCue(start, end, text);
        cue.snapToLines = false;
        cue.line = 4;
        dates.addCue(cue);
      }
      video.addEventListener('webkitbeginfullscreen', () => { dates.mode = 'showing'; });
      video.addEventListener('webkitendfullscreen', () => { dates.mode = 'hidden'; });
    }
    expand.addEventListener('click', () => { if (video.readyState > 0) video.webkitEnterFullscreen(); });
  }
  root.querySelector('[data-film-finish]').addEventListener('click', () => finish());
  cinema.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (cinema.classList.contains('film-expanded')) {
      cinema.classList.remove('film-expanded');
      expand.setAttribute('aria-pressed', 'false');
    } else {
      finish();
    }
  });
  video.addEventListener('ended', () => finish(), { once: true });
  video.addEventListener('error', () => finish('엔딩 영상을 불러오지 못했어요.'), { once: true });
  for (const event of ['loadedmetadata', 'timeupdate', 'seeked', 'play', 'pause']) {
    video.addEventListener(event, updatePlayback);
  }
  updatePlayback();
  root.querySelector('#film-title').focus();
  const autoplay = () => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) play();
  };
  if (personalize) {
    void import('../ui/ending-film-player.js')
      .then(({ mountEndingFilm }) => mountEndingFilm(video, frameCanvas, filmId, costume))
      .then(unmount => {
        if (!video.isConnected) return;
        unmountScene = unmount;
        filmStatus.hidden = true;
        video.setAttribute('aria-label', `${findMajor(majorId).name} 호랑이 엔딩 영상`);
      })
      .catch(() => {
        filmStatus.textContent = '학과 캐릭터를 불러오지 못해 기본 영상으로 재생합니다.';
      })
      .finally(() => {
        if (!video.isConnected) return;
        playback.disabled = false;
        autoplay();
      });
  } else {
    autoplay();
  }
  return true;
}

function showEnding() {
  const { ending, history, inventory, flags, receipt, majorId } = game.state;
  const main = currentEnding();
  const score = endingScore(game.state, game.gpa, main.id);
  const missedGraduation = !main.legacy && !ending.route && main.id === 'ordinary';
  if (!rewindPlaying) unlockEnding(main.id, majorId, main.employer?.id);
  const showRewind = rewindPreview || (!inPreview && !challengeRun);
  const rewindUnavailable = !rewindPreview && !accountId ? '치팅모드는 로그인해서 저장한 일반 회차에서 이용할 수 있어요.'
    : availableRewindSemesters(rewindSource()).length === 0 ? '이 회차에는 돌아갈 학기 시작 기록이 없어요. 로그인해서 새 회차를 시작하면 첫 학기부터 기록돼요.'
    : '';
  const sourceCanRewind = showRewind && !rewindUnavailable;
  const hasBranch = sourceCanRewind && hasRewindBranch();
  let comparison = '';
  if (rewindPlaying) {
    const original = new AtlasGame(rewindSource());
    const originalEnding = currentEnding(original);
    comparison = rewindComparisonMarkup(
      { title: originalEnding.title, score: endingScore(original.state, original.gpa, originalEnding.id), gpa: original.gpa },
      { title: main.title, score, gpa: game.gpa },
      firstChangedChoice(original.state, game.state),
      { escape, termLabel, gpaText },
    );
  }
  const achievements = (ending.achievements ?? []).map(id => LEGACY_ENDINGS.find(outcome => outcome.id === id)?.title).filter(Boolean);
  const recap = endingChoices(history, main.id);
  const record = history.map(entry => `<li><strong>${termLabel(entry.semester)} · ${escape(entry.title)}</strong><p>${escape(entry.choice)}</p></li>`).join('');
  return `${sceneMarkup()}
    <article class="panel ending${main.hidden ? ' hidden-ending' : ''}">
      <p class="context-label">${rewindPlaying ? '치팅모드 결과 · 개인 기록' : main.legacy ? '지난 플레이 결과' : main.hidden ? '히든 엔딩' : '기본 엔딩'}</p>
      <h1 tabindex="-1">${escape(main.title)}</h1>
      ${main.major ? `<p class="student-major">${escape(main.major)}</p>` : ''}
      <p class="event-description">${escape(main.description)}</p>
      ${main.keepsake ? `<figure class="ending-keepsake"><figcaption>${escape(main.keepsake.label)}</figcaption><blockquote>${escape(main.keepsake.text)}</blockquote></figure>` : ''}
      ${main.hidden ? `<p class="subline">${termLabel(game.state.semester)}에 플레이 종료</p>` : ''}
      ${ending.route ? `<p class="subline">진로 · ${escape(ENDINGS[main.id]?.title)}</p>` : ''}
      ${missedGraduation ? `<p class="subline">누적 평점이 ${RULES.graduationGpa.toFixed(2)} 미만이라 졸업 요건을 채우지 못했습니다.</p>` : ''}
      <section class="ending-score" aria-labelledby="score-title">
        <div><h2 id="score-title">토탈 스코어</h2><p><strong>${score.total.toLocaleString('ko-KR')}</strong> / ${score.max.toLocaleString('ko-KR')}</p></div>
        <dl><div><dt>스탯 · 평점 · 자금</dt><dd>${score.base} / ${score.statsMax}</dd></div><div><dt>엔딩 보너스</dt><dd>${score.bonus} / ${score.bonusMax}</dd></div></dl>
      </section>
      ${comparison}
      <div class="actions ending-actions">
        <button class="primary" data-action="profile">프로필 보기</button>
        ${endingFilms.has(main.id) ? '<button class="secondary" data-action="ending-film">영상 다시 보기</button>' : ''}
        <button class="secondary" data-action="archive">엔딩 도감</button>
        ${sourceCanRewind && (!hasBranch || rewindSession.state.phase === 'ended') ? '<button class="secondary" data-action="rewind-open">다른 선택 해보기</button>' : ''}
        ${showRewind && rewindUnavailable ? '<button class="secondary" disabled aria-describedby="rewind-unavailable">다른 선택 해보기</button>' : ''}
        ${!rewindPlaying && hasBranch ? `<button class="secondary" data-action="rewind-resume">치팅모드 ${rewindSession.state.phase === 'ended' ? '결과 보기' : '이어하기'}</button>` : ''}
        ${rewindPlaying ? '<button class="secondary" data-action="rewind-original">원래 엔딩으로</button>' : ''}
        ${rewindPreview && !rewindPlaying ? '<button class="secondary" data-action="rewind-reset">미리보기 초기화</button>' : ''}
        <button class="secondary" data-action="title">시작 화면</button>
      </div>
      ${showRewind && rewindUnavailable ? `<p id="rewind-unavailable" class="rewind-unavailable">${rewindUnavailable}</p>` : ''}
      ${challengeRun ? `<section class="challenge-result" aria-label="도전모드 결과">
        <p>${challengeRun.published ? '순위표에 공개된 기록입니다.' : '기록을 공개하면 닉네임, 학과, 점수가 순위표에 표시됩니다.'}</p>
        <div class="actions">
          ${challengeRun.published ? '' : '<button class="primary" data-action="challenge-publish">순위표에 기록 공개</button>'}
          <button class="secondary" data-action="ranking">도전 순위표</button>
          <button class="secondary" data-action="challenge-start">새 도전 시작</button>
        </div>
      </section>` : ''}
      ${main.id === 'dropout' && receipt ? `<section class="last-choice"><h2>마지막 선택</h2><p>${escape(receipt.choice)}</p>${receiptList(receipt)}</section>` : ''}
      ${recap.length ? `<section class="ending-recap"><h2>이 결말로 이어진 선택</h2><ol>${recap.map(entry => `<li><small>${termLabel(entry.semester)} · ${escape(entry.title)}</small><strong>${escape(entry.choice)}</strong></li>`).join('')}</ol></section>` : ''}
      <div class="summary-grid">
        ${summaryList('획득 업적', achievements)}
        ${summaryList('대학생활 경험', flags.map(id => EXPERIENCES[id]))}
        ${summaryList('보유 아이템', Object.entries(inventory).map(([id, count]) => `${ITEMS[id].name} ×${count}`))}
      </div>
      <details class="history"><summary>선택 기록 ${history.length}개</summary><ol>${record}</ol></details>
    </article>`;
}

function render(focus = false) {
  if (screen === 'rewind-picker') {
    root.innerHTML = rewindPicker(rewindSource(), rewindPanel, { escape, termLabel, preview: rewindPreview });
  } else if (screen === 'rewind-checkout') {
    root.innerHTML = rewindCheckoutPreview(readRewindDraft(), termLabel);
  } else if (screen === 'title') {
    root.innerHTML = titleScreen();
    const portrait = root.querySelector('.save-portrait');
    if (portrait) paintTigerPortrait(portrait, saved.majorId);
    paintTrophy(root.querySelector('.entry-trophy canvas'));
  } else {
    const views = { event: showEvent, result: showReceipt, term: showTerm, career: showCareer, ended: showEnding };
    const body = screen === 'inventory' ? showInventory() : screen === 'grades' ? showGrades() : views[game.state.phase]();
    const previewNotice = inPreview ? '테스트 · 진행은 이 탭에만 기록돼요.' : '';
    const branchNotice = rewindPlaying ? '개인 연습 회차 · 결과는 두 엔딩 비교에 저장돼요.' : '';
    const messages = [notice, storageNotice, previewNotice, branchNotice].filter(Boolean);
    root.innerHTML = `${gameHeader()}<main class="dashboard">${statPanel()}<div class="workspace">
      <p class="notice" role="status" ${messages.length ? '' : 'hidden'}>${messages.map(escape).join(' ')}</p>
      ${body}
      ${challengeRun ? '<p class="challenge-status notice" role="status"></p>' : ''}
    </div></main>`;
    paintTigerPortrait(root.querySelector('.student-photo'), game.state.majorId, { upperBody: true });
    paintSprites(root);
    const shop = root.querySelector('.shop');
    if (shop) updateShop(shop);
    if (game.state.minigame?.kind === 'claw') mountClaw(root, game.state.minigame);
  }
  const canvas = root.querySelector('.scene-canvas');
  if (canvas) {
    const context = canvas.getContext('2d');
    context.scale(2, 2);
    drawPixelBackground(context, screen === 'title' ? 'campus' : game.event?.scene ?? 'campus', screen === 'title' ? 1 : game.state.semester);
  }
  for (const photo of root.querySelectorAll('[data-festival-photo]')) {
    const context = photo.getContext('2d');
    if (context) drawFestivalPhoto(context, photo.dataset.festivalPhoto === 'ipselenti');
  }
  if (focus) root.querySelector('h1')?.focus();
}

async function challengeRequest(body, view = '') {
  const accessToken = await playerAccessToken();
  if (!accessToken) throw new Error('로그인 후 이용할 수 있어요.');
  const response = await fetch(`/api/challenge${view ? '?view=' + view : ''}`, {
    headers: { Authorization: `Bearer ${accessToken}`, ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
  });
  if (response.status === 401 || response.status === 403) {
    const { error } = await response.json().catch(() => ({}));
    if (error === 'CHALLENGE_NICKNAME_REQUIRED') throw new Error('내 계정에서 닉네임을 1~20자로 저장해 주세요.');
    if (error === 'CHALLENGE_SCHOOL_EMAIL_REQUIRED') throw new Error('이메일이 인증된 고려대 계정(@korea.ac.kr)으로 로그인해 주세요.');
    throw new Error('도전 서버에서 로그인 세션을 확인하지 못했습니다. 로그아웃 후 다시 로그인해 주세요.');
  }
  if (response.status === 422) throw new Error('현재 진행 단계에서는 이 선택을 할 수 없어요.');
  if (response.status === 503) {
    const { error } = await response.json().catch(() => ({}));
    if (['CHALLENGE_CONFIGURATION_MISSING', 'CHALLENGE_CONFIGURATION_INVALID'].includes(error)) {
      throw new Error('도전 서버 설정을 확인해 주세요. (Vercel 환경 변수)');
    }
    if (error === 'CHALLENGE_SCHEMA_MISSING') {
      throw new Error('도전 기록 저장소 설정을 확인해 주세요. (Supabase 도전모드 SQL)');
    }
    if (error === 'CHALLENGE_DATABASE_PERMISSION') {
      throw new Error('도전 기록 저장소의 접근 권한을 확인해 주세요.');
    }
  }
  if (!response.ok && response.status !== 409) throw new Error('도전 서버에 연결하지 못했습니다. 다시 시도해 주세요.');
  const result = await response.json();
  return { ...result, stale: response.status === 409 };
}

function challengeStatus(message) {
  const status = root.querySelector('.challenge-status');
  if (status) status.textContent = message;
}

async function updateChallenge(request) {
  if (challengeBusy) return;
  if (!accountId) {
    openAccount(root);
    return;
  }
  const owner = accountId;
  const action = request?.action;
  const panel = ['roulette-spin', 'claw-aim'].includes(action) ? root.querySelector('[data-arcade]') : null;
  const wasChoosingArcade = action === 'arcade-close' && !game.state.minigame?.result;
  challengeBusy = true;
  if (!request || action === 'start') {
    challengeStatus('도전을 준비하는 중…');
  } else if (action === 'choose') {
    challengeStatus('선택의 결과를 확인하는 중…');
  } else {
    challengeStatus('진행 상황을 반영하는 중…');
  }
  try {
    const result = request ? await challengeRequest(request) : await challengeRequest();
    if (owner !== accountId) return;
    if (!result.run) {
      if (result.stale) throw new Error('도전 기록이 바뀌었습니다. 다시 시도해 주세요.');
      const started = await challengeRequest({ action: 'start' });
      if (owner !== accountId) return;
      if (!started.run) throw new Error('도전을 시작하지 못했습니다.');
      result.run = started.run;
    }
    const endingJustReached = action === 'choose' && !result.stale && game?.state.phase !== 'ended';
    challengeRun = result.run;
    game = new AtlasGame(challengeRun.state);
    if (screen !== 'inventory' || action !== 'use') screen = 'game';
    if (wasChoosingArcade && !result.stale && game.state.phase === 'term' && !game.arcadePlayed) screen = 'arcade';
    notice = result.stale ? '다른 탭의 최신 도전 기록을 불러왔어요.' : '';
    if (endingJustReached && openNewEndingFilm()) return;
    if (!result.stale && panel?.isConnected && game.state.minigame?.result) {
      await showArcadeResult(panel);
      return;
    }
    render(true);
    if (action === 'claw-aim' && !result.stale) root.querySelector('[data-action="claw-aim"]')?.focus();
  } catch (error) {
    if (owner === accountId) challengeStatus(error.message);
  } finally {
    challengeBusy = false;
  }
}

function challengeMove(action, data = {}) {
  void updateChallenge({ ...data, action, id: challengeRun.id, revision: challengeRun.revision });
}

async function openRanking() {
  if (!accountId) {
    openAccount(root);
    return;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'atlas-dialog challenge-ranking';
  dialog.setAttribute('aria-labelledby', 'ranking-title');
  dialog.innerHTML = `<button class="secondary dialog-close" data-action="close-dialog" aria-label="순위표 닫기">×</button>
    <h2 id="ranking-title">도전 순위표</h2>
    <p>플레이어별 공개 최고 점수 · 상위 50명</p>
    <p role="status">순위를 불러오는 중…</p>`;
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  root.append(dialog);
  dialog.showModal();
  const status = dialog.querySelector('[role="status"]');
  try {
    const { rows } = await challengeRequest(null, 'ranking');
    if (!dialog.isConnected) return;
    if (!rows.length) {
      status.textContent = '아직 공개된 도전 기록이 없어요.';
      return;
    }
    status.textContent = '';
    dialog.insertAdjacentHTML('beforeend', `<table><thead><tr><th scope="col">순위</th><th scope="col">닉네임</th>
      <th scope="col">학과</th><th scope="col">점수</th></tr></thead><tbody>${rows.map(row => `<tr>
      <td>${escape(row.rank)}</td><td>${escape(row.public_nickname)}</td><td>${escape(findMajor(row.major_id)?.name ?? '—')}</td>
      <td>${escape(row.score)}</td></tr>`).join('')}</tbody></table>`);
  } catch (error) {
    status.textContent = error.message;
  }
}

function actionResult(result, success = '') {
  if (result) present(success);
}

function startNewGame(majorId) {
  game = new AtlasGame(null, Math.random, majorId);
  screen = 'game';
  present();
}

async function showArcadeResult(panel) {
  persist();
  try {
    await animateArcade(panel, game.state.minigame);
  } catch {
    // The saved outcome is still available if animation is interrupted.
  } finally {
    if (panel.isConnected) {
      render();
      root.querySelector('.arcade-status')?.focus();
    }
  }
}

function restoreStatusTooltip(event) {
  event.target.closest('.status-toggle')?.removeAttribute('data-dismissed');
}

root.addEventListener('focusin', restoreStatusTooltip);
root.addEventListener('pointerover', restoreStatusTooltip);
root.addEventListener('input', event => {
  const shop = event.target.closest('.shop');
  if (shop) {
    clearShopFeedback(shop);
    updateShop(shop);
  }
});
root.addEventListener('focusout', event => {
  const input = event.target.closest('.shop-quantity input');
  if (input && shopQuantity(input) === null) {
    input.value = 1;
    updateShop(input.closest('.shop'));
  }
});
root.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  for (const button of root.querySelectorAll('.status-toggle:is([aria-expanded="true"], :focus-visible, .status-marker:hover > *)')) {
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('data-dismissed', '');
  }
});

root.addEventListener('click', event => {
  const status = event.target.closest('.status-toggle');
  const openStatus = root.querySelector('.status-toggle[aria-expanded="true"]');
  openStatus?.setAttribute('aria-expanded', 'false');
  if (status) {
    status.removeAttribute('data-dismissed');
    status.setAttribute('aria-expanded', String(status !== openStatus));
    return;
  }
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const { action, value, token } = button.dataset;
  if (challengeBusy && action !== 'close-dialog') return;
  if (challengeRun && ['choose', 'next-event', 'next-term', 'career', 'buy', 'use', 'challenge-publish'].includes(action)) {
    challengeMove(action === 'challenge-publish' ? 'publish' : action, {
      value: action === 'choose' ? Number(value) : value, token, route: button.dataset.route,
      quantity: action === 'buy' ? shopQuantity(button.closest('[data-shop-item]').querySelector('input')) : undefined,
    });
    return;
  }
  switch (action) {
    case 'challenge-open':
      void updateChallenge();
      break;
    case 'challenge-start':
      void updateChallenge({ action: 'start', previousId: challengeRun?.id });
      break;
    case 'ranking':
      void openRanking();
      break;
    case 'account':
      void openLandingAccount(root, button, {
        endings: `${unlockedEndings.size} / ${endingEntries.length}`,
        loadRecord: () => challengeRequest(null, 'profile'),
      });
      break;
    case 'archive':
      openArchive();
      break;
    case 'ending-film':
      openNewEndingFilm();
      break;
    case 'profile': {
      const ending = currentEnding();
      showEndingProfile(root, game.state, game.gpa, ending, endingScore(game.state, game.gpa, ending.id));
      break;
    }
    case 'close-dialog':
      button.closest('dialog').close();
      break;
    case 'new':
      openAdmission(root, saved ? termLabel(saved.semester) : '', startNewGame);
      break;
    case 'resume':
      if (!accountId || !saved) break;
      rewindPlaying = false;
      game = new AtlasGame(saved);
      screen = 'game';
      if (!game.event?.ending && recordSemesterStart(game.state)) persist();
      render(true);
      break;
    case 'rewind-open':
      openRewindPicker();
      break;
    case 'rewind-select': {
      const semester = Number(value);
      if (rewindPanel.busy || !availableRewindSemesters(rewindSource()).includes(semester)) break;
      rewindPanel.semester = semester;
      render();
      root.querySelector('[data-action="rewind-select"][aria-pressed="true"]')?.focus();
      break;
    }
    case 'rewind-refresh':
      void refreshRewindAccess();
      break;
    case 'rewind-submit':
      void startRewind();
      break;
    case 'rewind-resume':
      resumeRewindBranch();
      break;
    case 'rewind-original':
      showOriginalEnding();
      break;
    case 'rewind-demo-pay':
    case 'rewind-demo-cancel':
      if (!rewindPreview || screen !== 'rewind-checkout') break;
      try {
        if (action === 'rewind-demo-pay') {
          rewindClient.completePurchase();
          location.assign('?rewind=preview-return');
        } else {
          clearRewindQuery();
          openRewindPicker();
        }
      } catch {
        root.querySelector('[data-rewind-checkout-status]').textContent = '이 탭에서 테스트 결제 결과를 저장하지 못했어요.';
      }
      break;
    case 'rewind-reset':
      if (!rewindPreview) break;
      rewindClient.reset();
      sessionStorage.removeItem(rewindStorageKey('branch'));
      sessionStorage.removeItem(rewindStorageKey('draft'));
      rewindSession = null;
      showOriginalEnding();
      break;
    case 'title':
      if (rewindPlaying || rewindPreview) {
        showOriginalEnding();
        break;
      }
      if (inPreview) {
        window.location.assign(window.location.pathname);
        break;
      }
      challengeRun = null;
      // Fall through to the shared screen navigation.
    case 'game':
    case 'inventory':
    case 'grades':
      screen = action;
      notice = '';
      render(true);
      break;
    case 'choose':
      actionResult(game.choose(Number(value), token));
      break;
    case 'next-event':
      actionResult(game.nextEvent());
      break;
    case 'next-term':
      actionResult(game.nextTerm());
      break;
    case 'career':
      actionResult(game.chooseCareer(button.dataset.route, value));
      break;
    case 'buy':
      purchaseFromShop(button, value);
      break;
    case 'use':
      actionResult(game.use(value), `${ITEMS[value].name}을 사용했습니다.`);
      break;
    case 'arcade-menu':
      if (game.state.phase !== 'term' || game.arcadePlayed) break;
      screen = 'arcade';
      notice = '';
      render(true);
      break;
    case 'arcade-start':
      if (challengeRun) challengeMove(action, { value });
      else actionResult(game.beginArcade(value));
      break;
    case 'arcade-close': {
      const session = game.state.minigame;
      if (challengeRun && session) {
        challengeMove(action);
        break;
      }
      screen = session && !session.result ? 'arcade' : 'game';
      if (session) actionResult(game.closeArcade());
      else render(true);
      break;
    }
    case 'roulette-spin':
      if (challengeRun) challengeMove(action);
      else if (game.spinRoulette()) void showArcadeResult(button.closest('[data-arcade]'));
      break;
    case 'claw-aim': {
      const panel = button.closest('[data-arcade]');
      const position = Number(panel.querySelector('.claw-board').dataset.position);
      if (challengeRun) challengeMove(action, { value: position });
      else if (game.aimClaw(position)) {
        if (game.state.minigame.result) void showArcadeResult(panel);
        else {
          present();
          root.querySelector('[data-action="claw-aim"]')?.focus();
        }
      }
      break;
    }
    case 'exit-minigame':
      actionResult(game.settleMinigame(game.state.minigame?.id, 0));
      break;
  }
});

if (rewindPreview) {
  loadRewindBranch();
  if (rewindPage === 'preview-checkout' && readRewindDraft()) {
    screen = 'rewind-checkout';
    render(true);
  } else if (rewindPage === 'preview-return' && readRewindDraft()) {
    clearRewindQuery();
    openRewindPicker(true);
  } else {
    render();
  }
} else {
  render();
}

watchPlayer(() => {
  if (inPreview) return;
  const nextId = currentPlayer()?.id ?? null;
  if (nextId !== accountId) {
    accountId = nextId;
    challengeRun = null;
    rewindPlaying = false;
    rewindPanel = null;
    screen = 'title';
    game = null;
    notice = '';
    unlockedEndings.clear();
    for (const variants of endingVariants.values()) variants.clear();
    loadSave();
    loadRewindBranch();
    if (new URLSearchParams(location.search).get('rewind') === 'return' && readRewindDraft()) {
      clearRewindQuery();
      game = new AtlasGame(saved);
      openRewindPicker(true);
      return;
    }
    render();
  }
  if (screen === 'title') openAccountCallback(root);
});
