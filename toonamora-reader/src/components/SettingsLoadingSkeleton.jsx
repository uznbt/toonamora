const MENU_GROUP_SIZES = [3, 1, 1];

function SettingsNavRow() {
  return (
    <div className="settings-loading-nav-row">
      <div className="skeleton-shimmer settings-loading-nav-icon" />
      <div className="skeleton-shimmer settings-loading-line" />
    </div>
  );
}

function SettingsMobileRow() {
  return (
    <div className="settings-loading-mobile-row">
      <div className="skeleton-shimmer settings-loading-avatar" />
      <div className="settings-loading-row-copy">
        <div className="skeleton-shimmer settings-loading-line is-strong" />
        <div className="skeleton-shimmer settings-loading-line is-muted" />
      </div>
      <div className="skeleton-shimmer settings-loading-mobile-chevron" />
    </div>
  );
}

// Kerangka rute Pengaturan: tata letak dua kolom di desktop dan daftar menu
// di ponsel. Keduanya dipilih lewat media query supaya cocok dengan SSR.
export default function SettingsLoadingSkeleton() {
  return (
    <>
      <main className="settings-desktop-main settings-loading" aria-busy="true">
        <span className="sr-only">Memuat pengaturan</span>
        <div className="settings-loading-layout" aria-hidden="true">
          <aside className="settings-loading-side">
            <div className="settings-loading-group">
              <div className="skeleton-shimmer settings-loading-label" />
              <div className="settings-loading-account">
                <div className="skeleton-shimmer settings-loading-avatar" />
                <div className="settings-loading-account-copy">
                  <div className="skeleton-shimmer settings-loading-line is-strong" />
                  <div className="skeleton-shimmer settings-loading-line is-muted" />
                </div>
              </div>
            </div>

            {MENU_GROUP_SIZES.map((count, groupIndex) => (
              <div className="settings-loading-group" key={groupIndex}>
                <div className="skeleton-shimmer settings-loading-label" />
                <div className="settings-loading-nav">
                  {Array.from({ length: count }, (_, rowIndex) => (
                    <SettingsNavRow key={rowIndex} />
                  ))}
                </div>
              </div>
            ))}
          </aside>

          <section className="settings-loading-panel">
            <div className="settings-loading-panel-head">
              <div className="skeleton-shimmer settings-loading-kicker" />
              <div className="skeleton-shimmer settings-loading-title" />
              <div className="skeleton-shimmer settings-loading-desc" />
              <div className="skeleton-shimmer settings-loading-desc is-short" />
            </div>
            <div className="settings-loading-body">
              {Array.from({ length: 5 }, (_, rowIndex) => (
                <div className="settings-loading-row" key={rowIndex}>
                  <div className="settings-loading-row-copy">
                    <div className="skeleton-shimmer settings-loading-line is-strong" />
                    <div className="skeleton-shimmer settings-loading-line is-muted" />
                  </div>
                  <div className="skeleton-shimmer settings-loading-control" />
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      <div className="settings-mobile-loading" aria-busy="true">
        <span className="sr-only">Memuat pengaturan</span>
        <div className="settings-loading-mobile-inner" aria-hidden="true">
          <div className="settings-loading-mobile-head">
            <div className="skeleton-shimmer settings-loading-kicker" />
            <div className="skeleton-shimmer settings-loading-mobile-title" />
          </div>

          <div className="settings-loading-mobile-group">
            <div className="skeleton-shimmer settings-loading-label" />
            <SettingsMobileRow />
          </div>

          {MENU_GROUP_SIZES.map((count, groupIndex) => (
            <div className="settings-loading-mobile-group" key={groupIndex}>
              <div className="skeleton-shimmer settings-loading-label" />
              {Array.from({ length: count }, (_, rowIndex) => (
                <SettingsMobileRow key={rowIndex} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
