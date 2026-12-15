// A fake webcam showing rendered people, good enough for the real face and body models to find them.
// Runs in the page: await page.evaluate(installPeopleCam) before the camera starts, then
// window.peopleCam.show([{ arms: 'up' | 'down', x, z }], { desk, hideLeft }).
async function installPeopleCam() {
  const T = await import('three');
  const R = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  R.setSize(640, 480, false);
  const scene = new T.Scene(), people = new T.Group(); scene.add(people);
  scene.background = new T.Color('#9aa6ad');
  scene.add(new T.HemisphereLight('#fff', '#776655', 2.2));
  const sun = new T.DirectionalLight('#fff', 1.6); sun.position.set(-2, 3, 4); scene.add(sun);
  const mat = (color) => new T.MeshStandardMaterial({ color, roughness: 0.8 });
  const skin = mat('#c98f6b'), shirt = mat('#27406e'), hair = mat('#24170f'), white = mat('#eee'), dark = mat('#111'), lip = mat('#8d4038'), wood = mat('#6b4a2f');
  const V = (a) => new T.Vector3(...a);

  function human({ arms, x = 0, z = 0, hideLeft = false }) {
    const g = new T.Group();
    let into = g;
    const ball = (r, p, m, s = [1, 1, 1]) => { const o = new T.Mesh(new T.SphereGeometry(r, 32, 24), m); o.position.set(...p); o.scale.set(...s); into.add(o); };
    const limb = (a, b, r1, r2, m) => {
      const d = V(b).sub(V(a)), o = new T.Mesh(new T.CylinderGeometry(r2, r1, d.length(), 24), m);
      o.position.copy(V(a)).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(V([0, 1, 0]), d.normalize());
      into.add(o); ball(r1, a, m); ball(r2, b, m);
    };
    ball(0.1, [0, 1.62, 0], skin, [0.78, 1.15, 0.95]); ball(0.108, [0, 1.66, -0.025], hair, [0.82, 1.05, 0.95]);
    for (const s of [-1, 1]) {
      ball(0.013, [s * 0.032, 1.635, 0.083], white, [1.3, 0.8, 0.6]); ball(0.007, [s * 0.032, 1.635, 0.091], dark);
      ball(0.014, [s * 0.032, 1.66, 0.086], hair, [1.5, 0.3, 0.5]); ball(0.02, [s * 0.08, 1.62, 0], skin, [0.4, 1, 0.7]);
    }
    ball(0.014, [0, 1.605, 0.1], skin, [0.9, 1.3, 1.2]); ball(0.02, [0, 1.565, 0.083], lip, [1.2, 0.35, 0.5]);
    limb([0, 1.42, 0], [0, 1.54, 0], 0.055, 0.05, skin);
    ball(0.2, [0, 1.28, 0], shirt, [0.95, 1, 0.55]); ball(0.17, [0, 1.05, 0], shirt, [0.95, 1.2, 0.6]);
    limb([-0.17, 1.4, 0], [0.17, 1.4, 0], 0.065, 0.065, shirt);
    for (const s of [-1, 1]) {   // +1: the person's left
      if (s === 1 && hideLeft) continue;
      const E = arms === 'up' ? [s * 0.42, 1.28, 0.05] : [s * 0.25, 1.12, 0.02];
      const W = arms === 'up' ? [s * 0.45, 1.55, 0.1] : [s * 0.28, 0.88, 0.08];
      limb([s * 0.19, 1.4, 0], E, 0.055, 0.043, shirt); limb(E, W, 0.04, 0.028, skin);
      const d = V(W).sub(V(E)).normalize(), H = V(W).addScaledVector(d, 0.05);
      ball(0.04, H.toArray(), skin, [0.9, 1.2, 0.5]);
      for (let i = 0; i < 4; i++) { const q = H.clone().add(V([(i - 1.5) * 0.018, 0, 0])); limb(q.toArray(), q.clone().addScaledVector(d, 0.1).toArray(), 0.009, 0.008, skin); }
      limb(H.toArray(), H.clone().addScaledVector(d, 0.04).add(V([-s * 0.06, 0, 0])).toArray(), 0.01, 0.009, skin);
    }
    g.position.set(x, 0, z);
    return g;
  }

  const cam = new T.PerspectiveCamera(45, 4 / 3, 0.1, 20);
  cam.position.set(0, 1.4, 1.3); cam.lookAt(0, 1.35, 0);
  const desk = new T.Mesh(new T.BoxGeometry(3, 0.9, 0.1), wood); desk.position.set(0, 0.68, 0.35); scene.add(desk);
  const draw = () => R.render(scene, cam);
  const show = (list, opts = {}) => { people.clear(); for (const p of list) people.add(human(p)); desk.visible = !!opts.desk; draw(); };
  show([]);
  setInterval(draw, 50);   // the stream only delivers a frame when the canvas is drawn
  const stream = R.domElement.captureStream(20);
  navigator.mediaDevices.getUserMedia = async () => stream.clone();
  window.peopleCam = { show, canvas: R.domElement };
}
module.exports = { installPeopleCam };
