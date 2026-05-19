import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import QRCode from 'qrcode';
import {
  DEFAULT_EDITOR_STATE,
  ENV_PRESETS,
  exportSnippet,
  exportStandaloneHtml,
  type EditorState,
} from '../lib/editorState';
import { startMobileShare, type MobileShareSession } from '../lib/pipingShare';

type Section = 'lighting' | 'camera' | 'variants' | 'animations' | 'ar' | 'bundle';

interface ModelViewerMaterial {
  setAlphaMode?: (mode: 'OPAQUE' | 'MASK' | 'BLEND') => void;
  pbrMetallicRoughness: {
    baseColorFactor: [number, number, number, number];
    setBaseColorFactor: (c: [number, number, number, number]) => void;
  };
}
interface ModelViewerEl extends HTMLElement {
  availableVariants?: string[];
  availableAnimations?: string[];
  variantName?: string | null;
  animationName?: string | null;
  currentTime?: number;
  duration?: number;
  paused?: boolean;
  loaded?: boolean;
  modelIsVisible?: boolean;
  model?: { materials?: ModelViewerMaterial[] };
  play?: () => void;
  pause?: () => void;
  toBlob?: (opts?: { idealAspect?: boolean; mimeType?: string; qualityArgument?: number }) => Promise<Blob>;
}

