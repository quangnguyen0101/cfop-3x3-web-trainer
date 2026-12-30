import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CubeState, COLOR_HEX, invertAlg, tokenize, invertToken, tokInfo } from './cube.js?v=10';
import { playTurnSound, playRotationSound } from './sound.js?v=10';

const SPACING = 1.015;
const CUBIE_SIZE = 0.94;
const STICKER_SIZE = 0.78;
const STICKER_RADIUS = 0.12;

function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

const STICKER_GEOM = new THREE.ShapeGeometry(roundedRectShape(STICKER_SIZE, STICKER_SIZE, STICKER_RADIUS), 10);
// Center shape geometry around origin and orient shapes for each face normal.
const FACE_TRANSFORMS = {
  '1,0,0': { pos: [0.486, 0, 0], rot: [0, Math.PI / 2, 0] },
  '-1,0,0': { pos: [-0.486, 0, 0], rot: [0, -Math.PI / 2, 0] },
  '0,1,0': { pos: [0, 0.486, 0], rot: [-Math.PI / 2, 0, 0] },
  '0,-1,0': { pos: [0, -0.486, 0], rot: [Math.PI / 2, 0, 0] },
  '0,0,1': { pos: [0, 0, 0.486], rot: [0, 0, 0] },
  '0,0,-1': { pos: [0, 0, -0.486], rot: [0, Math.PI, 0] },
};

export class Cube3D {
  constructor(container) {
    this.container = container;
    this.runId = 0;
    this._cancelAnim = null;
    this.state = new CubeState();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
    this.camera.position.set(5.3, 4.9, 6.5);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 14;
    this.controls.minPolarAngle = 0.1;
    this.controls.maxPolarAngle = Math.PI - 0.1;
    this.controls.target.set(0, 0, 0);

    // Lights
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(6, 9, 8);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xcfe0ff, 1.4);
    fill.position.set(-6, 3, -5);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 0.8);
    rim.position.set(0, -3, -7);
    this.scene.add(rim);

    this.cubeRoot = new THREE.Group();
    this.scene.add(this.cubeRoot);

    // Create one mesh per cubie in CubeState order.
    const bodyGeo = new RoundedBoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE, 4, 0.09);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0c1424, roughness: 0.42, metalness: 0.08 });
    this.stickerMeshes = [];
    this.meshes = this.state.cubies.map((cubie) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      g.add(body);
      const cellMeshes = [];
      for (const st of cubie.stickers) {
        const key = st.normal.join(',');
        const tf = FACE_TRANSFORMS[key];
        const mat = new THREE.MeshStandardMaterial({
          color: COLOR_HEX[st.color], roughness: 0.48, metalness: 0.0,
          side: THREE.DoubleSide,
        });
        const sticker = new THREE.Mesh(STICKER_GEOM, mat);
        sticker.position.set(...tf.pos);
        sticker.rotation.set(...tf.rot);
        g.add(sticker);
        cellMeshes.push(sticker);
      }
      this.stickerMeshes.push(cellMeshes);
      this.cubeRoot.add(g);
      return g;
    });

    this.section = 'F2L';
    this.updateStickerColors();
    this.syncMeshes();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    const animate = () => {
      this.animationFrame = requestAnimationFrame(animate);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  setSection(section) {
    this.section = section;
    this.updateStickerColors();
  }

  updateStickerColors() {
    const GRAY = 0x8f97a6;
    const section = this.section;
    for (let i = 0; i < this.state.cubies.length; i++) {
      const cubie = this.state.cubies[i];
      for (let j = 0; j < cubie.stickers.length; j++) {
        const st = cubie.stickers[j];
        let color = GRAY;
        if (section === 'F2L') {
          // Only cross / F2L pieces (home in bottom two layers) + centers stay colored;
          // last-layer stickers are grayed out like the formula booklet.
          if (cubie.isCenter || cubie.home[1] < 1) color = COLOR_HEX[st.color];
        } else if (section === 'OLL') {
          // Only the yellow orientation stickers of the last layer are highlighted.
          if (cubie.home[1] === 1 && st.color === 'U') color = COLOR_HEX[st.color];
        } else if (section === 'PLL') {
          // Last layer keeps all colors (yellow top + side colors); lower layers gray.
          if (cubie.home[1] === 1) color = COLOR_HEX[st.color];
        }
        this.stickerMeshes[i][j].material.color.setHex(color);
      }
    }
  }

  resize() {
    const w = this.container.clientWidth || 600;
    const h = this.container.clientHeight || 440;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  syncMeshes() {
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < this.state.cubies.length; i++) {
      const c = this.state.cubies[i];
      const mesh = this.meshes[i];
      mesh.position.set(c.pos[0] * SPACING, c.pos[1] * SPACING, c.pos[2] * SPACING);
      const r = c.rot;
      m4.set(
        r[0][0], r[0][1], r[0][2], 0,
        r[1][0], r[1][1], r[1][2], 0,
        r[2][0], r[2][1], r[2][2], 0,
        0, 0, 0, 1,
      );
      mesh.quaternion.setFromRotationMatrix(m4);
    }
  }

  cancelPlayback() {
    this.runId++;
    if (this._cancelAnim) this._cancelAnim();
  }

  reset() {
    this.cancelPlayback();
    this.state = new CubeState();
    this.syncMeshes();
  }

  applyAlgorithmInstant(alg) {
    for (const tok of tokenize(alg)) {
      this.state.applyToken(tok);
    }
    this.syncMeshes();
  }

  scrambleToInverse(alg) {
    this.reset();
    this.applyAlgorithmInstant(invertAlg(alg));
  }

  animateToken(token, ms = 240) {
    return new Promise((resolve) => {
      const d = tokInfo(token);
      const isCubeRotation = ['x', 'y', 'z'].includes(d.base);
      if (!isCubeRotation) playTurnSound(Math.abs(d.quarterCount));
      const selected = [];
      for (let i = 0; i < this.state.cubies.length; i++) {
        if (d.predicate(this.state.cubies[i])) selected.push(this.meshes[i]);
      }
      const pivot = new THREE.Group();
      this.cubeRoot.add(pivot);
      for (const m of selected) pivot.add(m);
      const angle = d.angle * Math.PI / 2;
      const duration = ms * (Math.abs(d.quarterCount) === 2 ? 1.45 : 1);
      if (isCubeRotation) playRotationSound(Math.abs(d.quarterCount), duration);
      let start = null;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        this._cancelAnim = null;
        for (const m of selected) this.cubeRoot.add(m);
        pivot.removeFromParent();
        this.state.applyToken(token);
        this.syncMeshes();
        resolve();
      };
      this._cancelAnim = finish;
      const step = (ts) => {
        if (finished) return;
        if (start === null) start = ts;
        const t = Math.min(1, (ts - start) / duration);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        pivot.rotation[d.axis] = angle * e;
        if (t < 1) requestAnimationFrame(step);
        else finish();
      };
      requestAnimationFrame(step);
    });
  }

  async runSequence(tokens, opts = {}) {
    const { ms = 280, onStep, onDone, onCancel } = opts;
    this.cancelPlayback();
    const myRun = ++this.runId;
    for (let i = 0; i < tokens.length; i++) {
      if (myRun !== this.runId) return false;
      if (onStep) onStep(i, tokens[i]);
      await this.animateToken(tokens[i], ms);
      if (myRun !== this.runId) { if (onCancel) onCancel(); return false; }
    }
    if (onDone) onDone();
    return true;
  }

  playAlgorithm(alg, opts = {}) {
    return this.runSequence(tokenize(alg), opts);
  }
}
