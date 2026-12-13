// 六角形領土塗色王國地圖引擎（Kahoot Color Kingdoms 風格高清 Canvas）
(function () {
  var TEAMS = [
    {
      id: 0,
      name: "紅炎王國",
      short: "紅炎",
      icon: "🔥",
      color: "#e63946",
      dark: "#a4161a",
      light: "#ff758f",
      soft: "rgba(230,57,70,0.22)"
    },
    {
      id: 1,
      name: "藍海王國",
      short: "藍海",
      icon: "🌊",
      color: "#1d7afc",
      dark: "#0b4db3",
      light: "#69a8ff",
      soft: "rgba(29,122,252,0.22)"
    },
    {
      id: 2,
      name: "翠林王國",
      short: "翠林",
      icon: "🌿",
      color: "#1ea866",
      dark: "#0f6e40",
      light: "#5ee09e",
      soft: "rgba(30,168,102,0.22)"
    },
    {
      id: 3,
      name: "金陽王國",
      short: "金陽",
      icon: "⚡",
      color: "#f2a900",
      dark: "#b57400",
      light: "#ffd452",
      soft: "rgba(242,169,0,0.22)"
    }
  ];

  var HEX_DIRS = [
    [1, 0], [1, -1], [0, -1],
    [-1, 0], [-1, 1], [0, 1]
  ];

  function hexKey(q, r) { return q + "," + r; }

  function drawRoundRect(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function HexMapEngine(canvas, options) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.radius = (options && options.radius) || 4; // 3->37, 4->61, 5->91
    this.teamCount = (options && options.teamCount) || 2;
    this.onTileClick = (options && options.onTileClick) || null;
    this.tiles = [];
    this.tileMap = {};
    this.floatingTexts = [];
    this.particles = [];
    this.hoveredKey = null;
    this.activeTeamId = 0;
    this.canInteract = false;
    this.hexSize = 30;
    this.centerX = 0;
    this.centerY = 0;
    this._raf = null;
    this._lastTime = 0;
    this._wavePhase = 0;
    this._boundResize = this.resize.bind(this);
    this._boundMove = this._onPointerMove.bind(this);
    this._boundClick = this._onPointerClick.bind(this);
    this._boundLeave = this._onPointerLeave.bind(this);

    this.initMap(this.radius, this.teamCount);
    this._bindEvents();
    this.resize();
    this.startLoop();
  }

  HexMapEngine.TEAMS = TEAMS;

  HexMapEngine.prototype._bindEvents = function () {
    window.addEventListener("resize", this._boundResize);
    this.canvas.addEventListener("mousemove", this._boundMove);
    this.canvas.addEventListener("click", this._boundClick);
    this.canvas.addEventListener("mouseleave", this._boundLeave);
  };

  HexMapEngine.prototype.destroy = function () {
    if (this._raf) cancelAnimationFrame(this._raf);
    window.removeEventListener("resize", this._boundResize);
    this.canvas.removeEventListener("mousemove", this._boundMove);
    this.canvas.removeEventListener("click", this._boundClick);
    this.canvas.removeEventListener("mouseleave", this._boundLeave);
  };

  HexMapEngine.prototype.initMap = function (radius, teamCount) {
    this.radius = radius || 4;
    this.teamCount = Math.max(2, Math.min(4, teamCount || 2));
    this.tiles = [];
    this.tileMap = {};
    this.floatingTexts = [];
    this.particles = [];

    var R = this.radius;
    for (var q = -R; q <= R; q++) {
      var r1 = Math.max(-R, -q - R);
      var r2 = Math.min(R, -q + R);
      for (var r = r1; r <= r2; r++) {
        var tile = {
          q: q,
          r: r,
          key: hexKey(q, r),
          owner: null,
          shield: 0,
          isBase: false,
          bonus: false,
          lastPlayer: "",
          lastPaintAt: 0,
          anim: 0, // 0..1 pop animation
          terrainSeed: Math.abs((q * 31 + r * 17) % 5)
        };
        this.tiles.push(tile);
        this.tileMap[tile.key] = tile;
      }
    }

    // Place starting castles symmetrically
    var baseCoords;
    var b = Math.max(2, R - 1);
    if (this.teamCount === 2) {
      baseCoords = [[-b, Math.floor(b / 2)], [b, -Math.floor(b / 2)]];
    } else if (this.teamCount === 3) {
      baseCoords = [[0, -b], [-b, b], [b, 0]];
    } else {
      baseCoords = [[-b, 0], [b, 0], [0, -b], [0, b]];
    }

    for (var t = 0; t < this.teamCount; t++) {
      var bc = baseCoords[t];
      var baseTile = this.tileMap[hexKey(bc[0], bc[1])];
      if (!baseTile) baseTile = this.tiles[t];
      baseTile.owner = t;
      baseTile.isBase = true;
      baseTile.shield = 1;
      baseTile.lastPlayer = TEAMS[t].short + "城堡";
    }

    // Place bonus golden star tiles near the center / mid-ring
    var bonusCandidates = [[0, 0]];
    if (R >= 4) {
      bonusCandidates.push([0, -2], [0, 2], [-2, 1], [2, -1]);
    } else {
      bonusCandidates.push([-1, 1], [1, -1]);
    }
    bonusCandidates.forEach(function (coord) {
      var tile = this.tileMap[hexKey(coord[0], coord[1])];
      if (tile && tile.owner === null) {
        tile.bonus = true;
      }
    }, this);

    this.resize();
  };

  HexMapEngine.prototype.exportState = function () {
    var map = {};
    this.tiles.forEach(function (t) {
      if (t.owner !== null || t.shield > 0 || t.bonus) {
        map[t.key] = {
          o: t.owner,
          s: t.shield,
          b: t.isBase ? 1 : 0,
          g: t.bonus ? 1 : 0,
          p: t.lastPlayer || ""
        };
      }
    });
    return {
      radius: this.radius,
      teamCount: this.teamCount,
      tiles: map
    };
  };

  HexMapEngine.prototype.importState = function (state) {
    if (!state) return;
    if (state.radius !== this.radius || state.teamCount !== this.teamCount) {
      this.initMap(state.radius, state.teamCount);
    }
    var map = state.tiles || {};
    this.tiles.forEach(function (t) {
      var prevOwner = t.owner;
      var d = map[t.key];
      if (d) {
        t.owner = (d.o === undefined || d.o === null) ? null : d.o;
        t.shield = d.s || 0;
        t.isBase = !!d.b;
        t.bonus = !!d.g;
        t.lastPlayer = d.p || "";
        if (prevOwner !== t.owner && t.owner !== null) {
          t.anim = 1;
        }
      } else {
        t.owner = null;
        t.shield = 0;
        t.isBase = false;
        t.bonus = false;
        t.lastPlayer = "";
      }
    });
  };

  HexMapEngine.prototype.getNeighbors = function (tile) {
    var out = [];
    for (var i = 0; i < HEX_DIRS.length; i++) {
      var nb = this.tileMap[hexKey(tile.q + HEX_DIRS[i][0], tile.r + HEX_DIRS[i][1])];
      if (nb) out.push(nb);
    }
    return out;
  };

  HexMapEngine.prototype.getValidTargets = function (teamId) {
    var owned = this.tiles.filter(function (t) { return t.owner === teamId; });
    var validSet = {};
    if (owned.length === 0) {
      // Allow claiming any non-base tile if wiped out
      this.tiles.forEach(function (t) {
        if (!t.isBase) validSet[t.key] = { tile: t, action: "claim" };
      });
      return validSet;
    }

    owned.forEach(function (t) {
      var nbs = this.getNeighbors(t);
      var hasEnemyNeighbor = false;
      nbs.forEach(function (nb) {
        if (nb.owner === null) {
          validSet[nb.key] = { tile: nb, action: "expand" };
        } else if (nb.owner !== teamId && !nb.isBase) {
          validSet[nb.key] = { tile: nb, action: nb.shield > 0 ? "break_shield" : "capture" };
          hasEnemyNeighbor = true;
        }
      });
      // Can also reinforce own unshielded frontier tile
      if (!t.isBase && t.shield === 0 && hasEnemyNeighbor) {
        validSet[t.key] = { tile: t, action: "shield" };
      }
    }, this);

    // If completely boxed in (rare), allow shielding any own unshielded tile
    if (Object.keys(validSet).length === 0) {
      owned.forEach(function (t) {
        if (t.shield === 0) validSet[t.key] = { tile: t, action: "shield" };
      });
    }
    return validSet;
  };

  HexMapEngine.prototype.pickSmartTarget = function (teamId, preference) {
    // preference: 'auto' | 'expand' | 'attack' | 'shield'
    var valid = this.getValidTargets(teamId);
    var entries = Object.keys(valid).map(function (k) { return valid[k]; });
    if (entries.length === 0) return null;

    var pref = preference || "auto";
    function scoreEntry(e) {
      var s = Math.random() * 6;
      var t = e.tile;
      // Center proximity bias
      var distCenter = (Math.abs(t.q) + Math.abs(t.r) + Math.abs(t.q + t.r)) / 2;
      s += Math.max(0, 6 - distCenter) * 1.4;
      if (t.bonus) s += 26;

      if (pref === "attack") {
        if (e.action === "capture") s += 35;
        else if (e.action === "break_shield") s += 24;
        else if (e.action === "expand") s += 12;
      } else if (pref === "shield") {
        if (e.action === "shield") s += 40;
        else if (e.action === "expand") s += 10;
      } else if (pref === "expand") {
        if (e.action === "expand") s += 32;
        else if (e.action === "capture") s += 18;
      } else {
        // balanced auto
        if (e.action === "expand") s += 22;
        else if (e.action === "capture") s += 24;
        else if (e.action === "break_shield") s += 15;
        else if (e.action === "shield") s += 4;
      }
      return s;
    }

    entries.sort(function (a, b) { return scoreEntry(b) - scoreEntry(a); });
    return entries[0];
  };

  HexMapEngine.prototype.applyAction = function (teamId, key, playerName) {
    var valid = this.getValidTargets(teamId);
    var entry = valid[key];
    if (!entry) return null;

    var tile = entry.tile;
    var action = entry.action;
    var team = TEAMS[teamId];
    var bonusEarned = false;
    var msg = "";

    if (action === "shield") {
      tile.shield = 1;
      tile.lastPlayer = playerName || team.short;
      tile.lastPaintAt = Date.now();
      tile.anim = 1;
      msg = "🛡️ 築起護盾";
    } else if (action === "break_shield") {
      tile.shield = 0;
      tile.anim = 1;
      msg = "💥 擊破敵方護盾";
    } else {
      var wasEnemy = tile.owner !== null && tile.owner !== teamId;
      tile.owner = teamId;
      tile.shield = 0;
      tile.lastPlayer = playerName || team.short;
      tile.lastPaintAt = Date.now();
      tile.anim = 1;
      if (tile.bonus) {
        tile.bonus = false;
        bonusEarned = true;
        msg = "⭐ 寶藏加成 +1塗色!";
      } else {
        msg = wasEnemy ? "⚔️ 奪取敵軍領土!" : "🎨 佔領新領土!";
      }
    }

    var pos = this.hexToPixel(tile.q, tile.r);
    this._spawnParticles(pos.x, pos.y, team.color, action === "capture" || bonusEarned ? 18 : 11);
    this.floatingTexts.push({
      x: pos.x,
      y: pos.y - 8,
      text: msg,
      color: bonusEarned ? "#ffcf33" : "#ffffff",
      bg: team.dark,
      life: 1.0
    });

    return {
      tile: tile,
      action: action,
      bonusEarned: bonusEarned,
      message: msg
    };
  };

  HexMapEngine.prototype.getTeamStats = function () {
    var total = this.tiles.length;
    var counts = [];
    for (var i = 0; i < this.teamCount; i++) counts.push(0);
    var neutral = 0;
    this.tiles.forEach(function (t) {
      if (t.owner !== null && t.owner < counts.length) counts[t.owner]++;
      else neutral++;
    });
    return {
      total: total,
      neutral: neutral,
      teams: counts.map(function (c, idx) {
        return {
          id: idx,
          name: TEAMS[idx].name,
          short: TEAMS[idx].short,
          icon: TEAMS[idx].icon,
          color: TEAMS[idx].color,
          dark: TEAMS[idx].dark,
          count: c,
          percent: Math.round((c / total) * 100)
        };
      })
    };
  };

  HexMapEngine.prototype._spawnParticles = function (x, y, color, count) {
    for (var i = 0; i < count; i++) {
      var angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      var speed = 45 + Math.random() * 95;
      this.particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 3 + Math.random() * 3.5,
        color: i % 3 === 0 ? "#ffffff" : color,
        life: 1.0
      });
    }
  };

  HexMapEngine.prototype.resize = function () {
    if (!this.canvas || !this.canvas.parentElement) return;
    var rect = this.canvas.parentElement.getBoundingClientRect();
    var w = Math.max(280, Math.floor(rect.width));
    var h = Math.max(260, Math.floor(rect.height));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = w + "px";
    this.canvas.style.height = h + "px";
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.viewW = w;
    this.viewH = h;
    this.centerX = w / 2;
    this.centerY = h / 2;

    // Fit pointy-top hex grid comfortably inside container
    var R = this.radius;
    var colsSpan = (2 * R + 1) * Math.sqrt(3);
    var rowsSpan = (2 * R) * 1.5 + 2;
    var padX = 28;
    var padY = 26;
    var sizeX = (w - padX * 2) / colsSpan;
    var sizeY = (h - padY * 2) / rowsSpan;
    this.hexSize = Math.max(14, Math.min(sizeX, sizeY, 46));
  };

  HexMapEngine.prototype.hexToPixel = function (q, r) {
    var s = this.hexSize;
    var x = s * Math.sqrt(3) * (q + r / 2);
    var y = s * (3 / 2) * r;
    return { x: this.centerX + x, y: this.centerY + y };
  };

  HexMapEngine.prototype.pixelToHex = function (px, py) {
    var s = this.hexSize;
    var x = px - this.centerX;
    var y = py - this.centerY;
    var q = (Math.sqrt(3) / 3 * x - 1 / 3 * y) / s;
    var r = (2 / 3 * y) / s;
    return this._cubeRound(q, r, -q - r);
  };

  HexMapEngine.prototype._cubeRound = function (fq, fr, fs) {
    var q = Math.round(fq);
    var r = Math.round(fr);
    var s = Math.round(fs);
    var qDiff = Math.abs(q - fq);
    var rDiff = Math.abs(r - fr);
    var sDiff = Math.abs(s - fs);
    if (qDiff > rDiff && qDiff > sDiff) q = -r - s;
    else if (rDiff > sDiff) r = -q - s;
    return { q: q, r: r };
  };

  HexMapEngine.prototype._getPointerPos = function (evt) {
    var rect = this.canvas.getBoundingClientRect();
    return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
  };

  HexMapEngine.prototype._onPointerMove = function (evt) {
    var p = this._getPointerPos(evt);
    var h = this.pixelToHex(p.x, p.y);
    var key = hexKey(h.q, h.r);
    this.hoveredKey = this.tileMap[key] ? key : null;
    if (this.canInteract && this.hoveredKey) {
      var valid = this.getValidTargets(this.activeTeamId);
      this.canvas.style.cursor = valid[this.hoveredKey] ? "pointer" : "default";
    } else {
      this.canvas.style.cursor = "default";
    }
  };

  HexMapEngine.prototype._onPointerLeave = function () {
    this.hoveredKey = null;
    this.canvas.style.cursor = "default";
  };

  HexMapEngine.prototype._onPointerClick = function (evt) {
    if (!this.canInteract || !this.onTileClick) return;
    var p = this._getPointerPos(evt);
    var h = this.pixelToHex(p.x, p.y);
    var key = hexKey(h.q, h.r);
    if (this.tileMap[key]) {
      this.onTileClick(key, this.tileMap[key]);
    }
  };

  HexMapEngine.prototype.startLoop = function () {
    var self = this;
    function frame(ts) {
      var dt = Math.min(0.05, (ts - (self._lastTime || ts)) / 1000);
      self._lastTime = ts;
      self._update(dt);
      self._draw();
      self._raf = requestAnimationFrame(frame);
    }
    this._raf = requestAnimationFrame(frame);
  };

  HexMapEngine.prototype._update = function (dt) {
    this._wavePhase += dt * 1.6;
    for (var i = 0; i < this.tiles.length; i++) {
      if (this.tiles[i].anim > 0) {
        this.tiles[i].anim = Math.max(0, this.tiles[i].anim - dt * 2.6);
      }
    }
    for (var j = this.particles.length - 1; j >= 0; j--) {
      var pt = this.particles[j];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.life -= dt * 1.8;
      if (pt.life <= 0) this.particles.splice(j, 1);
    }
    for (var k = this.floatingTexts.length - 1; k >= 0; k--) {
      var ft = this.floatingTexts[k];
      ft.y -= dt * 36;
      ft.life -= dt * 0.9;
      if (ft.life <= 0) this.floatingTexts.splice(k, 1);
    }
  };

  HexMapEngine.prototype._traceHex = function (ctx, cx, cy, size) {
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var angle = (Math.PI / 180) * (60 * i - 30);
      var x = cx + size * Math.cos(angle);
      var y = cy + size * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  HexMapEngine.prototype._draw = function () {
    var ctx = this.ctx;
    var w = this.viewW;
    var h = this.viewH;
    if (!w || !h) return;

    // 1. Vibrant Ocean / Archipelago Background (Kahoot Color Kingdoms vibe + 航道主題)
    var seaGrad = ctx.createRadialGradient(w * 0.5, h * 0.48, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    seaGrad.addColorStop(0, "#1d9ad6");
    seaGrad.addColorStop(0.65, "#1175b5");
    seaGrad.addColorStop(1, "#0b4f85");
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle ocean ripple arcs
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.lineWidth = 2;
    var islandR = this.hexSize * (this.radius * 1.78 + 1.45);
    for (var ring = 0; ring < 2; ring++) {
      var rr = islandR + 10 + ring * 18 + Math.sin(this._wavePhase + ring) * 4;
      ctx.beginPath();
      ctx.ellipse(this.centerX, this.centerY, rr * 1.07, rr * 0.96, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 2. Lush Meadow Island Base Plate
    ctx.beginPath();
    ctx.ellipse(this.centerX, this.centerY + 6, islandR * 1.03, islandR * 0.92, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#c9b37e"; // sandy beach rim
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(this.centerX, this.centerY, islandR * 0.99, islandR * 0.88, 0, 0, Math.PI * 2);
    var grassGrad = ctx.createRadialGradient(this.centerX, this.centerY - 20, 20, this.centerX, this.centerY, islandR);
    grassGrad.addColorStop(0, "#9be05b");
    grassGrad.addColorStop(1, "#6ec23d");
    ctx.fillStyle = grassGrad;
    ctx.fill();
    ctx.restore();

    var validTargets = this.canInteract ? this.getValidTargets(this.activeTeamId) : {};
    var pulse = 0.5 + 0.5 * Math.sin(this._wavePhase * 3.5);
    var s = this.hexSize;

    // 3. Draw Hex Tiles
    for (var i = 0; i < this.tiles.length; i++) {
      var tile = this.tiles[i];
      var pos = this.hexToPixel(tile.q, tile.r);
      var popScale = tile.anim > 0 ? (1 + Math.sin(tile.anim * Math.PI) * 0.22) : 1;
      var drawSize = (s - 1.5) * popScale;
      var isValid = !!validTargets[tile.key];
      var isHover = this.hoveredKey === tile.key;

      // 3D drop bevel under owned tiles
      if (tile.owner !== null) {
        var team = TEAMS[tile.owner];
        this._traceHex(ctx, pos.x, pos.y + 4, drawSize);
        ctx.fillStyle = team.dark;
        ctx.fill();
      }

      // Hex surface
      this._traceHex(ctx, pos.x, pos.y, drawSize);
      if (tile.owner !== null) {
        var tm = TEAMS[tile.owner];
        var g = ctx.createLinearGradient(pos.x, pos.y - drawSize, pos.x, pos.y + drawSize);
        g.addColorStop(0, tm.light);
        g.addColorStop(0.35, tm.color);
        g.addColorStop(1, tm.dark);
        ctx.fillStyle = g;
      } else {
        // Unclaimed lush meadow tile with subtle grass tint variation
        var neutralShades = ["#8bd650", "#84cf4b", "#92dc56", "#7ec946", "#8ed852"];
        ctx.fillStyle = tile.bonus ? "#ffe57f" : neutralShades[tile.terrainSeed];
      }
      ctx.fill();

      // Tile border
      ctx.lineWidth = tile.owner !== null ? 2 : 1.3;
      ctx.strokeStyle = tile.owner !== null ? "rgba(255,255,255,0.68)" : "rgba(44,98,24,0.34)";
      ctx.stroke();

      // Highlight valid clickable targets when player has paint charges
      if (isValid) {
        this._traceHex(ctx, pos.x, pos.y, drawSize - 1.5);
        ctx.lineWidth = isHover ? 3.5 : 2.4;
        ctx.strokeStyle = isHover ? "#ffffff" : ("rgba(255,255,255," + (0.55 + pulse * 0.42) + ")");
        ctx.stroke();
        if (isHover) {
          ctx.fillStyle = "rgba(255,255,255,0.22)";
          ctx.fill();
        }
      }

      // Icons: Base Castle, Shield, Bonus Star
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (tile.isBase) {
        ctx.font = Math.round(s * 0.72) + "px 'Segoe UI Emoji','Noto Color Emoji',sans-serif";
        ctx.fillText("🏰", pos.x, pos.y - 1);
      } else if (tile.bonus) {
        ctx.font = Math.round(s * 0.68) + "px 'Segoe UI Emoji','Noto Color Emoji',sans-serif";
        ctx.fillText("⭐", pos.x, pos.y);
      } else if (tile.shield > 0) {
        ctx.font = Math.round(s * 0.56) + "px 'Segoe UI Emoji','Noto Color Emoji',sans-serif";
        ctx.fillText("🛡️", pos.x, pos.y - (s > 24 ? 5 : 0));
      }

      // Player nickname tag on recently painted tiles (Kahoot Color Kingdoms signature look!)
      if (tile.owner !== null && !tile.isBase && tile.lastPlayer && s >= 22) {
        var label = tile.lastPlayer.length > 5 ? tile.lastPlayer.slice(0, 5) : tile.lastPlayer;
        var fontSize = Math.max(9, Math.min(12, Math.round(s * 0.34)));
        ctx.font = "700 " + fontSize + "px 'Noto Sans TC',sans-serif";
        var tw = ctx.measureText(label).width + 8;
        var th = fontSize + 5;
        var ty = tile.shield > 0 ? pos.y + s * 0.36 : pos.y + 1;
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        drawRoundRect(ctx, pos.x - tw / 2, ty - th / 2, tw, th, 4);
        ctx.fill();
        ctx.fillStyle = "#1a2038";
        ctx.fillText(label, pos.x, ty + 0.5);
      }
    }

    // 4. Particles
    for (var p = 0; p < this.particles.length; p++) {
      var pt = this.particles[p];
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 5. Floating Action Callouts
    for (var f = 0; f < this.floatingTexts.length; f++) {
      var ft = this.floatingTexts[f];
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life * 1.4);
      ctx.font = "900 13px 'Noto Sans TC',sans-serif";
      var fw = ctx.measureText(ft.text).width + 16;
      ctx.fillStyle = ft.bg;
      drawRoundRect(ctx, ft.x - fw / 2, ft.y - 12, fw, 24, 12);
      ctx.fill();
      ctx.fillStyle = ft.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  };

  window.HexMapEngine = HexMapEngine;
})();
