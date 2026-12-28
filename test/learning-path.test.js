const { test } = require('node:test');
const assert = require('node:assert/strict');
const { course, stages, check } = require('../data/urdu-hsk1-course');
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
      if (i < 4) assert.ok(cards.every(e => !isPhrase(e.data.answer)));
      if (cards.some(e => isPhrase(e.data.answer))) assert.equal(cards.length, 1);
      if (i > 0 && lesson.type !== 'NORMAL') {
        assert.ok(questions.some(e => prior.has(e.data.answer.replace(/[\d ]/g, ''))));
      }
      for (const { type, data } of questions) {
        if (type === 'FILL_IN_THE_BLANK') {
          assert.equal(data.promptUr.split('____').length, 2);
          assert.ok(!data.promptUr.includes(data.answer));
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
