// Mobile/viewer page rendered by view.html. Fetches the model + config from
// a piping relay (ppng.io) using the id passed in ?id=... and renders a
// configured <model-viewer>.
import type { EditorState } from './lib/editorState';
import { configureModelViewer } from './lib/modelViewerConfig';

configureModelViewer();

const PIPING_BASE = 'https://ppng.io';

interface IncomingPayload {
  state: EditorState;
  fileName: string;
}

async function main() {
  const root = document.getElementById('root')!;
  const status = document.getElementById('status')!;
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  if (!id) {
    status.innerHTML = '<p style="color: #f7b955;">Missing <code>?id</code> parameter.</p>';
    return;
  }

  try {
    const [configResp, modelResp] = await Promise.all([
      fetch(`${PIPING_BASE}/optimizeglb-${id}-config`),
      fetch(`${PIPING_BASE}/optimizeglb-${id}-model`),
    ]);
    if (!configResp.ok) throw new Error(`config: ${configResp.status}`);
    if (!modelResp.ok) throw new Error(`model: ${modelResp.status}`);

    const payload = (await configResp.json()) as IncomingPayload;
    const modelBlob = await modelResp.blob();
    const src = URL.createObjectURL(modelBlob);

    renderViewer(root, src, payload);
  } catch (err) {
    console.error(err);
    status.innerHTML = `<p style="color: #f56565;">Couldn't fetch model. ${
      err instanceof Error ? err.message : String(err)
    }</p><p style="margin-top:12px;">Generate a new QR on desktop and try again.</p>`;
  }
}

function attrIf(name: string, value: string | number | boolean | undefined): string {
  if (value === undefined || value === false || value === '') return '';
  if (value === true) return ` ${name}`;
  return ` ${name}="${value}"`;
}

function renderViewer(root: HTMLElement, src: string, payload: IncomingPayload) {
  const s = payload.state;
  const env =
    s.environmentImage && s.environmentImage !== 'neutral' ? s.environmentImage : '';
  const bg = s.transparentBg ? 'transparent' : s.backgroundColor;
  document.body.style.background = s.transparentBg ? '#000' : s.backgroundColor;

  root.innerHTML = `<model-viewer id="mv"
    style="width:100%;height:100%;background:${bg};"
    src="${src}"
    alt="${escapeAttr(payload.fileName)}"
    camera-controls
    camera-orbit="${s.cameraOrbit}"
    field-of-view="${s.fieldOfView}"
    exposure="${s.exposure}"
    tone-mapping="${s.toneMapping}"
    shadow-intensity="${s.shadowIntensity}"
    shadow-softness="${s.shadowSoftness}"
    interaction-prompt="auto"
    ${attrIf('environment-image', env)}
    ${attrIf('skybox-image', s.skyboxImage)}
    ${s.autoRotate ? `auto-rotate auto-rotate-delay="${s.autoRotateDelay}" rotation-per-second="${s.rotationPerSecond}"` : ''}
    ${attrIf('variant-name', s.variantName ?? '')}
    ${attrIf('animation-name', s.animationName ?? '')}
    ${s.animationAutoplay ? 'autoplay' : ''}
    ${s.ar ? `ar ar-modes="webxr scene-viewer quick-look" ar-placement="${s.arPlacement}" ar-scale="${s.arScale}"` : ''}
  ></model-viewer>`;

  if (s.modelOpacity < 1) {
    const mv = document.getElementById('mv') as HTMLElement & {
      model?: { materials?: Array<{ setAlphaMode?: (m: string) => void; pbrMetallicRoughness: { baseColorFactor: [number, number, number, number]; setBaseColorFactor: (c: [number, number, number, number]) => void } }> };
    };
    const apply = () => {
      const materials = mv?.model?.materials;
      if (!materials) return;
      for (const m of materials) {
        try {
          m.setAlphaMode?.('BLEND');
          const c = m.pbrMetallicRoughness.baseColorFactor;
          m.pbrMetallicRoughness.setBaseColorFactor([c[0], c[1], c[2], s.modelOpacity]);
        } catch {
          /* ignore */
        }
      }
    };
    mv?.addEventListener('load', apply);
  }
}

function escapeAttr(s: string): string {
  return s.replace(/"/g, '&quot;');
}

main();
