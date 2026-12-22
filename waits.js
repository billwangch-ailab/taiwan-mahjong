const tileCodes = [
  ...["m", "p", "s"].flatMap(suit =>
    Array.from({length: 9}, (_, index) => (index + 1) + suit)),
  ..."ESWNRGB"
];

function tileCounts(tiles) {
  const counts = Array(tileCodes.length).fill(0);
  for (const tile of tiles) {
    const index = tileCodes.indexOf(tile);
    if (index === -1) throw new Error("Unknown tile: " + tile);
    counts[index] += 1;
  }
  return counts;
}

function canFormMelds(counts, remaining) {
  if (!remaining) return counts.every(count => count === 0);
  const first = counts.findIndex(count => count > 0);
  if (first === -1) return false;

  if (counts[first] >= 3) {
    counts[first] -= 3;
    const complete = canFormMelds(counts, remaining - 1);
    counts[first] += 3;
    if (complete) return true;
  }
  if (first >= 27 || first % 9 >= 7 || !counts[first + 1] || !counts[first + 2]) return false;
  for (let i = first; i <= first + 2; i++) counts[i] -= 1;
  const complete = canFormMelds(counts, remaining - 1);
  for (let i = first; i <= first + 2; i++) counts[i] += 1;
  return complete;
}

function completesHand(counts, meldsNeeded) {
  return counts.some((count, index) => {
    if (count < 2) return false;
    counts[index] -= 2;
    const complete = canFormMelds(counts, meldsNeeded);
    counts[index] += 2;
    return complete;
  });
}

function compareDiscards({hand, melds, seen}) {
  const concealed = hand.split(" ");
  const exposed = melds.flatMap(group => group.split(" "));
  const known = tileCounts([...concealed, ...exposed, ...seen.split(" ").filter(Boolean)]);
  const counts = tileCounts(concealed);
  const meldsNeeded = 5 - melds.length;
  if (concealed.length !== meldsNeeded * 3 + 2 || known.some(count => count > 4)) {
    throw new Error("Invalid discard scenario");
  }
  // The discarded tile moves to the table and remains part of the visible count.
  return [...new Set(concealed)].map(discard => {
    const index = tileCodes.indexOf(discard);
    counts[index] -= 1;
    const waits = tileCodes.flatMap((tile, i) => {
      counts[i] += 1;
      const complete = counts[i] <= 4 && completesHand(counts, meldsNeeded);
      counts[i] -= 1;
      return complete ? [{tile, unseen:4 - known[i]}] : [];
    });
    counts[index] += 1;
    return {discard, waits, total:waits.reduce((sum, entry) => sum + entry.unseen, 0)};
  }).sort((a, b) => b.total - a.total);
}
