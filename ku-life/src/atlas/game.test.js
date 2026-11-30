import assert from 'node:assert/strict';
import test from 'node:test';
import { EXPERIENCES, ITEMS, RULES, TERM_CALENDAR } from './config.js';
import { ENDINGS, archiveEndingInfo, careerOptions, endingChoices, endingScore, majorEnding, resolveEnding } from './endings.js';
import { employmentForEnding, employmentOptions } from './employment.js';
import { MAJOR_GROUPS } from './majors.js';
import { EVENTS } from './events.js';
import { AtlasGame } from './game.js';
import { cafeFilmPlan } from './cafe-film.js';
import { createEndingPreview } from './ending-preview.js';
import { clawDropX } from './arcade.js';
import { availableRewindSemesters, firstChangedChoice, recordSemesterStart, rewindStateAt } from './rewind.js';
import { createRewindAccess } from './rewind-access.js';
import { createRewindPreview } from './rewind-preview.js';

function fixture(eventId, overrides = {}, random = () => .25) {
  const { state } = new AtlasGame();
  const { stats, ...rest } = overrides;
  return new AtlasGame({ ...state, eventId, termEvents: [eventId], ...rest, stats: { ...state.stats, ...stats } }, random);
}

function play(game, index) {
  assert.equal(game.choose(index, game.eventToken), true);
}

function centeredClawX({ x, y }) {
  return x - (clawDropX(50, y) - 50);
}

test('rewinding restores the term start and keeps the completed original unchanged', () => {
  const original = createRewindPreview();
  const saved = JSON.parse(JSON.stringify(original.state));
  assert.deepEqual(availableRewindSemesters(saved), [1, 2, 3, 4, 5, 6, 7, 8]);
  const checkpoint = saved.rewindCheckpoints[8];
  const restored = rewindStateAt(saved, 8);
  assert.equal(restored.eventId, 'graduation');
  assert.deepEqual(restored.grades, saved.grades.slice(0, 7));
  assert.deepEqual(restored.history, saved.history.slice(0, checkpoint.historyLength));
  assert.deepEqual(restored.scheduled, checkpoint.state.scheduled);
  assert.deepEqual(restored.inventory, checkpoint.state.inventory);
  assert.equal(restored.rewindCheckpoints, undefined);

  const branch = new AtlasGame(restored, () => .65);
  play(branch, 2);
  const changed = firstChangedChoice(saved, branch.state);
  assert.equal(changed.semester, 8);
  assert.equal(changed.before.eventId, 'graduation');
  assert.equal(changed.after.choice, '동기들과 졸업사진을 찍는다');
  assert.deepEqual(original.state, saved);
  assert.equal(rewindStateAt(saved, 9), null);
  assert.deepEqual(availableRewindSemesters({ ...saved, rewindCheckpoints: undefined }), []);
});

test('a checkpoint is recorded before the first choice, once per semester', () => {
  const game = new AtlasGame();
  recordSemesterStart(game.state);
  const checkpoint = structuredClone(game.state.rewindCheckpoints[1]);
  play(game, 2);
  recordSemesterStart(game.state);
  assert.deepEqual(game.state.rewindCheckpoints[1], checkpoint);
  assert.notDeepEqual(game.state.stats, checkpoint.state.stats);
  assert.equal(checkpoint.historyLength, 0);
  assert.deepEqual(availableRewindSemesters(game.state), []);
});

test('the mock free branch is idempotent and a new client sees the simulated purchase', async () => {
  const records = new Map();
  const storage = {
    getItem: key => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
  };
  const client = createRewindAccess(null, storage);
  assert.equal(await client.access(), 'free');
  const first = await client.start({ requestId: 'first' });
  assert.equal(await client.access(), 'purchase_required');
  assert.deepEqual(await client.start({ requestId: 'first' }), first);
  assert.deepEqual(await client.start({ requestId: 'second' }), { branchId: null });
  assert.deepEqual(await client.checkout(), { checkoutUrl: '?rewind=preview-checkout' });
  client.completePurchase();
  const afterRedirect = createRewindAccess(null, storage);
  assert.equal(await afterRedirect.access(), 'unlimited');
  assert.deepEqual(await afterRedirect.start({ requestId: 'second' }), { branchId: 'second' });
});

test('four integer stats, cash separate, locked choices and stale tokens are enforced', () => {
  const fresh = new AtlasGame();
  assert.deepEqual(fresh.state.stats, { hp: 16, intelligence: 6, social: 6, mental: 16 });
  assert.equal(fresh.state.cash, 1_000_000);
  const game = fixture('koyeonjeon', { cash: 20_000, stats: { hp: 5 } });
  assert.deepEqual(game.choiceReasons(game.event.choices[0]), ['체력 8 이상 필요', '자금 80,000원 이상 필요']);
  const stale = game.eventToken;
  assert.equal(game.choose(0, stale), false);
  assert.equal(game.state.history.length, 0);
  play(game, 3);
  assert.deepEqual(game.state.receipt.stats, { hp: 4, intelligence: -1, social: -1, mental: 2 });
  assert.equal(game.choose(3, stale), false);
  assert.equal(game.state.history.length, 1);
  game.nextEvent();
  assert.equal(game.choose(0, stale), false);
  game.changeStats({ hp: 99, mental: -38, social: .8 });
  assert.deepEqual(game.state.stats, { hp: 30, intelligence: 5, social: 6, mental: 0 });
  assert.equal(game.state.phase, 'event');
});

