// A decoy between two correctly ordered tiles still gives the sentence away.
function inOrder(bank, answer) {
  let next = 0;
  for (const tile of bank) if (tile === answer[next]) next++;
  return next === answer.length;
}

function scramble(bank, answer, shuffle) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const mixed = shuffle(bank);
    if (!inOrder(mixed, answer)) return mixed;
  }
  // Put every copy of the first tile after all other tiles, including repeats.
  return bank.filter(t => t !== answer[0]).concat(bank.filter(t => t === answer[0]));
}

module.exports = { inOrder, scramble };
