import { mat3, mat4, vec3, vec4 } from 'gl-matrix';
import { check, type Geometry } from './glb';
import { state, type Pose, type Preview } from './model-preview';

export type Settings = { pose: Pose; solo?: string };
export type Camera = { yaw: number; pitch: number; zoom: number };
export const initialCamera = { yaw: -2.34, pitch: 0.38, zoom: 1.32 };

const vertex = `
attribute vec3 position,normal;
uniform mat4 mvp;
uniform mat3 normals;
varying vec3 n;
void main(){
 gl_Position=mvp*vec4(position,1.);
 n=normals*normal;
}`;
const fragment = `
precision highp float;
varying vec3 n;
uniform vec4 color;
uniform vec3 keyDirection,keyColor;
void main(){
 vec3 nn=normalize(n);
 float diffuse=max(0.,dot(nn,normalize(keyDirection)));
 float fill=max(0.,dot(nn,normalize(vec3(.8,.2,-.25))));
 vec3 lit=color.rgb*(vec3(.38+.22*fill)+keyColor*.59*diffuse)+vec3(.09*pow(diffuse,18.));
 gl_FragColor=vec4(pow(max(lit,vec3(0.)),vec3(.4545)),color.a);
}`;

// Fit the initial assembly once. Moving a control or hiding a panel must not move the camera.
export function bounds(preview: Preview) {
  const min = vec3.fromValues(Infinity, Infinity, Infinity),
    max = vec3.fromValues(-Infinity, -Infinity, -Infinity);
  const v = vec3.create();
  let budget = 8_000_000;
  for (const p of preview.placements) {
    const world = state(p, p.initial).world;
    for (const {
      mesh: { pos },
      i,
    } of p.geometry.draws) {
      budget -= pos.count;
      check(budget >= 0);
      for (let k = 0; k < pos.count; k++) {
        vec3.set(v, pos.get(k), pos.get(k, 1), pos.get(k, 2));
        vec3.transformMat4(v, v, world[i]);
        vec3.min(min, min, v);
        vec3.max(max, max, v);
      }
    }
  }
  const span = vec3.dist(min, max);
  check(Number.isFinite(span) && span > 0);
  return { center: vec3.lerp(vec3.create(), min, max, 0.5), span };
}
export function renderer(gl: WebGL2RenderingContext, preview: Preview) {
  const { center, span } = bounds(preview);
  const program = gl.createProgram();
  check(program);
  function shader(type: number, source: string) {
    const s = gl.createShader(type);
    check(s);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    check(gl.getShaderParameter(s, gl.COMPILE_STATUS));
    gl.attachShader(program!, s);
    gl.deleteShader(s);
  }
  shader(gl.VERTEX_SHADER, vertex);
  shader(gl.FRAGMENT_SHADER, fragment);
  gl.linkProgram(program);
  check(gl.getProgramParameter(program, gl.LINK_STATUS));
  gl.useProgram(program);
  const direction = gl.getUniformLocation(program, 'keyDirection');
  const lightColor = gl.getUniformLocation(program, 'keyColor');
  const position = gl.getAttribLocation(program, 'position'),
    normal = gl.getAttribLocation(program, 'normal');
  const color = gl.getUniformLocation(program, 'color'),
    mvp = gl.getUniformLocation(program, 'mvp'),
    normals = gl.getUniformLocation(program, 'normals');
  const buffers = new Map<Geometry, WebGLBuffer[]>();
  for (const { geometry: g } of preview.placements) {
    if (buffers.has(g)) continue;
    buffers.set(
      g,
      [gl.ARRAY_BUFFER, gl.ELEMENT_ARRAY_BUFFER].map((target) => {
        const buf = gl.createBuffer();
        check(buf);
        gl.bindBuffer(target, buf);
        gl.bufferData(target, g.bin, gl.STATIC_DRAW);
        return buf;
      }),
    );
  }
  gl.enable(gl.DEPTH_TEST);
  gl.enableVertexAttribArray(position);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  function prepare(settings: Settings[]) {
    return preview.placements
      .flatMap((p, index) => {
        const { pose, solo } = settings[index],
          s = state(p, pose);
        return p.geometry.draws
          .filter((d) => s.visible(d.key, solo))
          .map(({ i, mesh }) => {
            const model = s.world[i],
              rgba = mesh.color(s.variant);
            return { model, mesh, rgba, buffers: buffers.get(p.geometry)! };
          });
      })
      .sort((a, b) => b.rgba[3] - a.rgba[3]);
  }
  let prev: Settings[] | undefined,
    items: ReturnType<typeof prepare> = [];
  function draw(camera: Camera, settings: Settings[]) {
    if (prev !== settings) {
      items = prepare(settings);
      prev = settings;
    }
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight,
      aspect = w / h;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.88, 0.9, 0.92, 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const radius = (span * 0.51) / camera.zoom,
      rx = radius * Math.max(aspect, 1),
      ry = radius * Math.max(1 / aspect, 1);
    const projection = mat4.ortho(mat4.create(), -rx, rx, -ry, ry, -span * 4, span * 4);
    const view = mat4.create();
    mat4.rotateX(view, view, camera.pitch);
    mat4.rotateY(view, view, camera.yaw);
    mat4.translate(view, view, vec3.negate(vec3.create(), center));
    // Use root presentation hints on first open/reset. Dragging returns to the orbit camera.
    if (preview.camera && camera === initialCamera) {
      const inverse = mat4.invert(view, preview.camera.matrix);
      check(inverse);
      const depth = vec3.distance(center, mat4.getTranslation(vec3.create(), preview.camera.matrix));
      mat4.perspective(projection, preview.camera.fov, aspect, span * 0.001, depth + span * 4);
    }
    if (preview.light) {
      const { matrix, color, lux } = preview.light;
      const dir = vec4.fromValues(0, 0, 1, 0);
      vec4.transformMat4(dir, dir, matrix);
      vec4.transformMat4(dir, dir, view);
      gl.uniform3f(direction, dir[0], dir[1], dir[2]);
      const intensity = Math.min(2, Math.sqrt(lux / 500));
      gl.uniform3f(lightColor, color[0] * intensity, color[1] * intensity, color[2] * intensity);
    } else {
      gl.uniform3f(direction, -0.45, 0.75, 0.55);
      gl.uniform3f(lightColor, 1, 1, 1);
    }
    const mv = mat4.create(),
      matrix = mat4.create(),
      n = mat3.create();
    let bound: WebGLBuffer[] | undefined;
    for (const {
      model,
      mesh: { pos, idx, normal: norm },
      rgba,
      buffers: pair,
    } of items) {
      if (bound !== pair) {
        gl.bindBuffer(gl.ARRAY_BUFFER, pair[0]);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pair[1]);
        bound = pair;
      }
      mat4.multiply(mv, view, model);
      mat4.multiply(matrix, projection, mv);
      if (!mat3.normalFromMat4(n, mv)) continue;
      gl.uniformMatrix4fv(mvp, false, matrix as Float32Array);
      gl.uniformMatrix3fv(normals, false, n as Float32Array);
      gl.uniform4f(color, rgba[0], rgba[1], rgba[2], rgba[3]);
      gl.depthMask(rgba[3] >= 1);
      gl.vertexAttribPointer(position, 3, pos.type, pos.norm, pos.stride, pos.offset);
      if (norm) {
        gl.enableVertexAttribArray(normal);
        gl.vertexAttribPointer(normal, 3, norm.type, norm.norm, norm.stride, norm.offset);
      } else {
        gl.disableVertexAttribArray(normal);
        gl.vertexAttrib3f(normal, 0, 1, 0);
      }
      if (idx) gl.drawElements(gl.TRIANGLES, idx.count, idx.type, idx.offset);
      else gl.drawArrays(gl.TRIANGLES, 0, pos.count);
    }
    gl.flush();
  }
  return {
    draw,
    dispose() {
      for (const pair of buffers.values()) for (const buffer of pair) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
