// 3x3x3 cube simulator: 26 cubies, position + orientation matrix.
// Move semantics match the verification Python scripts (full_cube.py).

export const FACE_LETTERS = ['U', 'D', 'F', 'B', 'R', 'L'];
export const VEC_TO_FACE = {
  '0,1,0': 'U', '0,-1,0': 'D', '0,0,1': 'F', '0,0,-1': 'B', '1,0,0': 'R', '-1,0,0': 'L',
};
export const FACE_VEC = {
  U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0],
};
export const COLOR_HEX = {
  U: 0xffd500, D: 0xf5f7fa, F: 0x2563eb, B: 0x059669, R: 0xe11d48, L: 0xf97316,
};
export const COLOR_NAME_VI = {
  U: 'Vàng', D: 'Trắng', F: 'Xanh dương', B: 'Xanh lá', R: 'Đỏ', L: 'Cam',
};

const BASE = {
  U: ['y', 1, -1], D: ['y', -1, 1],
  R: ['x', 1, -1], L: ['x', -1, 1],
  F: ['z', 1, -1], B: ['z', -1, 1],
};
const AXIS_INDEX = { x: 0, y: 1, z: 2 };

export function rotv(axis, sign, v) {
  const [x, y, z] = v;
  if (axis === 'x') return sign === 1 ? [x, -z, y] : [x, z, -y];
  if (axis === 'y') return sign === 1 ? [z, y, -x] : [-z, y, x];
  return sign === 1 ? [-y, x, z] : [y, -x, z];
}

const ID_MAT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

function matVec(m, v) {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

function matMul(a, b) {
  const out = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      out[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
    }
  }
  return out;
}

function rotMat(axis, sign) {
  // Columns are images of basis vectors.
  const ex = rotv(axis, sign, [1, 0, 0]);
  const ey = rotv(axis, sign, [0, 1, 0]);
  const ez = rotv(axis, sign, [0, 0, 1]);
  return [
    [ex[0], ey[0], ez[0]],
    [ex[1], ey[1], ez[1]],
    [ex[2], ey[2], ez[2]],
  ];
}

