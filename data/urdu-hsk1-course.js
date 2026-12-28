const WORDS = require('./hsk1-words');
const { units: UNIT_SPECS } = require('./learning-path');
const { isPhrase, splitWords, fillWords, fillSentence, sameMeaning } = require('./hsk1-teach-first');
const { inOrder, scramble } = require('../src/exercise-order');

const CHOICE_TYPES = ['PICTURE_MATCH', 'LISTENING_CHOICE', 'FILL_IN_THE_BLANK'];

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
  return group.items[0] === hanzi ? group.note : 'آواز سنیں، معنی یاد کریں اور خود بولیں۔';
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
      promptEn: 'Learn'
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
      promptUr,
      promptEn: 'Choose'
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
      urdu: word(answer).ur,
      promptEn: 'Fill the blank'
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
      urdu: promptUr,
      promptEn: 'Build'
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
      promptUr: word(hanzi).ur + ' — آواز سنیں اور صحیح ٹون چنیں۔',
      promptEn: 'Pick the tone'
    }
  };
}

function practice(item, pool, variant) {
  const meaning = word(item).ur;
  const phrase = isPhrase(item);
  if (phrase && variant % 3 === 0) return build(item, meaning, pool);
  if (!phrase && variant % 5 === 4 && item.length === 1 && word(item).tone > 0) {
    return tone(item, word(item).tone);
  }
  const options = optionsFor(item, pool);
  if (phrase && (!options || variant % 3 === 1)) {
    const tiles = splitWords(item);
    for (const i of shuffle(tiles.map((_, index) => index))) {
      const answer = tiles[i];
      const choices = optionsFor(answer, pool);
      if (!choices || tiles.filter(t => t === answer).length > 1 ||
          tiles.some((t, j) => j !== i && t.includes(answer))) continue;
      return fill(answer, choices, meaning, tiles, i);
    }
    return build(item, meaning, pool);
  }
  if (!options) throw new Error('Need three more comparable taught words for ' + item);
  return choose(variant % 2 ? 'LISTENING_CHOICE' : 'PICTURE_MATCH', item, options,
    'درست چینی ترجمہ چنیں: ' + meaning);
}

function buildCourse() {
  const pool = [];
  const history = [];
  const units = UNIT_SPECS.map((spec, index) => {
    const current = spec.lessons.flatMap(l => l.items);
    const lessons = spec.lessons.map(({ title, items, note }) => {
      const exercises = items.map(teach);
      const previous = pool.slice();
      pool.push(...items);
      const drills = shuffle(items).flatMap(item => [practice(item, pool, 0), practice(item, pool, 1)]);
      // Recall after one, three and seven units, not just at the end of a chapter.
      for (const gap of [1, 3, 7]) {
        const older = history[index - gap];
        if (older) drills.push(practice(shuffle(older)[0], pool, gap + index));
      }
      if (previous.length && drills.length < 6) {
        shuffle(previous).slice(0, 6 - drills.length).forEach((item, i) => drills.push(practice(item, pool, i)));
      }
      exercises.push(...shuffle(drills));
      return { title, type: 'NORMAL', instruction: note, exercises };
    });
    for (const type of ['REVIEW', 'CHECKPOINT']) {
      const review = type === 'REVIEW';
      const old = history.slice(-8).flat();
      const targets = shuffle(current).slice(0, review ? 8 : 10).concat(shuffle(old).slice(0, 3));
      const exercises = shuffle(targets).map((item, i) => practice(item, pool, i + (review ? 1 : 2)));
      lessons.push({
        title: review ? 'دہرائی: ' + spec.urdu : 'چیک پوائنٹ',
        type, instruction: 'نئے اور پچھلے اسباق کو ملا کر مشق کریں۔', exercises
      });
    }
    history.push(current);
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

    item.exercises.forEach((exercise) => {
      const data = exercise.data;
      shownIn(exercise).forEach((hanzi) => {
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