test('the same study choice scales with stamina and cannot run at 5 or below', () => {
  for (const [hp, change] of [[16, { hp: -4, intelligence: 3 }], [12, { hp: -5, intelligence: 2 }], [7, { hp: -5, intelligence: 1 }]]) {
    const game = fixture('night_review', { stats: { hp } });
    play(game, 0);
    assert.deepEqual(game.state.receipt.stats, change);
  }
  const tired = fixture('night_review', { stats: { hp: 5 } });
  assert.equal(tired.choose(0, tired.eventToken), false);
});

test('zero health immediately ends a run while zero mental can trigger recovery', () => {
  const reachedZero = fixture('koyeonjeon', { stats: { hp: 2, mental: 0 } });
  play(reachedZero, 2);
  assert.equal(reachedZero.state.stats.hp, 0);
  assert.equal(reachedZero.state.phase, 'ended');
  assert.equal(reachedZero.state.ending.id, 'dropout');
  assert.equal(reachedZero.nextEvent(), false);

  const survived = fixture('laptop_fault', {
    semester: 2, termEvents: ['night_review', 'syllabus', 'boarding', 'parttime', 'midterm', 'laptop_fault'],
    stats: { hp: 5, mental: 0 }, streak: { mental: 1, critical: 1, both: 1 },
  });
  play(survived, 0);
  assert.equal(survived.state.phase, 'event');
  assert.deepEqual(survived.state.history.at(-1).gained, ['lethargy', 'burnout', 'depression']);
  assert.equal(survived.event.id, 'recovery_leave');
  assert.equal(survived.event.choices.length, 1);
  play(survived, 0);
  assert.equal(survived.state.ending.id, 'recovery');
});

test('the infirmary offers limited recovery at exhaustion once per run, including after reload', () => {
  const beforeSupport = semester => TERM_CALENDAR[semester - 1].slice(0, 6)
    .map(slot => typeof slot === 'string' ? slot : slot.followUp);
  const overworked = fixture('ipselenti', { phase: 'result', termEvents: beforeSupport(1), stats: { hp: 3 } });
  assert.equal(overworked.nextEvent(), true);
  assert.notEqual(overworked.event.id, 'health_crisis');

  for (const [index, recovery, cashChange] of [[0, 2, 0], [1, 4, -45_000]]) {
    const exhausted = fixture('ipselenti', { phase: 'result', termEvents: beforeSupport(1), stats: { hp: 2, mental: 16 } });
    assert.equal(exhausted.nextEvent(), true);
    assert.equal(exhausted.event.id, 'health_crisis');
    play(exhausted, index);
    assert.deepEqual(exhausted.state.receipt.stats, { hp: recovery, mental: 1 });
    assert.equal(exhausted.state.receipt.cash, cashChange);

    const resumed = new AtlasGame(JSON.parse(JSON.stringify({ ...exhausted.state,
      semester: 2, eventId: 'koyeonjeon', termEvents: beforeSupport(2), stats: { ...exhausted.state.stats, hp: 2 },
    })));
    assert.equal(resumed.nextEvent(), true);
    assert.notEqual(resumed.event.id, 'health_crisis');
  }
});

test('paid outcomes, recorded experiences, inventory and delayed chains survive save and restore', () => {
  let game = new AtlasGame(null, () => 0);
  play(game, 0);
  assert.equal(game.state.cash, 930_000);
  assert.deepEqual(game.state.receipt.flags, ['orientation', 'senior']);
  assert.deepEqual(game.state.scheduled, [{ id: 'senior_notes', semester: 2 }]);
  game = new AtlasGame(JSON.parse(JSON.stringify(game.state)), () => 0);
  assert.equal(game.choose(0, game.eventToken), false);
  while (game.state.phase !== 'term') {
    if (game.state.phase === 'result') game.nextEvent();
    else play(game, game.event.choices.findLastIndex(choice => !game.choiceReasons(choice).length));
  }
  game.nextTerm();
  play(game, 2);
  game.nextEvent();
  for (const expected of ['syllabus', 'boarding']) {
    assert.equal(game.event.id, expected);
    play(game, game.event.choices.findLastIndex(choice => !game.choiceReasons(choice).length));
    game.nextEvent();
  }
  assert.equal(game.event.id, 'senior_notes');
  play(game, 1);
  assert.equal(game.state.inventory.notes, 1);
  assert.deepEqual(game.state.receipt.items, { notes: 1 });
  assert.ok(game.state.scheduled.some(entry => entry.id === 'intern_interview' && entry.semester === 3));
});

test('stat, item and condition modifiers affect probability and their use is single-shot', () => {
  const state = { inventory: { laptop: 1 }, boosts: { currentGpa: 0, nextGpa: 0, chance: .15 }, stats: { intelligence: 14 } };
  const ready = fixture('lab_offer', state, () => .93);
  const runDown = fixture('lab_offer', {
    ...state, stats: { intelligence: 14, mental: 4, hp: 5 }, streak: { mental: 2, critical: 0, both: 2 },
  }, () => .93);
  play(ready, 0);
  play(runDown, 0);
  assert.equal(ready.state.receipt.chance.won, true);
  assert.equal(runDown.state.receipt.chance.won, false);
  assert.ok(ready.state.receipt.chance.probability > runDown.state.receipt.chance.probability);
  assert.ok(ready.state.flags.includes('lab'));
  assert.equal(runDown.state.boosts.chance, 0);
});