export function tokenize(alg) {
  const cleaned = alg
    .replace(/[()\[\]{}]/g, ' ')
    .replace(/\s+'/g, "'")
    .replace(/\s+2'/g, "2'")
    .replace(/\s+2\b/g, '2');
  return cleaned.split(/\s+/).filter(Boolean);
}

export function parseToken(token) {
  const m = token.match(/^([UDLRFBMESurlfdbxyzXYZ])([0-9]?)('?)$/);
  if (!m) throw new Error(`Invalid move token: ${token}`);
  let base = m[1];
  if ('XYZ'.includes(base)) base = base.toLowerCase();
  const num = m[2] || '';
  const prime = m[3] === "'";
  const quarterCount = (num === '2' ? 2 : 1) * (prime ? -1 : 1);
  return { token, base, num, prime, quarterCount };
}

export function invertToken(token) {
  const p = parseToken(token);
  if (p.num === '2') return p.base + '2'; // 180 degree turn is its own inverse
  return p.base + (p.prime ? '' : "'");
}

export function invertAlg(alg) {
  return tokenize(alg).reverse().map(invertToken).join(' ');
}

function moveDescriptor(tok) {
  const p = parseToken(tok);
  const base = p.base;
  let axis, layer, cw, predicate;
  if (BASE[base]) {
    [axis, layer, cw] = BASE[base];
    const idx = AXIS_INDEX[axis];
    predicate = (cubie) => cubie.pos[idx] === layer;
  } else if ('urlfdb'.includes(base)) {
    const up = base.toUpperCase();
    [axis, layer, cw] = BASE[up];
    const idx = AXIS_INDEX[axis];
    predicate = (cubie) => cubie.pos[idx] === layer || cubie.pos[idx] === 0;
  } else if ('MES'.includes(base)) {
    const mp = { M: 'L', E: 'D', S: 'F' }[base];
    [axis, layer, cw] = BASE[mp];
    const idx = AXIS_INDEX[axis];
    predicate = (cubie) => cubie.pos[idx] === 0;
  } else if ('xyz'.includes(base)) {
    const rp = { x: 'R', y: 'U', z: 'F' }[base];
    [axis, layer, cw] = BASE[rp];
    predicate = () => true;
  } else {
    throw new Error(`Unsupported move: ${tok}`);
  }
  const signQuarter = p.quarterCount > 0 ? 1 : -1;
  const reps = Math.abs(p.quarterCount);
  const angle = cw * p.quarterCount; // in quarter turns, signed
  return { ...p, axis, cw, predicate, signQuarter, reps, angle };
}

export { moveDescriptor };

export class CubeState {
  constructor(other = null) {
    if (other) {
      this.cubies = other.cubies.map((c) => ({
        home: c.home.slice(),
        pos: c.pos.slice(),
        rot: c.rot.map((r) => r.slice()),
        stickers: c.stickers,
        isCenter: c.isCenter,
      }));
      return;
    }
    this.cubies = [];
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          if (x === 0 && y === 0 && z === 0) continue;
          const home = [x, y, z];
          const stickers = [];
          if (x === 1) stickers.push({ normal: [1, 0, 0], color: 'R' });
          if (x === -1) stickers.push({ normal: [-1, 0, 0], color: 'L' });
          if (y === 1) stickers.push({ normal: [0, 1, 0], color: 'U' });
          if (y === -1) stickers.push({ normal: [0, -1, 0], color: 'D' });
          if (z === 1) stickers.push({ normal: [0, 0, 1], color: 'F' });
          if (z === -1) stickers.push({ normal: [0, 0, -1], color: 'B' });
          this.cubies.push({ home, pos: home.slice(), rot: ID_MAT.map((r) => r.slice()), stickers, isCenter: stickers.length === 1 });
        }
      }
    }
  }

  clone() {
    return new CubeState(this);
  }

  applyToken(token) {
    const d = moveDescriptor(token);
    for (let r = 0; r < d.reps; r++) {
      const sign = d.cw * d.signQuarter;
      const rm = rotMat(d.axis, sign);
      for (const cubie of this.cubies) {
        if (!d.predicate(cubie)) continue;
        cubie.pos = rotv(d.axis, sign, cubie.pos);
        cubie.rot = matMul(rm, cubie.rot);
      }
    }
  }

  applyAlg(alg) {
    for (const tok of tokenize(alg)) this.applyToken(tok);
  }

  isPieceSolved(cubie) {
    if (cubie.pos[0] !== cubie.home[0] || cubie.pos[1] !== cubie.home[1] || cubie.pos[2] !== cubie.home[2]) return false;
    if (cubie.isCenter) return true; // centers can rotate in place, color unchanged
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        if (cubie.rot[i][j] !== ID_MAT[i][j]) return false;
      }
    }
    return true;
  }

  isSolved() {
    return this.cubies.every((c) => this.isPieceSolved(c));
  }

  colorAt(pos, normal) {
    for (const c of this.cubies) {
      if (c.pos[0] !== pos[0] || c.pos[1] !== pos[1] || c.pos[2] !== pos[2]) continue;
      for (const s of c.stickers) {
        const n = matVec(c.rot, s.normal);
        if (n[0] === normal[0] && n[1] === normal[1] && n[2] === normal[2]) return s.color;
      }
    }
    return null;
  }

  centerNormalized() {
    // centers are cubies with one sticker, home position unit vector
    const centers = this.cubies.filter((c) => c.isCenter);
    const solvedCenters = centers.every((c) => c.pos[0] === c.home[0] && c.pos[1] === c.home[1] && c.pos[2] === c.home[2]);
    if (solvedCenters) return this;
    for (const seq of ROTATION_SEQS) {
      const clone = this.clone();
      for (const tok of seq) clone.applyToken(tok);
      const ok = clone.cubies.filter((c) => c.isCenter).every((c) => c.pos[0] === c.home[0] && c.pos[1] === c.home[1] && c.pos[2] === c.home[2]);
      if (ok) return clone;
    }
    return null;
  }

  // all pieces in bottom 2 layers sorted
  bottomLayersSolved() {
    return this.cubies.every((c) => {
      if (c.home[1] === 1) return true; // top layer pieces free
      return this.isPieceSolved(c);
    });
  }

  crossSolved() {
    const crossHomes = [[0, -1, 1], [1, -1, 0], [0, -1, -1], [-1, -1, 0]];
    return crossHomes.every((hp) => {
      const c = this.cubies.find((x) => x.home[0] === hp[0] && x.home[1] === hp[1] && x.home[2] === hp[2]);
      return c && this.isPieceSolved(c);
    });
  }

  ollOriented() {
    for (let x = -1; x <= 1; x++) {
      for (let z = -1; z <= 1; z++) {
        if (this.colorAt([x, 1, z], [0, 1, 0]) !== 'U') return false;
      }
    }
    return true;
  }
}

// 24 whole-cube rotations as token sequences.
const ROTATION_SEQS = (() => {
  const dirs = ['x', 'y'];
  const solved = new CubeState();
  const centerCubies = solved.cubies.filter((c) => c.isCenter);
  const key = (st) => st.cubies.filter((c) => c.isCenter).map((c) => `${c.home.join(',')}:${c.pos.join(',')}`).join('|');
  const start = new CubeState();
  const startKey = key(start);
  const queue = [[start, []]];
  const seen = new Map([[startKey, []]]);
  while (queue.length) {
    const [st, seq] = queue.shift();
    if (seen.size >= 24) break;
    for (const turn of ['x', 'y']) {
      const ns = st.clone();
      ns.applyToken(turn);
      const k = key(ns);
      if (!seen.has(k)) {
        const nsSeq = [...seq, turn];
        seen.set(k, nsSeq);
        queue.push([ns, nsSeq]);
      }
    }
  }
  return Array.from(seen.values());
})();

export function stateFromAlg(alg, inverse = true) {
  const st = new CubeState();
  st.applyAlg(inverse ? invertAlg(alg) : alg);
  return st;
}

export function solvedState() {
  return new CubeState();
}

