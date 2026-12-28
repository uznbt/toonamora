import { Component } from 'react';

// Jaring pengaman kalau chunk halaman tetap gagal dimuat setelah percobaan
// muat ulang, agar aplikasi tidak jatuh menjadi layar kosong.
export default class RouteErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error('Gagal memuat halaman:', error);
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="kicker">Halaman gagal dimuat</p>
        <h1 className="text-xl font-bold sm:text-2xl">Periksa koneksi lalu coba lagi.</h1>
        <p className="max-w-md text-sm" style={{ color: 'var(--ui-muted)' }}>
          Versi aplikasi mungkin sudah diperbarui. Muat ulang untuk mengambil halaman terbaru.
        </p>
        <button type="button" className="btn-primary mt-2" onClick={() => window.location.reload()}>
          Muat ulang
        </button>
      </main>
    );
  }
}
