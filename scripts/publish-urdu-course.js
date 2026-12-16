const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { query, queryOne, withTx } = require('../src/db');
const { WORDS, course } = require('../data/urdu-hsk1-course');

const PREFERRED_COURSE = 'fdc30a79-625c-4c72-a3bb-d7decf8baa09';

function writeBackup() {
  const file = path.join(__dirname, '..', 'data', 'urdu-hsk1-course.json');
  const backup = {
    description: course.description,
    hskLevel: course.hskLevel,
    words: WORDS,
    units: course.units
  };
  fs.writeFileSync(file, JSON.stringify(backup, null, 2), 'utf8');
  return file;
}

async function replaceCourse(target, authorId) {
  await withTx(async (client) => {
    const unitIds = (await query('SELECT id FROM units WHERE course_id = $1', [target.id], client)).map((row) => row.id);
    if (unitIds.length) {
      await query(
        'DELETE FROM exercises WHERE lesson_id IN (SELECT id FROM lessons WHERE unit_id = ANY($1::text[]))',
        [unitIds],
        client
      );
      await query(
        'DELETE FROM user_lesson_progress WHERE lesson_id IN (SELECT id FROM lessons WHERE unit_id = ANY($1::text[]))',
        [unitIds],
        client
      );
      await query('DELETE FROM lessons WHERE unit_id = ANY($1::text[])', [unitIds], client);
      await query('DELETE FROM user_unit_progress WHERE unit_id = ANY($1::text[])', [unitIds], client);
      await query('DELETE FROM unit_topics WHERE unit_id = ANY($1::text[])', [unitIds], client);
      await query('DELETE FROM unit_objectives WHERE unit_id = ANY($1::text[])', [unitIds], client);
      await query('DELETE FROM units WHERE course_id = $1', [target.id], client);
    }

    await query(
      `UPDATE courses SET description = $2, hsk_level = $3, difficulty = 'Beginner', updated_at = NOW() WHERE id = $1`,
      [target.id, course.description, course.hskLevel],
      client
    );
    await query(
      `UPDATE user_course_progress
       SET completed_units = 0, completed_words = 0, progress_percent = 0, total_crowns = 0, updated_at = NOW()
       WHERE course_id = $1`,
      [target.id],
      client
    );
    await query(
      `UPDATE user_profiles SET current_unit_number = 1, current_lesson_number = 1, updated_at = NOW()
       WHERE current_course_id = $1`,
      [target.id],
      client
    );

    for (const [hanzi, value] of Object.entries(WORDS)) {
      const existing = await queryOne(
        'SELECT id FROM vocabulary WHERE hanzi = $1 ORDER BY created_at DESC NULLS LAST LIMIT 1',
        [hanzi],
        client
      );
      if (existing) {
        await query(
          'UPDATE vocabulary SET pinyin = $2, tone = $3, urdu_translation = $4, hsk_level = 1, updated_at = NOW() WHERE id = $1',
          [existing.id, value.py, value.tone, value.ur],
          client
        );
      } else {
        await query(
          `INSERT INTO vocabulary (id, hanzi, pinyin, tone, urdu_translation, hsk_level, created_by, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,1,$6,NOW(),NOW())`,
          [crypto.randomUUID(), hanzi, value.py, value.tone, value.ur, authorId],
          client
        );
      }
    }

    for (let unitIndex = 0; unitIndex < course.units.length; unitIndex += 1) {
      const unit = course.units[unitIndex];
      const unitId = crypto.randomUUID();
      const taught = unit.lessons.reduce(
        (sum, item) => sum + item.exercises.filter((exercise) => exercise.type === 'TEACH_FRAME').length,
        0
      );
      await query(
        `INSERT INTO units (
           id, course_id, unit_number, urdu_title, hanzi_title, grammar_point, hsk_level,
           estimated_time, difficulty, status, version, published_at, created_by, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,'1',$7,'Easy','PUBLISHED',1,NOW(),$8,NOW(),NOW())`,
        [unitId, target.id, unitIndex + 1, unit.urdu, unit.hanzi, unit.grammar, Math.max(taught, 8), authorId],
        client
      );
      for (const topic of unit.topics) {
        await query('INSERT INTO unit_topics (unit_id, topic) VALUES ($1,$2)', [unitId, topic], client);
      }
      for (const objective of unit.objectives) {
        await query('INSERT INTO unit_objectives (unit_id, objective) VALUES ($1,$2)', [unitId, objective], client);
      }
      for (let lessonIndex = 0; lessonIndex < unit.lessons.length; lessonIndex += 1) {
        const item = unit.lessons[lessonIndex];
        const lessonId = crypto.randomUUID();
        const teachCount = item.exercises.filter((exercise) => exercise.type === 'TEACH_FRAME').length;
        await query(
          `INSERT INTO lessons (
             id, unit_id, lesson_number, lesson_type, urdu_title, instruction_text, difficulty, crowns,
             status, exercises_count, words_count, created_by, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,'Easy',3,'PUBLISHED',$7,$8,$9,NOW(),NOW())`,
          [lessonId, unitId, lessonIndex + 1, item.type, item.title, item.instruction, item.exercises.length, teachCount, authorId],
          client
        );
        for (let order = 0; order < item.exercises.length; order += 1) {
          const exercise = item.exercises[order];
          await query(
            `INSERT INTO exercises (id, lesson_id, exercise_type, exercise_data, exercise_order, created_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())`,
            [crypto.randomUUID(), lessonId, exercise.type, exercise.data, order + 1, authorId],
            client
          );
        }
      }
    }
  });
}

