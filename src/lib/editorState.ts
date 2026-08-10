export type ToneMapping = 'aces' | 'neutral' | 'linear' | 'reinhard' | 'commerce' | 'khr_pbr_neutral';
export type ArPlacement = 'floor' | 'wall';
export type ArScale = 'auto' | 'fixed';

export interface EditorState {
  // Lighting
  environmentImage: string; // url or 'neutral' or 'legacy', or blob URL for custom HDR
  customHdrName: string | null; // when user uploaded an HDR/EXR, this is the original filename
  exposure: number;
  toneMapping: ToneMapping;
  shadowIntensity: number;
  shadowSoftness: number;
  // Camera
  cameraOrbit: string; // "theta phi radius"
  fieldOfView: string; // e.g. "30deg" or "auto"
  // Auto-rotate
  autoRotate: boolean;
  rotationPerSecond: string; // e.g. "30deg"
  autoRotateDelay: number; // ms
  // Background
  backgroundColor: string; // hex
  transparentBg: boolean; // show whatever's behind the viewer (checkerboard in editor)
  skyboxImage: string; // url or ''
  // Model
  modelOpacity: number; // 0..1, applied to every material's base color alpha
  // Variant
  variantName: string | null;
  // Animation
  animationName: string | null;
  animationAutoplay: boolean;
  animationSpeed: number;
  // AR
  ar: boolean;
  arPlacement: ArPlacement;
  arScale: ArScale;
}

export const ENV_PRESETS: { name: string; url: string }[] = [
  { name: 'Neutral (default)', url: 'neutral' },
  { name: 'Legacy', url: 'legacy' },
  {
    name: 'Aircraft Workshop',
    url: 'https://modelviewer.dev/shared-assets/environments/aircraft_workshop_01_1k.hdr',
  },
  {
    name: 'Music Hall',
    url: 'https://modelviewer.dev/shared-assets/environments/music_hall_01_1k.hdr',
  },
  {
    name: 'Pillars',
    url: 'https://modelviewer.dev/shared-assets/environments/pillars_1k.hdr',
  },
  {
    name: 'Spruit Sunrise',
    url: 'https://modelviewer.dev/shared-assets/environments/spruit_sunrise_1k.hdr',
  },
  {
    name: 'Whipple Creek',
    url: 'https://modelviewer.dev/shared-assets/environments/whipple_creek_regional_park_04_1k.hdr',
  },
];

export const DEFAULT_EDITOR_STATE: EditorState = {
  environmentImage: 'neutral',
  customHdrName: null,
  exposure: 1,
  toneMapping: 'aces',
  shadowIntensity: 1,
  shadowSoftness: 1,
  cameraOrbit: '45deg 70deg auto',
  fieldOfView: 'auto',
  autoRotate: false,
  rotationPerSecond: '30deg',
  autoRotateDelay: 3000,
  backgroundColor: '#0f1117',
  transparentBg: false,
  skyboxImage: '',
  modelOpacity: 1,
  variantName: null,
  animationName: null,
  animationAutoplay: false,
  animationSpeed: 1,
  ar: false,
  arPlacement: 'floor',
  arScale: 'auto',
};

/**
 * Build the model-viewer attribute list shared by the snippet and the
 * standalone HTML exports. `src` is whatever should land in the `src=`
 * attribute — a hosted URL, a relative path, or a data: URL.
 */
function buildMvAttrs(src: string, s: EditorState, posterSrc?: string): string[] {
  const bg = s.transparentBg ? 'transparent' : s.backgroundColor;
  const attrs: string[] = [
    `src="${src}"`,
    `alt="3D model"`,
    `camera-controls`,
    `camera-orbit="${s.cameraOrbit}"`,
    `field-of-view="${s.fieldOfView}"`,
    `exposure="${s.exposure}"`,
    `tone-mapping="${s.toneMapping}"`,
    `shadow-intensity="${s.shadowIntensity}"`,
    `shadow-softness="${s.shadowSoftness}"`,
    `style="width: 100%; height: 100vh; background-color: ${bg};"`,
  ];
  if (posterSrc) {
    attrs.push(`poster="${posterSrc}"`);
    attrs.push(`loading="lazy"`);
    attrs.push(`reveal="auto"`);
  }
  if (s.environmentImage && s.environmentImage !== 'neutral') {
    attrs.push(`environment-image="${s.environmentImage}"`);
  }
  if (s.skyboxImage) attrs.push(`skybox-image="${s.skyboxImage}"`);
  if (s.autoRotate) {
    attrs.push(`auto-rotate`);
    attrs.push(`auto-rotate-delay="${s.autoRotateDelay}"`);
    attrs.push(`rotation-per-second="${s.rotationPerSecond}"`);
  }
  if (s.variantName) attrs.push(`variant-name="${s.variantName}"`);
  if (s.animationName) attrs.push(`animation-name="${s.animationName}"`);
  if (s.animationAutoplay) attrs.push(`autoplay`);
  if (s.ar) {
    attrs.push(`ar`);
    attrs.push(`ar-modes="webxr scene-viewer quick-look"`);
    attrs.push(`ar-placement="${s.arPlacement}"`);
    attrs.push(`ar-scale="${s.arScale}"`);
  }
  return attrs;
}

