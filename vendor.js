/*!
MIT License

Copyright (c) 2023 Gary Leung

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
var Tools = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // entry.js
  var entry_exports = {};
  __export(entry_exports, {
    ChevronLeft: () => ChevronLeft,
    ChevronRight: () => ChevronRight,
    CircleHelp: () => CircleQuestionMark,
    Dices: () => Dices,
    Eye: () => Eye,
    EyeOff: () => EyeOff,
    Pause: () => Pause,
    Play: () => Play,
    RotateCcw: () => RotateCcw,
    RuleSet: () => RuleSet,
    SkipForward: () => SkipForward,
    Undo2: () => Undo2,
    tilesToHand: () => tilesToHand
  });

  // node_modules/mahjong-tile-efficiency/src/SuitCombination.js
  var suit = new Array(9);
  var residuals;
  var isHonour;
  var groups;
  var taatsus;
  var pairs;
  var maxGroups;
  var maxTaatsus;
  var maxTaatsusWithPair;
  var suitLenCache;
  var suitMap = /* @__PURE__ */ new Map();
  var suitToStr = (suit2, isHonour2) => {
    let s = "";
    if (isHonour2) {
      s = "0";
      const count = [0, 0, 0, 0];
      suit2.forEach((tileCount) => {
        if (tileCount > 0) {
          count[tileCount - 1]++;
        }
      });
      count.forEach((c) => {
        s += c.toString();
      });
    } else {
      s = suit2.join("").replace("0", " ").trim();
    }
    return s;
  };
  var calOptimalSuitCombination = (suit_, isHonour_ = false) => {
    const suitStr = suitToStr(suit_, isHonour_);
    var record = suitMap.get(suitStr);
    if (record) return record;
    suit = suit_;
    residuals = new Array();
    groups = 0;
    taatsus = 0;
    pairs = 0;
    isHonour = isHonour_;
    maxGroups = 0;
    maxTaatsus = 0;
    maxTaatsusWithPair = 0;
    suitLenCache = suit.reduce((a, b) => a + b, 0);
    removeGroups();
    for (let residual of residuals) {
      taatsus = 0;
      pairs = 0;
      suit = residual;
      suitLenCache = residual.reduce((a, b) => a + b, 0);
      removeTaatsus();
      if (suitLen() <= 1 && pairs > 0) {
        break;
      }
    }
    const res = [maxGroups, maxTaatsus, maxTaatsusWithPair];
    suitMap.set(suitStr, res);
    return res;
  };
  var removeGroups = (i = 0) => {
    let pos = i;
    for (; pos < suit.length && suit[pos] == 0; pos++) {
    }
    if (groups + Math.floor(suitLenCache / 3) < maxGroups) return;
    if (pos >= suit.length) {
      if (groups > maxGroups) {
        maxGroups = groups;
        residuals = [[...suit]];
      } else if (groups == maxGroups) {
        residuals.push([...suit]);
      }
      return;
    }
    if (suit[pos] >= 3) {
      groups++;
      suit[pos] -= 3;
      suitLenCache -= 3;
      removeGroups(pos);
      suitLenCache += 3;
      suit[pos] += 3;
      groups--;
    }
    if (!isHonour && suit[pos + 1] > 0 && suit[pos + 2] > 0) {
      groups++;
      suit[pos]--;
      suit[pos + 1]--;
      suit[pos + 2]--;
      suitLenCache -= 3;
      removeGroups(pos);
      suitLenCache += 3;
      suit[pos]++;
      suit[pos + 1]++;
      suit[pos + 2]++;
      groups--;
    }
    removeGroups(pos + 1);
  };
  var removeTaatsus = (i = 0) => {
    let pos = i;
    for (; pos < suit.length && suit[pos] == 0; pos++) {
    }
    const maxTaatsuPossible = taatsus + Math.floor(suitLenCache / 2);
    if (maxTaatsuPossible < maxTaatsus && maxTaatsuPossible < maxTaatsusWithPair) return;
    if (pos >= suit.length) {
      if (taatsus > maxTaatsus) {
        maxTaatsus = taatsus;
      }
      if (pairs > 0 && taatsus > maxTaatsusWithPair) {
        maxTaatsusWithPair = taatsus;
      }
      return;
    }
    if (suit[pos] >= 2) {
      taatsus++;
      pairs++;
      suit[pos] -= 2;
      suitLenCache -= 2;
      removeTaatsus(pos);
      suitLenCache += 2;
      suit[pos] += 2;
      taatsus--;
      pairs--;
    }
    if (!isHonour) {
      if (suit[pos + 1] > 0) {
        taatsus++;
        suit[pos]--;
        suit[pos + 1]--;
        suitLenCache -= 2;
        removeTaatsus(pos);
        suitLenCache += 2;
        suit[pos]++;
        suit[pos + 1]++;
        taatsus--;
      }
      if (suit[pos + 2] > 0) {
        taatsus++;
        suit[pos]--;
        suit[pos + 2]--;
        suitLenCache -= 2;
        removeTaatsus(pos);
        suitLenCache += 2;
        suit[pos]++;
        suit[pos + 2]++;
        taatsus--;
      }
    }
    removeTaatsus(pos + 1);
  };
  var suitLen = () => {
    return suit.reduce((a, b) => a + b, 0);
  };

  // node_modules/mahjong-tile-efficiency/src/Masking.js
  var applyMaskSuitPair = (suit2, suitMask) => {
    let count = 0;
    let pairExists = false;
    for (let i = 0; i < suitMask.length; i++) {
      if (suitMask[i] && suit2[i] > 0) {
        count++;
        if (suit2[i] >= 2) {
          pairExists = true;
        }
      }
    }
    return [count, pairExists];
  };
  var applyMaskSuitResidual = (suit2, suitMask) => {
    let suit_ = [...suit2];
    let count = 0;
    for (let i = 0; i < suitMask.length; i++) {
      if (suitMask[i] && suit_[i] > 0) {
        count++;
        suit_[i]--;
      }
    }
    return [count, suit_];
  };
  var kokushiPlain = [true, false, false, false, false, false, false, false, true];
  var kokushiHonour = [true, true, true, true, true, true, true];
  var knit = [
    [true, false, false, true, false, false, true, false, false],
    [false, true, false, false, true, false, false, true, false],
    [false, false, true, false, false, true, false, false, true]
  ];
  var batDaapPlain = [
    [true, false, false, true, false, false, true, false, false],
    // 147
    [true, false, false, true, false, false, false, true, false],
    // 148
    [true, false, false, true, false, false, false, false, true],
    // 149
    [true, false, false, false, true, false, false, true, false],
    // 158
    [true, false, false, false, true, false, false, false, true],
    // 159
    [true, false, false, false, false, true, false, false, true],
    // 169
    [false, true, false, false, true, false, false, true, false],
    // 258
    [false, true, false, false, true, false, false, false, true],
    // 259
    [false, true, false, false, false, true, false, false, true],
    // 269
    [false, false, true, false, false, true, false, false, true]
    // 369
  ];
  var masks = {
    kokushiPlain,
    kokushiHonour,
    knit,
    batDaapPlain
  };

  // node_modules/mahjong-tile-efficiency/src/CalShanten.js
  var menzuCache = /* @__PURE__ */ new Map();
  var handLength = (hand) => {
    let s = 0;
    hand.forEach((suit2) => {
      suit2.forEach((tileCount) => {
        s += tileCount;
      });
    });
    return s;
  };
  var menzuTarget = (hand) => {
    let length = handLength(hand);
    return Math.floor(length / 3);
  };
  var calShantenMenzu = (hand, target = null) => {
    if (target === null) {
      const cacheKey = hand[0].join("") + "|" + hand[1].join("") + "|" + hand[2].join("") + "|" + hand[3].join("");
      const cached = menzuCache.get(cacheKey);
      if (cached !== void 0) return cached;
      const result = _calShantenMenzu(hand, null);
      menzuCache.set(cacheKey, result);
      return result;
    }
    return _calShantenMenzu(hand, target);
  };
  var _calShantenMenzu = (hand, target) => {
    const menzuFormula = (deficit2, taatsu, pairExists) => {
      if (taatsu < deficit2 + 1) {
        return 2 * deficit2 - taatsu;
      } else {
        return deficit2 - pairExists * 1;
      }
    };
    const stats = [
      calOptimalSuitCombination(hand[0], false),
      // man
      calOptimalSuitCombination(hand[1], false),
      // pin
      calOptimalSuitCombination(hand[2], false),
      // sou
      calOptimalSuitCombination(hand[3], true)
      // zi
    ];
    if (!target) {
      target = menzuTarget(hand);
    }
    const deficit = target - (stats[0][0] + stats[1][0] + stats[2][0] + stats[3][0]);
    const maxTaatsus2 = stats[0][1] + stats[1][1] + stats[2][1] + stats[3][1];
    var shanten = menzuFormula(deficit, maxTaatsus2, false);
    stats.forEach((suitStat) => {
      if (suitStat[2] > 0) {
        const taatsus2 = maxTaatsus2 - suitStat[1] + suitStat[2];
        const shantenAssignedPair = menzuFormula(deficit, taatsus2, true);
        shanten = Math.min(shanten, shantenAssignedPair);
      }
    });
    return shanten;
  };
  var calShantenChiitoi = (hand) => {
    if (handLength(hand) < 13) return Infinity;
    let pairs2 = 0;
    let uniqueTiles = 0;
    hand.forEach((suit2) => {
      suit2.forEach((tileCount) => {
        if (tileCount > 0) {
          uniqueTiles++;
        }
        if (tileCount >= 2) {
          pairs2++;
        }
      });
    });
    let shanten = 6 - pairs2;
    if (uniqueTiles < 7) {
      shanten += 7 - uniqueTiles;
    }
    return shanten;
  };
  var calShantenKokushi = (hand) => {
    if (handLength(hand) < 13) return Infinity;
    let hasPair = false;
    let uniqueTiles = 0;
    const kokushiMasks = [
      masks.kokushiPlain,
      masks.kokushiPlain,
      masks.kokushiPlain,
      masks.kokushiHonour
    ];
    for (let i = 0; i < 4; i++) {
      const [match, pairExists] = applyMaskSuitPair(hand[i], kokushiMasks[i]);
      uniqueTiles += match;
      hasPair = pairExists || hasPair;
    }
    return 13 - uniqueTiles - 1 * hasPair;
  };
  var calShantenSevenPairs = (hand) => {
    if (handLength(hand) < 13) return Infinity;
    let pairs2 = 0;
    hand.forEach((suit2) => {
      suit2.forEach((tileCount) => {
        if (tileCount == 2 || tileCount == 3) {
          pairs2++;
        }
        if (tileCount == 4) {
          pairs2 += 2;
        }
      });
    });
    return 6 - pairs2;
  };
  var calShantenHonourAndKnittedTiles = (hand) => {
    if (handLength(hand) < 13) return Infinity;
    let uniqueTiles = 0;
    const s = [];
    for (let i = 0; i < 3; i++) {
      var plainSuitStat = [];
      masks.knit.forEach((mask) => {
        plainSuitStat.push(applyMaskSuitResidual(hand[i], mask)[0]);
      });
      s.push(plainSuitStat);
    }
    uniqueTiles = Math.max(
      s[0][0] + Math.max(s[1][1] + s[2][2], s[1][2] + s[2][1]),
      s[0][1] + Math.max(s[1][0] + s[2][2], s[1][2] + s[2][0]),
      s[0][2] + Math.max(s[1][1] + s[2][0], s[1][0] + s[2][1])
    ) + applyMaskSuitResidual(hand[3], masks.kokushiHonour)[0];
    return 13 - uniqueTiles;
  };
  var calShantenKnittedStraight = (hand) => {
    if (handLength(hand) < 10) return Infinity;
    let bestShanten = Infinity;
    const residualTarget = menzuTarget(hand) - 3;
    const fixedKnitShanten = (ms) => {
      let fixedKnitMatch = 0;
      let residualHand = [];
      for (let idx = 0; idx < 3; idx++) {
        const [match, resi] = applyMaskSuitResidual(hand[idx], ms[idx]);
        fixedKnitMatch += match;
        residualHand.push(resi);
      }
      residualHand.push(hand[3]);
      let residualShanten = Math.max(-1, calShantenMenzu(residualHand, residualTarget));
      return 9 - fixedKnitMatch + residualShanten;
    };
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        if (i != j) {
          const fixedKnitMasks = [
            masks.knit[i],
            masks.knit[j],
            masks.knit[3 - i - j]
          ];
          bestShanten = Math.min(fixedKnitShanten(fixedKnitMasks), bestShanten);
        }
      }
    }
    return bestShanten;
  };
  var calShantenLikgu = (hand) => {
    if (handLength(hand) < 16) return Infinity;
    let pairs2 = 0;
    let hasTriplets = false;
    hand.forEach((suit2) => {
      suit2.forEach((tileCount) => {
        if (tileCount == 2) {
          pairs2++;
        }
        if (tileCount == 3) {
          pairs2++;
          hasTriplets = true;
        }
        if (tileCount == 4) {
          pairs2 += 2;
        }
      });
    });
    return 8 - pairs2 - 1 * hasTriplets;
  };
  var calShantenBatDaap = (hand) => {
    if (handLength(hand) < 16 || handLength(hand) > 17) return Infinity;
    let matches = 0;
    let pairExists = false;
    for (let i = 0; i < 3; i++) {
      let bestMatch = 0;
      let pairExistsSuit = false;
      masks.batDaapPlain.forEach((mask) => {
        const [matchesMask2, pairExistsMask2] = applyMaskSuitPair(hand[i], mask);
        if (matchesMask2 > bestMatch || matchesMask2 === bestMatch && pairExistsMask2) {
          bestMatch = matchesMask2;
          pairExistsSuit = pairExistsMask2;
        }
      });
      matches += bestMatch;
      pairExists = pairExistsSuit || pairExists;
    }
    const [matchesMask, pairExistsMask] = applyMaskSuitPair(hand[3], masks.kokushiHonour);
    matches += matchesMask;
    pairExists = pairExistsMask || pairExists;
    return 16 - matches - pairExists * 1;
  };
  var calShantenSapSaamJiu = (hand) => {
    if (handLength(hand) < 16) return Infinity;
    let terminalMatches = 0;
    const kokushiMasks = [
      masks.kokushiPlain,
      masks.kokushiPlain,
      masks.kokushiPlain,
      masks.kokushiHonour
    ];
    let hand_ = [
      [...hand[0]],
      [...hand[1]],
      [...hand[2]],
      [...hand[3]]
    ];
    let terminalPairs = [];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < hand_[i].length; j++) {
        if (kokushiMasks[i][j] && hand_[i][j] > 0) {
          terminalMatches++;
          if (hand_[i][j] >= 2) {
            terminalPairs.push({ i, j });
          }
          hand_[i][j]--;
        }
      }
    }
    hand_[3].push(2);
    let bestResidualShanten = Math.max(-1, calShantenMenzu(hand_, 1)) + 1;
    hand_[3].pop();
    for (let terminalPair of terminalPairs) {
      hand_[terminalPair.i][terminalPair.j]--;
      hand_[3].push(2);
      bestResidualShanten = Math.min(
        Math.max(-1, calShantenMenzu(hand_, 1)),
        bestResidualShanten
      );
      hand_[terminalPair.i][terminalPair.j]++;
      hand_[3].pop();
    }
    return 13 - terminalMatches + bestResidualShanten;
  };
  var cal = {
    calShantenMenzu,
    calShantenChiitoi,
    calShantenSevenPairs,
    calShantenKokushi,
    calShantenHonourAndKnittedTiles,
    calShantenKnittedStraight,
    calShantenLikgu,
    calShantenBatDaap,
    calShantenSapSaamJiu
  };
  var ruleMenzu = [
    cal.calShantenMenzu
  ];
  var ruleHK = [
    cal.calShantenMenzu,
    cal.calShantenKokushi
  ];
  var ruleRiichi = [
    cal.calShantenMenzu,
    cal.calShantenKokushi,
    cal.calShantenChiitoi
  ];
  var ruleZungJung = [
    cal.calShantenMenzu,
    cal.calShantenKokushi,
    cal.calShantenSevenPairs
  ];
  var ruleMCR = [
    cal.calShantenMenzu,
    cal.calShantenKokushi,
    cal.calShantenSevenPairs,
    cal.calShantenHonourAndKnittedTiles,
    cal.calShantenKnittedStraight
  ];
  var ruleTaiwan = [
    cal.calShantenMenzu
  ];
  var ruleHKTW = [
    cal.calShantenMenzu,
    cal.calShantenSapSaamJiu,
    cal.calShantenLikgu,
    cal.calShantenBatDaap
  ];
  var rules = {
    "Menzu": ruleMenzu,
    "HK": ruleHK,
    "Riichi": ruleRiichi,
    "ZungJung": ruleZungJung,
    "MCR": ruleMCR,
    "Taiwan": ruleTaiwan,
    "HKTW": ruleHKTW
  };
  var calShantenRule = (ruleName = "Menzu") => {
    return (hand) => {
      const rule = rules[ruleName];
      const minShantens = rule.map((calShape) => calShape(hand));
      return Math.min(...minShantens);
    };
  };

  // node_modules/mahjong-tile-efficiency/src/Helper.js
  var tileNames = [
    ["1m", "2m", "3m", "4m", "5m", "6m", "7m", "8m", "9m"],
    ["1p", "2p", "3p", "4p", "5p", "6p", "7p", "8p", "9p"],
    ["1s", "2s", "3s", "4s", "5s", "6s", "7s", "8s", "9s"],
    ["1z", "2z", "3z", "4z", "5z", "6z", "7z"]
  ];
  var suitChar = { m: 0, p: 1, s: 2, z: 3 };
  var tilesToHand = (tilesArr) => {
    const hand = [
      new Array(9).fill(0),
      new Array(9).fill(0),
      new Array(9).fill(0),
      new Array(7).fill(0)
    ];
    for (const tile of tilesArr) {
      hand[suitChar[tile[tile.length - 1]]][parseInt(tile, 10) - 1]++;
    }
    return hand;
  };
  var checkHand = (hand, ruleName) => {
    const handLen = hand.reduce(
      (a, b) => a.concat(b),
      []
    ).reduce((a, b) => a + b, 0);
    if (handLen % 3 == 0 || handLen > rulesMax[ruleName]) {
      throw { error: "handLen", len: handLen };
    } else {
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < hand[i].length; j++) {
          if (hand[i][j] > 4) {
            throw { error: "extraCopies", tile: tileNames[i][j], count: hand[i][j] };
          }
        }
      }
    }
    if (handLen % 3 == 1) {
      return "To draw";
    } else {
      return "To play";
    }
  };
  var rulesMax = {
    "Menzu": Infinity,
    "HK": 14,
    "Riichi": 14,
    "ZungJung": 14,
    "MCR": 14,
    "Taiwan": 17,
    "HKTW": 17
  };

  // node_modules/mahjong-tile-efficiency/src/Ukerie.js
  var ukeire1 = (hand, calRule) => {
    let ukeire = {};
    let totalUkeire = 0;
    const originalShanten = calRule(hand);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < hand[i].length; j++) {
        const remainingCount = 4 - hand[i][j];
        if (remainingCount > 0) {
          hand[i][j]++;
          const newShanten = calRule(hand);
          hand[i][j]--;
          if (newShanten < originalShanten) {
            ukeire[tileNames[i][j]] = remainingCount;
            totalUkeire += remainingCount;
          }
        }
      }
    }
    return {
      shanten: originalShanten,
      ukeire,
      totalUkeire
    };
  };
  var ukeire2 = (hand, calRule) => {
    const originalShanten = calRule(hand);
    let normalDiscard = {};
    let recedingDiscard = {};
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < hand[i].length; j++) {
        if (hand[i][j] > 0) {
          hand[i][j]--;
          const newUkeire = ukeire1(hand, calRule);
          const tileName = tileNames[i][j];
          if (newUkeire.shanten > originalShanten) {
            recedingDiscard[tileName] = newUkeire.ukeire;
          } else {
            normalDiscard[tileName] = newUkeire.ukeire;
          }
          hand[i][j]++;
        }
      }
    }
    return {
      shanten: originalShanten,
      normalDiscard,
      recedingDiscard
    };
  };
  var calUkeireRule = (ruleName) => {
    return (hand) => {
      let state = null;
      try {
        state = checkHand(hand, ruleName);
      } catch (e) {
        console.error(e);
      }
      const rule = calShantenRule(ruleName);
      if (state === "To draw") {
        return ukeire1(hand, rule);
      } else {
        return ukeire2(hand, rule);
      }
    };
  };

  // node_modules/mahjong-tile-efficiency/index.js
  var RuleSet = class {
    constructor(ruleName) {
      this.calShanten = calShantenRule(ruleName);
      this.calUkeire = calUkeireRule(ruleName);
    }
  };

  // node_modules/lucide/dist/esm/icons/chevron-left.mjs
  var ChevronLeft = [["path", { d: "m15 18-6-6 6-6" }]];

  // node_modules/lucide/dist/esm/icons/chevron-right.mjs
  var ChevronRight = [["path", { d: "m9 18 6-6-6-6" }]];

  // node_modules/lucide/dist/esm/icons/circle-question-mark.mjs
  var CircleQuestionMark = [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["path", { d: "M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5" }],
    ["path", { d: "M12 17h.01" }]
  ];

  // node_modules/lucide/dist/esm/icons/dices.mjs
  var Dices = [
    ["rect", { width: "12", height: "12", x: "2", y: "10", rx: "2", ry: "2" }],
    ["path", { d: "m17.92 14 3.5-3.5a2.24 2.24 0 0 0 0-3l-5-4.92a2.24 2.24 0 0 0-3 0L10 6" }],
    ["path", { d: "M6 18h.01" }],
    ["path", { d: "M10 14h.01" }],
    ["path", { d: "M15 6h.01" }],
    ["path", { d: "M18 9h.01" }]
  ];

  // node_modules/lucide/dist/esm/icons/eye-off.mjs
  var EyeOff = [
    [
      "path",
      {
        d: "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49"
      }
    ],
    ["path", { d: "M14.084 14.158a3 3 0 0 1-4.242-4.242" }],
    [
      "path",
      {
        d: "M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"
      }
    ],
    ["path", { d: "m2 2 20 20" }]
  ];

  // node_modules/lucide/dist/esm/icons/eye.mjs
  var Eye = [
    [
      "path",
      {
        d: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
      }
    ],
    ["circle", { cx: "12", cy: "12", r: "3" }]
  ];

  // node_modules/lucide/dist/esm/icons/pause.mjs
  var Pause = [
    ["rect", { x: "14", y: "3", width: "5", height: "18", rx: "1" }],
    ["rect", { x: "5", y: "3", width: "5", height: "18", rx: "1" }]
  ];

  // node_modules/lucide/dist/esm/icons/play.mjs
  var Play = [
    [
      "path",
      { d: "M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" }
    ]
  ];

  // node_modules/lucide/dist/esm/icons/rotate-ccw.mjs
  var RotateCcw = [
    ["path", { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" }],
    ["path", { d: "M3 3v5h5" }]
  ];

  // node_modules/lucide/dist/esm/icons/skip-forward.mjs
  var SkipForward = [
    ["path", { d: "M21 4v16" }],
    [
      "path",
      { d: "M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z" }
    ]
  ];

  // node_modules/lucide/dist/esm/icons/undo-2.mjs
  var Undo2 = [
    ["path", { d: "M9 14 4 9l5-5" }],
    ["path", { d: "M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11" }]
  ];
  return __toCommonJS(entry_exports);
})();
/*! Bundled license information:

lucide/dist/esm/icons/chevron-left.mjs:
lucide/dist/esm/icons/chevron-right.mjs:
lucide/dist/esm/icons/circle-question-mark.mjs:
lucide/dist/esm/icons/dices.mjs:
lucide/dist/esm/icons/eye-off.mjs:
lucide/dist/esm/icons/eye.mjs:
lucide/dist/esm/icons/pause.mjs:
lucide/dist/esm/icons/play.mjs:
lucide/dist/esm/icons/rotate-ccw.mjs:
lucide/dist/esm/icons/skip-forward.mjs:
lucide/dist/esm/icons/undo-2.mjs:
lucide/dist/esm/lucide.mjs:
  (**
   * @license lucide v1.95.0 - ISC
   *
   * This source code is licensed under the ISC license.
   * See the LICENSE file in the root directory of this source tree.
   *)
*/
