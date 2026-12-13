// 成語塗色王國主控邏輯（單人AI / 雙人同機對戰 / 教師開遊戲教室 / 學生加入遊戲教室）
(function () {
  var SHAPES = ["▲", "◆", "●", "■"];
  var TEAMS = window.HexMapEngine.TEAMS;

  // Global App State
  var state = {
    selectedMode: "solo", // solo | classroom | host | student
    config: {
      edition: "basic",
      roundFrom: 1,
      roundTo: 1,
      rangeLabel: "第 01 回",
      questionType: "mixed",
      durationSec: 180,
      teamCount: 2,
      mapRadius: 4,
      questionSec: 15,
      className: "",
      aiDiff: "normal",
      playerName: "成語領主",
      playerTeam: 0,
      duelRule: "speed", // speed | buzzer
      p1Name: "紅炎 P1",
      p2Name: "藍海 P2",
      customItems: null
    },
    // Solo / Classroom runtime
    arenaMap: null,
    arenaQuiz: null,
    arenaCurrentQ: null,
    arenaLocked: false,
    arenaTimerId: null,
    arenaAiTimerId: null,
    arenaQTimerId: null,
    arenaQDeadline: 0,
    arenaGoldenRush: false,
    arenaTimeLeft: 180,
    arenaCharges: 0,
    arenaCombo: 0,
    arenaBestCombo: 0,
    arenaCorrect: 0,
    arenaTotal: 0,
    arenaActiveTeam: 0,
    sessionWrongs: {},

    // Host runtime
    hostSync: null,
    hostPin: null,
    hostMap: null,
    hostPlayers: {},
    hostTimerId: null,
    hostTimeLeft: 180,
    hostGoldenRush: false,
    hostFeed: [],
    hostWrongs: {},
    hostStarted: false,

    // Student runtime
    stSync: null,
    stPin: null,
    stPlayer: null,
    stQuiz: null,
    stCurrentQ: null,
    stLocked: false,
    stStrategy: "expand",
    stCombo: 0,
    stBestCombo: 0,
    stCorrect: 0,
    stWrong: 0,
    stPainted: 0,
    stTimerId: null,
    stQTimerId: null,
    stQDeadline: 0,
    stQuestionSec: 0,
    stGoldenRush: false,
    stEndAt: 0,
    stTeamPick: "auto",
    stStarted: false,

    // Countdown overlay cancel token
    countdownTimer: null,

    // 1v1 Duel runtime
    duelMap: null,
    duelTimerId: null,
    duelTimeLeft: 180,
    duelGoldenRush: false,
    duelFaceToFace: false,
    duelActive: false,
    duelPlayers: [],
    duelSharedQuiz: null,
    duelSharedQ: null,
    duelSharedDone: false,
    duelSharedTimerId: null,
    duelSharedDeadline: 0,
    duelNextTimers: []
  };

  function $(id) { return document.getElementById(id); }

  function showToast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  function fmtTime(sec) {
    var s = Math.max(0, Math.floor(sec));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function switchView(viewId) {
    ["view-home", "view-arena", "view-duel", "view-host", "view-student", "view-results"].forEach(function (id) {
      $(id).classList.toggle("hidden", id !== viewId);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateSyncBadge() {
    var hasFb = window.SyncManager.hasFirebase();
    $("sync-status-dot").classList.toggle("online", hasFb);
    $("sync-status-label").textContent = hasFb ? "雲端 Firebase 已連線" : "本機模擬連線";
  }

  function updateWrongBookBadge() {
    var book = window.QuizHelpers.loadGlobalWrongBook();
    $("top-wrong-count").textContent = Object.keys(book).length;
  }

  // ==================== HOME SETUP ====================
  function pad2(n) { return n < 10 ? "0" + n : String(n); }

  function populateRoundSelects() {
    var rounds = window.QuizHelpers.getRoundsList(state.config.edition);
    var singleEl = $("cfg-single-round");
    var prevVal = singleEl.value || "1";
    singleEl.innerHTML = "";

    var placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "-- 目前為段考跨回範圍（點此可改選單回） --";
    singleEl.appendChild(placeholder);

    rounds.forEach(function (r) {
      var opt = document.createElement("option");
      opt.value = String(r.round);
      opt.textContent = "第 " + pad2(r.round) + " 回（" + r.pages + "・" + r.items.length + "題）";
      singleEl.appendChild(opt);
    });

    if (state.config.roundFrom === state.config.roundTo) {
      var target = Math.min(parseInt(prevVal, 10) || state.config.roundFrom || 1, rounds.length);
      singleEl.value = String(target);
      state.config.roundFrom = target;
      state.config.roundTo = target;
      state.config.rangeLabel = "第 " + pad2(target) + " 回";
    } else {
      singleEl.value = "";
    }
    updatePoolPreview();
  }

  function setExamRange(from, to, label) {
    state.config.roundFrom = from;
    state.config.roundTo = to;
    state.config.rangeLabel = label;
    $("cfg-single-round").value = "";
    document.querySelectorAll("#exam-range-grid .exam-chip").forEach(function (btn) {
      var isMatch = parseInt(btn.dataset.from, 10) === from && parseInt(btn.dataset.to, 10) === to;
      btn.classList.toggle("active", isMatch);
    });
    updatePoolPreview();
  }

  function setSingleRound(roundNum) {
    var r = parseInt(roundNum, 10) || 1;
    state.config.roundFrom = r;
    state.config.roundTo = r;
    state.config.rangeLabel = "第 " + pad2(r) + " 回";
    document.querySelectorAll("#exam-range-grid .exam-chip").forEach(function (btn) {
      btn.classList.remove("active");
    });
    updatePoolPreview();
  }

  function readConfigFromUI() {
    state.config.edition = $("cfg-edition").value;
    state.config.questionType = $("cfg-qtype").value;
    state.config.durationSec = parseInt($("cfg-duration").value, 10) || 180;
    state.config.teamCount = parseInt($("cfg-teams").value, 10) || 2;
    state.config.mapRadius = parseInt($("cfg-mapsize").value, 10) || 4;
    state.config.questionSec = parseInt($("cfg-q-timer").value, 10) || 0;
    state.config.className = ($("cfg-class-name").value || "").trim();
    try { localStorage.setItem("idiom_kingdom_last_class", state.config.className); } catch (e) {}
    state.config.aiDiff = $("cfg-ai-diff").value;
    state.config.playerName = ($("cfg-player-name").value || "").trim() || "成語領主";
    state.config.playerTeam = Math.min(
      parseInt($("cfg-player-team").value, 10) || 0,
      state.config.teamCount - 1
    );
    state.config.duelRule = $("cfg-duel-rule").value || "speed";
    state.config.p1Name = ($("cfg-p1-name").value || "").trim() || "紅炎 P1";
    state.config.p2Name = ($("cfg-p2-name").value || "").trim() || "藍海 P2";
  }

  function updatePoolPreview() {
    readConfigFromUI();
    var q = new window.QuizEngine(state.config);
    var edLabel = state.config.edition === "basic" ? "基礎練習版"
      : state.config.edition === "advanced" ? "進階方城市版" : "雙版本整合";
    var rangeLabel = state.config.rangeLabel || (
      state.config.roundFrom === state.config.roundTo
        ? ("第 " + pad2(state.config.roundFrom) + " 回")
        : ("第 " + pad2(state.config.roundFrom) + "~" + pad2(state.config.roundTo) + " 回")
    );
    $("pool-preview-text").innerHTML =
      "📦 已選題庫：<strong>" + edLabel + "・" + rangeLabel + "</strong>，共 <strong>" + q.getPoolSize() + "</strong> 條成語題目待命！";

    // Limit player team choices to selected teamCount
    var teamSel = $("cfg-player-team");
    Array.from(teamSel.options).forEach(function (opt, idx) {
      opt.disabled = idx >= state.config.teamCount;
    });
    if (parseInt(teamSel.value, 10) >= state.config.teamCount) {
      teamSel.value = "0";
    }
  }

  function selectHomeMode(mode) {
    state.selectedMode = mode;
    document.querySelectorAll(".mode-card").forEach(function (card) {
      card.classList.toggle("selected", card.dataset.mode === mode);
    });
    var isStudent = mode === "student";
    var isDuel = mode === "duel";
    $("home-config-panel").classList.toggle("hidden", isStudent);
    $("home-student-panel").classList.toggle("hidden", !isStudent);

    $("wrap-teams").classList.toggle("hidden", isDuel);
    $("wrap-duel-rule").classList.toggle("hidden", !isDuel);
    $("wrap-duel-p1").classList.toggle("hidden", !isDuel);
    $("wrap-duel-p2").classList.toggle("hidden", !isDuel);
    $("wrap-ai-diff").classList.toggle("hidden", mode !== "solo");
    $("wrap-player-name").classList.toggle("hidden", mode !== "solo");
    $("wrap-player-team").classList.toggle("hidden", mode !== "solo");

    if (mode === "solo") {
      $("config-mode-hint").textContent = "單人挑戰 AI 王國模式";
      $("btn-launch-game").textContent = "🚀 立即開始單人塗色王國！";
    } else if (mode === "duel") {
      $("config-mode-hint").textContent = "雙人同機 1v1 對戰（平板觸控＋鍵盤 ASDF vs JKL;）";
      $("btn-launch-game").textContent = "🆚 開始雙人 1v1 領土爭霸！";
    } else if (mode === "host") {
      $("config-mode-hint").textContent = "教師開遊戲教室模式（產生 6 碼代碼與 QR Code）";
      $("btn-launch-game").textContent = "👑 建立遊戲教室！";
    }
  }

  // ==================== 3-2-1-GO FULLSCREEN COUNTDOWN ====================
  function cancelStartCountdown() {
    if (state.countdownTimer) {
      clearTimeout(state.countdownTimer);
      state.countdownTimer = null;
    }
    $("countdown-overlay").classList.add("hidden");
  }

  function runStartCountdown(subtitle, onDone) {
    cancelStartCountdown();
    var overlay = $("countdown-overlay");
    var numEl = $("cd-number");
    $("cd-sub").textContent = subtitle || "";
    overlay.classList.remove("hidden");

    var steps = [
      { text: "3", beep: 3, go: false },
      { text: "2", beep: 2, go: false },
      { text: "1", beep: 1, go: false },
      { text: "GO! ⚔️", beep: 0, go: true }
    ];
    var idx = 0;

    function showNext() {
      var st = steps[idx];
      numEl.className = "cd-number" + (st.go ? " go" : "");
      numEl.textContent = st.text;
      // Trigger reflow to restart pop keyframe
      void numEl.offsetWidth;
      numEl.style.animation = "none";
      void numEl.offsetWidth;
      numEl.style.animation = "";

      window.SoundFX.countdownBeep(st.beep);
      if (st.go) window.SoundFX.speak("戰役開始！");

      idx++;
      if (idx < steps.length) {
        state.countdownTimer = setTimeout(showNext, 780);
      } else {
        state.countdownTimer = setTimeout(function () {
          overlay.classList.add("hidden");
          state.countdownTimer = null;
          if (onDone) onDone();
        }, 620);
      }
    }
    showNext();
  }

  // ==================== SOLO & CLASSROOM ARENA ====================
  function stopArenaQuestionTimer() {
    if (state.arenaQTimerId) {
      clearInterval(state.arenaQTimerId);
      state.arenaQTimerId = null;
    }
  }

  function startArenaQuestionTimer() {
    stopArenaQuestionTimer();
    var sec = state.config.questionSec || 0;
    var wrap = $("arena-q-timer-wrap");
    if (sec <= 0) {
      wrap.classList.add("hidden");
      return;
    }
    wrap.classList.remove("hidden");
    var totalMs = sec * 1000;
    state.arenaQDeadline = Date.now() + totalMs;
    var fill = $("arena-q-timer-fill");
    var label = $("arena-q-timer-sec");
    fill.style.width = "100%";
    fill.className = "q-timer-fill";
    label.className = "q-timer-sec";
    label.textContent = sec + "s";

    state.arenaQTimerId = setInterval(function () {
      var leftMs = Math.max(0, state.arenaQDeadline - Date.now());
      var pct = (leftMs / totalMs) * 100;
      var leftSec = Math.ceil(leftMs / 1000);
      fill.style.width = pct + "%";
      fill.className = "q-timer-fill" + (pct <= 25 ? " danger" : pct <= 50 ? " warn" : "");
      label.className = "q-timer-sec" + (pct <= 25 ? " danger" : "");
      label.textContent = leftSec + "s";
      if (leftMs <= 0) {
        stopArenaQuestionTimer();
        handleArenaAnswer(-1); // Timeout!
      }
    }, 100);
  }

  function cleanupArena() {
    cancelStartCountdown();
    stopArenaQuestionTimer();
    window.SoundFX.stopBgm();
    if (state.arenaTimerId) clearInterval(state.arenaTimerId);
    if (state.arenaAiTimerId) clearInterval(state.arenaAiTimerId);
    state.arenaTimerId = null;
    state.arenaAiTimerId = null;
    state.arenaGoldenRush = false;
    $("arena-rush-banner").classList.add("hidden");
    $("arena-map-card").classList.remove("golden-rush");
    if (state.arenaMap) {
      state.arenaMap.destroy();
      state.arenaMap = null;
    }
  }

  function startArenaGame(customItems) {
    cleanupArena();
    readConfigFromUI();
    state.config.customItems = customItems || null;

    var isClassroom = state.selectedMode === "classroom";
    state.arenaQuiz = new window.QuizEngine(state.config);
    state.arenaTimeLeft = state.config.durationSec;
    state.arenaGoldenRush = false;
    state.arenaCharges = 0;
    state.arenaCombo = 0;
    state.arenaBestCombo = 0;
    state.arenaCorrect = 0;
    state.arenaTotal = 0;
    state.arenaLocked = true;
    state.arenaActiveTeam = isClassroom ? 0 : state.config.playerTeam;
    state.sessionWrongs = {};

    switchView("view-arena");

    state.arenaMap = new window.HexMapEngine($("arena-canvas"), {
      radius: state.config.mapRadius,
      teamCount: state.config.teamCount,
      onTileClick: handleArenaTileClick
    });
    setTimeout(function () { if (state.arenaMap) state.arenaMap.resize(); }, 60);
    state.arenaMap.activeTeamId = state.arenaActiveTeam;
    state.arenaMap.canInteract = false;

    // Classroom team switcher bar
    $("classroom-team-bar").classList.toggle("hidden", !isClassroom);
    if (isClassroom) renderClassroomTeamButtons();

    updateArenaHUD();
    updateChargeUI();
    $("arena-timer").textContent = "⏱️ " + fmtTime(state.arenaTimeLeft);
    $("arena-timer").classList.remove("urgent");
    $("arena-q-prompt").textContent = "準備開戰...";
    $("arena-options").innerHTML = "";

    var scopeText = (state.config.className ? state.config.className + "・" : "") +
      (customItems ? "🔥 錯題特訓戰" : state.config.rangeLabel);

    runStartCountdown(scopeText, function () {
      if ($("view-arena").classList.contains("hidden")) return;
      window.SoundFX.startBgm();
      loadNextArenaQuestion();

      state.arenaTimerId = setInterval(function () {
        state.arenaTimeLeft--;
        $("arena-timer").textContent = "⏱️ " + fmtTime(state.arenaTimeLeft);

        if (state.arenaTimeLeft <= 30 && state.arenaTimeLeft > 0 && !state.arenaGoldenRush) {
          state.arenaGoldenRush = true;
          $("arena-rush-banner").classList.remove("hidden");
          $("arena-map-card").classList.add("golden-rush");
          window.SoundFX.setBgmUrgent(true);
          window.SoundFX.fever();
          window.SoundFX.speak("最後三十秒！黃金逆轉時間，答對塗色加倍！");
          $("arena-feed").textContent = "🔥 最後 30 秒黃金逆轉時間！現在答對塗色格數 ×2 倍！";
          showToast("🔥 最後 30 秒・黃金逆轉時間！塗色 ×2 倍！");
        }

        if (state.arenaTimeLeft <= 15 && state.arenaTimeLeft > 0) {
          $("arena-timer").classList.add("urgent");
          window.SoundFX.tick(state.arenaTimeLeft <= 5);
        }
        if (state.arenaTimeLeft <= 0) {
          finishArenaGame();
        }
      }, 1000);

      // AI opponents loop (Solo mode only)
      if (!isClassroom) {
        var aiInterval = state.config.aiDiff === "easy" ? 5400
          : state.config.aiDiff === "hard" ? 2600 : 3800;
        state.arenaAiTimerId = setInterval(runAiTurn, aiInterval);
      }
    });
  }

  function renderClassroomTeamButtons() {
    var box = $("classroom-team-buttons");
    box.innerHTML = "";
    for (var t = 0; t < state.config.teamCount; t++) {
      var tm = TEAMS[t];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ct-btn" + (state.arenaActiveTeam === t ? " active" : "");
      btn.style.background = tm.color;
      btn.textContent = tm.icon + " " + tm.name;
      (function (tid) {
        btn.addEventListener("click", function () {
          state.arenaActiveTeam = tid;
          if (state.arenaMap) state.arenaMap.activeTeamId = tid;
          renderClassroomTeamButtons();
          updateArenaHUD();
          window.SoundFX.click();
        });
      })(t);
      box.appendChild(btn);
    }
  }

  function runAiTurn() {
    if (!state.arenaMap) return;
    // Pick a random AI team
    var aiTeams = [];
    for (var t = 0; t < state.config.teamCount; t++) {
      if (t !== state.config.playerTeam) aiTeams.push(t);
    }
    if (aiTeams.length === 0) return;
    var tid = aiTeams[Math.floor(Math.random() * aiTeams.length)];
    // AI accuracy roll
    var acc = state.config.aiDiff === "easy" ? 0.65 : state.config.aiDiff === "hard" ? 0.9 : 0.78;
    if (Math.random() > acc) return;

    var pref = state.config.aiDiff === "hard" && Math.random() < 0.55 ? "attack" : "auto";
    var pick = state.arenaMap.pickSmartTarget(tid, pref);
    if (!pick) return;
    var tm = TEAMS[tid];
    var aiNames = ["AI軍師", "AI先鋒", "AI騎士", "AI書生"];
    var who = aiNames[Math.floor(Math.random() * aiNames.length)];
    var res = state.arenaMap.applyAction(tid, pick.tile.key, who);
    if (res) {
      $("arena-feed").textContent = tm.icon + " " + tm.name + "（" + who + "）：" + res.message;
      updateArenaHUD();
    }
  }

  function updateArenaHUD() {
    if (!state.arenaMap) return;
    var stats = state.arenaMap.getTeamStats();
    var strip = $("arena-team-strip");
    var bar = $("arena-territory-bar");
    strip.innerHTML = "";
    bar.innerHTML = "";

    stats.teams.forEach(function (t) {
      var pill = document.createElement("div");
      pill.className = "team-pill" + (t.id === state.arenaActiveTeam ? " active-turn" : "");
      pill.innerHTML =
        '<span class="team-swatch" style="background:' + t.color + '"></span>' +
        '<span class="tp-name">' + t.icon + " " + t.short + "</span>" +
        '<span class="tp-score">' + t.count + ' <small style="font-size:11px;opacity:.75">(' + t.percent + '%)</small></span>';
      strip.appendChild(pill);

      var seg = document.createElement("div");
      seg.className = "territory-seg";
      seg.style.width = ((t.count / stats.total) * 100) + "%";
      seg.style.background = t.color;
      bar.appendChild(seg);
    });

    $("arena-personal-stat").textContent = "答對 " + state.arenaCorrect + " / " + state.arenaTotal +
      (state.arenaTotal > 0 ? "（" + Math.round((state.arenaCorrect / state.arenaTotal) * 100) + "%）" : "");
  }

  function updateChargeUI() {
    var banner = $("arena-charge-banner");
    var autoBtn = $("btn-auto-paint");
    var tm = TEAMS[state.arenaActiveTeam];
    if (state.arenaCharges > 0) {
      banner.className = "charge-banner ready";
      banner.textContent = "🎨 " + tm.short + " 剩餘 " + state.arenaCharges + " 次塗色！點擊地圖發光格";
      autoBtn.classList.remove("hidden");
      if (state.arenaMap) {
        state.arenaMap.activeTeamId = state.arenaActiveTeam;
        state.arenaMap.canInteract = true;
      }
    } else {
      banner.className = "charge-banner";
      banner.textContent = "🎨 答對題目獲得塗色點數，擴張 " + tm.name;
      autoBtn.classList.add("hidden");
      if (state.arenaMap) state.arenaMap.canInteract = false;
    }
  }

  function handleArenaTileClick(key) {
    if (state.arenaCharges <= 0 || !state.arenaMap) return;
    var who = state.selectedMode === "classroom"
      ? TEAMS[state.arenaActiveTeam].short + "隊"
      : state.config.playerName;
    var res = state.arenaMap.applyAction(state.arenaActiveTeam, key, who);
    if (!res) {
      showToast("請點擊白色發光的相鄰可塗色領土格！");
      return;
    }
    state.arenaCharges--;
    if (res.bonusEarned) state.arenaCharges++;
    if (res.action === "shield") window.SoundFX.shield();
    else window.SoundFX.paint(res.action === "capture" || res.action === "break_shield");

    var tm = TEAMS[state.arenaActiveTeam];
    $("arena-feed").textContent = tm.icon + " " + tm.name + "（" + who + "）：" + res.message;
    updateChargeUI();
    updateArenaHUD();

    // In classroom mode, auto-rotate to next team after spending charges
    if (state.selectedMode === "classroom" && state.arenaCharges === 0) {
      state.arenaActiveTeam = (state.arenaActiveTeam + 1) % state.config.teamCount;
      renderClassroomTeamButtons();
      updateArenaHUD();
      updateChargeUI();
    }
  }

  function triggerAutoPaintOne() {
    if (state.arenaCharges <= 0 || !state.arenaMap) return;
    var pick = state.arenaMap.pickSmartTarget(state.arenaActiveTeam, "auto");
    if (pick) handleArenaTileClick(pick.tile.key);
  }

  function loadNextArenaQuestion() {
    state.arenaLocked = false;
    var q = state.arenaQuiz.nextQuestion();
    state.arenaCurrentQ = q;
    $("arena-q-badge").textContent = q.promptLabel;
    $("arena-q-round").textContent = q.hintText;
    $("arena-q-prompt").textContent = q.promptText;

    var optWrap = $("arena-options");
    optWrap.innerHTML = "";
    q.options.forEach(function (opt, idx) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "k-opt c" + idx + (opt.text.length > 10 ? " small-text" : "");
      btn.innerHTML = '<span class="k-shape">' + SHAPES[idx] + "</span><span>" + escapeHtml(opt.text) + "</span>";
      btn.addEventListener("click", function () { handleArenaAnswer(idx); });
      optWrap.appendChild(btn);
    });
    startArenaQuestionTimer();
  }

  function handleArenaAnswer(chosenIdx) {
    if (state.arenaLocked || !state.arenaCurrentQ) return;
    stopArenaQuestionTimer();
    state.arenaLocked = true;
    state.arenaTotal++;
    var q = state.arenaCurrentQ;
    var isTimeout = chosenIdx === -1;
    var isCorrect = !isTimeout && chosenIdx === q.correctIndex;
    var btns = $("arena-options").querySelectorAll(".k-opt");
    btns.forEach(function (b, i) {
      b.disabled = true;
      if (i === q.correctIndex) b.classList.add("correct-reveal");
      else b.classList.add("wrong-reveal");
    });

    var fb = $("arena-feedback");
    if (isCorrect) {
      state.arenaCorrect++;
      state.arenaCombo++;
      if (state.arenaCombo > state.arenaBestCombo) state.arenaBestCombo = state.arenaCombo;
      var baseEarned = state.arenaCombo >= 5 ? 3 : state.arenaCombo >= 3 ? 2 : 1;
      var earned = state.arenaGoldenRush ? baseEarned * 2 : baseEarned;
      state.arenaCharges += earned;
      window.SoundFX.correct(state.arenaCombo);
      if (state.arenaCombo === 5) {
        var tm = TEAMS[state.arenaActiveTeam] || TEAMS[0];
        window.SoundFX.speak(tm.name + "達成五連擊！");
      }

      fb.className = "feedback-strip good";
      fb.innerHTML =
        "<strong>✅ 答對！獲得 +" + earned + " 塗色點" +
        (state.arenaGoldenRush ? "（🔥黃金逆轉×2！）" : "") +
        (state.arenaCombo >= 3 ? "（🔥 " + state.arenaCombo + " 連擊加成！）" : "") +
        "</strong><span>【" + escapeHtml(q.item.idiom) + "】" + escapeHtml(q.item.meaning) + "</span>";

      if ($("chk-auto-paint").checked) {
        for (var k = 0; k < earned; k++) {
          triggerAutoPaintOne();
        }
      } else {
        updateChargeUI();
      }
    } else {
      state.arenaCombo = 0;
      if (isTimeout) window.SoundFX.timeout();
      else window.SoundFX.wrong();
      recordSessionWrong(state.sessionWrongs, q.item);
      window.QuizHelpers.recordGlobalWrong(q.item);
      updateWrongBookBadge();

      fb.className = "feedback-strip bad";
      fb.innerHTML =
        "<strong>" + (isTimeout ? "⏰ 作答超時！" : "❌ 答錯了！") + "正解：【" + escapeHtml(q.item.idiom) + "】</strong>" +
        "<span>" + escapeHtml(q.item.meaning) + "</span>";
    }

    var comboEl = $("arena-combo-badge");
    comboEl.textContent = (state.arenaCombo >= 3 ? "🔥 " : "") + "連擊 x" + state.arenaCombo;
    comboEl.classList.toggle("fire", state.arenaCombo >= 3);
    updateArenaHUD();

    setTimeout(function () {
      if (!$("view-arena").classList.contains("hidden")) {
        loadNextArenaQuestion();
      }
    }, isCorrect ? 850 : 1650);
  }

  function recordSessionWrong(dict, item) {
    if (!item || !item.idiom) return;
    var key = item.idiom + "||" + item.meaning;
    if (!dict[key]) {
      dict[key] = {
        idiom: item.idiom,
        meaning: item.meaning,
        sentence: item.sentence,
        round: item.round,
        pages: item.pages,
        count: 0
      };
    }
    dict[key].count++;
  }

  function finishArenaGame() {
    var stats = state.arenaMap ? state.arenaMap.getTeamStats() : { total: 1, teams: [] };
    var modeLabel = state.selectedMode === "classroom" ? "課堂單機" : "單人挑戰";
    var sorted = stats.teams.slice().sort(function (a, b) { return b.count - a.count; });
    var winTeam = sorted[0] || { icon: "🏰", name: "平手", percent: 0, count: 0 };
    var acc = state.arenaTotal > 0 ? Math.round((state.arenaCorrect / state.arenaTotal) * 100) : 0;

    if (state.arenaTotal > 0) {
      window.SyncManager.recordClassResult({
        className: state.config.className || "個人練習",
        mode: modeLabel,
        edition: state.config.edition === "basic" ? "基礎" : state.config.edition === "advanced" ? "進階" : "雙版",
        scopeLabel: state.config.customItems ? "🔥 錯題特訓" : state.config.rangeLabel,
        winnerTeam: winTeam.icon + " " + winTeam.name,
        winnerPercent: winTeam.percent,
        winnerTiles: winTeam.count,
        totalCorrect: state.arenaCorrect,
        totalAnswered: state.arenaTotal,
        accuracy: acc,
        topMvp: state.selectedMode === "classroom" ? winTeam.name : state.config.playerName,
        playerCount: 1
      });
    }

    cleanupArena();
    window.SoundFX.victory();
    window.SoundFX.speak("時間到！" + winTeam.name + "獲勝！");
    showResultsView({
      stats: stats,
      subtitle: (state.config.className ? "【" + state.config.className + "】" : "") +
        "總答對 " + state.arenaCorrect + " / " + state.arenaTotal + " 題（" + acc + "%）・最高連擊 " + state.arenaBestCombo + " 次",
      wrongs: state.sessionWrongs,
      mvps: null,
      replayFn: function () { startArenaGame(state.config.customItems); }
    });
  }

  // ==================== 1v1 DUEL ENGINE (SPEED + BUZZER) ====================
  var DUEL_KEYS = [
    ["A", "S", "D", "F"],
    ["J", "K", "L", ";"]
  ];

  function clearDuelTimers() {
    if (state.duelTimerId) { clearInterval(state.duelTimerId); state.duelTimerId = null; }
    if (state.duelSharedTimerId) { clearInterval(state.duelSharedTimerId); state.duelSharedTimerId = null; }
    (state.duelPlayers || []).forEach(function (p) {
      if (p.qTimerId) { clearInterval(p.qTimerId); p.qTimerId = null; }
    });
    (state.duelNextTimers || []).forEach(function (t) { clearTimeout(t); });
    state.duelNextTimers = [];
  }

  function cleanupDuel() {
    cancelStartCountdown();
    clearDuelTimers();
    window.SoundFX.stopBgm();
    state.duelActive = false;
    state.duelGoldenRush = false;
    $("duel-rush-banner").classList.add("hidden");
    $("duel-map-card").classList.remove("golden-rush");
    if (state.duelMap) {
      state.duelMap.destroy();
      state.duelMap = null;
    }
  }

  function startDuelGame(customItems) {
    cleanupDuel();
    readConfigFromUI();
    state.config.customItems = customItems || null;
    var rule = state.config.duelRule || "speed";
    var duelCfg = Object.assign({}, state.config, { teamCount: 2 });

    state.duelTimeLeft = duelCfg.durationSec;
    state.duelGoldenRush = false;
    state.duelActive = false;
    state.sessionWrongs = {};
    state.duelSharedQuiz = new window.QuizEngine(duelCfg);
    state.duelSharedQ = null;
    state.duelSharedDone = false;

    state.duelPlayers = [
      {
        idx: 0,
        prefix: "duel-p1",
        teamId: 0,
        name: duelCfg.p1Name || "紅炎 P1",
        strategy: "expand",
        quiz: new window.QuizEngine(duelCfg),
        currentQ: null,
        locked: true,
        qTimerId: null,
        qDeadline: 0,
        combo: 0,
        bestCombo: 0,
        correct: 0,
        wrong: 0,
        painted: 0
      },
      {
        idx: 1,
        prefix: "duel-p2",
        teamId: 1,
        name: duelCfg.p2Name || "藍海 P2",
        strategy: "expand",
        quiz: new window.QuizEngine(duelCfg),
        currentQ: null,
        locked: true,
        qTimerId: null,
        qDeadline: 0,
        combo: 0,
        bestCombo: 0,
        correct: 0,
        wrong: 0,
        painted: 0
      }
    ];

    switchView("view-duel");
    $("duel-rule-pill").textContent = rule === "buzzer" ? "🔔 同題搶答 PK" : "⚡ 各自極速搶地";
    $("duel-p1-name").textContent = state.duelPlayers[0].name;
    $("duel-p2-name").textContent = state.duelPlayers[1].name;
    $("duel-timer").textContent = "⏱️ " + fmtTime(state.duelTimeLeft);
    $("duel-timer").classList.remove("urgent");
    $("duel-feed").textContent = "⚔️ " + state.duelPlayers[0].name + " vs " + state.duelPlayers[1].name + "，準備搶佔成語王國！";

    // Reset strategy buttons & UI
    state.duelPlayers.forEach(function (p) {
      $(p.prefix + "-combo").textContent = "連擊 x0";
      $(p.prefix + "-combo").classList.remove("fire");
      $(p.prefix + "-stat").textContent = "0 格";
      $(p.prefix + "-prompt").textContent = "準備開戰...";
      $(p.prefix + "-options").innerHTML = "";
      $(p.prefix + "-feedback").className = "feedback-strip neutral duel-fb";
      $(p.prefix + "-feedback").textContent = p.idx === 0
        ? "鍵盤 A / S / D / F 或直接點擊作答！"
        : "鍵盤 J / K / L / ; 或直接點擊作答！";
      $(p.prefix + "-timer-wrap").classList.add("hidden");
      document.querySelectorAll("#" + p.prefix + "-strat .strat-btn").forEach(function (b) {
        b.classList.toggle("active", b.dataset.strat === "expand");
      });
    });

    state.duelMap = new window.HexMapEngine($("duel-canvas"), {
      radius: duelCfg.mapRadius,
      teamCount: 2
    });
    state.duelMap.canInteract = false;
    setTimeout(function () { if (state.duelMap) state.duelMap.resize(); }, 60);
    updateDuelHUD();

    var scopeText = (state.config.className ? state.config.className + "・" : "") +
      state.duelPlayers[0].name + " VS " + state.duelPlayers[1].name + "（" +
      (rule === "buzzer" ? "同題搶答" : "各自極速") + "）";

    runStartCountdown(scopeText, function () {
      if ($("view-duel").classList.contains("hidden")) return;
      state.duelActive = true;
      window.SoundFX.startBgm();

      if (rule === "buzzer") {
        loadDuelSharedQuestion();
      } else {
        loadDuelPlayerQuestion(0);
        loadDuelPlayerQuestion(1);
      }

      state.duelTimerId = setInterval(function () {
        state.duelTimeLeft--;
        $("duel-timer").textContent = "⏱️ " + fmtTime(state.duelTimeLeft);

        if (state.duelTimeLeft <= 30 && state.duelTimeLeft > 0 && !state.duelGoldenRush) {
          state.duelGoldenRush = true;
          $("duel-rush-banner").classList.remove("hidden");
          $("duel-map-card").classList.add("golden-rush");
          window.SoundFX.setBgmUrgent(true);
          window.SoundFX.fever();
          window.SoundFX.speak("最後三十秒！黃金逆轉時間，答對塗色加倍！");
          $("duel-feed").textContent = "🔥 最後 30 秒黃金逆轉時間！雙方答對塗色 ×2 倍！";
          showToast("🔥 最後 30 秒・黃金逆轉時間！塗色 ×2 倍！");
        }

        if (state.duelTimeLeft <= 15 && state.duelTimeLeft > 0) {
          $("duel-timer").classList.add("urgent");
          window.SoundFX.tick(state.duelTimeLeft <= 5);
        }
        if (state.duelTimeLeft <= 0) {
          finishDuelGame();
        }
      }, 1000);
    });
  }

  function updateDuelHUD() {
    if (!state.duelMap) return;
    var stats = state.duelMap.getTeamStats();
    var strip = $("duel-team-strip");
    var bar = $("duel-territory-bar");
    strip.innerHTML = "";
    bar.innerHTML = "";

    stats.teams.forEach(function (t, idx) {
      var p = state.duelPlayers[idx];
      var displayName = p ? p.name : t.short;
      var pill = document.createElement("div");
      pill.className = "team-pill";
      pill.innerHTML =
        '<span class="team-swatch" style="background:' + t.color + '"></span>' +
        '<span class="tp-name">' + t.icon + " " + escapeHtml(displayName) + "</span>" +
        '<span class="tp-score">' + t.count + ' <small style="font-size:11px;opacity:.75">(' + t.percent + '%)</small></span>';
      strip.appendChild(pill);

      var seg = document.createElement("div");
      seg.className = "territory-seg";
      seg.style.width = ((t.count / stats.total) * 100) + "%";
      seg.style.background = t.color;
      bar.appendChild(seg);
    });
  }

  function renderDuelOptions(pIdx, q) {
    var p = state.duelPlayers[pIdx];
    $(p.prefix + "-badge").textContent = q.promptLabel;
    $(p.prefix + "-round").textContent = q.hintText;
    $(p.prefix + "-prompt").textContent = q.promptText;

    var wrap = $(p.prefix + "-options");
    wrap.innerHTML = "";
    var keyLabels = DUEL_KEYS[pIdx];
    q.options.forEach(function (opt, idx) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "k-opt c" + idx + (opt.text.length > 10 ? " small-text" : "");
      btn.innerHTML = '<span class="k-shape">' + keyLabels[idx] + "</span><span>" + escapeHtml(opt.text) + "</span>";
      btn.addEventListener("click", function () { handleDuelAnswer(pIdx, idx); });
      wrap.appendChild(btn);
    });
  }

  function updateDuelTimerBar(prefix, leftMs, totalMs) {
    var pct = Math.max(0, (leftMs / totalMs) * 100);
    var leftSec = Math.ceil(leftMs / 1000);
    var fill = $(prefix + "-timer-fill");
    var label = $(prefix + "-timer-sec");
    fill.style.width = pct + "%";
    fill.className = "q-timer-fill" + (pct <= 25 ? " danger" : pct <= 50 ? " warn" : "");
    label.className = "q-timer-sec" + (pct <= 25 ? " danger" : "");
    label.textContent = leftSec + "s";
  }

  function applyDuelPaint(p, power) {
    if (!state.duelMap) return;
    var count = power;
    var lastMsg = "";
    var isCapture = false;
    for (var i = 0; i < count; i++) {
      var pick = state.duelMap.pickSmartTarget(p.teamId, p.strategy || "expand");
      if (!pick) break;
      var res = state.duelMap.applyAction(p.teamId, pick.tile.key, p.name);
      if (res) {
        lastMsg = res.message;
        if (res.action === "capture" || res.action === "break_shield") isCapture = true;
        if (res.bonusEarned) {
          count = Math.min(7, count + 1);
          p.painted++;
        }
      }
    }
    if (p.strategy === "shield") window.SoundFX.shield();
    else window.SoundFX.paint(isCapture);
    var tm = TEAMS[p.teamId];
    if (lastMsg) {
      $("duel-feed").textContent = tm.icon + " " + p.name + "（+" + power + "格）：" + lastMsg;
    }
    updateDuelHUD();
  }

  function syncDuelPlayerBadges(p) {
    var comboEl = $(p.prefix + "-combo");
    comboEl.textContent = (p.combo >= 3 ? "🔥 " : "") + "連擊 x" + p.combo;
    comboEl.classList.toggle("fire", p.combo >= 3);
    $(p.prefix + "-stat").textContent = p.painted + " 格";
  }

  // ---- Rule A: Speed Mode (Independent Questions) ----
  function loadDuelPlayerQuestion(pIdx) {
    if (!state.duelActive) return;
    var p = state.duelPlayers[pIdx];
    if (p.qTimerId) { clearInterval(p.qTimerId); p.qTimerId = null; }
    p.locked = false;
    p.currentQ = p.quiz.nextQuestion();
    renderDuelOptions(pIdx, p.currentQ);

    var sec = state.config.questionSec || 0;
    var wrap = $(p.prefix + "-timer-wrap");
    if (sec > 0) {
      wrap.classList.remove("hidden");
      var totalMs = sec * 1000;
      p.qDeadline = Date.now() + totalMs;
      updateDuelTimerBar(p.prefix, totalMs, totalMs);
      p.qTimerId = setInterval(function () {
        var leftMs = Math.max(0, p.qDeadline - Date.now());
        updateDuelTimerBar(p.prefix, leftMs, totalMs);
        if (leftMs <= 0) {
          clearInterval(p.qTimerId);
          p.qTimerId = null;
          handleDuelAnswer(pIdx, -1);
        }
      }, 100);
    } else {
      wrap.classList.add("hidden");
    }
  }

  // ---- Rule B: Buzzer Mode (Shared Question PK) ----
  function loadDuelSharedQuestion() {
    if (!state.duelActive) return;
    if (state.duelSharedTimerId) { clearInterval(state.duelSharedTimerId); state.duelSharedTimerId = null; }
    state.duelSharedDone = false;
    state.duelSharedQ = state.duelSharedQuiz.nextQuestion();
    state.duelPlayers.forEach(function (p) {
      p.locked = false;
      p.currentQ = state.duelSharedQ;
      renderDuelOptions(p.idx, state.duelSharedQ);
      $(p.prefix + "-feedback").className = "feedback-strip neutral duel-fb";
      $(p.prefix + "-feedback").textContent = "🔔 搶答中！先答對者奪得領土！";
    });

    var sec = state.config.questionSec || 0;
    if (sec > 0) {
      var totalMs = sec * 1000;
      state.duelSharedDeadline = Date.now() + totalMs;
      state.duelPlayers.forEach(function (p) {
        $(p.prefix + "-timer-wrap").classList.remove("hidden");
        updateDuelTimerBar(p.prefix, totalMs, totalMs);
      });
      state.duelSharedTimerId = setInterval(function () {
        var leftMs = Math.max(0, state.duelSharedDeadline - Date.now());
        state.duelPlayers.forEach(function (p) {
          updateDuelTimerBar(p.prefix, leftMs, totalMs);
        });
        if (leftMs <= 0) {
          clearInterval(state.duelSharedTimerId);
          state.duelSharedTimerId = null;
          handleDuelBuzzerTimeout();
        }
      }, 100);
    } else {
      state.duelPlayers.forEach(function (p) { $(p.prefix + "-timer-wrap").classList.add("hidden"); });
    }
  }

  function handleDuelBuzzerTimeout() {
    if (!state.duelActive || state.duelSharedDone || !state.duelSharedQ) return;
    state.duelSharedDone = true;
    var q = state.duelSharedQ;
    window.SoundFX.timeout();
    recordSessionWrong(state.sessionWrongs, q.item);
    window.QuizHelpers.recordGlobalWrong(q.item);
    updateWrongBookBadge();

    state.duelPlayers.forEach(function (p) {
      p.locked = true;
      p.combo = 0;
      syncDuelPlayerBadges(p);
      $(p.prefix + "-options").querySelectorAll(".k-opt").forEach(function (b, i) {
        b.disabled = true;
        b.classList.add(i === q.correctIndex ? "correct-reveal" : "wrong-reveal");
      });
      $(p.prefix + "-feedback").className = "feedback-strip bad duel-fb";
      $(p.prefix + "-feedback").innerHTML = "<strong>⏰ 時間到！正解：【" + escapeHtml(q.item.idiom) + "】</strong>";
    });
    var t = setTimeout(function () { if (state.duelActive) loadDuelSharedQuestion(); }, 1350);
    state.duelNextTimers.push(t);
  }

  function handleDuelAnswer(pIdx, chosenIdx) {
    if (!state.duelActive) return;
    var rule = state.config.duelRule || "speed";
    var p = state.duelPlayers[pIdx];
    var opp = state.duelPlayers[1 - pIdx];
    if (!p || p.locked) return;

    if (rule === "buzzer") {
      if (state.duelSharedDone || !state.duelSharedQ) return;
      var q = state.duelSharedQ;
      var isCorrect = chosenIdx === q.correctIndex;

      if (isCorrect) {
        state.duelSharedDone = true;
        if (state.duelSharedTimerId) { clearInterval(state.duelSharedTimerId); state.duelSharedTimerId = null; }
        p.locked = true;
        opp.locked = true;
        p.correct++;
        p.combo++;
        if (p.combo > p.bestCombo) p.bestCombo = p.combo;
        opp.combo = 0;

        var basePow = p.combo >= 5 ? 3 : p.combo >= 3 ? 2 : 1;
        var power = state.duelGoldenRush ? basePow * 2 : basePow;
        p.painted += power;
        window.SoundFX.correct(p.combo);
        if (p.combo === 5) window.SoundFX.speak(p.name + "達成五連擊！");
        applyDuelPaint(p, power);

        state.duelPlayers.forEach(function (pl) {
          syncDuelPlayerBadges(pl);
          $(pl.prefix + "-options").querySelectorAll(".k-opt").forEach(function (b, i) {
            b.disabled = true;
            b.classList.add(i === q.correctIndex ? "correct-reveal" : "wrong-reveal");
          });
        });

        $(p.prefix + "-feedback").className = "feedback-strip good duel-fb";
        $(p.prefix + "-feedback").innerHTML =
          "<strong>⚡ 搶答成功！+" + power + " 格" + (state.duelGoldenRush ? "（🔥×2）" : "") +
          "</strong><span>【" + escapeHtml(q.item.idiom) + "】" + escapeHtml(q.item.meaning) + "</span>";
        $(opp.prefix + "-feedback").className = "feedback-strip bad duel-fb";
        $(opp.prefix + "-feedback").innerHTML =
          "<strong>💨 被 " + escapeHtml(p.name) + " 搶先答對！</strong><span>正解：【" + escapeHtml(q.item.idiom) + "】</span>";

        var t1 = setTimeout(function () { if (state.duelActive) loadDuelSharedQuestion(); }, 920);
        state.duelNextTimers.push(t1);
      } else {
        // Wrong buzz: lock ONLY this player; opponent can steal!
        p.locked = true;
        p.wrong++;
        p.combo = 0;
        window.SoundFX.wrong();
        syncDuelPlayerBadges(p);
        $(p.prefix + "-options").querySelectorAll(".k-opt").forEach(function (b, i) {
          b.disabled = true;
          if (i === chosenIdx) b.classList.add("wrong-reveal");
        });

        if (opp.locked) {
          // Both missed!
          state.duelSharedDone = true;
          if (state.duelSharedTimerId) { clearInterval(state.duelSharedTimerId); state.duelSharedTimerId = null; }
          recordSessionWrong(state.sessionWrongs, q.item);
          window.QuizHelpers.recordGlobalWrong(q.item);
          updateWrongBookBadge();
          state.duelPlayers.forEach(function (pl) {
            $(pl.prefix + "-options").querySelectorAll(".k-opt").forEach(function (b, i) {
              b.disabled = true;
              b.classList.add(i === q.correctIndex ? "correct-reveal" : "wrong-reveal");
            });
            $(pl.prefix + "-feedback").className = "feedback-strip bad duel-fb";
            $(pl.prefix + "-feedback").innerHTML =
              "<strong>❌ 雙方皆答錯！正解：【" + escapeHtml(q.item.idiom) + "】</strong><span>" + escapeHtml(q.item.meaning) + "</span>";
          });
          var t2 = setTimeout(function () { if (state.duelActive) loadDuelSharedQuestion(); }, 1450);
          state.duelNextTimers.push(t2);
        } else {
          $(p.prefix + "-feedback").className = "feedback-strip bad duel-fb";
          $(p.prefix + "-feedback").innerHTML = "<strong>🔒 搶錯鎖定！</strong><span>換 " + escapeHtml(opp.name) + " 搶答機會！</span>";
          $(opp.prefix + "-feedback").className = "feedback-strip good duel-fb";
          $(opp.prefix + "-feedback").innerHTML = "<strong>🎯 對手失誤！快把握機會答題搶地！</strong>";
        }
      }
      return;
    }

    // ---- Rule A: Speed Mode (Independent) ----
    if (!p.currentQ) return;
    if (p.qTimerId) { clearInterval(p.qTimerId); p.qTimerId = null; }
    p.locked = true;
    var q2 = p.currentQ;
    var isTimeout = chosenIdx === -1;
    var ok = !isTimeout && chosenIdx === q2.correctIndex;

    $(p.prefix + "-options").querySelectorAll(".k-opt").forEach(function (b, i) {
      b.disabled = true;
      b.classList.add(i === q2.correctIndex ? "correct-reveal" : "wrong-reveal");
    });

    var fb = $(p.prefix + "-feedback");
    if (ok) {
      p.correct++;
      p.combo++;
      if (p.combo > p.bestCombo) p.bestCombo = p.combo;
      var baseP = p.combo >= 5 ? 3 : p.combo >= 3 ? 2 : 1;
      var pow = state.duelGoldenRush ? baseP * 2 : baseP;
      p.painted += pow;
      window.SoundFX.correct(p.combo);
      if (p.combo === 5) window.SoundFX.speak(p.name + "達成五連擊！");
      applyDuelPaint(p, pow);

      fb.className = "feedback-strip good duel-fb";
      fb.innerHTML = "<strong>✅ 答對！+" + pow + " 格" + (state.duelGoldenRush ? "（🔥×2）" : "") +
        "</strong><span>【" + escapeHtml(q2.item.idiom) + "】" + escapeHtml(q2.item.meaning) + "</span>";
    } else {
      p.wrong++;
      p.combo = 0;
      if (isTimeout) window.SoundFX.timeout();
      else window.SoundFX.wrong();
      recordSessionWrong(state.sessionWrongs, q2.item);
      window.QuizHelpers.recordGlobalWrong(q2.item);
      updateWrongBookBadge();

      fb.className = "feedback-strip bad duel-fb";
      fb.innerHTML = "<strong>" + (isTimeout ? "⏰ 超時！" : "❌ 答錯！") + "正解：【" + escapeHtml(q2.item.idiom) + "】</strong><span>" + escapeHtml(q2.item.meaning) + "</span>";
    }
    syncDuelPlayerBadges(p);

    var tNext = setTimeout(function () {
      if (state.duelActive) loadDuelPlayerQuestion(pIdx);
    }, ok ? 700 : 1300);
    state.duelNextTimers.push(tNext);
  }

  function finishDuelGame() {
    var stats = state.duelMap ? state.duelMap.getTeamStats() : { total: 1, teams: [] };
    var p1 = state.duelPlayers[0];
    var p2 = state.duelPlayers[1];
    var sumCorrect = (p1 ? p1.correct : 0) + (p2 ? p2.correct : 0);
    var sumWrong = (p1 ? p1.wrong : 0) + (p2 ? p2.wrong : 0);
    var sumTotal = sumCorrect + sumWrong;
    var acc = sumTotal > 0 ? Math.round((sumCorrect / sumTotal) * 100) : 0;

    var sorted = stats.teams.slice().sort(function (a, b) { return b.count - a.count; });
    var winTeam = sorted[0] || { id: 0, icon: "🔥", name: "紅炎王國", percent: 0, count: 0 };
    var isTie = sorted.length > 1 && sorted[0].count === sorted[1].count;
    var winPlayer = winTeam.id === 0 ? p1 : p2;
    var mvps = [p1, p2].filter(Boolean).sort(function (a, b) { return (b.painted || 0) - (a.painted || 0); });

    if (sumTotal > 0) {
      window.SyncManager.recordClassResult({
        className: state.config.className || "雙人PK",
        mode: state.config.duelRule === "buzzer" ? "雙人搶答" : "雙人極速",
        edition: state.config.edition === "basic" ? "基礎" : state.config.edition === "advanced" ? "進階" : "雙版",
        scopeLabel: state.config.customItems ? "🔥 錯題特訓" : state.config.rangeLabel,
        winnerTeam: isTie ? "🤝 平手" : (winTeam.icon + " " + (winPlayer ? winPlayer.name : winTeam.name)),
        winnerPercent: winTeam.percent,
        winnerTiles: winTeam.count,
        totalCorrect: sumCorrect,
        totalAnswered: sumTotal,
        accuracy: acc,
        topMvp: mvps[0] ? mvps[0].name : "-",
        playerCount: 2
      });
    }

    var wrongsCopy = state.sessionWrongs;
    cleanupDuel();
    window.SoundFX.victory();
    window.SoundFX.speak(isTie ? "時間到！雙方勢均力敵平手！" : ("時間到！" + (winPlayer ? winPlayer.name : winTeam.name) + "獲勝！"));

    showResultsView({
      stats: stats,
      customTitle: isTie
        ? "🤝 勢均力敵！雙方平手！"
        : (winTeam.icon + " " + (winPlayer ? winPlayer.name : winTeam.name) + " 贏得雙人對決！"),
      subtitle: (state.config.className ? "【" + state.config.className + "】" : "") +
        "雙方共答對 " + sumCorrect + " / " + sumTotal + " 題（" + acc + "%）",
      wrongs: wrongsCopy,
      mvps: mvps,
      replayFn: function () { startDuelGame(state.config.customItems); }
    });
  }

  // ==================== HOST MULTIPLAYER CONSOLE ====================
  function cleanupHost() {
    cancelStartCountdown();
    window.SoundFX.stopBgm();
    if (state.hostTimerId) clearInterval(state.hostTimerId);
    state.hostTimerId = null;
    state.hostGoldenRush = false;
    $("host-rush-banner").classList.add("hidden");
    $("host-map-card").classList.remove("golden-rush");
    if (state.hostMap) { state.hostMap.destroy(); state.hostMap = null; }
    if (state.hostSync) { state.hostSync.destroy(); state.hostSync = null; }
    state.hostStarted = false;
  }

  function startHostLobby() {
    cleanupHost();
    readConfigFromUI();
    var pin = window.SyncManager.genPin();
    state.hostPin = pin;
    state.hostPlayers = {};
    state.hostFeed = [];
    state.hostWrongs = {};
    state.hostStarted = false;

    window.SyncManager.connect(pin, "host").then(function (adapter) {
      state.hostSync = adapter;
      var meta = {
        pin: pin,
        status: "lobby",
        config: {
          edition: state.config.edition,
          roundFrom: state.config.roundFrom,
          roundTo: state.config.roundTo,
          rangeLabel: state.config.rangeLabel,
          questionType: state.config.questionType,
          durationSec: state.config.durationSec,
          questionSec: state.config.questionSec,
          className: state.config.className,
          teamCount: state.config.teamCount,
          mapRadius: state.config.mapRadius
        },
        createdAt: Date.now(),
        endAt: 0
      };
      return adapter.createRoom(meta).then(function () {
        switchView("view-host");
        $("host-lobby-stage").classList.remove("hidden");
        $("host-live-stage").classList.add("hidden");
        $("host-pin-display").textContent = pin;
        $("host-conn-badge").textContent = adapter.mode === "firebase"
          ? "🌐 雲端 Firebase 即時連線（支援全班手機）"
          : "💻 本機模擬連線（支援同電腦多分頁測試）";

        var joinUrl = buildStudentJoinUrl(pin);
        $("host-qr-img").src = "https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=" + encodeURIComponent(joinUrl);
        $("host-qr-img").onerror = function () {
          $("host-qr-box").innerHTML = '<div style="padding:18px;color:#152238;font-weight:800;font-size:13px">離線環境：請學生直接輸入 PIN 碼<br><strong style="font-size:24px">' + pin + "</strong></div>";
        };

        var edLabel = state.config.edition === "basic" ? "基礎練習版" : state.config.edition === "advanced" ? "進階方城市版" : "雙版本整合";
        var rLabel = state.config.rangeLabel || ("第 " + state.config.roundFrom + "～" + state.config.roundTo + " 回");
        $("host-room-summary").textContent =
          edLabel + "・" + rLabel + "・" +
          Math.round(state.config.durationSec / 60 * 10) / 10 + " 分鐘・" + state.config.teamCount + " 隊";

        renderHostRoster();

        adapter.on("players", function (players) {
          state.hostPlayers = players || {};
          renderHostRoster();
          updateHostOnlineCount();
        });

        adapter.on("action", function (aid, act) {
          handleHostIncomingAction(act);
        });
      });
    }).catch(function (err) {
      showToast("建立遊戲教室失敗：" + err.message);
    });
  }

  function buildStudentJoinUrl(pin) {
    var base = window.location.href.split("?")[0].split("#")[0];
    var url = base + "?join=" + encodeURIComponent(pin);
    var cfg = window.SyncManager.loadFirebaseConfig();
    var builtIn = window.FIREBASE_CONFIG;
    var isCustomOverride = cfg && cfg.databaseURL && (!builtIn || builtIn.databaseURL !== cfg.databaseURL);
    if (isCustomOverride) {
      url += "&fb=" + encodeURIComponent(window.SyncManager.encodeConfigForUrl(cfg));
    }
    return url;
  }

  function renderHostRoster() {
    var grid = $("host-roster-grid");
    grid.innerHTML = "";
    var list = Object.keys(state.hostPlayers).map(function (id) { return state.hostPlayers[id]; });
    $("host-player-count").textContent = list.length;

    for (var t = 0; t < state.config.teamCount; t++) {
      var tm = TEAMS[t];
      var members = list.filter(function (p) { return p.teamId === t; });
      var card = document.createElement("div");
      card.className = "roster-team";
      card.style.borderColor = tm.color;
      card.innerHTML =
        '<div class="roster-team-head" style="color:' + tm.dark + '">' +
        '<span>' + tm.icon + " " + tm.name + "</span>" +
        "<span>" + members.length + " 人</span></div>" +
        '<div class="player-tags">' +
        (members.length === 0
          ? '<span style="font-size:12.5px;color:#8394ae">等待勇士加入...</span>'
          : members.map(function (m) { return '<span class="player-tag">' + escapeHtml(m.name) + "</span>"; }).join("")) +
        "</div>";
      grid.appendChild(card);
    }
  }

  function updateHostOnlineCount() {
    var n = Object.keys(state.hostPlayers).length;
    $("host-online-count").textContent = n + " 人在線";
  }

  function startHostMatch() {
    if (!state.hostSync) return;
    state.hostTimeLeft = state.config.durationSec;
    state.hostGoldenRush = false;

    $("host-lobby-stage").classList.add("hidden");
    $("host-live-stage").classList.remove("hidden");
    $("host-rush-banner").classList.add("hidden");
    $("host-map-card").classList.remove("golden-rush");
    $("host-live-pin").textContent = state.hostPin;

    state.hostMap = new window.HexMapEngine($("host-canvas"), {
      radius: state.config.mapRadius,
      teamCount: state.config.teamCount
    });
    setTimeout(function () { if (state.hostMap) state.hostMap.resize(); }, 60);
    state.hostMap.canInteract = false;
    updateHostLiveHUD();
    $("host-timer").textContent = "⏱️ " + fmtTime(state.hostTimeLeft);
    $("host-timer").classList.remove("urgent");

    var scopeText = (state.config.className ? state.config.className + "・" : "") + state.config.rangeLabel;
    runStartCountdown(scopeText, function () {
      if (!state.hostSync) return;
      state.hostStarted = true;
      var endAt = Date.now() + state.config.durationSec * 1000;
      window.SoundFX.startBgm();
      state.hostSync.updateMeta({ status: "playing", startedAt: Date.now(), endAt: endAt });

      state.hostTimerId = setInterval(function () {
        state.hostTimeLeft = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
        $("host-timer").textContent = "⏱️ " + fmtTime(state.hostTimeLeft);

        if (state.hostTimeLeft <= 30 && state.hostTimeLeft > 0 && !state.hostGoldenRush) {
          state.hostGoldenRush = true;
          $("host-rush-banner").classList.remove("hidden");
          $("host-map-card").classList.add("golden-rush");
          window.SoundFX.setBgmUrgent(true);
          window.SoundFX.fever();
          window.SoundFX.speak("最後三十秒！黃金逆轉時間，答對塗色加倍！");
          state.hostFeed.unshift({
            color: "#ffcf33",
            text: "🔥 <strong>最後 30 秒黃金逆轉時間！</strong>全班答對塗色 ×2 倍！"
          });
          updateHostLiveHUD();
        }

        if (state.hostTimeLeft <= 15 && state.hostTimeLeft > 0) {
          $("host-timer").classList.add("urgent");
          window.SoundFX.tick(state.hostTimeLeft <= 5);
        }
        if (state.hostTimeLeft <= 0) {
          finishHostMatch();
        }
      }, 500);
    });
  }

  function handleHostIncomingAction(act) {
    if (!state.hostStarted || !state.hostMap || !act) return;
    if (act.isWrong && act.item) {
      recordSessionWrong(state.hostWrongs, act.item);
      return;
    }
    var count = Math.max(1, Math.min(6, act.count || 1));
    var tm = TEAMS[act.teamId] || TEAMS[0];
    var lastMsg = "";
    for (var i = 0; i < count; i++) {
      var pick = state.hostMap.pickSmartTarget(act.teamId, act.strategy || "expand");
      if (!pick) break;
      var res = state.hostMap.applyAction(act.teamId, pick.tile.key, act.playerName);
      if (res) {
        lastMsg = res.message;
        if (res.bonusEarned) count = Math.min(7, count + 1);
      }
    }
    window.SoundFX.paint(act.strategy === "attack");
    if (act.combo === 5) {
      window.SoundFX.fever();
      window.SoundFX.speak(tm.name + act.playerName + "達成五連擊！");
    }
    if (lastMsg) {
      state.hostFeed.unshift({
        color: tm.color,
        text: tm.icon + " <strong>" + escapeHtml(act.playerName) + "</strong>：" + lastMsg +
          (act.combo >= 3 ? " (🔥x" + act.combo + ")" : "")
      });
      if (state.hostFeed.length > 25) state.hostFeed.pop();
    }
    updateHostLiveHUD();
  }

  function updateHostLiveHUD() {
    if (!state.hostMap) return;
    var stats = state.hostMap.getTeamStats();
    var strip = $("host-team-strip");
    var bar = $("host-territory-bar");
    strip.innerHTML = "";
    bar.innerHTML = "";
    stats.teams.forEach(function (t) {
      var pill = document.createElement("div");
      pill.className = "team-pill";
      pill.innerHTML =
        '<span class="team-swatch" style="background:' + t.color + '"></span>' +
        '<span class="tp-name">' + t.icon + " " + t.short + "</span>" +
        '<span class="tp-score">' + t.count + ' <small style="font-size:11px;opacity:.75">(' + t.percent + '%)</small></span>';
      strip.appendChild(pill);

      var seg = document.createElement("div");
      seg.className = "territory-seg";
      seg.style.width = ((t.count / stats.total) * 100) + "%";
      seg.style.background = t.color;
      bar.appendChild(seg);
    });

    // Live Feed
    $("host-live-feed").innerHTML = state.hostFeed.slice(0, 14).map(function (f) {
      return '<div class="live-feed-item" style="border-left-color:' + f.color + '">' + f.text + "</div>";
    }).join("") || '<div class="live-feed-item">🏰 等待勇士答題塗色...</div>';

    // Mini MVP
    var players = Object.keys(state.hostPlayers).map(function (k) { return state.hostPlayers[k]; });
    players.sort(function (a, b) { return (b.painted || 0) - (a.painted || 0); });
    $("host-mvp-mini").innerHTML = players.slice(0, 5).map(function (p, i) {
      var tm = TEAMS[p.teamId] || TEAMS[0];
      return (i + 1) + ". " + tm.icon + " " + escapeHtml(p.name) + " — <strong>" + (p.painted || 0) + " 格</strong>";
    }).join("<br>") || "尚無紀錄";

    // Broadcast lightweight summary to student phones
    if (state.hostSync) {
      state.hostSync.updateSummary({
        total: stats.total,
        teams: stats.teams.map(function (t) {
          return { id: t.id, count: t.count, percent: t.percent, color: t.color, short: t.short, icon: t.icon };
        })
      });
    }
  }

  function finishHostMatch() {
    var stats = state.hostMap ? state.hostMap.getTeamStats() : { total: 1, teams: [] };
    var players = Object.keys(state.hostPlayers).map(function (k) { return state.hostPlayers[k]; });
    players.sort(function (a, b) { return (b.painted || 0) - (a.painted || 0); });
    var wrongsCopy = state.hostWrongs;
    var sorted = stats.teams.slice().sort(function (a, b) { return b.count - a.count; });
    var winTeam = sorted[0] || { icon: "🏰", name: "平手", percent: 0, count: 0 };
    var sumCorrect = players.reduce(function (acc, p) { return acc + (p.correct || 0); }, 0);
    var sumWrong = players.reduce(function (acc, p) { return acc + (p.wrong || 0); }, 0);
    var sumTotal = sumCorrect + sumWrong;
    var classAcc = sumTotal > 0 ? Math.round((sumCorrect / sumTotal) * 100) : 0;

    window.SyncManager.recordClassResult({
      className: state.config.className || "全班連線",
      mode: "全班連線",
      edition: state.config.edition === "basic" ? "基礎" : state.config.edition === "advanced" ? "進階" : "雙版",
      scopeLabel: state.config.rangeLabel,
      winnerTeam: winTeam.icon + " " + winTeam.name,
      winnerPercent: winTeam.percent,
      winnerTiles: winTeam.count,
      totalCorrect: sumCorrect,
      totalAnswered: sumTotal,
      accuracy: classAcc,
      topMvp: players[0] ? players[0].name : "-",
      playerCount: players.length
    });

    if (state.hostSync) {
      state.hostSync.updateMeta({ status: "ended" });
    }
    cleanupHost();
    window.SoundFX.victory();
    window.SoundFX.speak("時間到！" + winTeam.name + "奪得冠軍！");
    showResultsView({
      stats: stats,
      subtitle: (state.config.className ? "【" + state.config.className + "】" : "") +
        "全班共 " + players.length + " 位勇士參戰・總答對 " + sumCorrect + "/" + sumTotal + " 題（" + classAcc + "%）",
      wrongs: wrongsCopy,
      mvps: players,
      replayFn: function () { startHostLobby(); }
    });
  }

  // ==================== STUDENT MOBILE CONTROLLER ====================
  function stopStudentQuestionTimer() {
    if (state.stQTimerId) {
      clearInterval(state.stQTimerId);
      state.stQTimerId = null;
    }
  }

  function startStudentQuestionTimer() {
    stopStudentQuestionTimer();
    var sec = state.stQuestionSec || 0;
    var wrap = $("st-q-timer-wrap");
    if (sec <= 0) {
      wrap.classList.add("hidden");
      return;
    }
    wrap.classList.remove("hidden");
    var totalMs = sec * 1000;
    state.stQDeadline = Date.now() + totalMs;
    var fill = $("st-q-timer-fill");
    var label = $("st-q-timer-sec");
    fill.style.width = "100%";
    fill.className = "q-timer-fill";
    label.className = "q-timer-sec";
    label.textContent = sec + "s";

    state.stQTimerId = setInterval(function () {
      var leftMs = Math.max(0, state.stQDeadline - Date.now());
      var pct = (leftMs / totalMs) * 100;
      var leftSec = Math.ceil(leftMs / 1000);
      fill.style.width = pct + "%";
      fill.className = "q-timer-fill" + (pct <= 25 ? " danger" : pct <= 50 ? " warn" : "");
      label.className = "q-timer-sec" + (pct <= 25 ? " danger" : "");
      label.textContent = leftSec + "s";
      if (leftMs <= 0) {
        stopStudentQuestionTimer();
        handleStudentAnswer(-1);
      }
    }, 100);
  }

  function cleanupStudent() {
    stopStudentQuestionTimer();
    if (state.stTimerId) clearInterval(state.stTimerId);
    state.stTimerId = null;
    state.stGoldenRush = false;
    $("st-rush-banner").classList.add("hidden");
    if (state.stSync) { state.stSync.destroy(); state.stSync = null; }
    state.stStarted = false;
  }

  function joinRoomAsStudent() {
    var pin = ($("join-pin-input").value || "").replace(/\D/g, "").slice(0, 6);
    var name = ($("join-name-input").value || "").trim();
    if (pin.length !== 6) return showToast("請輸入 6 位數遊戲教室代碼！");
    if (!name) return showToast("請先填寫座號或暱稱！");

    cleanupStudent();
    window.SyncManager.connect(pin, "student").then(function (adapter) {
      state.stSync = adapter;
      state.stPin = pin;
      return adapter.checkRoomExists().then(function (meta) {
        if (!meta) throw new Error("找不到遊戲教室 " + pin + "（請確認老師大螢幕已建立教室）");
        var tc = (meta.config && meta.config.teamCount) || 2;
        var teamId = state.stTeamPick === "auto"
          ? Math.floor(Math.random() * tc)
          : Math.min(parseInt(state.stTeamPick, 10) || 0, tc - 1);

        var player = {
          id: window.SyncManager.genId("p"),
          name: name,
          teamId: teamId,
          correct: 0,
          wrong: 0,
          painted: 0,
          bestCombo: 0,
          joinedAt: Date.now()
        };
        state.stPlayer = player;
        return adapter.joinPlayer(player).then(function () { return meta; });
      });
    }).then(function (meta) {
      var tm = TEAMS[state.stPlayer.teamId];
      switchView("view-student");
      $("student-waiting-card").classList.remove("hidden");
      $("student-play-card").classList.add("hidden");
      $("st-wait-icon").textContent = tm.icon;
      $("st-wait-title").textContent = state.stPlayer.name + "，歡迎加入 " + tm.name + "！";
      $("st-wait-badge").textContent = "遊戲教室 " + state.stPin + "・" + tm.icon + " " + tm.name;
      $("st-wait-badge").style.background = tm.color;
      window.SoundFX.click();

      state.stSync.on("meta", function (m) {
        if (m.status === "playing" && !state.stStarted) {
          beginStudentPlay(m);
        } else if (m.status === "ended" && state.stStarted) {
          endStudentPlay();
        }
      });

      state.stSync.on("summary", function (sum) {
        if (!sum || !sum.teams) return;
        var bar = $("st-territory-bar");
        bar.innerHTML = "";
        sum.teams.forEach(function (t) {
          var seg = document.createElement("div");
          seg.className = "territory-seg";
          seg.style.width = ((t.count / (sum.total || 1)) * 100) + "%";
          seg.style.background = t.color;
          bar.appendChild(seg);
        });
      });

      if (meta.status === "playing") beginStudentPlay(meta);
    }).catch(function (err) {
      showToast(err.message || "加入遊戲教室失敗");
    });
  }

  function beginStudentPlay(meta) {
    state.stStarted = true;
    state.stCombo = 0;
    state.stBestCombo = 0;
    state.stCorrect = 0;
    state.stWrong = 0;
    state.stPainted = 0;
    state.stGoldenRush = false;
    state.stQuestionSec = (meta.config && meta.config.questionSec) || 0;
    state.sessionWrongs = {};
    state.stEndAt = meta.endAt || (Date.now() + 180000);
    state.stQuiz = new window.QuizEngine(meta.config || state.config);

    var tm = TEAMS[state.stPlayer.teamId];
    $("student-waiting-card").classList.add("hidden");
    $("student-play-card").classList.remove("hidden");
    $("st-rush-banner").classList.add("hidden");
    $("st-team-pill").textContent = tm.icon + " " + tm.name + "・" + state.stPlayer.name;
    $("st-team-pill").style.background = tm.color;
    $("st-personal-score").textContent = "已貢獻 0 格";
    window.SoundFX.start();

    loadNextStudentQuestion();
    state.stTimerId = setInterval(function () {
      var left = Math.max(0, Math.ceil((state.stEndAt - Date.now()) / 1000));
      $("st-timer").textContent = "⏱️ " + fmtTime(left);
      if (left <= 30 && left > 0 && !state.stGoldenRush) {
        state.stGoldenRush = true;
        $("st-rush-banner").classList.remove("hidden");
        window.SoundFX.fever();
      }
      if (left <= 0) endStudentPlay();
    }, 500);
  }

  function loadNextStudentQuestion() {
    state.stLocked = false;
    var q = state.stQuiz.nextQuestion();
    state.stCurrentQ = q;
    $("st-q-badge").textContent = q.promptLabel + "・" + q.hintText;
    $("st-q-prompt").textContent = q.promptText;

    var wrap = $("st-options");
    wrap.innerHTML = "";
    q.options.forEach(function (opt, idx) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "k-opt c" + idx + (opt.text.length > 10 ? " small-text" : "");
      btn.innerHTML = '<span class="k-shape">' + SHAPES[idx] + "</span><span>" + escapeHtml(opt.text) + "</span>";
      btn.addEventListener("click", function () { handleStudentAnswer(idx); });
      wrap.appendChild(btn);
    });
    startStudentQuestionTimer();
  }

  function handleStudentAnswer(chosenIdx) {
    if (state.stLocked || !state.stCurrentQ) return;
    stopStudentQuestionTimer();
    state.stLocked = true;
    var q = state.stCurrentQ;
    var isTimeout = chosenIdx === -1;
    var isCorrect = !isTimeout && chosenIdx === q.correctIndex;
    var btns = $("st-options").querySelectorAll(".k-opt");
    btns.forEach(function (b, i) {
      b.disabled = true;
      if (i === q.correctIndex) b.classList.add("correct-reveal");
      else b.classList.add("wrong-reveal");
    });

    var fb = $("st-feedback");
    if (isCorrect) {
      state.stCorrect++;
      state.stCombo++;
      if (state.stCombo > state.stBestCombo) state.stBestCombo = state.stCombo;
      var basePower = state.stCombo >= 5 ? 3 : state.stCombo >= 3 ? 2 : 1;
      var power = state.stGoldenRush ? basePower * 2 : basePower;
      state.stPainted += power;
      window.SoundFX.correct(state.stCombo);

      fb.className = "feedback-strip good";
      fb.innerHTML = "<strong>✅ 答對！幫隊伍塗上 +" + power + " 格" +
        (state.stGoldenRush ? "（🔥黃金逆轉×2！）" : "！") +
        "</strong><span>【" + escapeHtml(q.item.idiom) + "】" + escapeHtml(q.item.meaning) + "</span>";

      if (state.stSync) {
        state.stSync.pushAction({
          playerId: state.stPlayer.id,
          playerName: state.stPlayer.name,
          teamId: state.stPlayer.teamId,
          strategy: state.stStrategy,
          count: power,
          combo: state.stCombo,
          isWrong: false,
          ts: Date.now()
        });
        state.stSync.updatePlayer(state.stPlayer.id, {
          correct: state.stCorrect,
          wrong: state.stWrong,
          painted: state.stPainted,
          bestCombo: state.stBestCombo
        });
      }
    } else {
      state.stWrong++;
      state.stCombo = 0;
      if (isTimeout) window.SoundFX.timeout();
      else window.SoundFX.wrong();
      recordSessionWrong(state.sessionWrongs, q.item);
      window.QuizHelpers.recordGlobalWrong(q.item);
      updateWrongBookBadge();

      fb.className = "feedback-strip bad";
      fb.innerHTML = "<strong>" + (isTimeout ? "⏰ 超時！" : "❌ ") + "正解：【" + escapeHtml(q.item.idiom) + "】</strong><span>" + escapeHtml(q.item.meaning) + "</span>";

      if (state.stSync) {
        state.stSync.pushAction({
          playerId: state.stPlayer.id,
          playerName: state.stPlayer.name,
          teamId: state.stPlayer.teamId,
          isWrong: true,
          item: q.item,
          ts: Date.now()
        });
        state.stSync.updatePlayer(state.stPlayer.id, {
          correct: state.stCorrect,
          wrong: state.stWrong
        });
      }
    }

    $("st-personal-score").textContent = "已貢獻 " + state.stPainted + " 格";
    $("st-combo").textContent = (state.stCombo >= 3 ? "🔥 " : "") + "連擊 x" + state.stCombo;
    $("st-combo").classList.toggle("fire", state.stCombo >= 3);

    setTimeout(function () {
      if (state.stStarted) loadNextStudentQuestion();
    }, isCorrect ? 800 : 1550);
  }

  function endStudentPlay() {
    var total = state.stCorrect + state.stWrong;
    var acc = total > 0 ? Math.round((state.stCorrect / total) * 100) : 0;
    var tm = TEAMS[state.stPlayer ? state.stPlayer.teamId : 0];
    var wrongsCopy = state.sessionWrongs;
    cleanupStudent();
    window.SoundFX.victory();
    showResultsView({
      stats: { total: 1, teams: [] },
      customTitle: tm.icon + " 辛苦了！" + (state.stPlayer ? state.stPlayer.name : ""),
      subtitle: "你共為 " + tm.name + " 貢獻了 " + state.stPainted + " 格領土！答對 " + state.stCorrect + "/" + total + " 題（" + acc + "%）・最高連擊 " + state.stBestCombo,
      wrongs: wrongsCopy,
      mvps: null,
      replayFn: function () { switchView("view-home"); selectHomeMode("student"); }
    });
  }

  // ==================== RESULTS & WRONG REVIEW ====================
  var lastReplayFn = null;
  var lastSessionWrongItems = [];

  function showResultsView(opts) {
    lastReplayFn = opts.replayFn || null;
    switchView("view-results");

    var teams = (opts.stats && opts.stats.teams) ? opts.stats.teams.slice() : [];
    teams.sort(function (a, b) { return b.count - a.count; });

    if (opts.customTitle) {
      $("res-winner-title").textContent = opts.customTitle;
    } else if (teams.length > 0) {
      if (teams.length > 1 && teams[0].count === teams[1].count) {
        $("res-winner-title").textContent = "🤝 平分秋色！多王國並列冠軍！";
      } else {
        $("res-winner-title").textContent = teams[0].icon + " " + teams[0].name + " 稱霸成語王國！";
      }
    }
    $("res-subtitle").textContent = opts.subtitle || "";

    var bars = $("res-bars");
    bars.innerHTML = "";
    var total = (opts.stats && opts.stats.total) || 1;
    teams.forEach(function (t, idx) {
      var row = document.createElement("div");
      row.className = "p-bar-row";
      row.innerHTML =
        "<span>" + (idx === 0 ? "👑 " : "") + t.icon + " " + t.name + "</span>" +
        '<div class="p-bar-track"><div class="p-bar-fill" style="width:' + Math.max(4, Math.round((t.count / total) * 100)) + "%;background:" + t.color + '"></div></div>' +
        "<span>" + t.count + " 格 (" + t.percent + "%)</span>";
      bars.appendChild(row);
    });

    // MVP Table
    var mvpPanel = $("res-mvp-panel");
    if (opts.mvps && opts.mvps.length > 0) {
      mvpPanel.classList.remove("hidden");
      $("res-mvp-table").innerHTML =
        "<thead><tr><th>名次</th><th>勇士</th><th>所屬王國</th><th>貢獻塗色</th><th>答對/總題</th><th>最高連擊</th></tr></thead><tbody>" +
        opts.mvps.slice(0, 15).map(function (p, idx) {
          var tm = TEAMS[p.teamId] || TEAMS[0];
          var tot = (p.correct || 0) + (p.wrong || 0);
          return "<tr><td><strong>#" + (idx + 1) + "</strong></td>" +
            "<td><strong>" + escapeHtml(p.name) + "</strong></td>" +
            '<td><span style="color:' + tm.dark + ';font-weight:900">' + tm.icon + " " + tm.name + "</span></td>" +
            "<td><strong>" + (p.painted || 0) + " 格</strong></td>" +
            "<td>" + (p.correct || 0) + " / " + tot + "</td>" +
            "<td>🔥 " + (p.bestCombo || 0) + "</td></tr>";
        }).join("") + "</tbody>";
    } else {
      mvpPanel.classList.add("hidden");
    }

    // Wrong idioms table
    var wList = Object.keys(opts.wrongs || {}).map(function (k) { return opts.wrongs[k]; });
    wList.sort(function (a, b) { return b.count - a.count; });
    lastSessionWrongItems = wList;
    $("res-wrong-count").textContent = wList.length;
    $("btn-res-wrong-replay").classList.toggle("hidden", wList.length === 0);

    if (wList.length === 0) {
      $("res-wrong-body").innerHTML = '<p style="text-align:center;padding:20px;color:#177245;font-weight:900">🎉 太神了！本場完全零失誤，成語大師就是你！</p>';
    } else {
      $("res-wrong-body").innerHTML = renderWrongTableHtml(wList);
    }
  }

  function renderWrongTableHtml(list) {
    return '<table class="wrong-table"><thead><tr><th>成語</th><th>回數</th><th>錯誤次數</th><th>釋義與例句</th></tr></thead><tbody>' +
      list.map(function (it) {
        return '<tr><td><span class="idiom-chip">' + escapeHtml(it.idiom) + "</span></td>" +
          "<td>第" + it.round + "回</td>" +
          '<td style="color:#c71632;font-weight:900">' + it.count + " 次</td>" +
          "<td><div><strong>釋義：</strong>" + escapeHtml(it.meaning) + "</div>" +
          '<div style="color:#5a6a85;margin-top:3px"><strong>例句：</strong>' + escapeHtml(it.sentence) + "</div></td></tr>";
      }).join("") + "</tbody></table>";
  }

  function copyWrongListText(list) {
    if (!list || list.length === 0) return showToast("目前沒有錯題可複製！");
    var lines = ["【成語塗色王國・錯題複習清單】"];
    list.forEach(function (it, idx) {
      lines.push((idx + 1) + ". " + it.idiom + "（第" + it.round + "回｜錯" + it.count + "次）");
      lines.push("   釋義：" + it.meaning);
      lines.push("   例句：" + it.sentence);
    });
    var text = lines.join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast("✅ 已複製 " + list.length + " 筆錯題清單！");
      }).catch(function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); showToast("✅ 已複製到剪貼簿！"); } catch (e) { showToast("複製失敗，請手動選取"); }
    document.body.removeChild(ta);
  }

  // ==================== MODALS & BINDINGS ====================
  function openWrongBookModal() {
    var book = window.QuizHelpers.loadGlobalWrongBook();
    var list = Object.keys(book).map(function (k) { return book[k]; });
    list.sort(function (a, b) { return b.count - a.count; });
    $("wb-list-body").innerHTML = list.length === 0
      ? '<p style="text-align:center;color:var(--muted);padding:24px;font-weight:700">目前錯題本是空的！繼續保持滿分紀錄！</p>'
      : renderWrongTableHtml(list);
    $("modal-wrongbook").classList.remove("hidden");
  }

  function startWrongBookBattle(list) {
    if (!list || list.length === 0) return showToast("目前沒有錯題，先開始一般戰役吧！");
    $("modal-wrongbook").classList.add("hidden");
    state.selectedMode = "solo";
    startArenaGame(list);
  }

  // ==================== CLASS LEADERBOARD & TEACHER AUTH (SHA-256) ====================
  var TEACHER_HASH_SHA256 = "7bb3615c6fffb5c6aa3c9a16bf2217dd103ee3b5af80048b183e2d705467c7ef";
  var cachedClassRecords = [];
  var teacherUnlocked = false;
  var clearArmed = false;

  // Standard SHA-256 via Web Crypto API (with pure-JS fallback only if file:// lacks crypto.subtle)
  function sha256Fallback(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var m = Math.pow(2, 32), i, j, res = "";
    var words = [], bitLen = ascii.length * 8;
    var hash = [], k = [], pc = 0, isComp = {};
    for (var cand = 2; pc < 64; cand++) {
      if (!isComp[cand]) {
        for (i = 0; i < 313; i += cand) isComp[i] = cand;
        hash[pc] = (Math.pow(cand, 0.5) * m) | 0;
        k[pc++] = (Math.pow(cand, 1 / 3) * m) | 0;
      }
    }
    ascii += "\x80";
    while ((ascii.length % 64) - 56) ascii += "\x00";
    for (i = 0; i < ascii.length; i++) {
      j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (bitLen / m) | 0;
    words[words.length] = bitLen | 0;
    for (j = 0; j < words.length;) {
      var w = words.slice(j, (j += 16)), oldH = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash);
        hash[4] = (hash[4] + t1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldH[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        res += (b < 16 ? "0" : "") + b.toString(16);
      }
    }
    return res;
  }

  function sha256Hex(text) {
    if (window.crypto && window.crypto.subtle && typeof TextEncoder !== "undefined") {
      var data = new TextEncoder().encode(text);
      return window.crypto.subtle.digest("SHA-256", data).then(function (buf) {
        return Array.from(new Uint8Array(buf))
          .map(function (b) { return b.toString(16).padStart(2, "0"); })
          .join("");
      });
    }
    return Promise.resolve(sha256Fallback(unescape(encodeURIComponent(text))));
  }

  function updateTeacherBarUI() {
    clearArmed = false;
    $("cb-teacher-bar").classList.toggle("hidden", !teacherUnlocked);
    $("btn-cb-teacher").classList.toggle("hidden", teacherUnlocked);
    $("btn-cb-clear").textContent = "🗑️ 清空全部排行榜";
  }

  function openTeacherAuthModal() {
    $("teacher-pwd-input").value = "";
    $("teacher-auth-err").textContent = "";
    $("modal-teacher-auth").classList.remove("hidden");
    setTimeout(function () { $("teacher-pwd-input").focus(); }, 40);
  }

  function closeTeacherAuthModal() {
    $("teacher-pwd-input").value = "";
    $("teacher-auth-err").textContent = "";
    $("modal-teacher-auth").classList.add("hidden");
  }

  function verifyTeacherAuth() {
    var pwd = $("teacher-pwd-input").value || "";
    if (!pwd) {
      $("teacher-auth-err").textContent = "請輸入教師管理密碼";
      return;
    }
    sha256Hex(pwd).then(function (digest) {
      if (digest === TEACHER_HASH_SHA256) {
        teacherUnlocked = true;
        closeTeacherAuthModal();
        updateTeacherBarUI();
        // Switch to recent records view so single-row delete is immediately visible
        if ($("cb-sort-by").value === "summary") {
          $("cb-sort-by").value = "recent";
        }
        renderClassBoard();
        showToast("🔓 教師管理模式已解鎖");
      } else {
        $("teacher-auth-err").textContent = "❌ 密碼錯誤，請重新輸入";
        $("teacher-pwd-input").value = "";
        $("teacher-pwd-input").focus();
      }
    });
  }

  function fmtDateShort(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    return (d.getMonth() + 1) + "/" + d.getDate() + " " +
      (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" +
      (d.getMinutes() < 10 ? "0" : "") + d.getMinutes();
  }

  function openClassBoardModal() {
    updateTeacherBarUI();
    $("modal-classboard").classList.remove("hidden");
    $("cb-podium").innerHTML = "";
    $("cb-table-wrap").innerHTML = '<p style="text-align:center;padding:20px;color:var(--muted);font-weight:700">載入成語榮譽排行榜中...</p>';
    window.SyncManager.fetchClassLeaderboard().then(function (res) {
      cachedClassRecords = res.items || [];
      $("cb-source-hint").textContent = res.source === "cloud"
        ? "🌐 雲端 Firebase 跨裝置同步排行榜（共 " + cachedClassRecords.length + " 場紀錄）"
        : "💻 本機瀏覽器戰績排行榜（共 " + cachedClassRecords.length + " 場紀錄；接上 Firebase 後可跨裝置同步）";

      // Populate scope filter
      var scopeSel = $("cb-filter-scope");
      var prevScope = scopeSel.value || "all";
      var scopes = {};
      cachedClassRecords.forEach(function (r) {
        if (r.scopeLabel) scopes[r.scopeLabel] = true;
      });
      scopeSel.innerHTML = '<option value="all">全部戰役範圍</option>';
      Object.keys(scopes).forEach(function (sc) {
        var o = document.createElement("option");
        o.value = sc;
        o.textContent = sc;
        scopeSel.appendChild(o);
      });
      if (scopes[prevScope]) scopeSel.value = prevScope;
      renderClassBoard();
    });
  }

  function buildClassSummary(list) {
    var map = {};
    list.forEach(function (r) {
      var cls = r.className || "未分班";
      if (!map[cls]) {
        map[cls] = {
          className: cls,
          games: 0,
          totalCorrect: 0,
          totalAnswered: 0,
          bestPercent: 0,
          bestWinner: "",
          lastMvp: r.topMvp || "-",
          lastAt: r.createdAt || 0
        };
      }
      var m = map[cls];
      m.games++;
      m.totalCorrect += (r.totalCorrect || 0);
      m.totalAnswered += (r.totalAnswered || 0);
      if ((r.winnerPercent || 0) >= m.bestPercent) {
        m.bestPercent = r.winnerPercent || 0;
        m.bestWinner = r.winnerTeam || "";
      }
      if ((r.createdAt || 0) >= m.lastAt) {
        m.lastAt = r.createdAt || 0;
        if (r.topMvp) m.lastMvp = r.topMvp;
      }
    });
    return Object.keys(map).map(function (k) {
      var m = map[k];
      m.avgAccuracy = m.totalAnswered > 0 ? Math.round((m.totalCorrect / m.totalAnswered) * 100) : 0;
      m.honorScore = m.totalCorrect * 10 + m.avgAccuracy * 3 + m.bestPercent * 2;
      return m;
    }).sort(function (a, b) { return b.honorScore - a.honorScore; });
  }

  function renderClassBoard() {
    var scope = $("cb-filter-scope").value || "all";
    var sortBy = $("cb-sort-by").value || "summary";
    var filtered = cachedClassRecords.filter(function (r) {
      return scope === "all" || r.scopeLabel === scope;
    });

    var podiumEl = $("cb-podium");
    var tableWrap = $("cb-table-wrap");

    if (filtered.length === 0) {
      podiumEl.innerHTML = "";
      tableWrap.innerHTML = '<p style="text-align:center;padding:28px;color:var(--muted);font-weight:700">目前還沒有戰績紀錄！<br>在主畫面填寫「挑戰者名稱」（如 701 或 暱稱）完成一場戰役後就會自動登榜！</p>';
      return;
    }

    var medals = ["🥇", "🥈", "🥉"];
    if (sortBy === "summary") {
      var summary = buildClassSummary(filtered);
      podiumEl.innerHTML = summary.slice(0, 3).map(function (c, i) {
        return '<div class="cb-podium-card rank-' + (i + 1) + '">' +
          '<div class="cb-rank-medal">' + medals[i] + "</div>" +
          '<div class="cb-class-name">' + escapeHtml(c.className) + "</div>" +
          '<div class="cb-class-metric">累計答對 <strong>' + c.totalCorrect + "</strong> 題・正確率 <strong>" + c.avgAccuracy + "%</strong></div>" +
          '<div class="cb-class-metric">最高版圖 ' + c.bestPercent + "%・出賽 " + c.games + " 場</div></div>";
      }).join("");

      tableWrap.innerHTML =
        '<table class="wrong-table"><thead><tr><th>排名</th><th>挑戰者</th><th>出賽場次</th><th>累計答對</th><th>平均正確率</th><th>最佳領土佔比</th><th>近期MVP</th></tr></thead><tbody>' +
        summary.map(function (c, i) {
          return "<tr><td><strong>#" + (i + 1) + "</strong></td>" +
            '<td><span class="idiom-chip">' + escapeHtml(c.className) + "</span></td>" +
            "<td>" + c.games + " 場</td>" +
            "<td><strong>" + c.totalCorrect + " 題</strong></td>" +
            "<td>" + c.avgAccuracy + "%</td>" +
            "<td>" + c.bestPercent + "% (" + escapeHtml(c.bestWinner) + ")</td>" +
            "<td>" + escapeHtml(c.lastMvp) + "</td></tr>";
        }).join("") + "</tbody></table>";
    } else {
      var sorted = filtered.slice();
      if (sortBy === "percent") sorted.sort(function (a, b) { return (b.winnerPercent || 0) - (a.winnerPercent || 0); });
      else if (sortBy === "accuracy") sorted.sort(function (a, b) { return (b.accuracy || 0) - (a.accuracy || 0); });
      else if (sortBy === "correct") sorted.sort(function (a, b) { return (b.totalCorrect || 0) - (a.totalCorrect || 0); });
      else sorted.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });

      podiumEl.innerHTML = sorted.slice(0, 3).map(function (r, i) {
        return '<div class="cb-podium-card rank-' + (i + 1) + '">' +
          '<div class="cb-rank-medal">' + medals[i] + "</div>" +
          '<div class="cb-class-name">' + escapeHtml(r.className) + "</div>" +
          '<div class="cb-class-metric">' + escapeHtml(r.winnerTeam) + " <strong>" + (r.winnerPercent || 0) + "%</strong></div>" +
          '<div class="cb-class-metric">答對 ' + (r.totalCorrect || 0) + " 題 (" + (r.accuracy || 0) + "%)・" + escapeHtml(r.scopeLabel) + "</div></div>";
      }).join("");

      tableWrap.innerHTML =
        '<table class="wrong-table"><thead><tr><th>名次</th><th>挑戰者</th><th>模式/範圍</th><th>冠軍王國</th><th>答對/正確率</th><th>MVP</th><th>時間</th>' +
        (teacherUnlocked ? "<th>管理</th>" : "") +
        "</tr></thead><tbody>" +
        sorted.map(function (r, i) {
          return "<tr><td><strong>#" + (i + 1) + "</strong></td>" +
            '<td><span class="idiom-chip">' + escapeHtml(r.className) + "</span></td>" +
            "<td><div><strong>" + escapeHtml(r.scopeLabel) + "</strong></div><div style='font-size:12px;color:var(--muted)'>" + escapeHtml(r.mode) + "・" + escapeHtml(r.edition || "") + "</div></td>" +
            "<td>" + escapeHtml(r.winnerTeam) + " <strong>" + (r.winnerPercent || 0) + "%</strong></td>" +
            "<td>" + (r.totalCorrect || 0) + "/" + (r.totalAnswered || 0) + " (" + (r.accuracy || 0) + "%)</td>" +
            "<td>" + escapeHtml(r.topMvp || "-") + "</td>" +
            "<td style='font-size:12px;color:var(--muted);white-space:nowrap'>" + fmtDateShort(r.createdAt) + "</td>" +
            (teacherUnlocked ? '<td><button type="button" class="btn-del-row" data-del-id="' + escapeHtml(r.id) + '">🗑️ 刪除</button></td>' : "") +
            "</tr>";
        }).join("") + "</tbody></table>";

      if (teacherUnlocked) {
        tableWrap.querySelectorAll(".btn-del-row").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var id = btn.dataset.delId;
            window.SyncManager.deleteClassRecord(id).then(function () {
              showToast("🗑️ 已刪除該筆紀錄");
              openClassBoardModal();
            });
          });
        });
      }
    }
  }

  function copyClassBoardText() {
    var scope = $("cb-filter-scope").value || "all";
    var filtered = cachedClassRecords.filter(function (r) {
      return scope === "all" || r.scopeLabel === scope;
    });
    if (filtered.length === 0) return showToast("目前沒有排行榜紀錄可複製！");
    var summary = buildClassSummary(filtered);
    var lines = ["🏆【成語塗色王國・成語榮譽排行榜】" + (scope === "all" ? "（全範圍）" : "（" + scope + "）")];
    summary.slice(0, 10).forEach(function (c, i) {
      var prefix = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : ((i + 1) + ".");
      lines.push(prefix + " " + c.className + "｜累計答對 " + c.totalCorrect + " 題｜正確率 " + c.avgAccuracy + "%｜最佳領土 " + c.bestPercent + "%（" + c.games + "場）");
    });
    var text = lines.join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { showToast("📋 已複製成語榮譽排行榜公告！"); });
    } else {
      fallbackCopy(text);
    }
  }

  function bindAllEvents() {
    // Top bar
    $("btn-home-logo").addEventListener("click", function () {
      cleanupArena(); cleanupDuel(); cleanupHost(); cleanupStudent();
      switchView("view-home");
    });
    $("btn-open-classboard").addEventListener("click", openClassBoardModal);
    $("btn-close-classboard").addEventListener("click", function () {
      teacherUnlocked = false;
      updateTeacherBarUI();
      $("modal-classboard").classList.add("hidden");
    });
    $("cb-filter-scope").addEventListener("change", renderClassBoard);
    $("cb-sort-by").addEventListener("change", renderClassBoard);
    $("btn-cb-copy").addEventListener("click", copyClassBoardText);
    $("btn-cb-teacher").addEventListener("click", openTeacherAuthModal);
    $("btn-cb-lock").addEventListener("click", function () {
      teacherUnlocked = false;
      updateTeacherBarUI();
      renderClassBoard();
      showToast("🔒 已鎖定教師管理模式");
    });
    $("btn-cb-clear").addEventListener("click", function () {
      if (!teacherUnlocked) return openTeacherAuthModal();
      if (!clearArmed) {
        clearArmed = true;
        $("btn-cb-clear").textContent = "⚠️ 再點一次確認清空全部";
        setTimeout(function () {
          if (clearArmed) {
            clearArmed = false;
            $("btn-cb-clear").textContent = "🗑️ 清空全部排行榜";
          }
        }, 4000);
        return;
      }
      clearArmed = false;
      window.SyncManager.clearAllClassBoard().then(function () {
        $("btn-cb-clear").textContent = "🗑️ 清空全部排行榜";
        openClassBoardModal();
        showToast("✅ 已清空全部排行榜紀錄");
      });
    });

    // Teacher Auth Modal bindings
    $("btn-close-teacher-auth").addEventListener("click", closeTeacherAuthModal);
    $("btn-cancel-teacher-auth").addEventListener("click", closeTeacherAuthModal);
    $("btn-submit-teacher-auth").addEventListener("click", verifyTeacherAuth);
    $("teacher-pwd-input").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        verifyTeacherAuth();
      }
    });
    $("btn-toggle-bgm").addEventListener("click", function () {
      var m = window.SoundFX.toggleBgm();
      $("btn-toggle-bgm").textContent = m ? "🎵 配樂關" : "🎵 配樂開";
    });
    $("btn-toggle-voice").addEventListener("click", function () {
      var on = window.SoundFX.toggleVoice();
      $("btn-toggle-voice").textContent = on ? "🗣️ 播報開" : "🗣️ 播報關";
    });
    $("btn-toggle-sound").addEventListener("click", function () {
      var m = window.SoundFX.toggleMute();
      $("btn-toggle-sound").textContent = m ? "🔇 音效關" : "🔊 音效開";
    });
    $("btn-open-wrongbook").addEventListener("click", openWrongBookModal);
    $("btn-close-wrongbook").addEventListener("click", function () { $("modal-wrongbook").classList.add("hidden"); });

    // Wrong book modal buttons
    $("btn-wb-battle").addEventListener("click", function () {
      var book = window.QuizHelpers.loadGlobalWrongBook();
      startWrongBookBattle(Object.keys(book).map(function (k) { return book[k]; }));
    });
    $("btn-wb-copy").addEventListener("click", function () {
      var book = window.QuizHelpers.loadGlobalWrongBook();
      copyWrongListText(Object.keys(book).map(function (k) { return book[k]; }));
    });
    $("btn-wb-clear").addEventListener("click", function () {
      window.QuizHelpers.clearGlobalWrongBook();
      updateWrongBookBadge();
      openWrongBookModal();
      showToast("已清空錯題本");
    });

    // Firebase sync wizard modal
    $("btn-open-sync-cfg").addEventListener("click", function () {
      var cfg = window.SyncManager.loadFirebaseConfig();
      $("fb-cfg-textarea").value = cfg ? JSON.stringify(cfg, null, 2) : "";
      $("modal-sync-cfg").classList.remove("hidden");
    });
    $("btn-close-sync-cfg").addEventListener("click", function () { $("modal-sync-cfg").classList.add("hidden"); });
    $("btn-fb-save").addEventListener("click", function () {
      var raw = $("fb-cfg-textarea").value.trim();
      if (!raw) return showToast("請貼上 Firebase 設定 JSON");
      try {
        // Support pasting JS object literal with unquoted keys too
        var parsed;
        try { parsed = JSON.parse(raw); }
        catch (e) {
          var normalized = raw
            .replace(/^\s*(?:const|let|var)\s+\w+\s*=\s*/, "")
            .replace(/;\s*$/, "")
            .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
            .replace(/'/g, '"')
            .replace(/,\s*}/g, "}");
          parsed = JSON.parse(normalized);
        }
        if (!parsed.databaseURL) return showToast("缺少 databaseURL 欄位！");
        window.SyncManager.saveFirebaseConfig(parsed);
        updateSyncBadge();
        $("modal-sync-cfg").classList.add("hidden");
        showToast("✅ 已儲存 Firebase 連線設定！現在可進行全班跨手機即時對戰！");
      } catch (err) {
        showToast("JSON 格式有誤，請檢查後重貼");
      }
    });
    $("btn-fb-clear").addEventListener("click", function () {
      window.SyncManager.saveFirebaseConfig(null);
      updateSyncBadge();
      $("modal-sync-cfg").classList.add("hidden");
      showToast("已切換回本機模擬連線模式");
    });

    // Home mode cards
    document.querySelectorAll(".mode-card").forEach(function (card) {
      card.addEventListener("click", function () {
        window.SoundFX.click();
        selectHomeMode(card.dataset.mode);
      });
    });

    // Config changes
    $("cfg-edition").addEventListener("change", function () {
      state.config.edition = this.value;
      populateRoundSelects();
    });
    $("cfg-single-round").addEventListener("change", function () {
      if (this.value) {
        setSingleRound(this.value);
        window.SoundFX.click();
      }
    });
    ["cfg-qtype", "cfg-teams"].forEach(function (id) {
      $(id).addEventListener("change", updatePoolPreview);
    });
    document.querySelectorAll("#exam-range-grid .exam-chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        setExamRange(
          parseInt(chip.dataset.from, 10),
          parseInt(chip.dataset.to, 10),
          chip.dataset.label
        );
        window.SoundFX.click();
      });
    });

    // Launch buttons
    $("btn-launch-game").addEventListener("click", function () {
      if (state.selectedMode === "host") startHostLobby();
      else if (state.selectedMode === "duel") startDuelGame(null);
      else startArenaGame(null);
    });
    $("btn-start-wrong-battle").addEventListener("click", function () {
      var book = window.QuizHelpers.loadGlobalWrongBook();
      startWrongBookBattle(Object.keys(book).map(function (k) { return book[k]; }));
    });

    // Arena controls
    $("btn-auto-paint").addEventListener("click", triggerAutoPaintOne);
    $("btn-arena-finish").addEventListener("click", finishArenaGame);
    $("btn-arena-exit").addEventListener("click", function () { cleanupArena(); switchView("view-home"); });

    // Duel controls
    $("btn-duel-flip").addEventListener("click", function () {
      state.duelFaceToFace = !state.duelFaceToFace;
      $("duel-grid").classList.toggle("face-to-face", state.duelFaceToFace);
      $("btn-duel-flip").classList.toggle("active", state.duelFaceToFace);
      window.SoundFX.click();
      setTimeout(function () { if (state.duelMap) state.duelMap.resize(); }, 80);
      showToast(state.duelFaceToFace ? "🔄 已開啟面對面 180° 模式（適合兩人共放平板對決）" : "已切回左右並排模式");
    });
    $("btn-duel-finish").addEventListener("click", finishDuelGame);
    $("btn-duel-exit").addEventListener("click", function () { cleanupDuel(); switchView("view-home"); });
    document.querySelectorAll("#duel-p1-strat .strat-btn, #duel-p2-strat .strat-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var pIdx = parseInt(btn.dataset.p, 10);
        if (!state.duelPlayers[pIdx]) return;
        state.duelPlayers[pIdx].strategy = btn.dataset.strat;
        var parentId = pIdx === 0 ? "#duel-p1-strat" : "#duel-p2-strat";
        document.querySelectorAll(parentId + " .strat-btn").forEach(function (b) {
          b.classList.toggle("active", b === btn);
        });
        window.SoundFX.click();
      });
    });

    // Host controls
    $("btn-host-copy-link").addEventListener("click", function () {
      var url = buildStudentJoinUrl(state.hostPin);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { showToast("🔗 已複製學生加入連結！"); });
      } else {
        fallbackCopy(url);
      }
    });
    $("btn-host-spawn-demo").addEventListener("click", function () {
      var url = buildStudentJoinUrl(state.hostPin);
      window.open(url, "_blank");
    });
    $("btn-host-cancel").addEventListener("click", function () { cleanupHost(); switchView("view-home"); });
    $("btn-host-start-match").addEventListener("click", startHostMatch);
    $("btn-host-end-now").addEventListener("click", finishHostMatch);

    // Student join controls
    document.querySelectorAll("#join-team-picker .st-team-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.stTeamPick = btn.dataset.team;
        document.querySelectorAll("#join-team-picker .st-team-btn").forEach(function (b) {
          b.classList.toggle("selected", b === btn);
        });
      });
    });
    $("btn-student-join-submit").addEventListener("click", joinRoomAsStudent);
    $("btn-student-leave").addEventListener("click", function () { cleanupStudent(); switchView("view-home"); });
    document.querySelectorAll("#st-strategy-bar .strat-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.stStrategy = btn.dataset.strat;
        document.querySelectorAll("#st-strategy-bar .strat-btn").forEach(function (b) {
          b.classList.toggle("active", b === btn);
        });
        window.SoundFX.click();
      });
    });

    // Results buttons
    $("btn-res-replay").addEventListener("click", function () {
      if (lastReplayFn) lastReplayFn();
      else switchView("view-home");
    });
    $("btn-res-classboard").addEventListener("click", openClassBoardModal);
    $("btn-res-wrong-replay").addEventListener("click", function () {
      startWrongBookBattle(lastSessionWrongItems);
    });
    $("btn-res-home").addEventListener("click", function () { switchView("view-home"); });
    $("btn-copy-session-wrong").addEventListener("click", function () {
      copyWrongListText(lastSessionWrongItems);
    });

    // Keyboard shortcuts:
    // - Solo Arena: 1-4 answer, Space auto-paint
    // - 1v1 Duel: P1 = A/S/D/F, P2 = J/K/L/; (using ev.code so Chinese Zhuyin IME works!)
    var P1_CODES = { KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3 };
    var P2_CODES = { KeyJ: 0, KeyK: 1, KeyL: 2, Semicolon: 3 };
    document.addEventListener("keydown", function (ev) {
      if (ev.target && /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
      if (!$("view-arena").classList.contains("hidden")) {
        if (ev.key >= "1" && ev.key <= "4") {
          handleArenaAnswer(parseInt(ev.key, 10) - 1);
        } else if (ev.code === "Space" && state.arenaCharges > 0) {
          ev.preventDefault();
          triggerAutoPaintOne();
        }
      } else if (!$("view-duel").classList.contains("hidden") && state.duelActive) {
        if (P1_CODES[ev.code] !== undefined) {
          ev.preventDefault();
          handleDuelAnswer(0, P1_CODES[ev.code]);
        } else if (P2_CODES[ev.code] !== undefined) {
          ev.preventDefault();
          handleDuelAnswer(1, P2_CODES[ev.code]);
        }
      }
    });
  }

  function initFromUrl() {
    var qs = new URLSearchParams(window.location.search);
    var joinPin = qs.get("join");
    if (joinPin) {
      selectHomeMode("student");
      $("join-pin-input").value = joinPin.replace(/\D/g, "").slice(0, 6);
      $("join-name-input").focus();
      showToast("已自動帶入遊戲教室代碼 " + joinPin + "，輸入暱稱即可加入！");
    }
  }

  // Boot
  window.addEventListener("DOMContentLoaded", function () {
    $("btn-toggle-sound").textContent = window.SoundFX.isMuted() ? "🔇 音效關" : "🔊 音效開";
    $("btn-toggle-bgm").textContent = window.SoundFX.isBgmMuted() ? "🎵 配樂關" : "🎵 配樂開";
    $("btn-toggle-voice").textContent = window.SoundFX.isVoiceEnabled() ? "🗣️ 播報開" : "🗣️ 播報關";
    try {
      var savedClass = localStorage.getItem("idiom_kingdom_last_class");
      if (savedClass) $("cfg-class-name").value = savedClass;
    } catch (e) {}
    populateRoundSelects();
    selectHomeMode("solo");
    updateSyncBadge();
    updateWrongBookBadge();
    bindAllEvents();
    initFromUrl();
  });
})();