// ---------- signatures for verification ----------
export function ollSignature(st) {
  const norm = st.centerNormalized();
  if (!norm) return { error: 'Không chuẩn hóa được tâm cube' };
  if (!norm.crossSolved() || !norm.bottomLayersSolved()) return { error: 'Khối 2 tầng đầu chưa giải' };
  const readMask = (state) => {
    const top = [];
    for (let z = -1; z <= 1; z++) {
      for (let x = -1; x <= 1; x++) {
        top.push(state.colorAt([x, 1, z], [0, 1, 0]) === 'U' ? '1' : '0');
      }
    }
    const sides = [];
    for (const [normal, coords] of [
      [[0, 0, 1], [[-1, 1, 1], [0, 1, 1], [1, 1, 1]]],
      [[1, 0, 0], [[1, 1, 1], [1, 1, 0], [1, 1, -1]]],
      [[0, 0, -1], [[1, 1, -1], [0, 1, -1], [-1, 1, -1]]],
      [[-1, 0, 0], [[-1, 1, -1], [-1, 1, 0], [-1, 1, 1]]],
    ]) {
      for (const p of coords) sides.push(state.colorAt(p, normal) === 'U' ? '1' : '0');
    }
    return top.join('') + '|' + sides.join('');
  };
  const variants = [];
  const c = norm.clone();
  for (let k = 0; k < 4; k++) {
    variants.push(readMask(c));
    c.applyToken('U');
  }
  return { signature: variants.sort()[0], orientationSolved: norm.ollOriented() };
}

function homePosToName(home) {
  const keys = [];
  if (home[0] > 0) keys.push('R');
  if (home[0] < 0) keys.push('L');
  if (home[1] > 0) keys.push('U');
  if (home[1] < 0) keys.push('D');
  if (home[2] > 0) keys.push('F');
  if (home[2] < 0) keys.push('B');
  return keys.sort().join('');
}

export function pllSignature(st) {
  const norm = st.centerNormalized();
  if (!norm) return { error: 'Không chuẩn hóa được tâm cube' };
  if (!norm.crossSolved() || !norm.bottomLayersSolved()) return { error: 'Khối 2 tầng đầu chưa giải' };
  if (!norm.ollOriented()) return { error: 'Tầng cuối chưa định hướng xong (chưa phải PLL)' };
  const cornerPositions = [[1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1]];
  const edgePositions = [[0, 1, 1], [1, 1, 0], [0, 1, -1], [-1, 1, 0]];
  const read = (state) => {
    const corners = cornerPositions.map((pos) => {
      const c = state.cubies.find((x) => x.pos[0] === pos[0] && x.pos[1] === pos[1] && x.pos[2] === pos[2]);
      return homePosToName(c.home);
    });
    const edges = edgePositions.map((pos) => {
      const c = state.cubies.find((x) => x.pos[0] === pos[0] && x.pos[1] === pos[1] && x.pos[2] === pos[2]);
      return homePosToName(c.home);
    });
    return corners.join(',') + '|' + edges.join(',');
  };
  const all = [];
  const c = norm.clone();
  for (let k = 0; k < 4; k++) {
    all.push(read(c));
    c.applyToken('U');
  }
  return { signature: all.sort()[0] };
}

export function f2lSignature(st) {
  const norm = st.centerNormalized();
  if (!norm) return { error: 'Không chuẩn hóa được tâm cube' };
  if (!norm.crossSolved()) return { error: 'Cross chưa giải' };
  const slotHomes = {
    FR: [[1, -1, 1], [1, 0, 1]],
    FL: [[-1, -1, 1], [-1, 0, 1]],
    BL: [[-1, -1, -1], [-1, 0, -1]],
    BR: [[1, -1, -1], [1, 0, -1]],
  };
  const unsolved = [];
  for (const [slot, [ch, eh]] of Object.entries(slotHomes)) {
    const cc = norm.cubies.find((c) => c.home.join(',') === ch.join(','));
    const ec = norm.cubies.find((c) => c.home.join(',') === eh.join(','));
    if (!norm.isPieceSolved(cc) || !norm.isPieceSolved(ec)) unsolved.push(slot);
  }
  if (unsolved.length !== 1) return { error: `Số slot F2L chưa giải = ${unsolved.length} (${unsolved.join(', ')})` };
  const slot = unsolved[0];
  const [ch, eh] = slotHomes[slot];
  const cc = norm.cubies.find((c) => c.home.join(',') === ch.join(','));
  const ec = norm.cubies.find((c) => c.home.join(',') === eh.join(','));
  const descCorner = `C@${cc.pos.join(',')}:${cc.stickers.map((s) => {
    const n = matVec(cc.rot, s.normal);
    return `${VEC_TO_FACE[n.join(',')]}${s.color}`;
  }).sort().join(',')}`;
  const descEdge = `E@${ec.pos.join(',')}:${ec.stickers.map((s) => {
    const n = matVec(ec.rot, s.normal);
    return `${VEC_TO_FACE[n.join(',')]}${s.color}`;
  }).sort().join(',')}`;
  return { signature: `${slot}|${descCorner}|${descEdge}` };
}

export function tokInfo(token) {
  return moveDescriptor(token);
}
