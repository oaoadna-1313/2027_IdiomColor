// 成語智慧出題與錯題本引擎（整合基礎練習版 2,130 條 + 進階方城市版 1,975 條）
(function () {
  var WRONG_STORAGE_KEY = "idiom_kingdom_wrongbook_v1";

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  function loadGlobalWrongBook() {
    try {
      var raw = localStorage.getItem(WRONG_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function saveGlobalWrongBook(book) {
    try {
      localStorage.setItem(WRONG_STORAGE_KEY, JSON.stringify(book));
    } catch (e) {}
  }

  function getRoundsList(edition) {
    var ds = window.IDIOM_DATASETS || {};
    if (edition === "advanced" && ds.advanced) return ds.advanced.rounds;
    if (edition === "basic" && ds.basic) return ds.basic.rounds;
    // both: merge by round number, deduplicating identical idiom+meaning
    if (edition === "both" && ds.basic && ds.advanced) {
      var byRound = {};
      function addAll(rounds, src) {
        rounds.forEach(function (r) {
          if (!byRound[r.round]) {
            byRound[r.round] = { round: r.round, pages: r.pages, items: [], _seen: {} };
          }
          r.items.forEach(function (it) {
            var key = it.idiom + "||" + it.meaning;
            if (!byRound[r.round]._seen[key]) {
              byRound[r.round]._seen[key] = true;
              byRound[r.round].items.push({
                idiom: it.idiom,
                meaning: it.meaning,
                sentence: it.sentence,
                round: r.round,
                pages: r.pages,
                edition: src
              });
            }
          });
        });
      }
      addAll(ds.advanced.rounds, "進階");
      addAll(ds.basic.rounds, "基礎");
      return Object.keys(byRound)
        .map(Number)
        .sort(function (a, b) { return a - b; })
        .map(function (k) {
          delete byRound[k]._seen;
          return byRound[k];
        });
    }
    return (ds.advanced || ds.basic || { rounds: [] }).rounds;
  }

  function maskSentence(sentence, idiom) {
    if (!sentence || !idiom) return sentence || "";
    var masked = sentence.split(idiom).join("【　　】");
    return masked;
  }

  function QuizEngine(config) {
    this.edition = (config && config.edition) || "advanced";
    this.roundFrom = (config && config.roundFrom) || 1;
    this.roundTo = (config && config.roundTo) || 1;
    this.questionType = (config && config.questionType) || "mixed"; // sentence | meaning | reverse | mixed
    this.customItems = (config && config.customItems) || null;
    this.pool = [];
    this.allPool = [];
    this.deck = [];
    this.deckIdx = 0;
    this._initPool();
  }

  QuizEngine.prototype._initPool = function () {
    var rounds = getRoundsList(this.edition);
    var all = [];
    var selected = [];
    var from = Math.min(this.roundFrom, this.roundTo);
    var to = Math.max(this.roundFrom, this.roundTo);

    rounds.forEach(function (r) {
      r.items.forEach(function (it, idx) {
        var entry = {
          id: r.round + "-" + idx + "-" + it.idiom,
          idiom: it.idiom,
          meaning: it.meaning,
          sentence: it.sentence,
          round: r.round,
          pages: r.pages
        };
        all.push(entry);
        if (r.round >= from && r.round <= to) {
          selected.push(entry);
        }
      });
    });

    this.allPool = all;
    this.pool = (this.customItems && this.customItems.length > 0) ? this.customItems.slice() : selected;
    if (this.pool.length === 0) this.pool = all.slice(0, 50);
    this.deck = shuffle(this.pool);
    this.deckIdx = 0;
  };

  QuizEngine.prototype.getPoolSize = function () {
    return this.pool.length;
  };

  QuizEngine.prototype.nextQuestion = function () {
    if (this.deckIdx >= this.deck.length) {
      this.deck = shuffle(this.pool);
      this.deckIdx = 0;
    }
    var target = this.deck[this.deckIdx++];
    var mode = this.questionType;
    if (mode === "mixed") {
      var modes = ["sentence", "meaning", "reverse"];
      // Prefer sentence & meaning slightly more than reverse for classroom clarity
      var weights = ["sentence", "sentence", "meaning", "meaning", "reverse"];
      mode = weights[Math.floor(Math.random() * weights.length)];
    }

    // Pick 3 distractors from current pool first, fallback to allPool if pool has < 4 distinct idioms
    var sourceForDistractors = this.pool.length >= 8 ? this.pool : this.allPool;
    var candidates = shuffle(sourceForDistractors);
    var distractors = [];
    var usedIdioms = {};
    var usedMeanings = {};
    usedIdioms[target.idiom] = true;
    usedMeanings[target.meaning] = true;

    for (var i = 0; i < candidates.length && distractors.length < 3; i++) {
      var c = candidates[i];
      if (!usedIdioms[c.idiom] && !usedMeanings[c.meaning]) {
        usedIdioms[c.idiom] = true;
        usedMeanings[c.meaning] = true;
        distractors.push(c);
      }
    }
    // Fallback if pool had too few distinct items
    if (distractors.length < 3) {
      var backup = shuffle(this.allPool);
      for (var j = 0; j < backup.length && distractors.length < 3; j++) {
        var b = backup[j];
        if (!usedIdioms[b.idiom] && !usedMeanings[b.meaning]) {
          usedIdioms[b.idiom] = true;
          usedMeanings[b.meaning] = true;
          distractors.push(b);
        }
      }
    }

    var rawOptions = shuffle([target].concat(distractors));
    var options = [];
    var correctIndex = 0;
    var promptLabel = "";
    var promptText = "";
    var hintText = "";

    if (mode === "sentence") {
      promptLabel = "例句填空";
      promptText = maskSentence(target.sentence, target.idiom);
      hintText = "第 " + target.round + " 回（" + target.pages + "）";
      rawOptions.forEach(function (o, idx) {
        if (o === target) correctIndex = idx;
        options.push({ text: o.idiom, sub: "" });
      });
    } else if (mode === "meaning") {
      promptLabel = "看釋義選成語";
      promptText = target.meaning;
      hintText = "第 " + target.round + " 回（" + target.pages + "）";
      rawOptions.forEach(function (o, idx) {
        if (o === target) correctIndex = idx;
        options.push({ text: o.idiom, sub: "" });
      });
    } else {
      promptLabel = "看成語選釋義";
      promptText = "「" + target.idiom + "」最恰當的解釋是？";
      hintText = "第 " + target.round + " 回（" + target.pages + "）";
      rawOptions.forEach(function (o, idx) {
        if (o === target) correctIndex = idx;
        options.push({ text: o.meaning, sub: "" });
      });
    }

    return {
      mode: mode,
      promptLabel: promptLabel,
      promptText: promptText,
      hintText: hintText,
      options: options,
      correctIndex: correctIndex,
      item: target
    };
  };

  window.QuizEngine = QuizEngine;
  window.QuizHelpers = {
    getRoundsList: getRoundsList,
    maskSentence: maskSentence,
    loadGlobalWrongBook: loadGlobalWrongBook,
    saveGlobalWrongBook: saveGlobalWrongBook,
    recordGlobalWrong: function (item) {
      if (!item || !item.idiom) return;
      var book = loadGlobalWrongBook();
      var key = item.idiom + "||" + item.meaning;
      if (!book[key]) {
        book[key] = {
          idiom: item.idiom,
          meaning: item.meaning,
          sentence: item.sentence,
          round: item.round,
          pages: item.pages,
          count: 0,
          lastAt: Date.now()
        };
      }
      book[key].count++;
      book[key].lastAt = Date.now();
      saveGlobalWrongBook(book);
    },
    clearGlobalWrongBook: function () {
      saveGlobalWrongBook({});
    }
  };
})();
