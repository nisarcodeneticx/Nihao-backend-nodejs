const WORDS = require('./hsk1-words');
const { units: UNIT_SPECS } = require('./learning-path');
const { isPhrase, splitWords, fillWords, fillSentence, sameMeaning } = require('./hsk1-teach-first');
const { inOrder, scramble } = require('../src/exercise-order');

const CHOICE_TYPES = ['PICTURE_MATCH', 'LISTENING_CHOICE', 'FILL_IN_THE_BLANK'];
const illustrated = new Set(('我 你 好 请 谢谢 再见 请问 朋友 听 说 不 厕所 酒店 地铁 银行 左边 右边 往 前 走 钱 ' +
  '一 二 三 四 五 六 七 八 九 十 两 商店 买 菜单 米饭 面条 牛肉 水 茶 杯 杯子 鸡肉 猪肉 素菜 吃 辣 菜 机场 打车 现在 今天 明天 昨天 上午 下午 ' +
  '地铁站 火车站 公交车 出租车 入口 出口 上车 下车 护照 房间 现金 扫码 小票 大 小 大号 小号 衣服 鞋 手机 消息 位置 打电话 高兴 ' +
  '医院 医生 头疼 花生 药店 救护车 警察 行李 登机牌 票 高铁 钱包 车 航班 左 右 前面 拐 房卡 电梯 ' +
  '好吃 早餐 水果 饭 见面 狗 猫 家 椅子 学校 颜色 找 电脑 电视 晚 星 看 电影 分钟 不舒服 停 热 冷 下雨 慢 人 ' +
  '叫 名字 阿里 懂 这 那 多少 贵 可以 想 给 国 是 师傅 地址 到 点 我们 多久 坐 站 前台 预订 入住 退房 ' +
  '老师 学生 穿 试 合适 认识 一起 登机口 取 北京 上海 晚点 改签 退票 取消 收到 发 微信 ' +
  '巴基斯坦 孟加拉国 马来西亚 斯里兰卡 中国 美国 苹果').split(' '));

const groups = new Map();
const families = [
  '一 二 三 四 五 六 七 八 九 十', '我 你 他 她 您', '这 那 哪 谁 几',
  '朋友 医生 司机 师傅 警察', '巴基斯坦 马来西亚 斯里兰卡 孟加拉国',
  '去 来 回 走 坐 住 到 在', '吃 喝 看 听 读 写 买 做 说 见 拿 放',
  '会 能 要 想 爱', '吧 吗 呢 了 的 过', '口 个 本 岁 遍 号 块 点 分',
  '今天 明天 刚才 现在 上午 下午 分钟', '地铁站 火车站 公交车 出租车 救护车 登机口',
  '左边 右边 入口 出口 这儿 哪儿', '医院 银行 商店 酒店 机场 厕所 药店 前台',
  '现金 手机 微信 小票 房卡 护照 钱包 行李', '扫码 改签 退票 取消 预订 退房 入住 换乘 下车 上车',
  '面条 牛肉 鸡肉 猪肉 素菜 米饭 花生', '大 小 快 慢 远 辣 贵 好', '茶 水 菜 钱 车 票 鞋',
  '因为 所以 如果 虽然 但是 然后', '再 先 还 就 都 也 很 太 更'
].map(items => items.split(' '));
for (const unit of UNIT_SPECS) {
  for (const lesson of unit.lessons) {
    for (const item of lesson.items) groups.set(item, lesson);
  }
}

function word(hanzi) {
  const found = WORDS[hanzi];
  if (!found) throw new Error('Missing vocabulary: ' + hanzi);
  return found;
}

function noteFor(hanzi) {
  const group = groups.get(hanzi);
  return group.items[0] === hanzi ? group.note : isPhrase(hanzi)
    ? 'اب الفاظ کی تبدیلی پر غور کریں اور پورا جملہ بولیں۔' : 'آواز سنیں، معنی یاد کریں اور خود بولیں۔';
}

function glossOf(hanzi) {
  return { en: hanzi, ur: word(hanzi).ur };
}

