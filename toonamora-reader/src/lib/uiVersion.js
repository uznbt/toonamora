// Versi UI berasal dari meta yang disisipkan server lokal (aplikasi/desktop),
// atau dari konstanta build untuk web statis yang tidak punya server tersebut.
const BUILD_UI_VERSION = typeof __TOONAMORA_UI_VERSION__ !== 'undefined'
  ? String(__TOONAMORA_UI_VERSION__ || '').trim()
  : '';

export function readUiVersion() {
  try {
    const meta = document.querySelector('meta[name="toonamora-ui-version"]');
    const active = Number(meta?.getAttribute('content') || 0);
    if (Number.isFinite(active) && active > 0) return String(active);
  } catch {
    // DOM tidak tersedia atau meta rusak; pakai versi build.
  }
  return BUILD_UI_VERSION;
}
