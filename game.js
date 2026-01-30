// ═══════════════════════════════════════════════════════════════
// HEXLOCK - Cyberpunk Hex Grid Puzzle Game
// Game 3 in CrazyGames Portfolio
// ═══════════════════════════════════════════════════════════════

(function() {
'use strict';

// ─── CONSTANTS ───────────────────────────────────────────────
const PI = Math.PI, TAU = PI * 2, SQRT3 = Math.sqrt(3);
const PATH_COLORS = [
  '#00ffff', // cyan
  '#ff00ff', // magenta
  '#00ff88', // green
  '#ff8844', // orange
  '#ffee00', // yellow
  '#6688ff', // blue
  '#ff4466', // red
  '#aa66ff', // purple
];
const PATH_COLORS_DIM = [
  '#004455', '#550055', '#005533', '#553311',
  '#555500', '#223355', '#551122', '#442255',
];
const BG_COLOR = '#050510';
const GRID_COLOR = '#0c0c2a';
const TILE_FILL = '#0a0a20';
const TILE_STROKE = '#1a1a44';
const TEXT_COLOR = '#00ffcc';
const TEXT_DIM = '#006655';
const ACCENT = '#00ffcc';
const ACCENT2 = '#ff00ff';

const STATES = { TITLE: 0, LEVELS: 1, PLAYING: 2, COMPLETE: 3, DAILY: 4, TUTORIAL: 5 };
const SAVE_KEY = 'hexlock_save_v2';
const MAX_LEVELS = 60;

// ─── SEEDED RNG (Mulberry32) ─────────────────────────────────
class RNG {
  constructor(seed) { this.state = seed | 0; if (!this.state) this.state = 1; }
  next() {
    let t = this.state += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  nextInt(min, max) { return min + Math.floor(this.next() * (max - min + 1)); }
  pick(arr) { return arr[this.nextInt(0, arr.length - 1)]; }
  shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}

// ─── AUDIO MANAGER ───────────────────────────────────────────
class AudioManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.initialized = false;
    this.ambientNode = null;
    this.ambientGain = null;
  }

  init() {
    if (this.initialized) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.3;
      this.masterGain.connect(this.ctx.destination);
      this.initialized = true;
    } catch(e) { console.warn('Audio not available'); }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  playTone(freq, dur, type = 'sine', vol = 0.3) {
    if (!this.initialized || this.muted) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start();
    osc.stop(this.ctx.currentTime + dur);
  }

  rotate() {
    this.playTone(800, 0.08, 'square', 0.15);
    setTimeout(() => this.playTone(1200, 0.06, 'square', 0.1), 30);
  }

  connect() {
    this.playTone(523, 0.15, 'sine', 0.25);
    setTimeout(() => this.playTone(659, 0.15, 'sine', 0.2), 80);
    setTimeout(() => this.playTone(784, 0.2, 'sine', 0.15), 160);
  }

  complete() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((n, i) => {
      setTimeout(() => this.playTone(n, 0.3, 'sine', 0.25), i * 120);
    });
    setTimeout(() => this.playTone(1047, 0.5, 'triangle', 0.2), 500);
  }

  star() {
    this.playTone(1200, 0.15, 'sine', 0.2);
  }

  click() {
    this.playTone(600, 0.04, 'square', 0.1);
  }

  hint() {
    this.playTone(440, 0.2, 'triangle', 0.2);
    setTimeout(() => this.playTone(660, 0.3, 'triangle', 0.15), 150);
  }

  startAmbient() {
    if (!this.initialized || this.muted || this.ambientNode) return;
    this.ambientNode = this.ctx.createOscillator();
    this.ambientGain = this.ctx.createGain();
    this.ambientNode.type = 'sine';
    this.ambientNode.frequency.value = 55;
    this.ambientGain.gain.value = 0.04;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 200;
    this.ambientNode.connect(filter);
    filter.connect(this.ambientGain);
    this.ambientGain.connect(this.masterGain);
    this.ambientNode.start();
  }

  stopAmbient() {
    if (this.ambientNode) {
      try { this.ambientNode.stop(); } catch(e) {}
      this.ambientNode = null;
      this.ambientGain = null;
    }
  }
}

// ─── HEX MATH ────────────────────────────────────────────────
// Pointy-top hexagons, odd-r offset coordinates
// Edges: 0=E, 1=SE, 2=SW, 3=W, 4=NW, 5=NE (clockwise from right)

const EVEN_NEIGHBORS = [
  [1, 0],  // E
  [0, 1],  // SE
  [-1, 1], // SW
  [-1, 0], // W
  [-1, -1],// NW
  [0, -1], // NE
];
const ODD_NEIGHBORS = [
  [1, 0],  // E
  [1, 1],  // SE
  [0, 1],  // SW
  [-1, 0], // W
  [0, -1], // NW
  [1, -1], // NE
];

function hexNeighbor(col, row, edge) {
  const n = (row & 1) ? ODD_NEIGHBORS[edge] : EVEN_NEIGHBORS[edge];
  return [col + n[0], row + n[1]];
}

function hexEdgeBetween(c1, r1, c2, r2) {
  const neighbors = (r1 & 1) ? ODD_NEIGHBORS : EVEN_NEIGHBORS;
  const dc = c2 - c1, dr = r2 - r1;
  for (let e = 0; e < 6; e++) {
    if (neighbors[e][0] === dc && neighbors[e][1] === dr) return e;
  }
  return -1;
}

function hexToPixel(col, row, size, offsetX, offsetY) {
  const x = size * SQRT3 * (col + 0.5 * (row & 1)) + offsetX;
  const y = size * 1.5 * row + offsetY;
  return [x, y];
}

function pixelToHex(px, py, size, offsetX, offsetY) {
  // Convert pixel to fractional hex coordinates, then round
  const x = px - offsetX, y = py - offsetY;
  // Approximate: find closest hex center
  const row = Math.round(y / (size * 1.5));
  const col = Math.round((x / (size * SQRT3)) - 0.5 * (row & 1));
  return [col, row];
}

function hexVertex(cx, cy, size, i) {
  const angle = TAU / 6 * i - PI / 6;
  return [cx + size * Math.cos(angle), cy + size * Math.sin(angle)];
}

function hexEdgeMidpoint(cx, cy, size, edge) {
  const v1 = hexVertex(cx, cy, size, edge);
  const v2 = hexVertex(cx, cy, size, (edge + 1) % 6);
  return [(v1[0] + v2[0]) / 2, (v1[1] + v2[1]) / 2];
}

function posKey(c, r) { return c + ',' + r; }

// ─── TILE ────────────────────────────────────────────────────
class Tile {
  constructor(col, row) {
    this.col = col;
    this.row = row;
    this.connections = []; // [{e1, e2, color}] in LOCAL space
    this.rotation = 0;     // 0-5, each step = 60° CW
    this.sourceColor = -1; // -1 = not a source
    this.sourceEdge = -1;  // local edge
    this.targetColor = -1;
    this.targetEdge = -1;
    this.solvedRotation = 0; // rotation in solved state
    this.isEmpty = true;
    this.animRotation = 0; // for smooth animation
    this.animTarget = 0;
    this.highlighted = false;
    this.hintShown = false;
    this.energizedColor = -1; // -1 = not energized
  }

  addConnection(e1, e2, colorIdx) {
    this.connections.push({ e1, e2, color: colorIdx });
    this.isEmpty = false;
  }

  setSource(edge, colorIdx) {
    this.sourceColor = colorIdx;
    this.sourceEdge = edge;
    this.isEmpty = false;
  }

  setTarget(edge, colorIdx) {
    this.targetColor = colorIdx;
    this.targetEdge = edge;
    this.isEmpty = false;
  }

  worldEdge(localEdge) {
    return (localEdge + this.rotation) % 6;
  }

  localEdge(worldEdge) {
    return (worldEdge - this.rotation + 6) % 6;
  }

  // Get all world-space edges this tile has ports on
  getWorldPorts() {
    const ports = new Set();
    for (const c of this.connections) {
      ports.add(this.worldEdge(c.e1));
      ports.add(this.worldEdge(c.e2));
    }
    if (this.sourceEdge >= 0) ports.add(this.worldEdge(this.sourceEdge));
    if (this.targetEdge >= 0) ports.add(this.worldEdge(this.targetEdge));
    return ports;
  }