test('shop purchases, future-only stock, passives and consumables use their defined limits', () => {
  const game = fixture('walk', { phase: 'term', semester: 3, cash: 1_600_000, stats: { hp: 9 }, grades: [2, 2.5, 2.6] });
  assert.equal(game.buy('tablet'), true);
  assert.equal(game.buy('tablet'), false);
  assert.equal(game.buy('laptop'), true);
  assert.equal(game.buy('vitamins'), false);
  game.changeCash(500_000);
  assert.equal(game.buy('notes'), true);
  assert.equal(game.buy('notes'), true);
  assert.equal(game.use('notes'), true);
  assert.equal(game.use('notes'), false);
  assert.equal(game.buy('vitamins'), true);
  assert.equal(game.use('vitamins'), true);
  assert.equal(game.state.stats.hp, 14);
  assert.equal(game.state.inventory.vitamins, undefined);
  game.nextTerm();
  assert.equal(game.state.boosts.currentGpa, .5);
  assert.equal(game.state.boosts.nextGpa, 0);
  play(game, 1);
  assert.equal(game.state.receipt.stats.hp, -1);
  assert.equal(game.state.receipt.stats.intelligence, 3);

  const last = fixture('graduation', { phase: 'term', semester: 8, cash: 9_000_000 });
  assert.equal(last.buy('equipment'), false);
  assert.equal(last.buy('notes'), false);
  assert.equal(last.buy('counseling'), true);

  const passive = fixture('walk', { inventory: { console: 1, equipment: 1 }, stats: { hp: 7, mental: 10 } });
  passive.finishTerm();
  assert.deepEqual(passive.state.gradeNotes.stats, { hp: 1, mental: 1 });

  const oldMax = fixture('walk', { stats: { hp: 20 }, inventory: { vitamins: 3 } });
  assert.equal(oldMax.use('vitamins'), true);
  assert.equal(oldMax.state.stats.hp, 25);
  const resumed = new AtlasGame(oldMax.state);
  assert.equal(resumed.use('vitamins'), true);
  assert.equal(resumed.state.stats.hp, 30);
  assert.equal(resumed.use('vitamins'), false);
});

test('semester adjustment reduces high non-health stats and preserves final semester stats', () => {
  const stats = { hp: 18, intelligence: 20, social: 10, mental: 16 };
  const regular = fixture('finals', { semester: 7, stats });
  assert.ok(regular.finishTerm());
  assert.deepEqual(regular.state.stats, { hp: 18, intelligence: 13, social: 10, mental: 13 });
  assert.deepEqual(regular.state.gradeNotes.adjustment, { intelligence: -7, mental: -3 });
  assert.equal(regular.state.gradeNotes.intelligence, 20);

  const final = fixture('finals', { semester: 8, stats });
  assert.ok(final.finishTerm());
  assert.deepEqual(final.state.stats, stats);
});

test('minigames receive a current balance and cannot double-settle or create debt', () => {
  const game = fixture('walk', { phase: 'term', cash: 90_000 });
  const session = game.beginMinigame();
  assert.equal(session.balance, 90_000);
  assert.equal(game.beginMinigame(), null);
  assert.equal(game.nextTerm(), false);
  assert.equal(game.settleMinigame('wrong-id', 50_000), false);
  assert.equal(game.settleMinigame(session.id, 1.1), false);
  assert.equal(game.settleMinigame(session.id, -100_000), true);
  assert.equal(game.state.cash, 0);
  assert.equal(game.settleMinigame(session.id, 50_000), false);
  const second = game.beginMinigame();
  assert.notEqual(second.id, session.id);
  assert.equal(game.settleMinigame(second.id, 50_000), true);
  assert.equal(game.state.cash, 50_000);
});

test('a shop purchase validates quantity and charges for every unit of the selected item', () => {
  const game = fixture('walk', { phase: 'term', semester: 3, cash: 210_000 });
  for (const [id, quantity] of [['vitamins', 0], ['vitamins', -1], ['vitamins', 1.5], ['jacket', 2], ['vitamins', 3]]) {
    assert.equal(game.buy(id, quantity), false);
    assert.equal(game.state.cash, 210_000);
    assert.deepEqual(game.state.inventory, {});
  }
  assert.equal(game.buy('vitamins', 2), true);
  assert.equal(game.state.cash, 10_000);
  const restored = new AtlasGame(game.state);
  assert.deepEqual(restored.state.inventory, { vitamins: 2 });
  assert.equal(restored.buy('vitamins', 2), false);
  assert.equal(restored.state.cash, 10_000);
});

test('roulette settles the selected slot against the starting balance once per term, even after reload', () => {
  const game = fixture('walk', { phase: 'term', cash: 100_001 }, () => .15);
  assert.equal(game.beginArcade('roulette'), true);
  assert.equal(game.spinRoulette(), true);
  assert.deepEqual(game.state.minigame.result, { index: 1, percent: -8, cash: -8_000 });
  assert.equal(game.state.cash, 92_001);

  const restored = new AtlasGame(JSON.parse(JSON.stringify(game.state)));
  assert.equal(restored.spinRoulette(), false);
  assert.equal(restored.closeArcade(), true);
  assert.equal(restored.beginArcade('claw'), false);
  assert.equal(restored.nextTerm(), true);
  assert.equal(restored.arcadePlayed, false);
});

test('the claw preserves the horizontal lock on reload and charges once when dropped', () => {
  const game = fixture('walk', { phase: 'term', inventory: { laptop: 1 }, cash: 100_000 });
  assert.equal(game.beginArcade('claw'), true);
  assert.equal(game.state.minigame.prizes.some(prize => ['laptop', 'charm'].includes(prize.id)), false);
  assert.equal(game.closeArcade(), true);
  assert.equal(game.state.cash, 100_000);
  assert.equal(game.beginArcade('claw'), true);
  const notes = game.state.minigame.prizes.find(prize => prize.id === 'notes');
  const x = centeredClawX(notes);
  assert.equal(game.aimClaw(x), true);
  assert.equal(game.state.cash, 100_000);
  assert.equal(game.state.inventory.notes, undefined);
  assert.equal(game.arcadePlayed, false);
  const restored = new AtlasGame(JSON.parse(JSON.stringify(game.state)));
  assert.equal(restored.state.minigame.x, x);
  assert.equal(restored.aimClaw(notes.y), true);
  assert.equal(restored.state.cash, 50_000);
  assert.equal(restored.state.inventory.notes, 1);
  assert.equal(restored.arcadePlayed, true);
  assert.equal(restored.aimClaw(notes.y), false);
});

