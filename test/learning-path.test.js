const { test } = require('node:test');
const assert = require('node:assert/strict');
const { course, stages, check, WORDS } = require('../data/urdu-hsk1-course');
const { isPhrase } = require('../data/hsk1-teach-first');
const { inOrder, scramble } = require('../src/exercise-order');
const snapshot = require('../data/urdu-hsk1-course.json');

test('published snapshot covers the whole progression, including cumulative reviews', () => {
  assert.deepEqual(snapshot.units, stages.flatMap(s => s.units));
  check(snapshot);
  const prior = new Set();
  for (const [i, unit] of course.units.entries()) {
    const lessons = unit.lessons;
    assert.deepEqual(lessons.slice(-2).map(l => l.type), ['REVIEW', 'CHECKPOINT']);
    const taught = [];
    for (const lesson of lessons) {
      const cards = lesson.exercises.filter(e => e.type === 'TEACH_FRAME');
      const questions = lesson.exercises.filter(e => e.type !== 'TEACH_FRAME');
      assert.ok(questions.length >= 4);
      if (i === 0 && lessons.indexOf(lesson) < 2) assert.ok(cards.every(e => !isPhrase(e.data.answer)));
      if (cards.some(e => isPhrase(e.data.answer))) assert.ok(cards.length >= 1 && cards.length <= 4);
      if (i > 0 && lesson === lessons[lessons.length - 1]) {
        const asked = lessons.flatMap(entry => entry.exercises.filter(e => e.type !== 'TEACH_FRAME'));
        assert.ok(asked.some(e => prior.has(e.data.answer.replace(/[\d ]/g, ''))));
      }
      for (const { type, data } of questions) {
        if (['PICTURE_MATCH', 'LISTENING_CHOICE'].includes(type)) {
          assert.ok(data.promptUr.includes(WORDS[data.answer].ur));
          assert.ok(!data.promptUr.includes(data.answer));
          assert.ok(data.options.every(option => WORDS[option].py && WORDS[option].ur));
        }
        if (type === 'FILL_IN_THE_BLANK') {
          assert.equal(data.promptUr.split('____').length, 2);
          assert.ok(!data.promptUr.includes(data.answer));
          const sentence = data.promptUr.replace('____', data.answer).replace(/[^\u4e00-\u9fff]/g, '');
          assert.equal(data.clozePinyin.split('____').length, 2);
          assert.equal(data.clozePinyin.split(' ').length + data.pinyin.split(' ').length - 1, WORDS[sentence].py.split(' ').length);
        }
        if (type === 'TAP_TO_BUILD') {
          const tiles = data.answer.split(' ');
          const remaining = [...data.items];
          for (const tile of tiles) {
            const index = remaining.indexOf(tile);
            assert.notEqual(index, -1);
            remaining.splice(index, 1);
          }
          assert.ok(remaining.length > 0);
          const ordered = tiles.concat(remaining);
          assert.ok(!inOrder(scramble(ordered, tiles, bank => bank.slice()), tiles));
        }
      }
      taught.push(...cards.map(e => e.data.answer));
    }
    taught.forEach(item => prior.add(item));
  }
});

test('travel situations come first without changing existing badge positions', () => {
  assert.deepEqual(course.units.map(u => u.lessons.length),
    [5, 5, 6, 5, 9, 6, 8, 6, 7, 9, 11, 7, 9, 14, 10, 12, 10, 7, 6, 8, 7, 8, 8, 8, 6, 6, 6, 6]);
  const taught = stages.map(stage => stage.units.flatMap(u => u.lessons)
    .flatMap(l => l.exercises.filter(e => e.type === 'TEACH_FRAME').map(e => e.data.answer)));
  for (const [i, targets] of [
    ['你好', '我叫阿里', '我是巴基斯坦人', '我听不懂', '酒店怎么走', '这个多少钱', '请再说一遍'],
    ['可以便宜一点吗', '这是清真的吗', '我有预订', '可以用微信付吗', '请帮我叫救护车'],
    ['在哪儿取行李', '我的护照丢了', '可以退票吗', '请把酒店的地址发给我']
  ].entries()) {
    for (const target of targets) assert.ok(taught[i].includes(target), target);
  }
  assert.ok(!taught.flat().some(item => /猫|狗/.test(item)));
});

test('home returns all course badges but selects only the first unfinished unit', async () => {
  // Use the actual mobile route with an in-memory catalog; never connect to Postgres.
  const courses = stages.map(s => ({ id: s.id, name: s.description, difficulty: s.difficulty }));
  const units = stages.map(s => ({ id: s.id + '-unit', course_id: s.id, urdu_title: s.description }));
  const catalog = {
    courses, coursesById: new Map(courses.map(c => [c.id, c])),
    unitsByCourse: new Map(units.map(u => [u.course_id, [u]])),
    wordCountByCourse: new Map(),
    lessonsByUnit: new Map(units.map(u => [u.id, ['NORMAL', 'CHECKPOINT'].map((type, i) => ({
      id: u.id + i, lesson_type: type, lesson_number: i + 1, urdu_title: type
    }))]))
  };
  const db = require.resolve('../src/db');
  require.cache[db] = { loaded: true, exports: { query: async sql => sql.includes('user_unit_progress')
    ? [{ unit_id: units[0].id, completed_lessons: 2, checkpoint_completed: true },
      { unit_id: units[1].id, completed_lessons: 1, checkpoint_completed: false }] : [],
    queryOne: async () => null } };
  const source = require('../src/catalog');
  source.getCatalog = async () => catalog;
  const router = require('../src/mobile');
  const route = router.stack.find(layer => layer.route?.path === '/v1/home').route.stack[0].handle;
  let home;
  await route({ query: { unitId: units[0].id }, user: { id: 'test' } },
    { json: body => { home = body.data; } }, err => { throw err; });
  assert.equal(home.unitId, units[1].id);
  assert.equal(home.lessons.length, 2);
  assert.equal(home.units.flatMap(u => u.lessons).length, 6);
  assert.deepEqual(home.units.map(u => u.state), ['complete', 'active', 'locked']);
  assert.equal(home.progress.completedUnits, 1);
});