  // Given a world entry edge, find connected world exit edges
  getConnectedExits(worldEntry) {
    const localEntry = this.localEdge(worldEntry);
    const exits = [];
    for (const c of this.connections) {
      if (c.e1 === localEntry) exits.push({ worldEdge: this.worldEdge(c.e2), color: c.color });
      else if (c.e2 === localEntry) exits.push({ worldEdge: this.worldEdge(c.e1), color: c.color });
    }
    return exits;
  }

  rotateCW() {
    this.rotation = (this.rotation + 1) % 6;
    this.animTarget += 60;
  }

  get key() { return posKey(this.col, this.row); }
}

// ─── PUZZLE GENERATOR ────────────────────────────────────────
class PuzzleGenerator {
  constructor() {}

  generate(cols, rows, numPaths, seed, extraBranches = 0) {
    const rng = new RNG(seed);
    const tiles = new Map();

    // Create empty tiles
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        tiles.set(posKey(c, r), new Tile(c, r));
      }
    }

    const usedForPath = new Set();
    const pathColors = [];
    let par = 0;

    for (let p = 0; p < numPaths; p++) {
      // Try to generate a path
      let path = null;
      for (let attempt = 0; attempt < 50; attempt++) {
        path = this._generatePath(cols, rows, tiles, usedForPath, rng, p);
        if (path && path.length >= 3) break;
        path = null;
      }
      if (!path) continue;

      // Mark path tiles
      const colorIdx = p % PATH_COLORS.length;
      pathColors.push(colorIdx);

      const source = path[0];
      const target = path[path.length - 1];
      const sourceTile = tiles.get(posKey(source[0], source[1]));
      const targetTile = tiles.get(posKey(target[0], target[1]));

      // Source
      const srcEdge = hexEdgeBetween(source[0], source[1], path[1][0], path[1][1]);
      sourceTile.setSource(srcEdge, colorIdx);

      // Target
      const tgtEdge = hexEdgeBetween(target[0], target[1], path[path.length - 2][0], path[path.length - 2][1]);
      targetTile.setTarget(tgtEdge, colorIdx);

      // Middle tiles get connections
      for (let i = 1; i < path.length - 1; i++) {
        const [c, r] = path[i];
        const tile = tiles.get(posKey(c, r));
        const prev = path[i - 1], next = path[i + 1];
        const entryEdge = hexEdgeBetween(c, r, prev[0], prev[1]);
        const exitEdge = hexEdgeBetween(c, r, next[0], next[1]);
        tile.addConnection(entryEdge, exitEdge, colorIdx);
      }

      // Mark tiles as used
      for (const [c, r] of path) usedForPath.add(posKey(c, r));
    }

    // Add some extra branch/dead-end tiles for complexity
    for (let b = 0; b < extraBranches; b++) {
      this._addBranch(cols, rows, tiles, usedForPath, rng);
    }

    // Scramble non-empty tiles
    const nonEmptyTiles = [];
    for (const tile of tiles.values()) {
      if (!tile.isEmpty) {
        nonEmptyTiles.push(tile);
      }
    }

    // Ensure every non-empty tile gets rotated at least once
    for (const tile of nonEmptyTiles) {
      const rot = rng.nextInt(1, 5);
      tile.rotation = rot;
      tile.animRotation = rot * 60;
      tile.animTarget = rot * 60;
      tile.solvedRotation = 0;
      par += (6 - rot) % 6;
    }

    return { tiles, cols, rows, par, pathColors, numPaths: pathColors.length };
  }

  _generatePath(cols, rows, tiles, usedForPath, rng, pathIdx) {
    // Pick a random start position
    const allPositions = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!usedForPath.has(posKey(c, r))) {
          allPositions.push([c, r]);
        }
      }
    }
    if (allPositions.length < 3) return null;

    const shuffled = rng.shuffle(allPositions);
    const start = shuffled[0];

    // Random walk
    const path = [start];
    const visited = new Set([posKey(start[0], start[1])]);
    const minLen = Math.min(3 + pathIdx, Math.floor(allPositions.length / 2));
    const maxLen = Math.min(minLen + 6, allPositions.length);

    for (let step = 0; step < maxLen; step++) {
      const [cc, cr] = path[path.length - 1];
      const neighbors = [];
      for (let e = 0; e < 6; e++) {
        const [nc, nr] = hexNeighbor(cc, cr, e);
        if (nc >= 0 && nc < cols && nr >= 0 && nr < rows &&
            !visited.has(posKey(nc, nr)) && !usedForPath.has(posKey(nc, nr))) {
          neighbors.push([nc, nr]);
        }
      }
      if (neighbors.length === 0) break;
      const next = rng.pick(neighbors);
      path.push(next);
      visited.add(posKey(next[0], next[1]));

      if (path.length >= minLen && rng.next() < 0.3) break;
    }

    return path.length >= 3 ? path : null;
  }

  _addBranch(cols, rows, tiles, usedForPath, rng) {
    // Find a tile that's already used and add a branch
    const usedList = [...usedForPath];
    if (usedList.length === 0) return;

    const startKey = rng.pick(usedList);
    const [sc, sr] = startKey.split(',').map(Number);

    // Find unused neighbor
    for (let e = 0; e < 6; e++) {
      const [nc, nr] = hexNeighbor(sc, sr, e);
      const nk = posKey(nc, nr);
      if (nc >= 0 && nc < cols && nr >= 0 && nr < rows && !usedForPath.has(nk)) {
        const tile = tiles.get(nk);
        if (tile) {
          const entryEdge = hexEdgeBetween(nc, nr, sc, sr);
          const otherEdge = (entryEdge + rng.nextInt(1, 5)) % 6;
          tile.addConnection(entryEdge, otherEdge, rng.nextInt(0, PATH_COLORS.length - 1));
          usedForPath.add(nk);
          return;
        }
      }
    }
  }

  generateDaily() {
    const today = new Date();
    const seed = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
    const rng = new RNG(seed);
    const cols = rng.nextInt(4, 6);
    const rows = rng.nextInt(4, 6);
    const paths = rng.nextInt(2, 4);
    return this.generate(cols, rows, paths, seed, rng.nextInt(1, 3));
  }
}

// ─── CONNECTIVITY CHECKER ────────────────────────────────────
class ConnectivityChecker {
  check(puzzle) {
    const { tiles, cols, rows } = puzzle;
    const energized = new Map(); // key -> Set of colorIdx
    const solvedPaths = new Set();
    const sourceTargetPairs = new Map(); // colorIdx -> {source, target}

    // Find all sources and targets
    for (const tile of tiles.values()) {
      if (tile.sourceColor >= 0) {
        if (!sourceTargetPairs.has(tile.sourceColor)) {
          sourceTargetPairs.set(tile.sourceColor, {});
        }
        sourceTargetPairs.get(tile.sourceColor).source = tile;
      }
      if (tile.targetColor >= 0) {
        if (!sourceTargetPairs.has(tile.targetColor)) {
          sourceTargetPairs.set(tile.targetColor, {});
        }
        sourceTargetPairs.get(tile.targetColor).target = tile;
      }
    }

    // BFS from each source
    for (const [colorIdx, pair] of sourceTargetPairs) {
      if (!pair.source) continue;
      const source = pair.source;
      const worldSourceEdge = source.worldEdge(source.sourceEdge);

      // BFS
      const queue = [{ col: source.col, row: source.row, fromWorldEdge: -1, isSource: true }];
      const visited = new Set();
      const pathTiles = new Set();

      while (queue.length > 0) {
        const { col, row, fromWorldEdge, isSource } = queue.shift();
        const key = posKey(col, row);
        const visitKey = key + ':' + fromWorldEdge;
        if (visited.has(visitKey)) continue;
        visited.add(visitKey);

        const tile = tiles.get(key);
        if (!tile || tile.isEmpty) continue;

        pathTiles.add(key);

        if (isSource) {
          // From source, go out through source edge
          const outEdge = worldSourceEdge;
          const [nc, nr] = hexNeighbor(col, row, outEdge);
          const nk = posKey(nc, nr);
          if (nc >= 0 && nc < cols && nr >= 0 && nr < rows && tiles.has(nk)) {
            const oppositeEdge = (outEdge + 3) % 6;
            queue.push({ col: nc, row: nr, fromWorldEdge: oppositeEdge, isSource: false });
          }
        } else {
          // Check if this is the matching target
          if (tile.targetColor === colorIdx) {
            const worldTargetEdge = tile.worldEdge(tile.targetEdge);
            if (worldTargetEdge === fromWorldEdge) {
              solvedPaths.add(colorIdx);
              // Mark all path tiles as energized
              for (const tk of pathTiles) {
                if (!energized.has(tk)) energized.set(tk, new Set());
                energized.get(tk).add(colorIdx);
              }
            }
          }

          // Follow connections
          const exits = tile.getConnectedExits(fromWorldEdge);
          for (const { worldEdge: outEdge, color } of exits) {
            const [nc, nr] = hexNeighbor(col, row, outEdge);
            const nk = posKey(nc, nr);
            if (nc >= 0 && nc < cols && nr >= 0 && nr < rows && tiles.has(nk)) {
              const oppositeEdge = (outEdge + 3) % 6;
              queue.push({ col: nc, row: nr, fromWorldEdge: oppositeEdge, isSource: false });
            }
          }
        }
      }
    }

    const totalPaths = sourceTargetPairs.size;
    const solved = solvedPaths.size === totalPaths && totalPaths > 0;

    return { energized, solvedPaths, solved, totalPaths };
  }
}