test('the claw charges a fixed fee and requires enough cash to play', () => {
  const poor = fixture('walk', { phase: 'term', cash: 49_999 });
  assert.equal(poor.beginArcade('claw'), false);
  assert.equal(poor.beginArcade('roulette'), true);

  for (const cash of [50_000, 500_000, 1_000_000]) {
    const game = fixture('walk', { phase: 'term', cash });
    assert.equal(game.beginArcade('claw'), true);
    assert.equal(game.aimClaw(0), true);
    assert.equal(game.aimClaw(0), true);
    assert.equal(game.state.minigame.result.fee, 50_000);
    assert.equal(game.state.minigame.result.item, null);
    assert.equal(game.state.cash, cash - 50_000);
  }
});

test('claw prizes require tighter aim at higher prices and one-axis saves resume safely', () => {
  const game = fixture('walk', { phase: 'term', semester: 3 });
  assert.equal(game.beginArcade('claw'), true);
  const saved = structuredClone(game.state);
  saved.minigame.x = 34;
  saved.minigame.prizes = [{ id: 'notes', x: 15, radius: 8 }];

  const hit = new AtlasGame(saved);
  assert.equal(hit.state.minigame.x, undefined);
  const sorted = [...hit.state.minigame.prizes].sort((a, b) => ITEMS[a.id].price - ITEMS[b.id].price);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i].radius < sorted[i - 1].radius);
  }
  const cheap = sorted[0];
  const expensive = sorted.at(-1);
  hit.aimClaw(centeredClawX(cheap) + 7);
  hit.aimClaw(cheap.y);
  assert.equal(hit.state.minigame.result.item, cheap.id);

  const miss = new AtlasGame(saved);
  miss.aimClaw(centeredClawX(expensive) + 7);
  miss.aimClaw(expensive.y);
  assert.equal(miss.state.minigame.result.item, null);

  saved.cash -= 50_000;
  saved.arcadeTerm = saved.semester;
  saved.minigame.drop = { item: 'notes' };
  const interrupted = new AtlasGame(saved);
  assert.deepEqual(interrupted.state.minigame.result, { item: null, fee: 50_000, dropped: true });
  assert.equal(interrupted.state.cash, saved.cash);
  assert.equal(interrupted.aimClaw(60), false);
});

test('event content always offers a fallback and references registered items, flags and events', () => {
  const ids = new Set(EVENTS.map(event => event.id));
  assert.equal(ids.size, EVENTS.length);
  const healthy = new AtlasGame();
  for (const event of EVENTS) {
    if (event.ending) {
      assert.ok(ENDINGS[event.ending]?.hidden, event.id);
      assert.equal(event.choices.length, 1, event.id);
    } else {
      assert.ok(event.choices.length >= 2 && event.choices.length <= 4, event.id);
    }
    assert.ok(event.choices.some(choice => !(choice.requires || choice.cash < 0 || choice.intensity === 'high')), event.id);
    for (const option of event.choices.flatMap(choice => [choice, choice.chance?.success, choice.chance?.failure]).filter(Boolean)) {
      for (const id of option.grant ?? []) assert.ok(EXPERIENCES[id], id);
      for (const id of Object.keys(option.items ?? {})) assert.ok(ITEMS[id], id);
      if (option.schedule) assert.ok(ids.has(option.schedule.id), option.schedule.id);
    }
    assert.ok(event.choices.some(choice => !healthy.choiceReasons(choice).length), event.id);
  }
});

test('eight terms offer their configured events, GPA, a shop and exactly one ending', () => {
  let seed = 49;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const game = new AtlasGame(null, random);
  const counts = [];
  while (game.state.phase !== 'ended') {
    if (game.state.phase === 'event') {
      const choices = game.event.choices.map((choice, index) => ({ choice, index })).filter(({ choice }) => !game.choiceReasons(choice).length);
      const value = choice => (choice.stats.hp ?? 0) * (game.state.stats.hp < 10 ? 4 : .45) + (choice.stats.intelligence ?? 0) + (choice.stats.mental ?? 0) * .35;
      choices.sort((a, b) => value(b.choice) - value(a.choice));
      play(game, choices[0].index);
    } else if (game.state.phase === 'result') {
      game.nextEvent();
    } else if (game.state.phase === 'career') {
      assert.equal(game.chooseCareer('ordinary'), true);
    } else {
      counts.push(game.state.termEvents.length);
      const calendar = TERM_CALENDAR[game.state.semester - 1];
      for (const [index, slot] of calendar.entries()) {
        if (typeof slot === 'string') assert.equal(game.state.termEvents[index], slot);
      }
      assert.deepEqual(game.state.termEvents.filter(id => ['ipselenti', 'koyeonjeon'].includes(id)),
        [game.state.semester % 2 ? 'ipselenti' : 'koyeonjeon']);
      assert.equal(new Set(game.state.termEvents).size, calendar.length);
      assert.ok(game.stock().includes('vitamins'));
      assert.equal(game.state.grades.length, game.state.semester);
      game.nextTerm();
    }
  }
  assert.deepEqual(counts, RULES.termEvents);
  assert.equal(game.state.history.length, counts.reduce((sum, count) => sum + count, 0));
  assert.ok(game.gpa >= 0 && game.gpa <= 4.5);
  assert.ok(Object.hasOwn(ENDINGS, game.state.ending.id));
  assert.equal(game.finish(), false);

  const finale = fixture('graduation', {
    phase: 'term', semester: 8, grades: Array(8).fill(4.35),
    stats: { hp: 17, intelligence: 19, social: 16, mental: 18 }, flags: ['reporter', 'published', 'seniorBond', 'lab', 'job'],
  });
  assert.equal(finale.nextTerm(), true);
  assert.equal(finale.state.phase, 'career');
  const restored = new AtlasGame(JSON.parse(JSON.stringify(finale.state)));
  assert.equal(restored.chooseCareer('toString'), false);
  assert.equal(restored.chooseCareer('corporate'), true);
  assert.equal(restored.state.ending.id, 'corporate');
  assert.equal(restored.chooseCareer('ordinary'), false);
  assert.ok(restored.state.ending.achievements.includes('editor'));
  assert.ok(restored.state.ending.achievements.includes('valedictorian'));
  assert.ok(restored.state.ending.achievements.includes('researcher'));
});