// Configures decoders that model-viewer does not wire up on its own.
// Without this, Meshopt-compressed GLBs fail to load in exported pages.
const MV_DECODER_SCRIPT = `<script type="module">
  customElements.whenDefined('model-viewer').then(() => {
    const MV = customElements.get('model-viewer');
    if (MV && !MV.meshoptDecoderLocation) {
      MV.meshoptDecoderLocation = 'https://cdn.jsdelivr.net/npm/meshoptimizer@0.22.0/meshopt_decoder.js';
    }
  });
</script>`;

export function exportSnippet(src: string, s: EditorState): string {
  const attrs = buildMvAttrs(src, s);
  return `<script type="module" src="https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/dist/model-viewer.min.js"></script>\n${MV_DECODER_SCRIPT}\n<model-viewer\n  ${attrs.join('\n  ')}>\n</model-viewer>`;
}

// Returns a `<script>` block that applies state changes that can't be set
// via attributes (model opacity needs per-material API). Empty string if no
// post-load tweaks are needed.
function buildPostLoadScript(s: EditorState): string {
  if (s.modelOpacity >= 1) return '';
  const opacity = s.modelOpacity;
  return `<script>
  (function(){
    const mv = document.getElementById('mv') || document.querySelector('model-viewer');
    if (!mv) return;
    const apply = () => {
      if (!mv.model || !mv.model.materials) return;
      for (const m of mv.model.materials) {
        try {
          m.setAlphaMode('BLEND');
          const c = m.pbrMetallicRoughness.baseColorFactor;
          m.pbrMetallicRoughness.setBaseColorFactor([c[0], c[1], c[2], ${opacity}]);
        } catch (e) { /* material API differs across versions */ }
      }
    };
    mv.addEventListener('load', apply);
    if (mv.loaded) apply();
  })();
</script>`;
}

export function exportStandaloneHtml(
  src: string,
  s: EditorState,
  title = 'Model',
  posterSrc?: string,
): string {
  // If `src` is a giant data URL, browsers choke parsing it as an attribute.
  // Detect and switch to a runtime decode path that puts the base64 in a
  // separate <script type="text/plain"> block — much more robust.
  const isLargeDataUrl = src.startsWith('data:') && src.length > 100_000;

  const postLoadScript = buildPostLoadScript(s);

  if (isLargeDataUrl) {
    const commaIdx = src.indexOf(',');
    const mime = src.slice(5, src.indexOf(';'));
    const b64 = src.slice(commaIdx + 1);
    const attrs = buildMvAttrs('about:blank', s, posterSrc).map((a) =>
      a.startsWith('src=') ? '' : a,
    );
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <script type="module" src="https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/dist/model-viewer.min.js"></script>
  ${MV_DECODER_SCRIPT}
  <style>
    body { margin: 0; padding: 0; background: ${s.backgroundColor}; }
    model-viewer { display: block; width: 100vw; height: 100vh; }
  </style>
</head>
<body>
<model-viewer id="mv"
  ${attrs.filter(Boolean).join('\n  ')}>
</model-viewer>
<script type="text/plain" id="glb-data">${b64}</script>
<script>
  (function(){
    const dataEl = document.getElementById('glb-data');
    const b64 = dataEl.textContent.trim();
    dataEl.remove();
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: ${JSON.stringify(mime)} });
    const url = URL.createObjectURL(blob);
    const mv = document.getElementById('mv');
    // model-viewer is loaded async from a CDN — setting the .src property
    // before the custom element is upgraded silently no-ops. Use the
    // attribute (always observed) and also wait for the upgrade so the
    // property reflects.
    mv.setAttribute('src', url);
    if (window.customElements && customElements.whenDefined) {
      customElements.whenDefined('model-viewer').then(function(){ mv.src = url; });
    }
  })();
</script>
${postLoadScript}
</body>
</html>`;
  }

  const attrs = buildMvAttrs(src, s, posterSrc);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <script type="module" src="https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/dist/model-viewer.min.js"></script>
  ${MV_DECODER_SCRIPT}
  <style>
    body { margin: 0; padding: 0; background: ${s.transparentBg ? '#000' : s.backgroundColor}; }
    model-viewer { display: block; width: 100vw; height: 100vh; }
  </style>
</head>
<body>
<model-viewer id="mv"
  ${attrs.join('\n  ')}>
</model-viewer>
${postLoadScript}
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