async function refreshLiveCache(target) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) {
    console.log('Live API cache was not refreshed. Restart the backend so it reloads the course.');
    return;
  }
  const email = process.env.ADMIN_EMAIL || 'admin@nihao-urdu.com';
  const base = process.env.API_BASE || 'https://nihao-backend-nodejs.vercel.app';
  const login = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const loginBody = await login.json().catch(() => ({}));
  const token = loginBody && loginBody.data && loginBody.data.token;
  if (!login.ok || !token) {
    console.log('Live API cache was not refreshed. Login status ' + login.status);
    return;
  }
  const update = await fetch(base + '/api/courses/' + target.id, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token
    },
    body: JSON.stringify({
      name: target.name,
      hskLevel: course.hskLevel,
      description: course.description,
      difficulty: 'Beginner',
      status: 'PUBLISHED'
    })
  });
  console.log(update.ok ? 'Live API cache refreshed' : 'Live API cache refresh failed: ' + update.status);
}

async function main() {
  const backup = writeBackup();
  console.log('Backup written');
  const courses = await query('SELECT id, name, status, created_at FROM courses ORDER BY created_at ASC NULLS LAST');
  const live = courses.filter((row) => String(row.status || '').toUpperCase() !== 'ARCHIVED');
  if (!live.length) throw new Error('No live course found');
  const target = live.find((row) => row.id === PREFERRED_COURSE) || live[0];
  console.log('Publishing into', target.id, target.name);
  const author = await queryOne("SELECT id FROM users WHERE upper(role) = 'ADMIN' ORDER BY created_at ASC NULLS LAST LIMIT 1");
  await replaceCourse(target, author ? author.id : null);
  const rows = await query(
    `SELECT u.unit_number, u.urdu_title AS unit_title, l.lesson_number, l.lesson_type, l.urdu_title AS lesson_title, l.exercises_count
     FROM units u
     JOIN lessons l ON l.unit_id = u.id
     WHERE u.course_id = $1
     ORDER BY u.unit_number, l.lesson_number`,
    [target.id]
  );
  if (rows.length !== 20) throw new Error('Expected 20 lessons after publish, found ' + rows.length);
  rows.forEach((row) => {
    console.log(
      row.unit_number + '.' + row.lesson_number,
      row.lesson_type,
      row.unit_title + ' / ' + row.lesson_title,
      'x' + row.exercises_count
    );
  });
  console.log('Backup file', path.basename(backup));
  await refreshLiveCache(target);
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