test('the calendar preserves past choices and does not repeat a festival already seen in an old save', () => {
  const played = ['orientation', 'ipselenti', 'parttime', 'registration', 'walk'];
  const oldSave = fixture('walk', {
    phase: 'result', termEvents: played, history: played.map(eventId => ({ eventId, semester: 1 })),
  }).state;
  const resumed = new AtlasGame(oldSave, () => .99);
  for (let slot = played.length; slot < RULES.termEvents[0]; slot++) {
    assert.equal(resumed.nextEvent(), true);
    assert.notEqual(resumed.event.id, 'ipselenti');
    play(resumed, resumed.event.choices.findLastIndex(choice => !resumed.choiceReasons(choice).length));
  }
  assert.deepEqual(resumed.state.termEvents.slice(0, played.length), played);
  assert.equal(resumed.event.id, 'finals');
  assert.equal(resumed.nextEvent(), true);
  assert.equal(resumed.state.phase, 'term');
  assert.equal(resumed.state.history.length, 9);
});

test('each cafe montage is reachable through ordinary play and keeps its dates on reload', () => {
  const cuts = [
    ['full', [2, 5, 7], '주말 두 타임'],
    ['short', [2, 5, 6, 7], '저녁 한 타임'],
    ['rest', [2, 5, 6, 7], '쉬기로 한 주말'],
  ];
  for (const [alternate, [cut, semesters, memory]] of cuts.entries()) {
    const game = new AtlasGame(null, () => .9, 'business');
    while (game.state.phase !== 'ended') {
      if (game.state.phase === 'term') {
        assert.ok(game.state.semester < 8);
        assert.ok(game.nextTerm());
        continue;
      }
      const { id, choices } = game.event;
      const options = choices.map((choice, index) => ({ choice, index }))
        .filter(({ choice }) => !game.choiceReasons(choice).length && !choice.chance && !choice.schedule && (choice.cash ?? 0) >= 0)
        .sort((a, b) => (b.choice.stats.hp ?? 0) - (a.choice.stats.hp ?? 0));
      const index = id === 'parttime' && game.state.semester === 5 ? alternate
        : id === 'parttime' || id === 'cafe_keys' ? 0 : options[0]?.index;
      play(game, index);
      if (game.state.phase === 'result') assert.ok(game.nextEvent());
    }
    assert.equal(game.state.ending.id, 'cafe');
    assert.deepEqual(game.state.history.filter(entry => entry.eventId === 'parttime').map(entry => entry.semester), semesters);
    const plan = cafeFilmPlan(game.state.history);
    assert.equal(plan.cut, cut);
    assert.deepEqual(plan.beats.slice(0, 4).map(beat => beat.semester), [2, 5, 7, 7]);
    assert.equal(plan.beats[1].label, memory);
    assert.equal(plan.beats.at(-1).end, 38);
    assert.deepEqual(cafeFilmPlan(JSON.parse(JSON.stringify(game.state.history))), plan);

  }
});

test('all basic endings remain reachable and award the corresponding score', () => {
  const stats = { hp: 20, intelligence: 20, social: 20, mental: 20 };
  const base = { stats, cash: 3_000_000, flags: [], history: [] };
  const cases = [
    ['corporate', 'corporate', ['job']],
    ['grad_school', 'grad_school', []],
    ['startup', 'startup', []],
    ['ngo', 'ngo', []],
    ['traveler', 'traveler', []],
    ['employee', 'employee', []],
    ['rich_life', 'rich_life', []],
    ['ordinary', 'ordinary', []],
  ];
  for (const [route, id, flags] of cases) {
    assert.equal(resolveEnding({ ...base, flags }, 4.5, route), id);
    assert.equal(endingScore(base, 4.5, id).total, 970);
    assert.ok(ENDINGS[id].keepsake?.text);
  }
  assert.equal(new Set([...cases.map(([, id]) => id), 'dropout']).size, Object.values(ENDINGS).filter(ending => !ending.hidden).length);
  assert.equal(resolveEnding({ ...base, stats: { ...stats, hp: 0 } }, null, 'corporate'), 'dropout');
  assert.equal(endingScore({ ...base, cash: 0 }, null, 'dropout').total, 600);
  assert.equal(resolveEnding(base, 1.99, 'corporate'), 'ordinary');
  assert.equal(resolveEnding(base, 4.5, 'corporate'), 'employee');
  assert.equal(resolveEnding(base, 4.5, 'campus_legend'), 'ordinary');
  for (const [oldId, id] of [['professor', 'grad_school'], ['top_graduate', 'corporate'], ['campus_legend', 'ordinary']]) {
    assert.equal(ENDINGS[oldId], undefined);
    const old = fixture('graduation', { phase: 'ended', ending: { id: oldId, route: oldId, achievements: [] } });
    assert.deepEqual(old.state.ending, { id, route: id, achievements: [] });
  }
});

