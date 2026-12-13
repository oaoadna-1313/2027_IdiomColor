// 雙模式即時連線同步引擎：
// 1. Firebase Realtime Database（正式全班跨裝置即時連線）
// 2. 本機多分頁模擬連線（BroadcastChannel + localStorage，免帳號即刻試玩多人模式）
(function () {
  var FB_CONFIG_KEY = "idiom_kingdom_firebase_cfg_v1";
  var LOCAL_ROOM_PREFIX = "idiom_kingdom_local_room_";
  var fbLoaded = false;
  var fbDb = null;

  function genId(prefix) {
    return (prefix || "id") + "_" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function genPin() {
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  function loadFirebaseConfig() {
    // 1. Check URL query/hash param ?fb=base64json (auto-injected by Host QR link)
    try {
      var qs = new URLSearchParams(window.location.search);
      var fbParam = qs.get("fb");
      if (fbParam) {
        var decoded = JSON.parse(decodeURIComponent(escape(atob(fbParam))));
        if (decoded && decoded.databaseURL) return decoded;
      }
    } catch (e) {}
    // 2. Check optional window.FIREBASE_CONFIG file
    if (window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.databaseURL) {
      return window.FIREBASE_CONFIG;
    }
    // 3. Check localStorage
    try {
      var raw = localStorage.getItem(FB_CONFIG_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.databaseURL) return parsed;
      }
    } catch (e) {}
    return null;
  }

  function saveFirebaseConfig(cfg) {
    try {
      if (!cfg) localStorage.removeItem(FB_CONFIG_KEY);
      else localStorage.setItem(FB_CONFIG_KEY, JSON.stringify(cfg));
    } catch (e) {}
    fbDb = null;
  }

  function encodeConfigForUrl(cfg) {
    if (!cfg || !cfg.databaseURL) return "";
    var minimal = {
      apiKey: cfg.apiKey || "",
      authDomain: cfg.authDomain || "",
      databaseURL: cfg.databaseURL,
      projectId: cfg.projectId || ""
    };
    return btoa(unescape(encodeURIComponent(JSON.stringify(minimal))));
  }

  function ensureFirebaseSDK(cfg) {
    return new Promise(function (resolve, reject) {
      if (fbDb) return resolve(fbDb);
      if (!cfg || !cfg.databaseURL) return reject(new Error("尚未設定 Firebase databaseURL"));

      function initApp() {
        try {
          if (!window.firebase) return reject(new Error("Firebase SDK 載入失敗"));
          if (!window.firebase.apps || window.firebase.apps.length === 0) {
            window.firebase.initializeApp(cfg);
          }
          fbDb = window.firebase.database();
          resolve(fbDb);
        } catch (err) {
          reject(err);
        }
      }

      if (window.firebase && window.firebase.database) {
        return initApp();
      }

      function loadScript(src) {
        return new Promise(function (res, rej) {
          var s = document.createElement("script");
          s.src = src;
          s.onload = res;
          s.onerror = function () { rej(new Error("無法載入 " + src)); };
          document.head.appendChild(s);
        });
      }

      if (fbLoaded) return initApp();
      loadScript("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js")
        .then(function () {
          return loadScript("https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js");
        })
        .then(function () {
          fbLoaded = true;
          initApp();
        })
        .catch(reject);
    });
  }

  // ---------------- Local Multi-Tab Adapter ----------------
  function LocalRoomAdapter(pin, role) {
    this.mode = "local";
    this.pin = pin;
    this.role = role;
    this.key = LOCAL_ROOM_PREFIX + pin;
    this.channel = null;
    this.listeners = {};
    this._processedActions = {};
    this._boundStorage = this._onStorage.bind(this);
    this._pollTimer = null;

    if (typeof BroadcastChannel !== "undefined") {
      try {
        this.channel = new BroadcastChannel("idiom_kingdom_" + pin);
        var self = this;
        this.channel.onmessage = function (ev) {
          self._handlePacket(ev.data);
        };
      } catch (e) {}
    }
    window.addEventListener("storage", this._boundStorage);
    // Lightweight fallback poll for file:// where storage/BC may be restricted
    var self2 = this;
    this._pollTimer = setInterval(function () {
      self2._emitSnapshot();
    }, 600);
  }

  LocalRoomAdapter.prototype._readRoom = function () {
    try {
      var raw = localStorage.getItem(this.key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  };

  LocalRoomAdapter.prototype._writeRoom = function (room) {
    try {
      localStorage.setItem(this.key, JSON.stringify(room));
    } catch (e) {}
    if (this.channel) {
      try { this.channel.postMessage({ type: "sync", room: room }); } catch (e) {}
    }
  };

  LocalRoomAdapter.prototype._onStorage = function (ev) {
    if (ev.key === this.key && ev.newValue) {
      try {
        this._handlePacket({ type: "sync", room: JSON.parse(ev.newValue) });
      } catch (e) {}
    }
  };

  LocalRoomAdapter.prototype._handlePacket = function (pkt) {
    if (!pkt || pkt.type !== "sync" || !pkt.room) return;
    this._dispatchRoom(pkt.room);
  };

  LocalRoomAdapter.prototype._emitSnapshot = function () {
    var room = this._readRoom();
    if (room) this._dispatchRoom(room);
  };

  LocalRoomAdapter.prototype._dispatchRoom = function (room) {
    if (this.listeners.meta && room.meta) this.listeners.meta(room.meta);
    if (this.listeners.players && room.players) this.listeners.players(room.players);
    if (this.listeners.summary && room.summary) this.listeners.summary(room.summary);
    if (this.listeners.action && room.actions) {
      var self = this;
      Object.keys(room.actions).forEach(function (aid) {
        if (!self._processedActions[aid]) {
          self._processedActions[aid] = true;
          self.listeners.action(aid, room.actions[aid]);
        }
      });
    }
  };

  LocalRoomAdapter.prototype.on = function (evt, cb) {
    this.listeners[evt] = cb;
    this._emitSnapshot();
  };

  LocalRoomAdapter.prototype.createRoom = function (meta) {
    var room = {
      meta: meta,
      players: {},
      actions: {},
      summary: { teams: [], feed: [], totalTiles: 0 }
    };
    this._writeRoom(room);
    return Promise.resolve(this.pin);
  };

  LocalRoomAdapter.prototype.checkRoomExists = function () {
    var room = this._readRoom();
    return Promise.resolve(room ? room.meta : null);
  };

  LocalRoomAdapter.prototype.updateMeta = function (patch) {
    var room = this._readRoom() || { meta: {}, players: {}, actions: {}, summary: {} };
    Object.keys(patch).forEach(function (k) { room.meta[k] = patch[k]; });
    this._writeRoom(room);
    return Promise.resolve();
  };

  LocalRoomAdapter.prototype.updateSummary = function (summary) {
    var room = this._readRoom();
    if (!room) return Promise.resolve();
    room.summary = summary;
    this._writeRoom(room);
    return Promise.resolve();
  };

  LocalRoomAdapter.prototype.joinPlayer = function (player) {
    var room = this._readRoom();
    if (!room) return Promise.reject(new Error("找不到此遊戲教室代碼（請確認老師已開啟遊戲教室）"));
    room.players[player.id] = player;
    this._writeRoom(room);
    return Promise.resolve(room.meta);
  };

  LocalRoomAdapter.prototype.updatePlayer = function (playerId, patch) {
    var room = this._readRoom();
    if (!room || !room.players[playerId]) return Promise.resolve();
    Object.keys(patch).forEach(function (k) { room.players[playerId][k] = patch[k]; });
    this._writeRoom(room);
    return Promise.resolve();
  };

  LocalRoomAdapter.prototype.pushAction = function (action) {
    var room = this._readRoom();
    if (!room) return Promise.resolve();
    var aid = genId("act");
    room.actions[aid] = action;
    this._writeRoom(room);
    return Promise.resolve(aid);
  };

  LocalRoomAdapter.prototype.destroy = function () {
    window.removeEventListener("storage", this._boundStorage);
    if (this._pollTimer) clearInterval(this._pollTimer);
    if (this.channel) {
      try { this.channel.close(); } catch (e) {}
    }
  };

  // ---------------- Firebase Realtime Database Adapter ----------------
  function FirebaseRoomAdapter(pin, role, db) {
    this.mode = "firebase";
    this.pin = pin;
    this.role = role;
    this.db = db;
    this.rootRef = db.ref("idiom_kingdom_rooms/" + pin);
    this._refs = [];
  }

  FirebaseRoomAdapter.prototype.on = function (evt, cb) {
    var ref, fn;
    if (evt === "meta") {
      ref = this.rootRef.child("meta");
      fn = function (snap) { var v = snap.val(); if (v) cb(v); };
      ref.on("value", fn);
      this._refs.push({ ref: ref, type: "value", fn: fn });
    } else if (evt === "players") {
      ref = this.rootRef.child("players");
      fn = function (snap) { cb(snap.val() || {}); };
      ref.on("value", fn);
      this._refs.push({ ref: ref, type: "value", fn: fn });
    } else if (evt === "summary") {
      ref = this.rootRef.child("summary");
      fn = function (snap) { var v = snap.val(); if (v) cb(v); };
      ref.on("value", fn);
      this._refs.push({ ref: ref, type: "value", fn: fn });
    } else if (evt === "action") {
      ref = this.rootRef.child("actions");
      fn = function (snap) { var v = snap.val(); if (v) cb(snap.key, v); };
      ref.on("child_added", fn);
      this._refs.push({ ref: ref, type: "child_added", fn: fn });
    }
  };

  FirebaseRoomAdapter.prototype.createRoom = function (meta) {
    return this.rootRef.set({
      meta: meta,
      players: {},
      summary: { teams: [], feed: [], totalTiles: 0 }
    }).then(function () { return meta.pin; });
  };

  FirebaseRoomAdapter.prototype.checkRoomExists = function () {
    return this.rootRef.child("meta").once("value").then(function (snap) {
      return snap.val();
    });
  };

  FirebaseRoomAdapter.prototype.updateMeta = function (patch) {
    return this.rootRef.child("meta").update(patch);
  };

  FirebaseRoomAdapter.prototype.updateSummary = function (summary) {
    return this.rootRef.child("summary").set(summary);
  };

  FirebaseRoomAdapter.prototype.joinPlayer = function (player) {
    var self = this;
    return this.checkRoomExists().then(function (meta) {
      if (!meta) throw new Error("找不到此遊戲教室代碼，請確認老師是否已開啟遊戲教室");
      return self.rootRef.child("players/" + player.id).set(player).then(function () {
        return meta;
      });
    });
  };

  FirebaseRoomAdapter.prototype.updatePlayer = function (playerId, patch) {
    return this.rootRef.child("players/" + playerId).update(patch);
  };

  FirebaseRoomAdapter.prototype.pushAction = function (action) {
    return this.rootRef.child("actions").push(action).then(function (ref) { return ref.key; });
  };

  FirebaseRoomAdapter.prototype.destroy = function () {
    this._refs.forEach(function (item) {
      try { item.ref.off(item.type, item.fn); } catch (e) {}
    });
    this._refs = [];
  };

  // ---------------- Class Leaderboard Store (Local + Optional Firebase) ----------------
  var CLASS_BOARD_KEY = "idiom_kingdom_class_board_v2";

  function loadLocalClassBoard() {
    try {
      var raw = localStorage.getItem(CLASS_BOARD_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveLocalClassBoard(list) {
    try {
      localStorage.setItem(CLASS_BOARD_KEY, JSON.stringify(list.slice(0, 200)));
    } catch (e) {}
  }

  function recordClassResult(entry) {
    var rec = Object.assign({
      id: genId("cb"),
      createdAt: Date.now()
    }, entry);

    var local = loadLocalClassBoard();
    local.unshift(rec);
    saveLocalClassBoard(local);

    var cfg = loadFirebaseConfig();
    if (cfg && cfg.databaseURL) {
      return ensureFirebaseSDK(cfg).then(function (db) {
        return db.ref("idiom_kingdom_leaderboard/" + rec.id).set(rec).then(function () { return rec; });
      }).catch(function () { return rec; });
    }
    return Promise.resolve(rec);
  }

  function fetchClassLeaderboard() {
    var local = loadLocalClassBoard();
    var cfg = loadFirebaseConfig();
    if (cfg && cfg.databaseURL) {
      return ensureFirebaseSDK(cfg).then(function (db) {
        return db.ref("idiom_kingdom_leaderboard").limitToLast(150).once("value").then(function (snap) {
          var val = snap.val() || {};
          var remote = Object.keys(val).map(function (k) { return val[k]; });
          // Merge remote + local deduplicated by id
          var byId = {};
          remote.concat(local).forEach(function (it) {
            if (it && it.id) byId[it.id] = it;
          });
          var merged = Object.keys(byId).map(function (k) { return byId[k]; });
          merged.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
          return { source: "cloud", items: merged };
        });
      }).catch(function () {
        return { source: "local", items: local };
      });
    }
    return Promise.resolve({ source: "local", items: local });
  }

  function clearLocalClassBoard() {
    saveLocalClassBoard([]);
  }

  function deleteClassRecord(id) {
    if (!id) return Promise.resolve();
    var local = loadLocalClassBoard().filter(function (r) { return r && r.id !== id; });
    saveLocalClassBoard(local);
    var cfg = loadFirebaseConfig();
    if (cfg && cfg.databaseURL) {
      return ensureFirebaseSDK(cfg).then(function (db) {
        return db.ref("idiom_kingdom_leaderboard/" + id).remove();
      }).catch(function () {});
    }
    return Promise.resolve();
  }

  function clearAllClassBoard() {
    saveLocalClassBoard([]);
    try { localStorage.removeItem("idiom_kingdom_class_board_v1"); } catch (e) {}
    var cfg = loadFirebaseConfig();
    if (cfg && cfg.databaseURL) {
      return ensureFirebaseSDK(cfg).then(function (db) {
        return db.ref("idiom_kingdom_leaderboard").remove();
      }).catch(function () {});
    }
    return Promise.resolve();
  }

  window.SyncManager = {
    genId: genId,
    genPin: genPin,
    loadFirebaseConfig: loadFirebaseConfig,
    saveFirebaseConfig: saveFirebaseConfig,
    encodeConfigForUrl: encodeConfigForUrl,
    hasFirebase: function () {
      return !!loadFirebaseConfig();
    },
    connect: function (pin, role, preferMode) {
      var cfg = loadFirebaseConfig();
      var useFb = preferMode === "firebase" || (preferMode !== "local" && !!cfg);
      if (useFb && cfg) {
        return ensureFirebaseSDK(cfg).then(function (db) {
          return new FirebaseRoomAdapter(pin, role, db);
        });
      }
      return Promise.resolve(new LocalRoomAdapter(pin, role));
    },
    recordClassResult: recordClassResult,
    fetchClassLeaderboard: fetchClassLeaderboard,
    clearLocalClassBoard: clearLocalClassBoard,
    deleteClassRecord: deleteClassRecord,
    clearAllClassBoard: clearAllClassBoard
  };
})();
