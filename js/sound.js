// 進階 Web Audio API 遊戲音效、動態節奏 BGM 與中文語音播報引擎（零外部音檔依賴）
(function () {
  var ctx = null;
  var sfxMuted = false;
  var bgmMuted = false;
  var voiceEnabled = true;

  var bgmTimer = null;
  var bgmPlaying = false;
  var bgmUrgent = false;
  var bgmStep = 0;

  try {
    sfxMuted = localStorage.getItem("idiom_kingdom_muted") === "1";
    bgmMuted = localStorage.getItem("idiom_kingdom_bgm_muted") === "1";
    var vPref = localStorage.getItem("idiom_kingdom_voice");
    if (vPref !== null) voiceEnabled = vPref === "1";
  } catch (e) {}

  function ensureCtx() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function playTone(freq, duration, type, volume, delay, ignoreSfxMute) {
    if (!ignoreSfxMute && sfxMuted) return;
    var c = ensureCtx();
    if (!c) return;
    var now = c.currentTime + (delay || 0);
    var osc = c.createOscillator();
    var gain = c.createGain();
    osc.type = type || "triangle";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume || 0.14, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  function playNoiseHat(volume) {
    var c = ensureCtx();
    if (!c) return;
    var bufferSize = Math.floor(c.sampleRate * 0.03);
    var buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.3));
    }
    var src = c.createBufferSource();
    src.buffer = buffer;
    var filter = c.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 6000;
    var gain = c.createGain();
    gain.gain.value = volume || 0.035;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    src.start();
  }

  // Upbeat Kahoot-inspired bouncy quiz groove (C major / G / Am / F progression)
  var BASS_PATTERN = [
    130.81, 0, 196.00, 0, 130.81, 0, 196.00, 164.81,
    146.83, 0, 220.00, 0, 196.00, 0, 146.83, 196.00,
    220.00, 0, 164.81, 0, 220.00, 0, 196.00, 164.81,
    174.61, 0, 220.00, 0, 196.00, 196.00, 246.94, 0
  ];
  var LEAD_PATTERN = [
    523.25, 0, 659.25, 783.99, 0, 659.25, 587.33, 659.25,
    587.33, 0, 659.25, 783.99, 880.00, 0, 783.99, 0,
    880.00, 0, 783.99, 659.25, 0, 523.25, 587.33, 659.25,
    698.46, 0, 659.25, 587.33, 783.99, 0, 987.77, 0
  ];

  function scheduleBgmStep() {
    if (!bgmPlaying || bgmMuted) return;
    var idx = bgmStep % BASS_PATTERN.length;
    var bass = BASS_PATTERN[idx];
    var lead = LEAD_PATTERN[idx];
    var pitchBoost = bgmUrgent ? 1.12246 : 1.0; // +2 semitones in Golden Rush!

    if (bass > 0) {
      playTone(bass * pitchBoost, 0.14, "triangle", 0.055, 0, true);
    }
    if (lead > 0) {
      playTone(lead * pitchBoost, 0.11, "sine", 0.042, 0, true);
    }
    if (bgmUrgent || idx % 2 === 1) {
      playNoiseHat(bgmUrgent ? 0.032 : 0.018);
    }
    bgmStep++;
    var stepMs = bgmUrgent ? 155 : 210;
    bgmTimer = setTimeout(scheduleBgmStep, stepMs);
  }

  function speakText(text) {
    if (!voiceEnabled || !text || typeof window.speechSynthesis === "undefined") return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "zh-TW";
      u.rate = 1.15;
      u.pitch = 1.05;
      u.volume = 0.9;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  window.SoundFX = {
    isMuted: function () { return sfxMuted; },
    isBgmMuted: function () { return bgmMuted; },
    isVoiceEnabled: function () { return voiceEnabled; },

    toggleMute: function () {
      sfxMuted = !sfxMuted;
      try { localStorage.setItem("idiom_kingdom_muted", sfxMuted ? "1" : "0"); } catch (e) {}
      if (!sfxMuted) this.click();
      return sfxMuted;
    },
    toggleBgm: function () {
      bgmMuted = !bgmMuted;
      try { localStorage.setItem("idiom_kingdom_bgm_muted", bgmMuted ? "1" : "0"); } catch (e) {}
      if (bgmMuted) {
        if (bgmTimer) { clearTimeout(bgmTimer); bgmTimer = null; }
      } else if (bgmPlaying) {
        if (bgmTimer) clearTimeout(bgmTimer);
        scheduleBgmStep();
      }
      return bgmMuted;
    },
    toggleVoice: function () {
      voiceEnabled = !voiceEnabled;
      try { localStorage.setItem("idiom_kingdom_voice", voiceEnabled ? "1" : "0"); } catch (e) {}
      if (!voiceEnabled && typeof window.speechSynthesis !== "undefined") {
        try { window.speechSynthesis.cancel(); } catch (e) {}
      } else if (voiceEnabled) {
        speakText("語音播報已開啟");
      }
      return voiceEnabled;
    },

    startBgm: function () {
      this.stopBgm();
      bgmPlaying = true;
      bgmUrgent = false;
      bgmStep = 0;
      if (!bgmMuted) {
        ensureCtx();
        scheduleBgmStep();
      }
    },
    setBgmUrgent: function (urgent) {
      bgmUrgent = !!urgent;
    },
    stopBgm: function () {
      bgmPlaying = false;
      bgmUrgent = false;
      if (bgmTimer) {
        clearTimeout(bgmTimer);
        bgmTimer = null;
      }
    },

    speak: speakText,

    click: function () {
      playTone(540, 0.06, "sine", 0.08, 0);
    },
    countdownBeep: function (n) {
      if (n > 0) {
        playTone(n === 1 ? 784 : 587.33, 0.16, "triangle", 0.16, 0);
      } else {
        // GO!
        playTone(523.25, 0.12, "triangle", 0.16, 0);
        playTone(659.25, 0.12, "triangle", 0.16, 0.07);
        playTone(783.99, 0.14, "triangle", 0.17, 0.14);
        playTone(1046.5, 0.34, "sine", 0.18, 0.21);
      }
    },
    correct: function (combo) {
      var boost = Math.min(combo || 1, 8) * 28;
      playTone(523.25 + boost, 0.11, "triangle", 0.14, 0);
      playTone(659.25 + boost, 0.13, "triangle", 0.15, 0.07);
      if ((combo || 1) >= 3) {
        playTone(783.99 + boost, 0.18, "sine", 0.16, 0.14);
      }
      if ((combo || 1) === 5) {
        this.fever();
      }
    },
    wrong: function () {
      playTone(230, 0.14, "sawtooth", 0.09, 0);
      playTone(175, 0.22, "sawtooth", 0.09, 0.11);
    },
    timeout: function () {
      playTone(310, 0.12, "square", 0.08, 0);
      playTone(220, 0.24, "square", 0.08, 0.11);
    },
    paint: function (isCapture) {
      if (isCapture) {
        // Capture horn fanfare
        playTone(392, 0.09, "sawtooth", 0.08, 0);
        playTone(587.33, 0.12, "triangle", 0.13, 0.06);
        playTone(783.99, 0.18, "sine", 0.14, 0.13);
      } else {
        playTone(420, 0.08, "sine", 0.11, 0);
        playTone(620, 0.11, "triangle", 0.11, 0.05);
      }
    },
    shield: function () {
      playTone(392, 0.1, "triangle", 0.12, 0);
      playTone(587.33, 0.18, "sine", 0.12, 0.07);
    },
    fever: function () {
      var notes = [440, 554.37, 659.25, 880, 1108.73];
      notes.forEach(function (f, i) {
        playTone(f, 0.14, "triangle", 0.15, i * 0.06);
      });
    },
    tick: function (urgent) {
      playTone(urgent ? 940 : 680, 0.055, "sine", urgent ? 0.12 : 0.065, 0);
    },
    victory: function () {
      this.stopBgm();
      var notes = [523.25, 659.25, 783.99, 659.25, 1046.5];
      var delays = [0, 0.1, 0.2, 0.32, 0.42];
      notes.forEach(function (f, i) {
        playTone(f, i === 4 ? 0.55 : 0.13, "triangle", 0.16, delays[i]);
      });
    },
    start: function () {
      playTone(440, 0.1, "triangle", 0.12, 0);
      playTone(554.37, 0.1, "triangle", 0.12, 0.09);
      playTone(659.25, 0.2, "triangle", 0.15, 0.18);
    }
  };
})();