test('choosing the relationship milestones in consecutive semesters can end a fresh game early', () => {
  const game = new AtlasGame(null, () => .99, 'computer-science');
  const milestones = ['dating', 'couple_dates', 'couple_future'];
  const routeEvents = [...milestones, 'midterm', 'finals', 'night_review'];
  for (let step = 0; step < 180 && !['ended', 'career'].includes(game.state.phase); step++) {
    if (game.state.phase === 'term') {
      assert.equal(game.nextTerm(), true);
    } else if (game.state.phase === 'result') {
      assert.equal(game.nextEvent(), true);
    } else {
      const choices = game.event.choices.map((choice, index) => ({ choice, index }))
        .filter(({ choice }) => !game.choiceReasons(choice).length);
      const preferred = routeEvents.includes(game.event.id) ? choices.find(({ index }) => index === 0) : null;
      choices.sort((a, b) => (b.choice.stats.hp ?? 0) - (a.choice.stats.hp ?? 0));
      play(game, (preferred ?? choices[0]).index);
    }
  }
  assert.equal(game.state.phase, 'ended');
  assert.equal(game.state.ending.id, 'family');
  const recap = endingChoices(game.state.history, 'family');
  assert.deepEqual(recap.map(entry => entry.eventId), milestones);
  assert.ok(recap[0].semester < recap[1].semester && recap[1].semester < recap[2].semester);
  assert.equal(new AtlasGame(JSON.parse(JSON.stringify(game.state))).state.ending.id, 'family');
  assert.equal(game.nextEvent(), false);

  const balanced = fixture('couple_dates', { semester: 4, flags: ['dating'] });
  play(balanced, 1);
  assert.equal(balanced.state.phase, 'result');
  assert.deepEqual(balanced.state.scheduled, []);

  const oldSave = fixture('walk', { semester: 4, flags: ['dating'] }).state;
  oldSave.scheduled = [];
  assert.deepEqual(new AtlasGame(oldSave).state.scheduled, [{ id: 'couple_dates', semester: 5 }]);
});

test('a saved treatment threshold leaves one ending choice while moderate distress can recover', () => {
  const regular = fixture('mental_crisis', { stats: { mental: 2 }, streak: { mental: 1, critical: 1, both: 0 } });
  assert.equal(regular.event.choices.length, 2);
  play(regular, 0);
  assert.equal(regular.state.phase, 'result');
  assert.equal(regular.state.streak.critical, 0);

  const leave = fixture('mental_crisis', {
    stats: { mental: 2 }, streak: { mental: 3, critical: 2, both: 0 }, inventory: { counseling: 1 }, semester: 3,
  });
  assert.equal(leave.event.id, 'recovery_leave');
  assert.equal(leave.event.choices.length, 1);
  assert.equal(leave.use('counseling'), false);
  assert.equal(leave.choose(1, leave.eventToken), false);
  play(leave, 0);
  assert.equal(leave.state.phase, 'ended');
  assert.equal(leave.state.ending.id, 'recovery');
  assert.ok(leave.state.history.at(-1).flags.includes('recoveryLeave'));
  assert.equal(endingScore(leave.state, leave.gpa, leave.state.ending.id).bonus, 100);
});

test('hidden endings show only question marks in the archive until discovery and stay out of career choices', () => {
  const { state } = new AtlasGame();
  const routes = careerOptions(state, 4.5).map(option => option.id);
  const hidden = Object.entries(ENDINGS).filter(([, ending]) => ending.hidden);
  assert.equal(hidden.length, 5);
  for (const [id, ending] of hidden) {
    assert.equal(ending.special, true);
    assert.equal(routes.includes(id), false);
    assert.deepEqual(archiveEndingInfo(ending, false), { icon: '🔒', title: '???', description: '' });
    assert.equal(archiveEndingInfo(ending, true).title, ending.title);
    assert.equal(archiveEndingInfo(ending, true).description, ending.description);
  }
});

test('the existing ending preview links each open a single final choice', () => {
  assert.equal(createEndingPreview('unknown'), null);
  for (const [id, eventId] of [['family', 'couple_future'], ['recovery', 'recovery_leave']]) {
    const game = createEndingPreview(id);
    assert.equal(game.state.phase, 'event', id);
    assert.equal(game.state.ending, null, id);
    assert.equal(game.event.id, eventId);
    assert.ok(game.state.history.length > 0);
    assert.equal(game.event.choices.length, 1);
    play(game, 0);
    assert.equal(game.state.phase, 'ended');
    assert.equal(game.state.ending.id, id);
  }
});

