// Rules used to make sure a word or sentence is taught before a question uses it.
const WORDS = require('./hsk1-words');
const { sentences } = require('./learning-path');

// Short entries that are phrases built from smaller words. Anything of 4+ characters is a phrase too.
const SHORT_PHRASES = ['你好', '您好', '你们好', '不客气', '你呢', '他是谁', '太贵了', '他开车', '明天见', '我喝茶', '我吃饭'];
const LONG_WORDS = ['巴基斯坦', '马来西亚', '斯里兰卡', '孟加拉国'];

// Pairs that could both be a right answer to the same Urdu prompt.
const INTERCHANGEABLE = [
  ['会', '能'], ['很', '太'], ['岁', '年'], ['些', '一点儿'], ['叫', '是'], ['他', '她'], ['你', '您'], ['读', '学习'],
  ['要', '想'], ['看', '读'], ['喜欢', '爱'], ['有', '是'], ['没', '不'], ['没关系', '没问题'],
  ['因为下雨所以我不去', '如果下雨我就不去'], ['你好', '您好']
];

function hanziOnly(text) {
  return (String(text).match(/[\u4e00-\u9fff]/g) || []).join('');
}

function isPhrase(hanzi) {
  if (sentences.has(hanzi)) return true;
  if (LONG_WORDS.includes(hanzi)) return false;
  return SHORT_PHRASES.includes(hanzi) || hanzi.length >= 4;
}

// Splits by longest match so 椅子 stays one tile instead of 椅 + 子.
function splitWords(sentence) {
  const text = hanziOnly(sentence);
  if (sentences.has(text)) return sentences.get(text);
  const parts = [];
  let index = 0;
  while (index < text.length) {
    let hit = null;
    for (let size = text.length - index; size > 0 && !hit; size -= 1) {
      const piece = text.slice(index, index + size);
      if (WORDS[piece] && !isPhrase(piece)) hit = piece;
    }
    if (!hit) throw new Error('Cannot split ' + text + ' at ' + text.slice(index));
    parts.push(hit);
    index += hit.length;
  }
  return parts;
}

function wordsIn(hanzi) {
  return isPhrase(hanzi) ? splitWords(hanzi) : [hanzi];
}

// Words shown around the blank, plus the answer.
function fillWords(answer, cloze) {
  const sentence = fillSentence(answer, cloze);
  if (sentences.has(sentence)) return sentences.get(sentence);
  return String(cloze).split(/_+/).flatMap(splitWords).concat(answer);
}

function fillSentence(answer, cloze) {
  return hanziOnly(String(cloze).replace(/_+/, answer));
}

// Everything the learner must already know before a drill, words first.
function needsOf(drill) {
  const [kind, first, second, third] = drill;
  if (kind === 'fill') return fillWords(first, third).concat(fillSentence(first, third));
  if (kind === 'build') return splitWords(first).concat(first);
  return wordsIn(first).concat(first);
}

function sameMeaning(a, b) {
  return WORDS[a].ur === WORDS[b].ur || INTERCHANGEABLE.some((pair) => pair.includes(a) && pair.includes(b));
}

module.exports = { isPhrase, splitWords, wordsIn, fillWords, fillSentence, needsOf, sameMeaning };
