/**
 * model-viewer loads Draco decoders on its own, but Meshopt
 * (EXT_meshopt_compression) needs an explicit decoder location or every
 * meshopt-compressed GLB fails with "setMeshoptDecoder must be called".
 */
export const MESHOPT_DECODER_URL =
  'https://cdn.jsdelivr.net/npm/meshoptimizer@0.22.0/meshopt_decoder.js';

export function configureModelViewer() {
  void customElements.whenDefined('model-viewer').then(() => {
    const MV = customElements.get('model-viewer') as unknown as {
      meshoptDecoderLocation?: string;
    };
    if (MV && !MV.meshoptDecoderLocation) {
      MV.meshoptDecoderLocation = MESHOPT_DECODER_URL;
    }
  });
}
