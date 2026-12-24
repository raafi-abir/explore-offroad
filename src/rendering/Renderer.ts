import * as THREE from 'three';

/**
 * Detects software WebGL (SwiftShader, llvmpipe, WARP) from the GPU renderer string
 * so we only scale rendering cost — never changing scene content or logic.
 */
export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class Renderer {
  public readonly instance: THREE.WebGLRenderer;
  public readonly isSoftwareGl: boolean;
  public readonly available: boolean;
  private resizeHandler: (() => void) | null = null;
  private onResizeCallback: ((w: number, h: number) => void) | null = null;

  constructor(private readonly container: HTMLElement) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.available = Renderer.isWebGLAvailable();

    this.instance = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.instance.outputColorSpace = THREE.SRGBColorSpace;
    this.instance.toneMapping = THREE.ACESFilmicToneMapping;
    this.instance.toneMappingExposure = 1.06;
    this.instance.shadowMap.enabled = !this.isSoftwareGl;
    this.instance.shadowMap.type = THREE.PCFSoftShadowMap;
    this.instance.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.instance.setSize(width, height);
    this.instance.domElement.style.display = 'block';
    this.instance.domElement.style.width = '100%';
    this.instance.domElement.style.height = '100%';
    container.appendChild(this.instance.domElement);
  }

  static isWebGLAvailable(): boolean {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch {
      return false;
    }
  }

  get domElement(): HTMLCanvasElement {
    return this.instance.domElement;
  }

  getContext(): WebGL2RenderingContext | null {
    return this.instance.getContext() as WebGL2RenderingContext | null;
  }

  setPixelRatioCap(cap: number): void {
    const ratio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, cap);
    this.instance.setPixelRatio(ratio);
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.instance.setSize(width, height);
  }

  setShadowsEnabled(enabled: boolean): void {
    this.instance.shadowMap.enabled = !this.isSoftwareGl && enabled;
  }

  bindResize(cb: (w: number, h: number) => void): void {
    this.onResizeCallback = cb;
    this.resizeHandler = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.instance.setSize(w, h);
      this.onResizeCallback?.(w, h);
    };
    window.addEventListener('resize', this.resizeHandler);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.instance.render(scene, camera);
  }

  compile(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.isSoftwareGl) {
      this.instance.compile(scene, camera);
    }
  }

  dispose(): void {
    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
    }
    this.instance.dispose();
    if (this.instance.domElement.parentNode === this.container) {
      this.container.removeChild(this.instance.domElement);
    }
  }
}