// ─── PARTICLE SYSTEM ─────────────────────────────────────────
class Particle {
  constructor(x, y, vx, vy, color, life, size) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.color = color; this.life = life; this.maxLife = life;
    this.size = size;
  }
  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vy += 50 * dt; // gravity
    this.life -= dt;
    return this.life > 0;
  }
}

class ParticleSystem {
  constructor() { this.particles = []; }

  burst(x, y, color, count = 30) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU;
      const speed = 50 + Math.random() * 200;
      this.particles.push(new Particle(
        x, y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        color,
        0.5 + Math.random() * 1,
        2 + Math.random() * 4
      ));
    }
  }

  sparkle(x, y, color, count = 5) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU;
      const speed = 20 + Math.random() * 60;
      this.particles.push(new Particle(
        x, y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        color,
        0.3 + Math.random() * 0.5,
        1 + Math.random() * 3
      ));
    }
  }

  update(dt) {
    this.particles = this.particles.filter(p => p.update(dt));
  }

  draw(ctx) {
    for (const p of this.particles) {
      const alpha = p.life / p.maxLife;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

// ─── RENDERER ────────────────────────────────────────────────
class Renderer {
  constructor(ctx) {
    this.ctx = ctx;
    this.glowPhase = 0;
  }

  drawHexOutline(cx, cy, size, strokeColor, fillColor, lineWidth = 1) {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const [vx, vy] = hexVertex(cx, cy, size, i);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    if (fillColor) { ctx.fillStyle = fillColor; ctx.fill(); }
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  drawConnection(cx, cy, size, edge1, edge2, color, glow = false, animAngle = 0) {
    const ctx = this.ctx;
    const innerSize = size * 0.85;

    // Get edge midpoints, rotated by animAngle
    const mp1 = hexEdgeMidpoint(cx, cy, innerSize, edge1);
    const mp2 = hexEdgeMidpoint(cx, cy, innerSize, edge2);

    // If animating, rotate midpoints around center
    const [rp1x, rp1y] = this._rotatePoint(mp1[0], mp1[1], cx, cy, animAngle);
    const [rp2x, rp2y] = this._rotatePoint(mp2[0], mp2[1], cx, cy, animAngle);

    ctx.save();
    if (glow) {
      const glowIntensity = 0.5 + 0.5 * Math.sin(this.glowPhase * 3);
      ctx.shadowColor = color;
      ctx.shadowBlur = 12 + 6 * glowIntensity;
      ctx.lineWidth = 5;
    } else {
      ctx.shadowBlur = 0;
      ctx.lineWidth = 3;
    }
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';

    // Draw curved path through center area
    const cpx = cx, cpy = cy; // control point = center
    ctx.beginPath();
    ctx.moveTo(rp1x, rp1y);
    ctx.quadraticCurveTo(cpx, cpy, rp2x, rp2y);
    ctx.stroke();

    // Draw port dots
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(rp1x, rp1y, glow ? 4 : 3, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(rp2x, rp2y, glow ? 4 : 3, 0, TAU);
    ctx.fill();

    ctx.restore();
  }

  drawSourceTarget(cx, cy, size, edge, color, isSource, glow, animAngle = 0) {
    const ctx = this.ctx;
    const innerSize = size * 0.85;
    const outerSize = size * 1.0;
    const mp = hexEdgeMidpoint(cx, cy, innerSize, edge);
    const mp2 = hexEdgeMidpoint(cx, cy, outerSize, edge);
    const [rpx, rpy] = this._rotatePoint(mp[0], mp[1], cx, cy, animAngle);
    const [rpx2, rpy2] = this._rotatePoint(mp2[0], mp2[1], cx, cy, animAngle);

    ctx.save();
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 15 + 5 * Math.sin(this.glowPhase * 4);
    }

    // Line from center towards edge
    ctx.strokeStyle = color;
    ctx.lineWidth = glow ? 5 : 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(rpx, rpy);
    ctx.stroke();

    // Icon at edge
    const iconSize = glow ? 7 : 5;
    ctx.fillStyle = color;
    if (isSource) {
      // Diamond shape for source
      ctx.beginPath();
      ctx.moveTo(rpx2, rpy2 - iconSize);
      ctx.lineTo(rpx2 + iconSize, rpy2);
      ctx.lineTo(rpx2, rpy2 + iconSize);
      ctx.lineTo(rpx2 - iconSize, rpy2);
      ctx.closePath();
      ctx.fill();
    } else {
      // Circle for target
      ctx.beginPath();
      ctx.arc(rpx2, rpy2, iconSize, 0, TAU);
      ctx.fill();
      // Inner ring
      ctx.fillStyle = '#050510';
      ctx.beginPath();
      ctx.arc(rpx2, rpy2, iconSize * 0.5, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  drawTile(tile, hexSize, offsetX, offsetY, energizedSet, animDelta = 0) {
    const [cx, cy] = hexToPixel(tile.col, tile.row, hexSize, offsetX, offsetY);
    const isEnergized = energizedSet && energizedSet.has(tile.key);
    const animAngle = animDelta * PI / 180;

    // Background hex
    const fillCol = tile.isEmpty ? TILE_FILL : (isEnergized ? '#0e0e30' : '#0a0a22');
    this.drawHexOutline(cx, cy, hexSize - 1, TILE_STROKE, fillCol, 1);

    // Highlight for hint
    if (tile.hintShown) {
      this.drawHexOutline(cx, cy, hexSize - 2, '#ffee00', null, 2);
    }

    // Draw connections
    for (const conn of tile.connections) {
      const worldE1 = tile.worldEdge(conn.e1);
      const worldE2 = tile.worldEdge(conn.e2);
      const color = isEnergized ? PATH_COLORS[conn.color] : PATH_COLORS_DIM[conn.color];
      this.drawConnection(cx, cy, hexSize, worldE1, worldE2, color, isEnergized, animAngle);
    }

    // Draw source/target
    if (tile.sourceColor >= 0) {
      const worldSrcEdge = tile.worldEdge(tile.sourceEdge);
      const color = isEnergized ? PATH_COLORS[tile.sourceColor] : PATH_COLORS_DIM[tile.sourceColor];
      this.drawSourceTarget(cx, cy, hexSize, worldSrcEdge, color, true, isEnergized, animAngle);
    }
    if (tile.targetColor >= 0) {
      const worldTgtEdge = tile.worldEdge(tile.targetEdge);
      const color = isEnergized ? PATH_COLORS[tile.targetColor] : PATH_COLORS_DIM[tile.targetColor];
      this.drawSourceTarget(cx, cy, hexSize, worldTgtEdge, color, false, isEnergized, animAngle);
    }

    return [cx, cy];
  }

  _rotatePoint(px, py, cx, cy, angle) {
    if (angle === 0) return [px, py];
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const dx = px - cx, dy = py - cy;
    return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
  }
}

// ─── TRANSITION SYSTEM ───────────────────────────────────────
class Transition {
  constructor() {
    this.active = false;
    this.progress = 0;
    this.phase = 0; // 0 = fade out, 1 = fade in
    this.callback = null;
  }

  start(cb) {
    this.active = true;
    this.progress = 0;
    this.phase = 0;
    this.callback = cb;
  }

  update(dt) {
    if (!this.active) return;
    this.progress += dt * 3; // speed
    if (this.progress >= 1 && this.phase === 0) {
      this.phase = 1;
      this.progress = 0;
      if (this.callback) this.callback();
    }
    if (this.progress >= 1 && this.phase === 1) {
      this.active = false;
    }
  }

  getAlpha() {
    if (!this.active) return 0;
    return this.phase === 0 ? this.progress : (1 - this.progress);
  }

  draw(ctx, w, h) {
    if (!this.active) return;
    ctx.fillStyle = `rgba(5,5,16,${this.getAlpha()})`;
    ctx.fillRect(0, 0, w, h);
  }
}

// ─── MAIN GAME ───────────────────────────────────────────────
class Game {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.renderer = new Renderer(this.ctx);
    this.audio = new AudioManager();
    this.particles = new ParticleSystem();
    this.generator = new PuzzleGenerator();
    this.checker = new ConnectivityChecker();
    this.transition = new Transition();

    this.state = STATES.TITLE;
    this.puzzle = null;
    this.connectivity = null;
    this.currentLevel = 1;
    this.moves = 0;
    this.hexSize = 40;
    this.gridOffsetX = 0;
    this.gridOffsetY = 0;
    this.isDaily = false;
    this.tutorialStep = -1;
    this.tutorialTile = null;
    this.showTutorial = false;
    this.levelScrollY = 0;
    this.levelScrollTarget = 0;

    // Animation
    this.animatingTile = null;
    this.animProgress = 0;

    // Complete screen
    this.starsEarned = 0;
    this.starAnimIdx = 0;
    this.starAnimTimer = 0;
    this.completeTimer = 0;

    // Title animation
    this.titleTimer = 0;

    // UI Buttons (will be set per state)
    this.buttons = [];

    // Hints
    this.hintsUsed = 0;

    // Save data
    this.saveData = {
      levels: {},    // levelNum -> { stars, completed }
      totalStars: 0,
      dailyCompleted: '', // YYYY-MM-DD string
      tutorialDone: false,
    };
    this.loadSave();

    // Setup
    this.resize();
    this.setupInput();
    this.lastTime = performance.now();

    // Remove loading screen
    setTimeout(() => {
      const el = document.getElementById('loading');
      if (el) el.style.display = 'none';
    }, 500);

    // Start loop
    requestAnimationFrame(this.loop.bind(this));
  }

  // ─── SAVE / LOAD ──────────────────────────────────────────
  loadSave() {
    try {
      const d = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (d) Object.assign(this.saveData, d);
    } catch(e) {}
  }

  save() {
    try {
      // Recalculate total stars
      let total = 0;
      for (const k in this.saveData.levels) {
        total += this.saveData.levels[k].stars || 0;
      }
      this.saveData.totalStars = total;
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.saveData));
    } catch(e) {}
  }

  // ─── RESIZE ────────────────────────────────────────────────
  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.calculateHexSize();
  }

  calculateHexSize() {
    if (!this.puzzle) return;
    const { cols, rows } = this.puzzle;
    const margin = 80;
    const topBar = 60;
    const availW = this.width - margin * 2;
    const availH = this.height - topBar - margin * 2;

    const hexW = availW / (cols + 0.5) / SQRT3;
    const hexH = availH / (rows * 1.5 + 0.5);
    this.hexSize = Math.min(hexW, hexH, 50);

    const gridW = SQRT3 * this.hexSize * (cols + 0.5);
    const gridH = this.hexSize * (1.5 * rows + 0.5);
    this.gridOffsetX = (this.width - gridW) / 2 + SQRT3 * this.hexSize * 0.5;
    this.gridOffsetY = topBar + (availH - gridH) / 2 + this.hexSize;
  }

  // ─── INPUT ─────────────────────────────────────────────────
  setupInput() {
    const getPos = (e) => {
      if (e.touches) return [e.touches[0].clientX, e.touches[0].clientY];
      return [e.clientX, e.clientY];
    };

    const handle = (e) => {
      e.preventDefault();
      this.audio.init();
      this.audio.resume();
      const [x, y] = getPos(e);
      this.handleClick(x, y);
    };

    this.canvas.addEventListener('click', handle);
    this.canvas.addEventListener('touchstart', handle, { passive: false });
    window.addEventListener('resize', () => this.resize());

    // Scroll for level select
    this.canvas.addEventListener('wheel', (e) => {
      if (this.state === STATES.LEVELS) {
        this.levelScrollTarget += e.deltaY * 0.5;
        this.levelScrollTarget = Math.max(0, this.levelScrollTarget);
      }
    });

    let touchStartY = 0;
    this.canvas.addEventListener('touchstart', (e) => {
      if (this.state === STATES.LEVELS) touchStartY = e.touches[0].clientY;
    }, { passive: true });
    this.canvas.addEventListener('touchmove', (e) => {
      if (this.state === STATES.LEVELS) {
        const dy = touchStartY - e.touches[0].clientY;
        this.levelScrollTarget += dy;
        this.levelScrollTarget = Math.max(0, this.levelScrollTarget);
        touchStartY = e.touches[0].clientY;
      }
    }, { passive: true });
  }

  handleClick(x, y) {
    if (this.transition.active) return;

    // Check buttons first
    for (const btn of this.buttons) {
      if (x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h) {
        this.audio.click();
        btn.action();
        return;
      }
    }

    switch (this.state) {
      case STATES.PLAYING:
        // Handle tutorial overlay clicks (tap-to-advance for explanation steps)
        if (this.showTutorial) {
          if (this.currentLevel === 1 && this.tutorialStep >= 0 && this.tutorialStep <= 3) {
            // Check for NEXT button tap (bottom center area)
            const nextBtnY = this.height * 0.78;
            const nextBtnX = this.width / 2;
            if (y >= nextBtnY - 25 && y <= nextBtnY + 25 && x >= nextBtnX - 80 && x <= nextBtnX + 80) {
              this.audio.click();
              this.tutorialStep++;
              if (this.tutorialStep === 4) {
                // Entering free-play step
                this.findTutorialHintTile();
              }
              return;
            }
            return; // Block all other clicks during explanation
          }
          if (this.tutorialStep === 100) {
            // Reminder overlay — tap anywhere to dismiss
            this.audio.click();
            this.showTutorial = false;
            this.tutorialStep = -1;
            return;
          }
        }
        this.handleGameClick(x, y);
        break;
    }
  }

  handleGameClick(x, y) {
    if (this.animatingTile || !this.puzzle) return;

    const [col, row] = pixelToHex(x, y, this.hexSize, this.gridOffsetX, this.gridOffsetY);
    const key = posKey(col, row);
    const tile = this.puzzle.tiles.get(key);

    if (!tile || tile.isEmpty) return;

    // Check if click is actually within hex radius
    const [cx, cy] = hexToPixel(col, row, this.hexSize, this.gridOffsetX, this.gridOffsetY);
    const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
    if (dist > this.hexSize * 1.1) return;

    // Tutorial check — block input during explanation steps
    if (this.showTutorial) {
      if (this.currentLevel === 1 && this.tutorialStep >= 0 && this.tutorialStep <= 3) {
        return; // Block game clicks during explanation steps
      }
      if (this.currentLevel === 1 && this.tutorialStep === 4) {
        // Free-play step: allow clicks, but show hint on wrong tile
        if (this.tutorialHintTile && tile.key !== this.tutorialHintTile.key) {
          this.tutorialWrongTap = true;
          setTimeout(() => { this.tutorialWrongTap = false; }, 1500);
          return;
        }
        this.tutorialWrongTap = false;
      }
    }

    // Rotate tile
    this.audio.rotate();
    tile.rotateCW();
    this.moves++;

    // Animate
    this.animatingTile = tile;
    this.animProgress = 0;

    // Check connectivity after rotation
    this.updateConnectivity();

    // Check win
    if (this.connectivity && this.connectivity.solved) {
      setTimeout(() => this.onLevelComplete(), 400);
    }

    // Tutorial progression
    if (this.showTutorial) {
      this.advanceTutorial();
    }
  }

  // ─── CONNECTIVITY ──────────────────────────────────────────
  updateConnectivity() {
    if (!this.puzzle) return;
    const prev = this.connectivity;
    this.connectivity = this.checker.check(this.puzzle);

    // Check for new connections
    if (prev && this.connectivity.solvedPaths.size > prev.solvedPaths.size) {
      this.audio.connect();
      // Sparkle on newly connected tiles
      for (const [key, colors] of this.connectivity.energized) {
        if (!prev.energized.has(key)) {
          const [c, r] = key.split(',').map(Number);
          const [px, py] = hexToPixel(c, r, this.hexSize, this.gridOffsetX, this.gridOffsetY);
          const colorIdx = [...colors][0];
          this.particles.sparkle(px, py, PATH_COLORS[colorIdx]);
        }
      }
    }
  }

  // ─── LEVEL MANAGEMENT ─────────────────────────────────────
  startLevel(levelNum, daily = false) {
    this.isDaily = daily;
    this.currentLevel = levelNum;
    this.moves = 0;
    this.hintsUsed = 0;
    this.animatingTile = null;

    if (daily) {
      this.puzzle = this.generator.generateDaily();
    } else {
      const config = this.getLevelConfig(levelNum);
      this.puzzle = this.generator.generate(
        config.cols, config.rows, config.paths,
        levelNum * 7919 + 42, config.branches
      );
    }

    this.calculateHexSize();
    this.connectivity = this.checker.check(this.puzzle);

    // Tutorial for first 3 levels
    this.showTutorial = (!this.saveData.tutorialDone && levelNum <= 3 && !daily);
    this.tutorialStep = this.showTutorial ? 0 : -1;
    if (this.showTutorial) this.setupTutorial();

    this.audio.startAmbient();
    this.crazySdkGameplayStart();
  }

  getLevelConfig(num) {
    if (num <= 3) return { cols: 3, rows: 3, paths: 1, branches: 0 };
    if (num <= 6) return { cols: 3, rows: 3, paths: 2, branches: 0 };
    if (num <= 10) return { cols: 4, rows: 3, paths: 2, branches: 1 };
    if (num <= 15) return { cols: 4, rows: 4, paths: 2, branches: 1 };
    if (num <= 20) return { cols: 4, rows: 4, paths: 3, branches: 1 };
    if (num <= 25) return { cols: 5, rows: 4, paths: 3, branches: 2 };
    if (num <= 30) return { cols: 5, rows: 5, paths: 3, branches: 2 };
    if (num <= 35) return { cols: 5, rows: 5, paths: 4, branches: 2 };
    if (num <= 40) return { cols: 6, rows: 5, paths: 4, branches: 3 };
    if (num <= 45) return { cols: 6, rows: 6, paths: 4, branches: 3 };
    if (num <= 50) return { cols: 6, rows: 6, paths: 5, branches: 3 };
    if (num <= 55) return { cols: 7, rows: 6, paths: 5, branches: 4 };
    return { cols: 7, rows: 7, paths: 5 + Math.floor((num - 55) / 5), branches: 4 };
  }

  setupTutorial() {
    if (this.currentLevel === 1) {
      // Full multi-step tutorial for level 1
      this.tutorialStep = 0;
      this.tutorialMaxStep = 5; // steps 0-5
      this.tutorialSourceTile = null;
      this.tutorialTargetTile = null;
      this.tutorialMiddleTile = null;
      this.tutorialHintTile = null;
      this.tutorialWrongTap = false;

      // Find source, target, and a middle tile for demonstration
      for (const tile of this.puzzle.tiles.values()) {
        if (tile.sourceColor >= 0 && !this.tutorialSourceTile) this.tutorialSourceTile = tile;
        if (tile.targetColor >= 0 && !this.tutorialTargetTile) this.tutorialTargetTile = tile;
        if (tile.connections.length > 0 && tile.sourceColor < 0 && tile.targetColor < 0 && !this.tutorialMiddleTile) {
          this.tutorialMiddleTile = tile;
        }
      }
      // Fallback: find any unsolved tile for hint
      this.findTutorialHintTile();
    } else {
      // Levels 2-3: brief reminder overlay
      this.tutorialStep = 100; // special "reminder" step
    }
  }

  findTutorialHintTile() {
    if (!this.puzzle) return;
    for (const tile of this.puzzle.tiles.values()) {
      if (!tile.isEmpty && tile.rotation !== 0) {
        this.tutorialHintTile = tile;
        return;
      }
    }
    this.tutorialHintTile = null;
  }

  findTutorialTarget() {
    // Legacy compat — now just updates hint tile
    this.findTutorialHintTile();
  }

  advanceTutorial() {
    if (this.currentLevel === 1 && this.tutorialStep === 4) {
      // Step 4 is the free-play step — check if solved
      this.findTutorialHintTile();
      if (!this.tutorialHintTile) {
        // All tiles solved — puzzle will complete via normal flow
        this.showTutorial = false;
      }
    } else if (this.tutorialStep === 100) {
      // Reminder already dismissed
      this.showTutorial = false;
    }
  }

  onLevelComplete() {
    // Show tutorial completion message for level 1
    if (this.showTutorial && this.currentLevel === 1 && this.tutorialStep === 4) {
      this.tutorialStep = 5;
      // Show step 5 briefly, then proceed to completion
      setTimeout(() => {
        this.showTutorial = false;
        this.tutorialStep = -1;
        this._finishLevelComplete();
      }, 2000);
      return;
    }
    this._finishLevelComplete();
  }

  _finishLevelComplete() {
    this.audio.stopAmbient();
    this.audio.complete();

    const par = this.puzzle.par;
    let stars;
    if (this.moves <= par) stars = 3;
    else if (this.moves <= par + Math.ceil(par * 0.25)) stars = 2;
    else stars = 1;

    this.starsEarned = stars;
    this.starAnimIdx = 0;
    this.starAnimTimer = 0;
    this.completeTimer = 0;

    // Save progress
    if (!this.isDaily) {
      const key = '' + this.currentLevel;
      const prev = this.saveData.levels[key];
      if (!prev || prev.stars < stars) {
        this.saveData.levels[key] = { stars, completed: true };
      }
      if (this.currentLevel <= 3 && stars > 0) {
        this.saveData.tutorialDone = true;
      }
    } else {
      const today = new Date();
      this.saveData.dailyCompleted = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    }
    this.save();

    // Particles
    this.particles.burst(this.width / 2, this.height / 2, ACCENT, 50);
    this.particles.burst(this.width / 2, this.height / 2, ACCENT2, 30);

    this.crazySdkHappytime();
    this.crazySdkGameplayStop();

    this.transition.start(() => { this.state = STATES.COMPLETE; });
  }

  useHint() {
    if (!this.puzzle) return;

    // Find a tile that isn't in solved rotation
    for (const tile of this.puzzle.tiles.values()) {
      if (!tile.isEmpty && tile.rotation !== tile.solvedRotation && !tile.hintShown) {
        // Rotate it to solved position
        while (tile.rotation !== tile.solvedRotation) {
          tile.rotateCW();
        }
        tile.hintShown = true;
        tile.animTarget = tile.rotation * 60;
        tile.animRotation = tile.animTarget;
        this.audio.hint();
        this.hintsUsed++;
        this.updateConnectivity();

        if (this.connectivity && this.connectivity.solved) {
          setTimeout(() => this.onLevelComplete(), 400);
        }
        return;
      }
    }
  }

  requestHint() {
    // Try CrazyGames rewarded ad first
    if (window.crazySdk) {
      try {
        window.crazySdk.ad.requestAd('rewarded', {
          adStarted: () => {},
          adFinished: () => this.useHint(),
          adError: () => this.useHint(), // Give hint anyway on error
        });
        return;
      } catch(e) {}
    }
    // Fallback: just give the hint
    this.useHint();
  }

  // ─── CRAZYGAMES SDK ───────────────────────────────────────
  crazySdkGameplayStart() {
    try { if (window.crazySdk) window.crazySdk.game.gameplayStart(); } catch(e) {}
  }
  crazySdkGameplayStop() {
    try { if (window.crazySdk) window.crazySdk.game.gameplayStop(); } catch(e) {}
  }
  crazySdkHappytime() {
    try { if (window.crazySdk) window.crazySdk.game.happytime(); } catch(e) {}
  }

  // ─── GAME LOOP ─────────────────────────────────────────────
  loop(now) {
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    this.update(dt);
    this.render();

    requestAnimationFrame(this.loop.bind(this));
  }

  update(dt) {
    this.renderer.glowPhase += dt;
    this.titleTimer += dt;
    this.particles.update(dt);
    this.transition.update(dt);

    // Smooth tile animations
    if (this.puzzle) {
      for (const tile of this.puzzle.tiles.values()) {
        if (tile.animRotation !== tile.animTarget) {
          const diff = tile.animTarget - tile.animRotation;
          tile.animRotation += diff * Math.min(1, dt * 15);
          if (Math.abs(tile.animRotation - tile.animTarget) < 0.5) {
            tile.animRotation = tile.animTarget;
            if (this.animatingTile === tile) this.animatingTile = null;
          }
        }
      }
    }

    // Level scroll smoothing
    if (this.state === STATES.LEVELS) {
      this.levelScrollY += (this.levelScrollTarget - this.levelScrollY) * Math.min(1, dt * 8);
    }

    // Star animation on complete screen
    if (this.state === STATES.COMPLETE) {
      this.completeTimer += dt;
      this.starAnimTimer += dt;
      if (this.starAnimTimer > 0.4 && this.starAnimIdx < this.starsEarned) {
        this.starAnimIdx++;
        this.starAnimTimer = 0;
        this.audio.star();
        this.particles.sparkle(
          this.width / 2 + (this.starAnimIdx - 2) * 60,
          this.height / 2 - 20,
          '#ffee00', 10
        );
      }
    }
  }

  render() {
    const ctx = this.ctx;
    const w = this.width, h = this.height;

    // Clear
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, w, h);

    // Draw scan lines effect
    ctx.fillStyle = 'rgba(0,255,204,0.01)';
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1);
    }

    switch (this.state) {
      case STATES.TITLE: this.renderTitle(ctx, w, h); break;
      case STATES.LEVELS: this.renderLevelSelect(ctx, w, h); break;
      case STATES.PLAYING: this.renderGame(ctx, w, h); break;
      case STATES.COMPLETE: this.renderComplete(ctx, w, h); break;
    }

    this.particles.draw(ctx);
    this.transition.draw(ctx, w, h);
  }

  // ─── TITLE SCREEN ─────────────────────────────────────────
  renderTitle(ctx, w, h) {
    this.buttons = [];

    // Animated hex background
    ctx.save();
    ctx.globalAlpha = 0.1;
    for (let i = 0; i < 12; i++) {
      const x = (w * 0.15) + (i % 4) * (w * 0.25);
      const y = (h * 0.15) + Math.floor(i / 4) * (h * 0.3);
      const rot = this.titleTimer * 0.3 + i * 0.5;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      this.renderer.drawHexOutline(0, 0, 30 + Math.sin(this.titleTimer + i) * 10,
        PATH_COLORS[i % PATH_COLORS.length], null, 1);
      ctx.restore();
    }
    ctx.restore();

    // Title
    const titleY = h * 0.25;
    const glow = Math.sin(this.titleTimer * 2) * 0.3 + 0.7;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Title shadow/glow
    ctx.shadowColor = ACCENT;
    ctx.shadowBlur = 30 * glow;
    ctx.font = `bold ${Math.min(72, w * 0.12)}px 'Courier New', monospace`;
    ctx.fillStyle = ACCENT;
    ctx.fillText('HEXLOCK', w / 2, titleY);
    ctx.shadowBlur = 0;

    // Subtitle
    ctx.font = `${Math.min(16, w * 0.035)}px 'Courier New', monospace`;
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText('// NEURAL PATH CONNECTOR //', w / 2, titleY + 45);

    // Total stars
    ctx.font = `${Math.min(18, w * 0.04)}px 'Courier New', monospace`;
    ctx.fillStyle = '#ffee00';
    ctx.fillText(`★ ${this.saveData.totalStars}`, w / 2, titleY + 80);

    ctx.restore();

    // Buttons
    const btnW = Math.min(240, w * 0.6);
    const btnH = 50;
    const btnX = (w - btnW) / 2;
    let btnY = h * 0.48;

    this._drawButton(ctx, btnX, btnY, btnW, btnH, 'PLAY', ACCENT, () => {
      this.transition.start(() => { this.state = STATES.LEVELS; });
    });
    btnY += 70;

    // Daily puzzle
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    const dailyDone = this.saveData.dailyCompleted === todayStr;
    const dailyLabel = dailyDone ? 'DAILY ✓' : 'DAILY PUZZLE';
    const dailyColor = dailyDone ? TEXT_DIM : ACCENT2;

    this._drawButton(ctx, btnX, btnY, btnW, btnH, dailyLabel, dailyColor, () => {
      if (!dailyDone) {
        this.transition.start(() => {
          this.startLevel(0, true);
          this.state = STATES.PLAYING;
        });
      }
    });
    btnY += 70;

    // Sound toggle
    const soundLabel = this.audio.muted ? '♪ SOUND OFF' : '♪ SOUND ON';
    this._drawButton(ctx, btnX, btnY, btnW, btnH, soundLabel, TEXT_DIM, () => {
      this.audio.muted = !this.audio.muted;
      if (this.audio.muted) this.audio.stopAmbient();
    });

    // Version
    ctx.textAlign = 'center';
    ctx.font = `12px 'Courier New', monospace`;
    ctx.fillStyle = '#333';
    ctx.fillText('v1.0 // CrazyGames', w / 2, h - 20);
  }

  // ─── LEVEL SELECT ──────────────────────────────────────────
  renderLevelSelect(ctx, w, h) {
    this.buttons = [];

    // Header
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.min(28, w * 0.06)}px 'Courier New', monospace`;
    ctx.fillStyle = ACCENT;
    ctx.shadowColor = ACCENT;
    ctx.shadowBlur = 10;
    ctx.fillText('SELECT LEVEL', w / 2, 35);
    ctx.shadowBlur = 0;

    // Stars
    ctx.font = `14px 'Courier New', monospace`;
    ctx.fillStyle = '#ffee00';
    ctx.fillText(`★ ${this.saveData.totalStars}`, w / 2, 60);
    ctx.restore();

    // Back button
    this._drawButton(ctx, 10, 10, 60, 35, '< BACK', TEXT_DIM, () => {
      this.transition.start(() => { this.state = STATES.TITLE; });
    });

    // Grid of levels
    const cols = Math.max(3, Math.min(6, Math.floor((w - 40) / 75)));
    const btnSize = Math.min(60, (w - 40) / cols - 10);
    const startY = 85 - this.levelScrollY;
    const gapX = (w - cols * (btnSize + 10)) / 2 + 5;

    for (let i = 1; i <= MAX_LEVELS; i++) {
      const col = (i - 1) % cols;
      const row = Math.floor((i - 1) / cols);
      const bx = gapX + col * (btnSize + 10);
      const by = startY + row * (btnSize + 15);

      if (by < 70 || by > h + 50) continue; // Skip off-screen

      const data = this.saveData.levels['' + i];
      const completed = data && data.completed;
      const stars = data ? data.stars : 0;
      const unlocked = i === 1 || (this.saveData.levels['' + (i - 1)] && this.saveData.levels['' + (i - 1)].completed);

      // Button background
      ctx.save();
      if (unlocked) {
        ctx.strokeStyle = completed ? ACCENT : TILE_STROKE;
        ctx.fillStyle = completed ? '#0a1a1a' : TILE_FILL;
      } else {
        ctx.strokeStyle = '#111';
        ctx.fillStyle = '#080810';
      }
      ctx.lineWidth = completed ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, btnSize, btnSize, 6);
      ctx.fill();
      ctx.stroke();

      // Level number
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `bold ${btnSize * 0.35}px 'Courier New', monospace`;
      ctx.fillStyle = unlocked ? (completed ? ACCENT : TEXT_DIM) : '#333';
      ctx.fillText('' + i, bx + btnSize / 2, by + btnSize * 0.4);

      // Stars
      if (stars > 0) {
        ctx.font = `${btnSize * 0.22}px 'Courier New', monospace`;
        ctx.fillStyle = '#ffee00';
        ctx.fillText('★'.repeat(stars) + '☆'.repeat(3 - stars), bx + btnSize / 2, by + btnSize * 0.75);
      }

      // Perfect badge
      if (stars === 3) {
        ctx.fillStyle = '#ffee00';
        ctx.font = `bold ${btnSize * 0.15}px 'Courier New', monospace`;
        ctx.fillText('PERFECT', bx + btnSize / 2, by + btnSize * 0.92);
      }

      // Lock icon
      if (!unlocked) {
        ctx.font = `${btnSize * 0.3}px 'Courier New', monospace`;
        ctx.fillStyle = '#333';
        ctx.fillText('🔒', bx + btnSize / 2, by + btnSize * 0.6);
      }

      ctx.restore();

      // Click handler
      if (unlocked) {
        this.buttons.push({
          x: bx, y: by, w: btnSize, h: btnSize,
          action: ((lvl) => () => {
            this.transition.start(() => {
              this.startLevel(lvl);
              this.state = STATES.PLAYING;
            });
          })(i)
        });
      }
    }
  }

  // ─── GAME SCREEN ───────────────────────────────────────────
  renderGame(ctx, w, h) {
    this.buttons = [];

    if (!this.puzzle) return;

    // Top bar
    ctx.save();
    ctx.textBaseline = 'middle';

    // Back button
    this._drawButton(ctx, 10, 8, 50, 35, '< ', TEXT_DIM, () => {
      this.audio.stopAmbient();
      this.crazySdkGameplayStop();
      this.transition.start(() => {
        this.state = this.isDaily ? STATES.TITLE : STATES.LEVELS;
      });
    });

    // Level info
    ctx.textAlign = 'center';
    ctx.font = `bold 16px 'Courier New', monospace`;
    ctx.fillStyle = ACCENT;
    const levelText = this.isDaily ? 'DAILY PUZZLE' : `LEVEL ${this.currentLevel}`;
    ctx.fillText(levelText, w / 2, 25);

    // Moves counter
    ctx.font = `14px 'Courier New', monospace`;
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText(`MOVES: ${this.moves} / PAR: ${this.puzzle.par}`, w / 2, 45);

    // Hint button
    this._drawButton(ctx, w - 70, 8, 60, 35, 'HINT', '#ffee00', () => {
      this.requestHint();
    });

    ctx.restore();

    // Draw grid
    const energizedKeys = this.connectivity ? this.connectivity.energized : new Map();
    const energizedSet = new Set(energizedKeys.keys());

    for (const tile of this.puzzle.tiles.values()) {
      const animDelta = tile.animRotation - tile.rotation * 60;
      this.renderer.drawTile(tile, this.hexSize, this.gridOffsetX, this.gridOffsetY, energizedSet, animDelta);
    }

    // Connection status indicators
    if (this.connectivity) {
      const statusY = h - 30;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `12px 'Courier New', monospace`;

      const pathCount = this.connectivity.totalPaths;
      const solvedCount = this.connectivity.solvedPaths.size;
      const indicatorWidth = pathCount * 30;
      const startX = (w - indicatorWidth) / 2 + 15;

      for (let i = 0; i < pathCount; i++) {
        const colorIdx = this.puzzle.pathColors[i];
        const solved = this.connectivity.solvedPaths.has(colorIdx);
        const cx = startX + i * 30;

        ctx.fillStyle = solved ? PATH_COLORS[colorIdx] : PATH_COLORS_DIM[colorIdx];
        ctx.shadowColor = solved ? PATH_COLORS[colorIdx] : 'transparent';
        ctx.shadowBlur = solved ? 8 : 0;
        ctx.beginPath();
        ctx.arc(cx, statusY, 8, 0, TAU);
        ctx.fill();

        if (solved) {
          ctx.fillStyle = '#050510';
          ctx.font = 'bold 10px monospace';
          ctx.fillText('✓', cx, statusY);
        }
      }
      ctx.shadowBlur = 0;
      ctx.restore();
    }

    // Tutorial overlay
    if (this.showTutorial) {
      this.renderTutorialOverlay(ctx, w, h);
    }
  }

  renderTutorialOverlay(ctx, w, h) {
    if (this.currentLevel === 1 && this.tutorialStep >= 0 && this.tutorialStep <= 5) {
      this._renderLevel1Tutorial(ctx, w, h);
      return;
    }
    if (this.tutorialStep === 100) {
      this._renderTutorialReminder(ctx, w, h);
      return;
    }
  }

  _renderTutorialReminder(ctx, w, h) {
    // Brief reminder for levels 2-3
    ctx.save();
    ctx.fillStyle = 'rgba(5,5,16,0.75)';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 20;
    ctx.font = `bold ${Math.min(22, w * 0.05)}px 'Courier New', monospace`;
    ctx.fillStyle = '#00ffcc';
    ctx.fillText('Connect all paths!', w / 2, h * 0.4);
    ctx.shadowBlur = 0;

    ctx.font = `${Math.min(18, w * 0.04)}px 'Courier New', monospace`;
    ctx.fillStyle = '#ffee00';
    ctx.fillText('Fewer moves = more stars ⭐', w / 2, h * 0.48);

    ctx.font = `${Math.min(14, w * 0.03)}px 'Courier New', monospace`;
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText('Tap anywhere to start', w / 2, h * 0.58);
    ctx.restore();
  }

  _highlightTile(ctx, tile, color) {
    if (!tile) return;
    const [cx, cy] = hexToPixel(tile.col, tile.row, this.hexSize, this.gridOffsetX, this.gridOffsetY);
    const pulseSize = this.hexSize + 5 + Math.sin(this.titleTimer * 4) * 5;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.shadowColor = color;
    ctx.shadowBlur = 15;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const [vx, vy] = hexVertex(cx, cy, pulseSize, i);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.shadowBlur = 0;
    return [cx, cy];
  }

  _drawNextButton(ctx, w, h) {
    const btnW = 140, btnH = 44;
    const btnX = (w - btnW) / 2;
    const btnY = h * 0.78 - btnH / 2;
    ctx.save();
    ctx.strokeStyle = '#ffee00';
    ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(10,10,30,0.9)';
    ctx.beginPath();
    ctx.roundRect(btnX, btnY, btnW, btnH, 6);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 16px 'Courier New', monospace`;
    ctx.fillStyle = '#ffee00';
    ctx.shadowColor = '#ffee00';
    ctx.shadowBlur = 8;
    ctx.fillText('NEXT ▸', w / 2, h * 0.78);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  _renderLevel1Tutorial(ctx, w, h) {
    ctx.save();

    // Dark overlay for explanation steps (not step 4 — player needs to see the board)
    if (this.tutorialStep !== 4) {
      ctx.fillStyle = 'rgba(5,5,16,0.75)';
      ctx.fillRect(0, 0, w, h);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const step = this.tutorialStep;

    if (step === 0) {
      // Step 0: Welcome
      ctx.shadowColor = '#00ffcc';
      ctx.shadowBlur = 25;
      ctx.font = `bold ${Math.min(32, w * 0.07)}px 'Courier New', monospace`;
      ctx.fillStyle = '#00ffcc';
      ctx.fillText('Welcome to HexLock!', w / 2, h * 0.32);
      ctx.shadowBlur = 0;

      ctx.font = `${Math.min(16, w * 0.038)}px 'Courier New', monospace`;
      ctx.fillStyle = '#ffee00';
      ctx.fillText('Connect colored sources (◆)', w / 2, h * 0.44);
      ctx.fillText('to their matching targets (●)', w / 2, h * 0.49);
      ctx.fillText('by rotating tiles', w / 2, h * 0.54);

      ctx.font = `${Math.min(13, w * 0.03)}px 'Courier New', monospace`;
      ctx.fillStyle = TEXT_DIM;
      ctx.fillText('// NEURAL PATH CONNECTOR //', w / 2, h * 0.62);

      this._drawNextButton(ctx, w, h);

    } else if (step === 1) {
      // Step 1: Highlight source tile
      const tile = this.tutorialSourceTile;
      if (tile) {
        const [cx, cy] = this._highlightTile(ctx, tile, '#00ffff');

        // Arrow pointing at tile
        ctx.fillStyle = '#00ffff';
        ctx.beginPath();
        ctx.moveTo(cx, cy - this.hexSize - 18);
        ctx.lineTo(cx - 8, cy - this.hexSize - 32);
        ctx.lineTo(cx + 8, cy - this.hexSize - 32);
        ctx.closePath();
        ctx.fill();

        ctx.shadowColor = '#00ffff';
        ctx.shadowBlur = 10;
        ctx.font = `bold ${Math.min(15, w * 0.035)}px 'Courier New', monospace`;
        ctx.fillStyle = '#00ffff';
        ctx.fillText('This is a SOURCE', w / 2, h * 0.2);
        ctx.shadowBlur = 0;

        ctx.font = `${Math.min(13, w * 0.03)}px 'Courier New', monospace`;
        ctx.fillStyle = '#ffee00';
        ctx.fillText('◆ Light flows from here', w / 2, h * 0.25);
      }
      this._drawNextButton(ctx, w, h);

    } else if (step === 2) {
      // Step 2: Highlight target tile
      const tile = this.tutorialTargetTile;
      if (tile) {
        const [cx, cy] = this._highlightTile(ctx, tile, '#ff00ff');

        ctx.fillStyle = '#ff00ff';
        ctx.beginPath();
        ctx.moveTo(cx, cy - this.hexSize - 18);
        ctx.lineTo(cx - 8, cy - this.hexSize - 32);
        ctx.lineTo(cx + 8, cy - this.hexSize - 32);
        ctx.closePath();
        ctx.fill();

        ctx.shadowColor = '#ff00ff';
        ctx.shadowBlur = 10;
        ctx.font = `bold ${Math.min(15, w * 0.035)}px 'Courier New', monospace`;
        ctx.fillStyle = '#ff00ff';
        ctx.fillText('This is a TARGET', w / 2, h * 0.2);
        ctx.shadowBlur = 0;

        ctx.font = `${Math.min(13, w * 0.03)}px 'Courier New', monospace`;
        ctx.fillStyle = '#ffee00';
        ctx.fillText('● Connect the path here', w / 2, h * 0.25);
      }
      this._drawNextButton(ctx, w, h);

    } else if (step === 3) {
      // Step 3: Highlight a middle tile, explain rotation
      const tile = this.tutorialMiddleTile || this.tutorialSourceTile;
      if (tile) {
        const [cx, cy] = this._highlightTile(ctx, tile, '#ffee00');

        ctx.fillStyle = '#ffee00';
        ctx.beginPath();
        ctx.moveTo(cx, cy - this.hexSize - 18);
        ctx.lineTo(cx - 8, cy - this.hexSize - 32);
        ctx.lineTo(cx + 8, cy - this.hexSize - 32);
        ctx.closePath();
        ctx.fill();
      }

      ctx.shadowColor = '#ffee00';
      ctx.shadowBlur = 10;
      ctx.font = `bold ${Math.min(15, w * 0.035)}px 'Courier New', monospace`;
      ctx.fillStyle = '#ffee00';
      ctx.fillText('TAP tiles to ROTATE them', w / 2, h * 0.2);
      ctx.shadowBlur = 0;

      ctx.font = `${Math.min(13, w * 0.03)}px 'Courier New', monospace`;
      ctx.fillStyle = '#00ffcc';
      ctx.fillText('Align the paths to connect', w / 2, h * 0.25);
      ctx.fillText('source ◆ → target ●', w / 2, h * 0.30);

      this._drawNextButton(ctx, w, h);

    } else if (step === 4) {
      // Step 4: Free play — player solves the puzzle
      // Light overlay so they can see the board (no dark overlay was drawn for step 4)
      ctx.fillStyle = 'rgba(5,5,16,0.3)';
      ctx.fillRect(0, 0, w, h);

      // Highlight the suggested tile
      if (this.tutorialHintTile) {
        this._highlightTile(ctx, this.tutorialHintTile, '#ffee00');
      }

      // Top instruction
      ctx.font = `bold ${Math.min(14, w * 0.033)}px 'Courier New', monospace`;
      ctx.fillStyle = '#ffee00';
      ctx.shadowColor = '#ffee00';
      ctx.shadowBlur = 8;
      ctx.fillText('Now solve it! Tap the highlighted tile', w / 2, h - 45);
      ctx.shadowBlur = 0;

      // Wrong tap hint
      if (this.tutorialWrongTap) {
        ctx.font = `bold ${Math.min(13, w * 0.03)}px 'Courier New', monospace`;
        ctx.fillStyle = '#ff4466';
        ctx.shadowColor = '#ff4466';
        ctx.shadowBlur = 10;
        ctx.fillText('Try rotating the highlighted tile instead!', w / 2, h - 25);
        ctx.shadowBlur = 0;
      }

    } else if (step === 5) {
      // Step 5: Completion message (shown briefly before level complete screen)
      ctx.shadowColor = '#00ffcc';
      ctx.shadowBlur = 25;
      ctx.font = `bold ${Math.min(24, w * 0.055)}px 'Courier New', monospace`;
      ctx.fillStyle = '#00ffcc';
      ctx.fillText('Perfect!', w / 2, h * 0.35);
      ctx.shadowBlur = 0;

      ctx.font = `${Math.min(15, w * 0.035)}px 'Courier New', monospace`;
      ctx.fillStyle = '#ffee00';
      ctx.fillText('The path is connected!', w / 2, h * 0.43);
      ctx.fillText('Try to solve in as few', w / 2, h * 0.50);
      ctx.fillText('moves as possible for ⭐⭐⭐', w / 2, h * 0.55);
    }

    ctx.restore();
  }

  // ─── COMPLETE SCREEN ───────────────────────────────────────
  renderComplete(ctx, w, h) {
    this.buttons = [];

    const centerY = h * 0.3;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // "COMPLETE" text
    ctx.shadowColor = ACCENT;
    ctx.shadowBlur = 20;
    ctx.font = `bold ${Math.min(42, w * 0.09)}px 'Courier New', monospace`;
    ctx.fillStyle = ACCENT;
    ctx.fillText(this.isDaily ? 'DAILY COMPLETE!' : 'LEVEL COMPLETE!', w / 2, centerY);
    ctx.shadowBlur = 0;

    // Moves
    ctx.font = `16px 'Courier New', monospace`;
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText(`MOVES: ${this.moves} / PAR: ${this.puzzle.par}`, w / 2, centerY + 45);

    // Stars
    const starSize = 40;
    const starY = centerY + 100;
    for (let i = 0; i < 3; i++) {
      const sx = w / 2 + (i - 1) * 70;
      const earned = i < this.starAnimIdx;
      const scale = earned ? 1 + Math.sin(this.completeTimer * 3 + i) * 0.1 : 0.8;

      ctx.save();
      ctx.translate(sx, starY);
      ctx.scale(scale, scale);

      if (earned) {
        ctx.shadowColor = '#ffee00';
        ctx.shadowBlur = 15;
        ctx.fillStyle = '#ffee00';
      } else {
        ctx.fillStyle = '#333';
      }
      ctx.font = `${starSize}px 'Courier New', monospace`;
      ctx.fillText('★', 0, 0);
      ctx.restore();
    }

    // Perfect badge
    if (this.starsEarned === 3 && this.starAnimIdx >= 3) {
      ctx.font = `bold 16px 'Courier New', monospace`;
      ctx.fillStyle = '#ffee00';
      ctx.shadowColor = '#ffee00';
      ctx.shadowBlur = 10;
      ctx.fillText('✦ PERFECT ✦', w / 2, starY + 45);
      ctx.shadowBlur = 0;
    }

    ctx.restore();

    // Buttons
    const btnW = Math.min(220, w * 0.55);
    const btnH = 48;
    const btnX = (w - btnW) / 2;
    let btnY = h * 0.65;

    if (!this.isDaily && this.currentLevel < MAX_LEVELS) {
      this._drawButton(ctx, btnX, btnY, btnW, btnH, 'NEXT LEVEL >', ACCENT, () => {
        this.transition.start(() => {
          this.startLevel(this.currentLevel + 1);
          this.state = STATES.PLAYING;
        });
      });
      btnY += 60;
    }

    this._drawButton(ctx, btnX, btnY, btnW, btnH, 'LEVEL SELECT', TEXT_DIM, () => {
      this.transition.start(() => { this.state = STATES.LEVELS; });
    });
    btnY += 60;

    this._drawButton(ctx, btnX, btnY, btnW, btnH, 'MENU', TEXT_DIM, () => {
      this.transition.start(() => { this.state = STATES.TITLE; });
    });
  }

  // ─── UI HELPERS ────────────────────────────────────────────
  _drawButton(ctx, x, y, w, h, text, color, action) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.fillStyle = 'rgba(10,10,30,0.8)';

    // Rounded rect
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 4);
    ctx.fill();
    ctx.stroke();

    // Corner accents
    const cs = 6;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    // Top-left
    ctx.beginPath(); ctx.moveTo(x, y + cs); ctx.lineTo(x, y); ctx.lineTo(x + cs, y); ctx.stroke();
    // Top-right
    ctx.beginPath(); ctx.moveTo(x + w - cs, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + cs); ctx.stroke();
    // Bottom-left
    ctx.beginPath(); ctx.moveTo(x, y + h - cs); ctx.lineTo(x, y + h); ctx.lineTo(x + cs, y + h); ctx.stroke();
    // Bottom-right
    ctx.beginPath(); ctx.moveTo(x + w - cs, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - cs); ctx.stroke();

    // Text
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.min(16, h * 0.35)}px 'Courier New', monospace`;
    ctx.fillStyle = color;
    ctx.fillText(text, x + w / 2, y + h / 2);

    ctx.restore();

    this.buttons.push({ x, y, w, h, action });
  }
}

// ─── INIT ────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  // Polyfill roundRect if needed
  if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function(x, y, w, h, r) {
      if (typeof r === 'number') r = [r, r, r, r];
      const [tl, tr, br, bl] = r;
      this.moveTo(x + tl, y);
      this.lineTo(x + w - tr, y);
      this.quadraticCurveTo(x + w, y, x + w, y + tr);
      this.lineTo(x + w, y + h - br);
      this.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
      this.lineTo(x + bl, y + h);
      this.quadraticCurveTo(x, y + h, x, y + h - bl);
      this.lineTo(x, y + tl);
      this.quadraticCurveTo(x, y, x + tl, y);
      this.closePath();
    };
  }

  window.game = new Game();
});

})();