// Stable publication snapshot; the API and player reshuffle on every attempt.
let seed = 12345;
function shuffle(list) {
  const items = list.slice();
  for (let i = items.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const j = Math.floor(seed / 4294967296 * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

function sound(item) {
  return word(item).py.toLowerCase().replace(/\s/g, '');
}

function optionsFor(answer, pool) {
  const picked = [answer];
  const family = families.find(items => items.includes(answer));
  const rank = item => family?.includes(item) ? 0 : groups.get(item) === groups.get(answer) ? 1
    : [...item].some(ch => answer.includes(ch)) ? 2 : 3;
  const candidates = shuffle(pool.filter(item =>
    item.length === answer.length && isPhrase(item) === isPhrase(answer)
  )).sort((a, b) => rank(a) - rank(b));
  for (const item of candidates) {
    if (picked.some(other => sameMeaning(item, other) || sound(item) === sound(other))) continue;
    picked.push(item);
    if (picked.length === 4) return shuffle(picked);
  }
  return null;
}

function teach(hanzi) {
  const item = word(hanzi);
  return {
    type: 'TEACH_FRAME',
    data: {
      urdu: item.ur,
      word: hanzi,
      pinyin: item.py,
      gloss: [glossOf(hanzi)],
      items: [hanzi],
      answer: hanzi,
      promptUr: noteFor(hanzi),
      mode: isPhrase(hanzi) ? 'sentence' : 'word'
    }
  };
}

function choose(type, answer, options, promptUr) {
  return {
    type,
    data: {
      urdu: word(answer).ur,
      word: answer,
      pinyin: word(answer).py,
      answer,
      options,
      items: options,
      gloss: options.map(glossOf),
      promptUr
    }
  };
}

function fill(answer, options, urdu, tiles, index) {
  const cloze = tiles.map((t, j) => index === j ? '____' : t).join('');
  const readings = word(tiles.join('')).py.split(' ');
  const offset = tiles.slice(0, index).reduce((n, t) => n + word(t).py.split(' ').length, 0);
  readings.splice(offset, word(answer).py.split(' ').length, '____');
  return {
    type: 'FILL_IN_THE_BLANK',
    data: {
      answer,
      options,
      items: options,
      gloss: options.map(glossOf),
      promptUr: urdu + ' ' + cloze,
      clozePinyin: readings.join(' '),
      pinyin: word(answer).py,
      urdu: word(answer).ur
    }
  };
}

function build(sentence, promptUr, pool) {
  const tokens = splitWords(sentence);
  const spare = shuffle(pool.filter(item => !isPhrase(item) && !sentence.includes(item) &&
    !tokens.some(token => sameMeaning(token, item) || sound(token) === sound(item))))
    .sort((a, b) => Number(!tokens.some(t => t.length === a.length)) - Number(!tokens.some(t => t.length === b.length)));
  const bank = tokens.concat(spare.slice(0, Math.max(1, 4 - tokens.length)));
  const mixed = scramble(bank, tokens, shuffle);
  return {
    type: 'TAP_TO_BUILD',
    data: {
      items: mixed,
      options: mixed,
      answer: tokens.join(' '),
      gloss: [{ en: sentence, ur: promptUr }].concat(mixed.map(glossOf)),
      promptUr,
      pinyin: word(sentence).py,
      urdu: promptUr
    }
  };
}

function tone(hanzi, toneNumber) {
  return {
    type: 'TONE_DRILL',
    data: {
      answer: hanzi + String(toneNumber),
      word: hanzi,
      items: [hanzi],
      pinyin: word(hanzi).py,
      gloss: [glossOf(hanzi)],
      promptUr: word(hanzi).ur + ' — آواز سنیں اور صحیح ٹون چنیں۔'
    }
  };
}

// Keep a playable base exercise for installed clients that predate these modes.
function withCards(base, mode, candidates, limit = 4) {
  const picked = [];
  for (const item of candidates) {
    if (picked.some(other => sameMeaning(item, other) || sound(item) === sound(other))) continue;
    picked.push(item);
    if (picked.length === limit) break;
  }
  if (picked.length < 2) return base;
  base.data.mode = mode;
  base.data.cards = shuffle(picked).map(hanzi => ({ hanzi, py: word(hanzi).py, ur: word(hanzi).ur }));
  return base;
}

function wordChoice(item, pool) {
  const options = optionsFor(item, pool);
  if (!options) throw new Error('No comparable choices for ' + item);
  return choose('PICTURE_MATCH', item, options, 'درست چینی ترجمہ چنیں: ' + word(item).ur);
}

function listenChoice(item, pool) {
  const options = optionsFor(item, pool);
  if (!options) return null;
  return choose('LISTENING_CHOICE', item, options, 'سن کر درست چینی چنیں: ' + word(item).ur);
}

function pairs(words, pool) {
  const candidates = shuffle(words).concat(shuffle(pool.filter(t => !isPhrase(t))));
  return withCards(wordChoice(candidates[0], pool), 'pairs', candidates, 5);
}

function sentenceDrill(item, pool, mode) {
  const base = build(item, word(item).ur, pool);
  if (mode === 'translate') {
    const tokens = splitWords(item);
    const overlap = t => splitWords(t).filter(part => tokens.includes(part)).length;
    const similar = shuffle(pool.filter(isPhrase)).sort((a, b) => overlap(b) - overlap(a));
    return withCards(base, mode, [item, ...similar]);
  }
  if (mode === 'dictation') base.data.mode = mode;
  return base;
}

function cloze(item, pool) {
  const tiles = splitWords(item);
  for (const i of shuffle(tiles.map((_, index) => index))) {
    const answer = tiles[i];
    const choices = optionsFor(answer, pool);
    if (!choices || tiles.some((t, j) => j !== i && t.includes(answer))) continue;
    return fill(answer, choices, word(item).ur, tiles, i);
  }
  return null;
}

function modeOf(exercise) {
  if (exercise.data.mode) return exercise.data.mode;
  if (exercise.type === 'TAP_TO_BUILD') return 'build';
  if (exercise.type === 'LISTENING_CHOICE') return 'listen';
  if (exercise.type === 'TONE_DRILL') return 'tone';
  if (exercise.type === 'FILL_IN_THE_BLANK') return 'cloze';
  if (exercise.type === 'PICTURE_MATCH') return 'choice';
  return exercise.type;
}

function answerOf(exercise) {
  return String(exercise.data.answer || '').replace(/[\d ]/g, '');
}

function introductions(items, pool) {
  const visuals = pool.filter(t => illustrated.has(t));
  const targets = shuffle(items.filter(t => illustrated.has(t)));
  const drills = targets.slice(0, 4).map(t =>
    withCards(wordChoice(t, pool), 'pictures', [t, ...shuffle(targets), ...shuffle(visuals)]));
  if (!drills.length) drills.push(wordChoice(items[0], pool));
  drills.push(pairs(items, pool));
  return drills;
}

function buildCourse() {
  const pool = [];
  const history = [];
  const quizCount = new Map();
  const usedModes = new Map();
  const lastBadge = new Map();
  let badge = 0;

  function remember(exercise) {
    if (exercise.type === 'TEACH_FRAME') return exercise;
    const item = answerOf(exercise);
    const mode = modeOf(exercise);
    quizCount.set(item, (quizCount.get(item) || 0) + 1);
    const modes = usedModes.get(item) || new Set();
    modes.add(mode);
    usedModes.set(item, modes);
    lastBadge.set(item, badge);
    return exercise;
  }

  function unused(item, mode) {
    return !(usedModes.get(item) || new Set()).has(mode);
  }

  function canRepeat(item, gap) {
    const count = quizCount.get(item) || 0;
    const last = lastBadge.get(item);
    if (!(count > 0 && last != null && badge - last >= gap)) return false;
    if (count < 2) return true;
    return count < 3 && isPhrase(item) && unused(item, 'dictation');
  }

  function wordReview(item, pool) {
    if (unused(item, 'listen')) {
      const listen = listenChoice(item, pool);
      if (listen) return listen;
    }
    if (item.length === 1 && word(item).tone > 0 && unused(item, 'tone')) return tone(item, word(item).tone);
    if (unused(item, 'choice')) return wordChoice(item, pool);
    return null;
  }

  function sentenceReview(item, pool) {
    const order = (quizCount.get(item) || 0) >= 2 ? ['dictation', 'build', 'translate'] : ['build', 'dictation', 'translate'];
    for (const mode of order) {
      const drill = sentenceDrill(item, pool, mode);
      if (unused(item, modeOf(drill))) return drill;
    }
    const blank = cloze(item, pool);
    return blank && unused(answerOf(blank), 'cloze') ? blank : null;
  }

  function takeReviews(candidates, pool, limit, gap, used) {
    const picked = [];
    for (const item of shuffle(candidates)) {
      if (picked.length >= limit) break;
      if (used.has(item) || !canRepeat(item, gap)) continue;
      const drill = isPhrase(item) ? sentenceReview(item, pool) : wordReview(item, pool);
      if (!drill || used.has(answerOf(drill))) continue;
      used.add(answerOf(drill));
      picked.push(remember(drill));
    }
    return picked;
  }

  const units = UNIT_SPECS.map((spec, index) => {
    const lessons = spec.lessons.map(({ title, items, note }) => {
      badge += 1;
      const exercises = items.map(teach);
      pool.push(...items);
      const phrases = items.filter(isPhrase);
      const drills = [];
      const used = new Set();
      if (phrases.length) {
        shuffle(phrases).forEach((sentence) => {
          used.add(sentence);
          drills.push(remember(sentenceDrill(sentence, pool, 'translate')));
        });
      } else {
        introductions(items, pool).forEach((drill) => {
          used.add(answerOf(drill));
          drills.push(remember(drill));
        });
      }
      // Spaced recall stays tiny: one older item, and only after a few badges.
      drills.push(...takeReviews(pool.filter(item => !items.includes(item)), pool, 1, 3, used));
      // A thin lesson may add one harder second look of a single new item.
      if (drills.length < 4) {
        for (const item of shuffle(items)) {
          if (drills.length >= 4) break;
          const drill = isPhrase(item) ? sentenceReview(item, pool) : wordReview(item, pool);
          if (!drill) continue;
          if (drills.some(entry => answerOf(entry) === answerOf(drill))) continue;
          used.add(answerOf(drill));
          drills.push(remember(drill));
          break;
        }
      }
      for (const gap of [3, 2]) {
        if (drills.some(entry => !items.includes(answerOf(entry)))) break;
        for (const item of shuffle(pool)) {
          if (drills.length >= 4) break;
          if (used.has(item) || items.includes(item) || !canRepeat(item, gap)) continue;
          const drill = isPhrase(item) ? sentenceReview(item, pool) : wordReview(item, pool);
          if (!drill || used.has(answerOf(drill))) continue;
          used.add(answerOf(drill));
          drills.push(remember(drill));
          break;
        }
      }
      for (const item of shuffle(items)) {
        if (drills.length >= 4) break;
        const drill = isPhrase(item) ? sentenceReview(item, pool) : wordReview(item, pool);
        if (!drill || drills.some(entry => answerOf(entry) === answerOf(drill) && modeOf(entry) === modeOf(drill))) continue;
        used.add(answerOf(drill));
        drills.push(remember(drill));
      }
      for (const sentence of shuffle(pool.filter(isPhrase))) {
        if (drills.length >= 4) break;
        if ((quizCount.get(sentence) || 0) >= 3 || !unused(sentence, 'dictation')) continue;
        drills.push(remember(sentenceDrill(sentence, pool, 'dictation')));
      }
      exercises.push(...drills);
      return { title, type: 'NORMAL', instruction: note, exercises };
    });
    for (const type of ['REVIEW', 'CHECKPOINT']) {
      badge += 1;
      const review = type === 'REVIEW';
      const current = spec.lessons.flatMap(lesson => lesson.items);
      const older = history.slice(-2).flat();
      const exercises = [];
      const used = new Set();
      exercises.push(...takeReviews(current.filter(isPhrase), pool, review ? 1 : 2, review ? 3 : 2, used));
      exercises.push(...takeReviews(older.filter(isPhrase), pool, 1, 3, used));
      exercises.push(...takeReviews(current.filter(item => !isPhrase(item)), pool, 2, 3, used));
      if (exercises.length < 4) exercises.push(...takeReviews(pool, pool, 4 - exercises.length, 3, used));
      for (const gap of [3, 2]) {
        for (const item of shuffle(current.concat(pool))) {
          if (exercises.length >= 4) break;
          if (used.has(item) || !canRepeat(item, gap)) continue;
          const drill = isPhrase(item) ? sentenceReview(item, pool) : wordReview(item, pool);
          if (!drill || used.has(answerOf(drill))) continue;
          used.add(answerOf(drill));
          exercises.push(remember(drill));
        }
      }
      if (exercises.length < 4) {
        const words = current.filter(item => !isPhrase(item) && unused(item, 'pairs'));
        if (words.length >= 2) {
          const board = pairs(words, pool);
          if (unused(answerOf(board), 'pairs')) exercises.push(remember(board));
        }
      }
      lessons.push({
        title: review ? 'دہرائی: ' + spec.urdu : 'چیک پوائنٹ',
        type, instruction: 'صرف چند پچھلے جملے یا الفاظ، مشکل انداز میں دہرائیں۔', exercises
      });
    }
    history.push(spec.lessons.flatMap(lesson => lesson.items));
    const level = index < 8 ? 'بنیادی' : index < 21 ? 'درمیانی' : 'اعلیٰ مشق';
    return {
      urdu: level + ' · ' + spec.urdu, hanzi: spec.hanzi,
      grammar: spec.lessons.at(-1).note, topics: [spec.urdu],
      objectives: spec.lessons.map(l => l.title), lessons
    };
  });
  return {
    description: 'چین میں روزمرہ گفتگو: تعارف، راستہ، خریداری، سفر اور مدد',
    hskLevel: 'HSK 1+',
    units
  };
}

// Every piece of Chinese a finished exercise shows or asks for.
function shownIn(exercise) {
  const data = exercise.data;
  if (exercise.type === 'TEACH_FRAME') return isPhrase(data.answer) ? splitWords(data.answer) : [];
  if (exercise.type === 'TONE_DRILL') return [String(data.answer).replace(/\d/g, '')];
  if (exercise.type === 'TAP_TO_BUILD') return data.options.concat(data.answer.split(' '), data.answer.replace(/ /g, ''));
  if (exercise.type === 'FILL_IN_THE_BLANK') {
    const cloze = data.promptUr.slice(data.promptUr.search(/[_\u4e00-\u9fff]/));
    return data.options.concat(fillWords(data.answer, cloze), fillSentence(data.answer, cloze));
  }
  return data.options.concat(data.answer);
}

function check(course) {
  if (course.units.length < 20) throw new Error('Incomplete path');
  const lessons = course.units.flatMap((unit) => unit.lessons);
  if (lessons.length < 70) throw new Error('Expected a long path, got ' + lessons.length);
  const signatures = new Set();
  const taught = new Set();
  lessons.forEach((item) => {
    const types = item.exercises.map((exercise) => exercise.type);
    if (!types.length || types.filter(t => t === 'TEACH_FRAME').length > 4) throw new Error(item.title + ' invalid lesson size');
    if (item.type === 'NORMAL' && types[0] !== 'TEACH_FRAME') throw new Error(item.title + ' must start by teaching');
    if (item.type !== 'NORMAL' && types.includes('TEACH_FRAME')) throw new Error(item.title + ' should not teach new words');
    if (types.lastIndexOf('TEACH_FRAME') > types.findIndex((type) => type !== 'TEACH_FRAME')) {
      throw new Error(item.title + ' teaches after a question');
    }
    const signature = item.title + '|' + item.exercises.map((exercise) => exercise.type + ':' + exercise.data.answer + ':' + exercise.data.promptUr).join('|');
    if (signatures.has(signature)) throw new Error('Repeated lesson content: ' + item.title);
    signatures.add(signature);
    if (item.exercises.filter((exercise) => exercise.type !== 'TEACH_FRAME').length < 4) {
      throw new Error(item.title + ' has too few questions');
    }

    item.exercises.forEach((exercise) => {
      const data = exercise.data;
      const cards = data.cards || [];
      const target = data.answer.replace(/ /g, '');
      if (/[a-z]/i.test([data.promptUr, data.urdu, ...data.gloss.map(g => g.ur), ...cards.map(c => c.ur)].join(''))) {
        throw new Error('Non-Urdu prompt or translation: ' + target);
      }
      if (['pictures', 'pairs', 'translate'].includes(data.mode)) {
        if (cards.length < 3 || new Set(cards.map(c => c.ur)).size !== cards.length ||
            !cards.some(c => c.hanzi === target) || cards.some(c =>
              c.ur !== word(c.hanzi).ur || c.py !== word(c.hanzi).py || isPhrase(c.hanzi) !== (data.mode === 'translate'))) {
          throw new Error('Invalid cards for ' + target);
        }
        if (data.mode === 'pictures' && (item.type !== 'NORMAL' || !cards.every(c => illustrated.has(c.hanzi)) ||
          !item.exercises.some(e => e.data.mode === 'word' && e.data.answer === target))) {
          throw new Error('Picture outside word introduction: ' + target);
        }
      }
      shownIn(exercise).concat(cards.map(c => c.hanzi)).forEach((hanzi) => {
        if (!taught.has(hanzi)) throw new Error(item.title + ' ' + exercise.type + ' uses untaught ' + hanzi);
      });
      if (exercise.type === 'TEACH_FRAME') {
        if (taught.has(data.answer)) throw new Error(item.title + ' teaches again ' + data.answer);
        taught.add(data.answer);
      }
      if (/\\n|\n/.test(data.promptUr)) throw new Error(item.title + ' prompt still has newline');
      if (exercise.type === 'TAP_TO_BUILD' && data.answer.split(' ').length < 2) {
        throw new Error(item.title + ' build has one tile: ' + data.answer);
      }
      if (exercise.type === 'TAP_TO_BUILD' && inOrder(data.items, data.answer.split(' '))) {
        throw new Error(item.title + ' tiles reveal answer');
      }
      if (exercise.type === 'TAP_TO_BUILD') {
        const remaining = data.items.slice();
        for (const tile of data.answer.split(' ')) {
          const i = remaining.indexOf(tile);
          if (i < 0) throw new Error('Missing tile in ' + target);
          remaining.splice(i, 1);
        }
      }
      if (exercise.type === 'TONE_DRILL') {
        const hanzi = String(data.answer).replace(/\d/g, '');
        if (word(hanzi).tone !== Number(String(data.answer).replace(/\D/g, ''))) throw new Error(item.title + ' wrong tone for ' + hanzi);
      }
      if (CHOICE_TYPES.includes(exercise.type)) {
        if (!data.options.includes(data.answer)) throw new Error(item.title + ' answer not in options: ' + data.answer);
        if (data.options.length !== 4 || data.options.some(o => o.length !== data.answer.length)) throw new Error(item.title + ' needs four equal-length choices for ' + data.answer);
        if (new Set(data.options.map(sound)).size !== 4) throw new Error(item.title + ' has homophones');
        if (new Set(data.options).size !== data.options.length) throw new Error(item.title + ' has duplicate options');
        if (data.options.some((option) => option !== data.answer && sameMeaning(option, data.answer))) {
          throw new Error(item.title + ' has two right answers for ' + data.answer);
        }
      }
      if (exercise.type === 'FILL_IN_THE_BLANK' && !data.promptUr.includes('____')) throw new Error(item.title + ' fill has no blank');
    });
  });
  const seenQuiz = new Map();
  lessons.forEach((item) => {
    item.exercises.filter((exercise) => exercise.type !== 'TEACH_FRAME').forEach((exercise) => {
      const answer = answerOf(exercise);
      const mode = modeOf(exercise);
      const key = answer + ':' + mode;
      if (seenQuiz.has(key)) throw new Error('Repeated ' + mode + ' quiz for ' + answer);
      seenQuiz.set(key, true);
      const count = [...seenQuiz.keys()].filter((entry) => entry.startsWith(answer + ':')).length;
      if (count > 3) throw new Error(answer + ' is quizzed too often');
    });
  });
}

const course = buildCourse();
check(course);

// The stages share a single prerequisite and revision history.
const stages = [
  { id: 'nihao-urdu-v2-foundations', difficulty: 'Beginner', description: 'چین میں پہلا دن: سلام، تعارف، راستہ اور قیمت', units: course.units.slice(0, 8) },
  { id: 'nihao-urdu-v2-daily', difficulty: 'Intermediate', description: 'روزمرہ گفتگو: کھانا، خریداری، سواری، ہوٹل اور صحت', units: course.units.slice(8, 21) },
  { id: 'nihao-urdu-v2-patterns', difficulty: 'Advanced', description: 'سفر میں مسائل کا حل: ٹکٹ، گم شدہ سامان اور منصوبوں میں تبدیلی', units: course.units.slice(21) }
];

module.exports = { WORDS, course, stages, UNIT_SPECS, check };