test('work, newspaper, and arcade achievements each lead to one ending choice', () => {
  const worker = fixture('parttime', {
    semester: 5, cash: 1_400_000,
    history: [{ eventId: 'parttime', semester: 2, cash: 250_000 }, { eventId: 'parttime', semester: 4, cash: 250_000 }],
  });
  play(worker, 0);
  assert.equal(worker.event.id, 'cafe_keys');

  const reporter = fixture('newspaper_special', { flags: ['reporter', 'koyeonjeon', 'ipselenti'] });
  play(reporter, 0);
  assert.equal(reporter.event.id, 'newspaper_extra');

  let arcade = fixture('walk', { phase: 'term', semester: 3, clawWins: 2 });
  assert.equal(arcade.beginArcade('claw'), true);
  const prize = arcade.state.minigame.prizes[0];
  assert.equal(arcade.aimClaw(centeredClawX(prize)), true);
  assert.equal(arcade.aimClaw(prize.y), true);
  assert.equal(arcade.state.clawWins, 3);
  arcade = new AtlasGame(JSON.parse(JSON.stringify(arcade.state)));
  assert.equal(arcade.aimClaw(prize.y), false);
  assert.equal(arcade.closeArcade(), true);
  assert.equal(arcade.event.id, 'claw_handoff');

  for (const [game, id] of [[worker, 'cafe'], [reporter, 'newspaper'], [arcade, 'claw']]) {
    assert.equal(game.event.choices.length, 1);
    assert.equal(game.nextEvent(), false);
    play(game, 0);
    assert.equal(game.state.phase, 'ended');
    assert.equal(game.state.ending.id, id);
  }
});

test('every selectable major has distinct career text and survives a saved game', () => {
  const majors = MAJOR_GROUPS.flatMap(group => group.majors);
  assert.equal(new Set(majors.map(major => major.id)).size, majors.length);
  assert.equal(new Set(majors.map(major => majorEnding('corporate', major.id).description)).size, majors.length);
  for (const major of majors) {
    const { state } = new AtlasGame(null, () => 0, major.id);
    const restored = new AtlasGame(JSON.parse(JSON.stringify(state)));
    assert.equal(restored.state.majorId, major.id);
    assert.ok(major.routes.every(id => Object.hasOwn(ENDINGS, id)));
    const [standard, alternate] = employmentOptions(major.id);
    assert.notEqual(standard.company, alternate.company, major.id);
    assert.notEqual(standard.role, alternate.role, major.id);
    assert.ok(EXPERIENCES[alternate.experience], major.id);
    assert.equal(employmentForEnding({ majorId: major.id, flags: [alternate.experience] }, 'corporate').company, alternate.company);
  }
  const oldSave = new AtlasGame().state;
  delete oldSave.majorId;
  assert.match(majorEnding('corporate', new AtlasGame(oldSave).state.majorId).title, /CJ제일제당/);
});

test('the same major can see different real employers in the same ending and keeps the result after reload', () => {
  const senior = {
    phase: 'career', semester: 8, grades: Array(8).fill(3.5), flags: ['job'],
    majorId: 'computer-science', stats: { intelligence: 16, social: 14 },
  };
  const standard = fixture('graduation', senior);
  assert.equal(standard.chooseCareer('corporate', 'corporate'), true);
  assert.equal(standard.state.ending.id, 'corporate');
  assert.equal(employmentForEnding(standard.state, 'corporate').company, '네이버');

  const project = fixture('capstone', { semester: 7, majorId: senior.majorId, inventory: { laptop: 1 } });
  play(project, 0);
  assert.ok(project.state.flags.includes('dataAnalysis'));
  const portfolio = fixture('graduation', { ...senior, flags: [...senior.flags, ...project.state.flags] });
  assert.equal(portfolio.chooseCareer('corporate', 'corporate'), true);
  assert.equal(portfolio.state.ending.id, 'corporate');
  assert.equal(portfolio.state.ending.employerId, 'alternate');
  const restored = new AtlasGame(JSON.parse(JSON.stringify(portfolio.state)));
  const job = employmentForEnding(restored.state, restored.state.ending.id);
  assert.equal(majorEnding('corporate', restored.state.majorId, job).title, '카카오 · 데이터 분석가');
  assert.equal(employmentForEnding({ majorId: senior.majorId, history: [{ eventId: 'capstone',
    choice: '내 노트북으로 데이터와 초안을 함께 정리한다' }] }, 'corporate').company, '카카오');
  assert.equal(employmentForEnding({ majorId: 'business', flags: [] }, 'employee').company, 'CJ제일제당');
  assert.equal(employmentForEnding({ majorId: 'business', flags: ['internship'] }, 'employee').company, '삼성물산');
});

test('the displayed career lock is enforced and an eligible basic ending remains selectable', () => {
  const game = fixture('graduation', {
    phase: 'career', semester: 8, grades: Array(8).fill(3.7), flags: ['lab', 'job'],
    majorId: 'computer-science', stats: { intelligence: 14, social: 12 },
  });
  const corporate = careerOptions(game.state, game.gpa).find(option => option.id === 'corporate');
  assert.ok(corporate.reasons.some(reason => reason.includes('15') && reason.includes('14')));
  assert.equal(game.chooseCareer(corporate.route, corporate.id), false);
  game.state.stats.intelligence = 15;
  assert.equal(careerOptions(game.state, game.gpa).find(option => option.id === 'corporate').reasons.length, 0);
  assert.equal(game.chooseCareer('corporate', 'grad_school'), false);
  assert.equal(game.chooseCareer('grad_school', 'grad_school'), true);
  assert.equal(game.state.ending.id, 'grad_school');
  assert.match(majorEnding(game.state.ending.id, game.state.majorId).description, /캠퍼스 안내 앱/);
});

test('semester grades are rolled once, with higher intelligence improving the odds', () => {
  const rolls = Array.from({ length: 40 }, (_, index) => (index + .5) / 40);
  const results = intelligence => rolls.map(roll => {
    const game = fixture('night_review', { stats: { intelligence } }, () => roll);
    play(game, 0);
    assert.equal(game.state.grades.length, 0);
    assert.equal(Object.hasOwn(game.state.receipt, 'grade'), false);
    assert.equal(game.finishTerm(), true);
    assert.equal(game.finishTerm(), false);
    assert.equal(game.state.grades.length, 1);
    assert.equal(game.state.gradeNotes.intelligence, intelligence + 3);
    return game.state.grades[0];
  });
  const lower = results(10);
  const higher = results(15);
  assert.ok(higher.every((gpa, index) => gpa >= lower[index] && gpa <= RULES.maxGpa));
  assert.ok(lower.some(gpa => gpa >= 4) && lower.some(gpa => gpa < 4));
  assert.ok(higher.filter(gpa => gpa >= 4).length > lower.filter(gpa => gpa >= 4).length);
});