async function arrayBufferToBase64(buf: ArrayBuffer): Promise<string> {
  // Use FileReader for large buffers (btoa on huge strings stack-overflows).
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const dataUrl = fr.result as string;
      const idx = dataUrl.indexOf(',');
      resolve(dataUrl.slice(idx + 1));
    };
    fr.onerror = reject;
    fr.readAsDataURL(new Blob([buf]));
  });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function EditorPanel({ src, fileName }: { src: string; fileName: string }) {
  const [state, setState] = useState<EditorState>(DEFAULT_EDITOR_STATE);
  const [tab, setTab] = useState<Section>('lighting');
  const [variants, setVariants] = useState<string[]>([]);
  const [animations, setAnimations] = useState<string[]>([]);
  const [snippetCopied, setSnippetCopied] = useState(false);
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [mobileSession, setMobileSession] = useState<MobileShareSession | null>(null);
  const [mobileStatus, setMobileStatus] = useState<string | null>(null);
  const mvRef = useRef<ModelViewerEl | null>(null);

  const set = <K extends keyof EditorState>(k: K, v: EditorState[K]) =>
    setState((s) => ({ ...s, [k]: v }));

  // Discover variants + animations once the model loads
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;
    const onLoad = () => {
      setVariants(mv.availableVariants ?? []);
      setAnimations(mv.availableAnimations ?? []);
    };
    mv.addEventListener('load', onLoad);
    return () => mv.removeEventListener('load', onLoad);
  }, [src]);

  // Apply model opacity to all materials. Re-runs when opacity or src changes.
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;
    const apply = () => {
      const materials = mv.model?.materials;
      if (!materials) return;
      for (const m of materials) {
        try {
          // Even at opacity=1 we keep alpha-mode at OPAQUE — only force BLEND
          // when actually transparent, otherwise quality suffers.
          if (state.modelOpacity < 1) {
            m.setAlphaMode?.('BLEND');
          }
          const c = m.pbrMetallicRoughness.baseColorFactor;
          m.pbrMetallicRoughness.setBaseColorFactor([c[0], c[1], c[2], state.modelOpacity]);
        } catch {
          /* material API differs across versions */
        }
      }
    };
    if (mv.loaded) apply();
    mv.addEventListener('load', apply);
    return () => mv.removeEventListener('load', apply);
  }, [state.modelOpacity, src]);

  // Apply animation play state to the underlying element imperatively
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv || !state.animationName) return;
    if (state.animationAutoplay && mv.paused && mv.play) mv.play();
    if (!state.animationAutoplay && !mv.paused && mv.pause) mv.pause();
  }, [state.animationAutoplay, state.animationName]);

  const envAttr =
    state.environmentImage === 'neutral' || state.environmentImage === 'legacy'
      ? state.environmentImage
      : state.environmentImage;

  const snippet = useMemo(() => exportSnippet(src, state), [src, state]);

  const copySnippet = async () => {
    await navigator.clipboard.writeText(snippet);
    setSnippetCopied(true);
    setTimeout(() => setSnippetCopied(false), 1500);
  };

  const baseName = fileName.replace(/\.(glb|gltf)$/i, '') || 'model';

  // Capture poster: snapshot current view as PNG. model-viewer.toBlob() handles
  // alpha + DPI correctly. Returns a data URL for inline preview.
  const capturePoster = async () => {
    const mv = mvRef.current;
    if (!mv?.toBlob) return;
    setBusy('Capturing poster...');
    try {
      const blob = await mv.toBlob({ idealAspect: false, mimeType: 'image/png' });
      const fr = new FileReader();
      fr.onload = () => setPosterDataUrl(fr.result as string);
      fr.readAsDataURL(blob);
    } finally {
      setBusy(null);
    }
  };

  const downloadPoster = async () => {
    const mv = mvRef.current;
    if (!mv?.toBlob) return;
    const blob = await mv.toBlob({ idealAspect: false, mimeType: 'image/png' });
    triggerDownload(blob, `${baseName}-poster.png`);
  };

  // Standalone HTML with the GLB embedded as a base64 data URL — single file,
  // no hosting needed. Works offline.
  const downloadStandalone = async () => {
    setBusy('Building standalone HTML...');
    try {
      const resp = await fetch(src);
      const buf = await resp.arrayBuffer();
      const b64 = await arrayBufferToBase64(buf);
      const dataUrl = `data:model/gltf-binary;base64,${b64}`;
      const html = exportStandaloneHtml(dataUrl, state, baseName, posterDataUrl ?? undefined);
      triggerDownload(new Blob([html], { type: 'text/html' }), `${baseName}.html`);
    } finally {
      setBusy(null);
    }
  };

  // ZIP bundle: self-contained index.html (embedded base64 GLB so file:// works
  // on double-click), raw model.glb for hosting, optional poster, README.
  const downloadZip = async () => {
    setBusy('Building bundle...');
    try {
      const zip = new JSZip();
      const resp = await fetch(src);
      const buf = await resp.arrayBuffer();
      zip.file(`${baseName}.glb`, buf);

      // index.html — embedded for double-click viewing
      const b64 = await arrayBufferToBase64(buf);
      const dataUrl = `data:model/gltf-binary;base64,${b64}`;
      const indexHtml = exportStandaloneHtml(
        dataUrl,
        state,
        baseName,
        posterDataUrl ?? undefined,
      );
      zip.file('index.html', indexHtml);

      // hosted.html — relative src for users who want to deploy the folder
      const hostedHtml = exportStandaloneHtml(
        `${baseName}.glb`,
        state,
        baseName,
        posterDataUrl ? 'poster.png' : undefined,
      );
      zip.file('hosted.html', hostedHtml);

      if (posterDataUrl) {
        const posterBlob = await (await fetch(posterDataUrl)).blob();
        zip.file('poster.png', posterBlob);
      }
      zip.file(
        'README.txt',
        [
          `Bundle: ${baseName}`,
          `Generated by OptimizeGLB.`,
          ``,
          `Files:`,
          `  ${baseName}.glb  — the optimized 3D model (raw binary)`,
          `  index.html      — self-contained viewer (works on double-click,`,
          `                    no server needed; GLB is embedded inline)`,
          `  hosted.html     — viewer that references ${baseName}.glb (smaller,`,
          `                    but requires hosting the folder over HTTP)`,
          posterDataUrl ? `  poster.png      — preview thumbnail` : null,
          ``,
          `To preview locally: double-click index.html in any modern browser.`,
          `To deploy: upload the folder, point users at hosted.html.`,
        ]
          .filter(Boolean)
          .join('\n'),
      );
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerDownload(zipBlob, `${baseName}.zip`);
    } finally {
      setBusy(null);
    }
  };

  const generateQr = async (urlOverride?: string) => {
    const target = urlOverride ?? shareUrl;
    if (!target) return;
    try {
      const dataUrl = await QRCode.toDataURL(target, {
        width: 320,
        margin: 1,
        color: { dark: '#0b0c10', light: '#ffffff' },
      });
      setQrDataUrl(dataUrl);
    } catch (err) {
      console.warn('QR generation failed', err);
    }
  };

  const useCurrentUrl = () => {
    setShareUrl(window.location.href);
    void generateQr(window.location.href);
  };

  // Mobile share via piping relay. The push loop runs forever (auto-rePUT
  // after each consumption) so refreshing the phone view works.
  const startMobileQr = async () => {
    if (mobileSession) {
      mobileSession.abort();
      setMobileSession(null);
    }
    setMobileStatus('Preparing relay...');
    try {
      const resp = await fetch(src);
      const buf = await resp.arrayBuffer();
      const session = startMobileShare(buf, state, fileName, () => {
        setMobileStatus('Mobile picked it up ✓ — ready for refresh');
      });
      setMobileSession(session);
      setShareUrl(session.viewerUrl);
      await generateQr(session.viewerUrl);
      setMobileStatus('Scan with your phone. Keep this tab open.');
    } catch (err) {
      setMobileStatus(`Failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const refreshMobile = () => {
    // Cancel the in-flight session, start a fresh one with the latest state.
    if (mobileSession) mobileSession.abort();
    setMobileSession(null);
    setQrDataUrl(null);
    void startMobileQr();
  };

  useEffect(() => {
    return () => {
      mobileSession?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_360px]">
      <div
        className="relative h-[420px] overflow-hidden rounded-lg border border-[var(--color-border)]"
        style={
          state.transparentBg
            ? {
                // Checkerboard so the user can see where the transparency is.
                backgroundColor: '#1c1f29',
                backgroundImage:
                  'linear-gradient(45deg, #2a2e3c 25%, transparent 25%), linear-gradient(-45deg, #2a2e3c 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2e3c 75%), linear-gradient(-45deg, transparent 75%, #2a2e3c 75%)',
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0',
              }
            : { backgroundColor: state.backgroundColor }
        }
      >
        <model-viewer
          ref={mvRef as unknown as React.Ref<HTMLElement>}
          src={src}
          alt="Editor preview"
          camera-controls
          camera-orbit={state.cameraOrbit}
          field-of-view={state.fieldOfView}
          exposure={state.exposure}
          tone-mapping={state.toneMapping}
          shadow-intensity={state.shadowIntensity}
          shadow-softness={state.shadowSoftness}
          environment-image={envAttr}
          {...(state.skyboxImage ? { 'skybox-image': state.skyboxImage } : {})}
          {...(state.autoRotate
            ? {
                'auto-rotate': true,
                'auto-rotate-delay': state.autoRotateDelay,
                'rotation-per-second': state.rotationPerSecond,
              }
            : {})}
          {...(state.variantName ? { 'variant-name': state.variantName } : {})}
          {...(state.animationName
            ? { 'animation-name': state.animationName }
            : {})}
          {...(state.animationAutoplay ? { autoplay: true } : {})}
          {...(state.ar
            ? {
                ar: true,
                'ar-modes': 'webxr scene-viewer quick-look',
                'ar-placement': state.arPlacement,
                'ar-scale': state.arScale,
              }
            : {})}
          style={{
            width: '100%',
            height: '100%',
            backgroundColor: state.transparentBg ? 'transparent' : undefined,
          }}
        ></model-viewer>
      </div>

      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
        <div className="mb-3 flex flex-wrap gap-1">
          {(
            [
              ['lighting', 'Lighting'],
              ['camera', 'Camera'],
              ['variants', `Variants${variants.length ? ` · ${variants.length}` : ''}`],
              ['animations', `Anim${animations.length ? ` · ${animations.length}` : ''}`],
              ['ar', 'AR'],
              ['bundle', 'Bundle'],
            ] as [Section, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`rounded px-2 py-1 text-xs ${
                tab === id
                  ? 'bg-[var(--color-accent)] text-white'
                  : 'text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'lighting' && (
          <div className="space-y-3 text-xs">
            <Field label="Environment">
              <select
                value={state.customHdrName ? '__custom__' : state.environmentImage}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__custom__') return;
                  setState((s) => ({ ...s, environmentImage: v, customHdrName: null }));
                }}
                className="w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5"
              >
                {ENV_PRESETS.map((p) => (
                  <option key={p.url} value={p.url}>
                    {p.name}
                  </option>
                ))}
                {state.customHdrName && (
                  <option value="__custom__">Custom: {state.customHdrName}</option>
                )}
              </select>
              <div className="mt-1 flex items-center gap-2">
                <label className="cursor-pointer rounded border border-[var(--color-border)] px-2 py-1 hover:bg-[var(--color-surface-2)]">
                  Upload HDR…
                  <input
                    type="file"
                    accept=".hdr,.exr,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      // Read as data URL so the image is self-contained: it
                      // works across tabs (mobile share), across devices, and
                      // when embedded into exported HTML / ZIPs. Blob URLs
                      // would be scoped to this tab only.
                      const reader = new FileReader();
                      reader.onload = () => {
                        setState((s) => ({
                          ...s,
                          environmentImage: reader.result as string,
                          customHdrName: f.name,
                        }));
                      };
                      reader.readAsDataURL(f);
                    }}
                  />
                </label>
                {state.customHdrName && (
                  <button
                    onClick={() =>
                      setState((s) => ({
                        ...s,
                        environmentImage: 'neutral',
                        customHdrName: null,
                      }))
                    }
                    className="text-[var(--color-muted)] hover:text-[var(--color-fg)]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </Field>
            <Field label={`Exposure: ${state.exposure.toFixed(2)}`}>
              <input
                type="range"
                min={0}
                max={3}
                step={0.05}
                value={state.exposure}
                onChange={(e) => set('exposure', Number(e.target.value))}
                className="w-full"
              />
            </Field>
            <Field label="Tone mapping">
              <select
                value={state.toneMapping}
                onChange={(e) => set('toneMapping', e.target.value as EditorState['toneMapping'])}
                className="w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5"
              >
                <option value="aces">ACES</option>
                <option value="neutral">Neutral</option>
                <option value="khr_pbr_neutral">KHR PBR Neutral</option>
                <option value="commerce">Commerce</option>
                <option value="reinhard">Reinhard</option>
                <option value="linear">Linear</option>
              </select>
            </Field>
            <Field label={`Shadow intensity: ${state.shadowIntensity.toFixed(2)}`}>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={state.shadowIntensity}
                onChange={(e) => set('shadowIntensity', Number(e.target.value))}
                className="w-full"
              />
            </Field>
            <Field label={`Shadow softness: ${state.shadowSoftness.toFixed(2)}`}>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={state.shadowSoftness}
                onChange={(e) => set('shadowSoftness', Number(e.target.value))}
                className="w-full"
              />
            </Field>
            <Field label="Background">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={state.backgroundColor}
                  onChange={(e) => set('backgroundColor', e.target.value)}
                  disabled={state.transparentBg}
                  className="h-8 flex-1 rounded border border-[var(--color-border-strong)] bg-transparent disabled:opacity-40"
                />
                <label className="flex items-center gap-1 whitespace-nowrap text-[var(--color-fg)]">
                  <input
                    type="checkbox"
                    checked={state.transparentBg}
                    onChange={(e) => set('transparentBg', e.target.checked)}
                  />
                  Transparent
                </label>
              </div>
            </Field>
            <Field label={`Model opacity: ${Math.round(state.modelOpacity * 100)}%`}>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={state.modelOpacity}
                onChange={(e) => set('modelOpacity', Number(e.target.value))}
                className="w-full"
              />
            </Field>
          </div>
        )}

        {tab === 'camera' && (
          <div className="space-y-3 text-xs">
            <Field label="Camera orbit (theta phi radius)">
              <input
                type="text"
                value={state.cameraOrbit}
                onChange={(e) => set('cameraOrbit', e.target.value)}
                placeholder="45deg 70deg auto"
                className="w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5 font-mono"
              />
            </Field>
            <Field label="Field of view">
              <input
                type="text"
                value={state.fieldOfView}
                onChange={(e) => set('fieldOfView', e.target.value)}
                placeholder="30deg or auto"
                className="w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5 font-mono"
              />
            </Field>
            <div className="flex items-center justify-between gap-2 rounded border border-[var(--color-border)] p-2">
              <label className="text-[var(--color-fg)]">Auto-rotate</label>
              <input
                type="checkbox"
                checked={state.autoRotate}
                onChange={(e) => set('autoRotate', e.target.checked)}
              />
            </div>
            {state.autoRotate && (
              <>
                <Field label="Rotation per second">
                  <input
                    type="text"
                    value={state.rotationPerSecond}
                    onChange={(e) => set('rotationPerSecond', e.target.value)}
                    className="w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5 font-mono"
                  />
                </Field>
                <Field label={`Delay before rotate: ${state.autoRotateDelay}ms`}>
                  <input
                    type="range"
                    min={0}
                    max={10000}
                    step={250}
                    value={state.autoRotateDelay}
                    onChange={(e) => set('autoRotateDelay', Number(e.target.value))}
                    className="w-full"
                  />
                </Field>
              </>
            )}
            <button
              onClick={() => {
                const mv = mvRef.current;
                if (!mv) return;
                // model-viewer exposes getCameraOrbit() returning {theta, phi, radius}
                const fn = (mv as unknown as { getCameraOrbit?: () => { theta: number; phi: number; radius: number } }).getCameraOrbit;
                if (fn) {
                  const o = fn.call(mv);
                  set(
                    'cameraOrbit',
                    `${((o.theta * 180) / Math.PI).toFixed(1)}deg ${((o.phi * 180) / Math.PI).toFixed(1)}deg ${o.radius.toFixed(2)}m`,
                  );
                }
              }}
              className="w-full rounded border border-[var(--color-border-strong)] px-2 py-1.5 hover:bg-[var(--color-surface-2)]"
            >
              Capture current view as orbit
            </button>
          </div>
        )}

        {tab === 'variants' && (
          <div className="space-y-2 text-xs">
            {variants.length === 0 ? (
              <div className="rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-[var(--color-muted)]">
                This model has no variants (KHR_materials_variants).
              </div>
            ) : (
              <>
                <div className="text-[var(--color-muted)]">
                  Pick the variant the model loads with.
                </div>
                {variants.map((v) => (
                  <label
                    key={v}
                    className="flex items-center justify-between rounded border border-[var(--color-border)] p-2"
                  >
                    <span>{v}</span>
                    <input
                      type="radio"
                      name="variant"
                      checked={state.variantName === v}
                      onChange={() => set('variantName', v)}
                    />
                  </label>
                ))}
                <button
                  onClick={() => set('variantName', null)}
                  className="text-[var(--color-muted)] hover:text-[var(--color-fg)]"
                >
                  Clear selection
                </button>
              </>
            )}
          </div>
        )}

        {tab === 'animations' && (
          <div className="space-y-2 text-xs">
            {animations.length === 0 ? (
              <div className="rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-[var(--color-muted)]">
                This model has no animations.
              </div>
            ) : (
              <>
                <Field label="Active animation">
                  <select
                    value={state.animationName ?? ''}
                    onChange={(e) => set('animationName', e.target.value || null)}
                    className="w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5"
                  >
                    <option value="">(none)</option>
                    {animations.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="flex items-center justify-between gap-2 rounded border border-[var(--color-border)] p-2">
                  <label>Autoplay</label>
                  <input
                    type="checkbox"
                    checked={state.animationAutoplay}
                    onChange={(e) => set('animationAutoplay', e.target.checked)}
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => mvRef.current?.play?.()}
                    className="flex-1 rounded border border-[var(--color-border-strong)] px-2 py-1.5 hover:bg-[var(--color-surface-2)]"
                  >
                    Play
                  </button>
                  <button
                    onClick={() => mvRef.current?.pause?.()}
                    className="flex-1 rounded border border-[var(--color-border-strong)] px-2 py-1.5 hover:bg-[var(--color-surface-2)]"
                  >
                    Pause
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'ar' && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2 rounded border border-[var(--color-border)] p-2">
              <label>Enable AR</label>
              <input
                type="checkbox"
                checked={state.ar}
                onChange={(e) => set('ar', e.target.checked)}
              />
            </div>
            <Field label="Placement">
              <select
                value={state.arPlacement}
                onChange={(e) => set('arPlacement', e.target.value as 'floor' | 'wall')}
                className="w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5"
              >
                <option value="floor">Floor</option>
                <option value="wall">Wall</option>
              </select>
            </Field>
            <Field label="Scale">
              <select
                value={state.arScale}
                onChange={(e) => set('arScale', e.target.value as 'auto' | 'fixed')}
                className="w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5"
              >
                <option value="auto">Auto (user can scale)</option>
                <option value="fixed">Fixed (real-world scale)</option>
              </select>
            </Field>
            <p className="text-[var(--color-muted)]">
              AR fallback chain: WebXR → Scene Viewer (Android) → Quick Look (iOS, requires
              ios-src .usdz which isn't generated here).
            </p>
          </div>
        )}

        {tab === 'bundle' && (
          <div className="space-y-4 text-xs">
            <section>
              <div className="mb-1 font-semibold text-[var(--color-fg)]">Poster</div>
              <div className="mb-2 text-[var(--color-muted)]">
                Snapshot the current angle. Used as the loading thumbnail in the
                standalone exports.
              </div>
              <div className="flex items-stretch gap-2">
                <button
                  onClick={capturePoster}
                  disabled={busy !== null}
                  className="flex-1 rounded border border-[var(--color-border-strong)] px-3 py-2 hover:bg-[var(--color-surface-2)] disabled:opacity-50"
                >
                  {posterDataUrl ? 'Recapture' : 'Capture'}
                </button>
                <button
                  onClick={downloadPoster}
                  disabled={busy !== null}
                  className="flex-1 rounded border border-[var(--color-border-strong)] px-3 py-2 hover:bg-[var(--color-surface-2)] disabled:opacity-50"
                >
                  Download .png
                </button>
              </div>
              {posterDataUrl && (
                <img
                  src={posterDataUrl}
                  alt="poster"
                  className="mt-2 w-full rounded border border-[var(--color-border)]"
                />
              )}
            </section>

            <section>
              <div className="mb-1 font-semibold text-[var(--color-fg)]">Download scene</div>
              <div className="mb-2 text-[var(--color-muted)]">
                Everything baked into one file or one folder.
              </div>
              <div className="flex gap-2">
                <button
                  onClick={downloadStandalone}
                  disabled={busy !== null}
                  className="flex-1 rounded bg-[var(--color-accent)] px-3 py-2 font-medium text-white hover:bg-[var(--color-accent-strong)] disabled:opacity-50"
                  title="Single .html with the GLB embedded as base64. Works offline, no hosting."
                >
                  Standalone .html
                </button>
                <button
                  onClick={downloadZip}
                  disabled={busy !== null}
                  className="flex-1 rounded border border-[var(--color-border-strong)] px-3 py-2 hover:bg-[var(--color-surface-2)] disabled:opacity-50"
                  title="ZIP with GLB + index.html + poster + README"
                >
                  .zip bundle
                </button>
              </div>
              {busy && <div className="mt-2 text-[var(--color-accent-strong)]">{busy}</div>}
            </section>

            <section>
              <div className="mb-1 font-semibold text-[var(--color-fg)]">Mobile view (QR)</div>
              <div className="mb-2 text-[var(--color-muted)]">
                Scan with your phone — opens this model + your editor settings on the
                device. Streams via the public piping relay{' '}
                <a
                  href="https://ppng.io/"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  ppng.io
                </a>
                . No storage, no auth. Desktop tab must stay open.
              </div>
              <div className="flex gap-2">
                <button
                  onClick={startMobileQr}
                  className="flex-1 rounded bg-[var(--color-accent)] px-3 py-2 font-medium text-white hover:bg-[var(--color-accent-strong)]"
                >
                  {mobileSession ? 'View QR' : 'Generate mobile QR'}
                </button>
                {mobileSession && (
                  <button
                    onClick={refreshMobile}
                    className="rounded border border-[var(--color-border-strong)] px-3 py-2 hover:bg-[var(--color-surface-2)]"
                    title="Re-push with latest editor settings"
                  >
                    Refresh
                  </button>
                )}
              </div>
              {mobileStatus && (
                <div className="mt-2 text-[var(--color-accent-strong)]">{mobileStatus}</div>
              )}
              {qrDataUrl && (
                <div className="mt-2 flex flex-col items-center gap-2 rounded border border-[var(--color-border)] bg-white p-3">
                  <img src={qrDataUrl} alt="QR code" className="h-48 w-48" />
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10px] break-all text-center text-[var(--color-muted)] hover:text-[var(--color-fg)]"
                  >
                    {shareUrl}
                  </a>
                  <a
                    href={qrDataUrl}
                    download={`${baseName}-qr.png`}
                    className="text-[var(--color-muted)] hover:text-[var(--color-fg)]"
                  >
                    Download QR .png
                  </a>
                </div>
              )}
              <details className="mt-3 text-[var(--color-muted)]">
                <summary className="cursor-pointer">QR for an arbitrary URL</summary>
                <div className="mt-2 flex gap-2">
                  <input
                    type="url"
                    value={shareUrl}
                    onChange={(e) => setShareUrl(e.target.value)}
                    placeholder="https://your-host.com/model.html"
                    className="flex-1 rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5"
                  />
                  <button
                    onClick={() => generateQr()}
                    className="rounded border border-[var(--color-border-strong)] px-3 py-1.5 hover:bg-[var(--color-surface-2)]"
                  >
                    QR
                  </button>
                </div>
                <button
                  onClick={useCurrentUrl}
                  className="mt-1 w-full rounded border border-[var(--color-border)] px-2 py-1 hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]"
                >
                  Use current page URL
                </button>
              </details>
            </section>

            <section>
              <div className="mb-1 font-semibold text-[var(--color-fg)]">Embed snippet</div>
              <textarea
                readOnly
                value={snippet}
                rows={6}
                className="w-full resize-none rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1.5 font-mono text-[11px]"
              />
              <button
                onClick={copySnippet}
                className="mt-2 w-full rounded border border-[var(--color-border-strong)] px-3 py-2 hover:bg-[var(--color-surface-2)]"
              >
                {snippetCopied ? 'Copied ✓' : 'Copy snippet'}
              </button>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1 text-[var(--color-muted)]">{label}</div>
      {children}
    </label>
  );
}
