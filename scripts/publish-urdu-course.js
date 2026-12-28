const fs = require('fs');
const path = require('path');

const crypto = require('node:crypto');
const { WORDS, course, stages } = require('../data/urdu-hsk1-course');

const PREFERRED_COURSE = 'fdc30a79-625c-4c72-a3bb-d7decf8baa09';

function writeBackup() {
  const file = path.join(__dirname, '..', 'data', 'urdu-hsk1-course.json');
  const backup = {
    description: course.description,
    hskLevel: course.hskLevel,
    stages: stages.map(({ units, ...stage }) => ({ ...stage, unitCount: units.length })),
    words: WORDS,
    units: course.units
  };
  fs.writeFileSync(file, JSON.stringify(backup, null, 2), 'utf8');
  return file;
}

async function publish() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  const { pool, query, queryOne, withTx } = require('../src/db');
  if (!pool) throw new Error('DATABASE_URL is required');
  const update = process.argv.includes('--update-existing');
  await withTx(async (client) => {
    const author = await queryOne("SELECT id FROM users WHERE upper(role) = 'ADMIN' ORDER BY created_at LIMIT 1", [], client);
    const authorId = author?.id || null;
    const legacy = update ? [] : await query(
      `SELECT id FROM courses WHERE upper(status) <> 'ARCHIVED' AND
       (id = $1 OR name IN ('HSK 1 Greetings', 'Easy Chinese Sentences', 'Medium Chinese Sentences'))`,
      [PREFERRED_COURSE], client);
    if (legacy.length) {
      const ids = legacy.map(row => row.id);
      const earned = await queryOne(
        `SELECT 1 FROM user_lesson_progress p JOIN lessons l ON l.id = p.lesson_id
         JOIN units u ON u.id = l.unit_id WHERE u.course_id = ANY($1::text[]) AND p.is_complete LIMIT 1`,
        [ids], client);
      if (earned) throw new Error('Existing learners found. Migrate their progress before switching curricula. Nothing was changed.');
      await query("UPDATE courses SET status = 'ARCHIVED', updated_at = NOW() WHERE id = ANY($1::text[])", [ids], client);
    }

    // Reuse the exact badge IDs. A structural change requires a separate migration.
    const existing = new Map();
    if (update) {
      const rows = await query(
        `SELECT u.course_id, u.unit_number, u.id AS unit_id, l.lesson_number, l.id AS lesson_id, l.lesson_type
         FROM units u JOIN lessons l ON l.unit_id = u.id
         WHERE u.course_id = ANY($1::text[]) FOR UPDATE OF u,l`,
        [stages.map(stage => stage.id)], client);
      for (const row of rows) {
        const key = `${row.course_id}:${row.unit_number}:${row.lesson_number}`;
        if (existing.has(key)) throw new Error(`Duplicate badge ${key}`);
        existing.set(key, row);
      }
      if (rows.length !== course.units.flatMap(unit => unit.lessons).length) {
        throw new Error('Existing badge count differs. Refusing to change learner positions.');
      }
    }

    // Send one batch per table instead of keeping the transaction open for
    // thousands of round trips to the production database.
    const words = course.units.flatMap(unit => unit.lessons).flatMap(lesson => lesson.exercises)
      .filter(ex => ex.type === 'TEACH_FRAME')
      .map(({ data: { answer: hanzi } }) => ({ id: crypto.randomUUID(), hanzi, ...WORDS[hanzi] }));
    await client.query(
      `INSERT INTO vocabulary (id, hanzi, pinyin, tone, urdu_translation, hsk_level, created_by, created_at, updated_at)
       SELECT COALESCE((SELECT v.id FROM vocabulary v WHERE v.hanzi = w.hanzi
                        ORDER BY created_at DESC NULLS LAST LIMIT 1), w.id),
              w.hanzi, w.py, w.tone, w.ur, 1, $2, NOW(), NOW()
       FROM jsonb_to_recordset($1::jsonb) AS w(id text, hanzi text, py text, tone int, ur text)
       ON CONFLICT (id) DO UPDATE SET pinyin = excluded.pinyin, tone = excluded.tone,
         urdu_translation = excluded.urdu_translation, updated_at = NOW()`,
      [JSON.stringify(words), authorId]);

    const units = [], lessons = [], exercises = [], topics = [], objectives = [];
    for (const [stageIndex, stage] of stages.entries()) {
      if (update) {
        const result = await query("UPDATE courses SET description = $2, updated_at = NOW() WHERE id = $1 AND status = 'PUBLISHED' RETURNING id",
          [stage.id, stage.description], client);
        if (!result.length) throw new Error('Missing active course: ' + stage.id);
      } else await query(
        `INSERT INTO courses (id, name, hsk_level, description, difficulty, status, created_by, created_at, updated_at, published_at)
         VALUES ($1,$2,$3,$4,$5,'PUBLISHED',$6,NOW() + $7 * INTERVAL '1 second',NOW(),NOW())`,
        [stage.id, 'NiHao Urdu ' + (stageIndex + 1), course.hskLevel, stage.description, stage.difficulty, authorId, stageIndex], client);
      for (const [unitIndex, unit] of stage.units.entries()) {
        const key = `${stage.id}:${unitIndex + 1}:`;
        const unitId = existing.get(key + 1)?.unit_id ?? crypto.randomUUID();
        const difficulty = stage.difficulty;
        let taught = 0;
        for (const [i, item] of unit.lessons.entries()) {
          const prior = existing.get(key + (i + 1));
          if (update && (prior?.unit_id !== unitId || prior.lesson_type !== item.type)) {
            throw new Error(`Badge mismatch: ${key}${i + 1}`);
          }
          const lessonId = prior?.lesson_id ?? crypto.randomUUID();
          const teachCount = item.exercises.filter(ex => ex.type === 'TEACH_FRAME').length;
          taught += teachCount;
          lessons.push({ id: lessonId, unit_id: unitId, seq: i + 1, type: item.type, title: item.title,
            instruction: item.instruction, difficulty, steps: item.exercises.length, words: teachCount });
          item.exercises.forEach((ex, j) => exercises.push({ ...ex, id: crypto.randomUUID(), lesson_id: lessonId, seq: j + 1 }));
        }
        units.push({ id: unitId, course_id: stage.id, seq: unitIndex + 1, urdu: unit.urdu, hanzi: unit.hanzi,
          grammar: unit.grammar, minutes: Math.max(taught, 8), difficulty });
        unit.topics.forEach(topic => topics.push({ unit_id: unitId, topic }));
        unit.objectives.forEach(objective => objectives.push({ unit_id: unitId, objective }));
      }
    }
    async function insert(rows, sql, authored = true) {
      const args = [JSON.stringify(rows)];
      if (authored) args.push(authorId);
      const result = await client.query(sql, args);
      if (result.rowCount !== rows.length) throw new Error('Incomplete release batch; rolling back');
    }
    await insert(units, `INSERT INTO units (id, course_id, unit_number, urdu_title, hanzi_title, grammar_point,
      hsk_level, estimated_time, difficulty, status, version, published_at, created_by, created_at, updated_at)
      SELECT id, course_id, seq, urdu, hanzi, grammar, '1', minutes, difficulty, 'PUBLISHED', 1, NOW(), $2, NOW(), NOW()
      FROM jsonb_to_recordset($1::jsonb) AS u(id text, course_id text, seq int, urdu text, hanzi text, grammar text, minutes int, difficulty text)
      ON CONFLICT (id) DO UPDATE SET urdu_title = excluded.urdu_title, hanzi_title = excluded.hanzi_title,
        grammar_point = excluded.grammar_point, estimated_time = excluded.estimated_time, version = units.version + 1, updated_at = NOW()`);
    if (update) {
      const unitIds = units.map(u => u.id);
      await query('DELETE FROM unit_topics WHERE unit_id = ANY($1::text[])', [unitIds], client);
      await query('DELETE FROM unit_objectives WHERE unit_id = ANY($1::text[])', [unitIds], client);
      await query('DELETE FROM exercises WHERE lesson_id = ANY($1::text[])', [lessons.map(l => l.id)], client);
    }
    await insert(topics, `INSERT INTO unit_topics (unit_id, topic)
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS t(unit_id text, topic text)`, false);
    await insert(objectives, `INSERT INTO unit_objectives (unit_id, objective)
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS o(unit_id text, objective text)`, false);
    await insert(lessons, `INSERT INTO lessons (id, unit_id, lesson_number, lesson_type, urdu_title, instruction_text,
      difficulty, crowns, status, exercises_count, words_count, created_by, created_at, updated_at)
      SELECT id, unit_id, seq, type, title, instruction, difficulty, 3, 'PUBLISHED', steps, words, $2, NOW(), NOW()
      FROM jsonb_to_recordset($1::jsonb) AS l(id text, unit_id text, seq int, type text, title text, instruction text, difficulty text, steps int, words int)
      ON CONFLICT (id) DO UPDATE SET urdu_title = excluded.urdu_title, instruction_text = excluded.instruction_text,
        exercises_count = excluded.exercises_count, words_count = excluded.words_count, updated_at = NOW()`);
    await insert(exercises, `INSERT INTO exercises (id, lesson_id, exercise_type, exercise_data, exercise_order, created_by, created_at, updated_at)
      SELECT id, lesson_id, type, data, seq, $2, NOW(), NOW()
      FROM jsonb_to_recordset($1::jsonb) AS e(id text, lesson_id text, type text, data jsonb, seq int)`);
    if (process.argv.includes('--dry-run')) throw new Error('DRY_RUN_ROLLBACK');
  }).catch(error => {
    if (error.message !== 'DRY_RUN_ROLLBACK') throw error;
  }).finally(() => pool.end());
}

async function main() {
  const backup = writeBackup();
  console.log('Validated and exported', path.basename(backup));
  if (process.argv.includes('--export-only')) return;
  await publish();
  console.log(process.argv.includes('--dry-run') ? 'Rolled back preview:' : 'Published', stages.length, 'courses;', course.units.length, 'units.');
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