test('older choice grade adjustments are ignored and semester items still apply', () => {
  const reference = fixture('walk', { stats: { intelligence: 10 } });
  const oldSave = fixture('walk', {
    stats: { intelligence: 10 }, gradeImpact: 3,
    receipt: { grade: .18 },
  });
  const withNotes = fixture('walk', {
    stats: { intelligence: 10 }, boosts: { currentGpa: .5, nextGpa: 0, chance: 0 },
  });
  [reference, oldSave, withNotes].forEach(game => game.finishTerm());
  assert.deepEqual(oldSave.state.grades, reference.state.grades);
  assert.equal(withNotes.state.grades[0], reference.state.grades[0] + .5);
});

test('ranked challenge starts below ordinary conditions and only accepts eligible game actions', async () => {
  const { applyChallengeAction, challengeScore, createChallenge } = await import('./challenge.js');
  const low = createChallenge(() => 0);
  const high = createChallenge(() => .99999);
  assert.notEqual(low.state.majorId, high.state.majorId);
  for (const game of [low, high]) {
    assert.ok(game.state.cash < RULES.startingCash);
    for (const stat of Object.keys(RULES.startingStats)) assert.ok(game.state.stats[stat] < RULES.startingStats[stat]);
    assert.equal(challengeScore(game), null);
    assert.equal(applyChallengeAction(game, { action: 'finish' }), false);
    assert.equal(applyChallengeAction(game, { action: 'arcade-start', value: 'roulette' }), false);
    assert.equal(applyChallengeAction(game, { action: 'choose', token: 'stale', value: 0 }), false);
    assert.equal(applyChallengeAction(game, { action: 'choose', token: game.eventToken, value: 2 }), true);
    assert.equal(applyChallengeAction(game, { action: 'choose', token: game.eventToken, value: 2 }), false);
  }
});

test('ranked minigames settle on the server and share one attempt per semester', async () => {
  const { applyChallengeAction } = await import('./challenge.js');
  const term = fixture('walk', { phase: 'term', cash: 500_000, grades: [3] }).state;
  let state = term;
  function move(action, value, extra = {}) {
    const game = new AtlasGame(JSON.parse(JSON.stringify(state)), () => .15);
    const accepted = applyChallengeAction(game, { action, value, ...extra });
    state = game.state;
    return accepted;
  }

  assert.equal(move('arcade-start', 'wheel'), false);
  assert.equal(move('arcade-start', 'roulette'), true);
  assert.equal(move('next-term'), false);
  assert.equal(move('claw-aim', 21), false);
  assert.equal(move('arcade-close'), true);
  assert.equal(state.cash, 500_000);

  assert.equal(move('arcade-start', 'claw'), true);
  assert.equal(move('claw-aim', '21'), false);
  assert.equal(move('claw-aim', 101), false);
  const prize = state.minigame.prizes[0];
  assert.equal(move('claw-aim', centeredClawX(prize)), true);
  assert.equal(state.cash, 500_000);
  assert.equal(move('claw-finish', true), false);
  assert.equal(move('claw-aim', prize.y, { item: 'laptop', fee: 0 }), true);
  assert.equal(state.minigame.result.item, prize.id);
  assert.deepEqual(state.inventory, { [prize.id]: 1 });
  assert.equal(state.cash, 450_000);
  assert.equal(move('claw-aim', prize.y), false);
  assert.equal(move('arcade-close'), true);
  assert.equal(move('arcade-start', 'roulette'), false);

  state = term;
  assert.equal(move('arcade-start', 'roulette'), true);
  assert.equal(move('roulette-spin', 0, { cash: 100_000 }), true);
  assert.deepEqual(state.minigame.result, { index: 1, percent: -8, cash: -40_000 });
  assert.equal(state.cash, 460_000);
  assert.equal(move('roulette-spin'), false);
  assert.equal(move('arcade-close'), true);
  assert.equal(move('arcade-start', 'claw'), false);
  assert.equal(move('next-term'), true);
  assert.equal(state.semester, 2);
});

test('server-style challenge actions can reach a real scored ending after restoring each saved state', async () => {
  const { applyChallengeAction, challengeScore, createChallenge } = await import('./challenge.js');
  let game = createChallenge(() => .25);
  for (let attempt = 0; attempt < 250 && game.state.phase !== 'ended'; attempt++) {
    game = new AtlasGame(game.state, () => .25);
    const { phase } = game.state;
    let action;
    if (phase === 'event') {
      const value = game.event.choices.findLastIndex(choice => !game.choiceReasons(choice).length);
      action = { action: 'choose', token: game.eventToken, value };
    } else if (phase === 'result') {
      action = { action: 'next-event' };
    } else if (phase === 'term') {
      action = { action: 'next-term' };
    } else {
      const option = careerOptions(game.state, game.gpa).find(item => !item.reasons.length);
      action = { action: 'career', route: option.route, value: option.id };
    }
    assert.equal(applyChallengeAction(game, action), true);
  }
  assert.equal(game.state.phase, 'ended');
  assert.ok(challengeScore(game) >= 0 && challengeScore(game) <= 1000);
});
