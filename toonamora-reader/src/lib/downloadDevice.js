// Browsers do not expose the Linux distribution name, so the Linux picker
// falls back to a stored choice (or Arch, the default for this app) instead
// of recommending a generic universal build.

const LINUX_DISTRO_KEY = 'toonamora_linux_distro';
export const LINUX_DISTROS = [
  { id: 'arch', label: 'Arch' },
  { id: 'debian', label: 'Debian/Ubuntu' },
  { id: 'fedora', label: 'Fedora' },
  { id: 'other', label: 'Lainnya' },
];

const DISTRO_PATTERNS = [
  [/cachyos|manjaro|endeavouros|garuda|artix|archcraft|arch linux|\barch\b/i, 'arch'],
  [/ubuntu|linux mint|\bmint\b|pop!_os|popos|elementary|zorin|kali|raspbian|debian/i, 'debian'],
  [/fedora|centos|\brhel\b|red hat|rocky|almalinux|opensuse|\bsuse\b|\bsles\b/i, 'fedora'],
];

export function detectOs(ua = '', platform = '') {
  if (typeof navigator !== 'undefined' && !ua) ua = navigator.userAgent || '';
  if (typeof navigator !== 'undefined' && !platform) {
    platform = navigator.userAgentData?.platform || navigator.platform || '';
  }
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  if (/mac/i.test(platform) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1) {
    return 'ios';
  }
  if (/win/i.test(platform) || /windows/i.test(ua)) return 'windows';
  if (/mac/i.test(platform) || /mac os x/i.test(ua)) return 'macos';
  if (/linux|x11/i.test(platform) || /linux/i.test(ua)) return 'linux';
  return null;
}

export function detectArch(text = '') {
  const value = String(text).toLowerCase();
  if (!value) return null;
  if (/aarch64|arm64|armv8|armv9/.test(value)) return 'arm64';
  if (/armv7|armv6|armeabi|armhf|\barm\b/.test(value)) return 'arm32';
  if (/x86_64|amd64|x64|win64|wow64/.test(value)) return 'x64';
  if (/i[3-6]86|\bx86\b|ia32/.test(value)) return 'x86';
  return null;
}

export function archFromHints(hints = {}) {
  const architecture = String(hints.architecture || '').toLowerCase();
  const bitness = String(hints.bitness || '');
  if (!architecture) return null;
  if (architecture.includes('arm')) {
    if (bitness === '32') return 'arm32';
    if (bitness === '64') return 'arm64';
    if (architecture.includes('64')) return 'arm64';
    return null;
  }
  if (architecture.includes('x86') || architecture.includes('ia32')) {
    if (bitness === '32') return 'x86';
    if (bitness === '64') return 'x64';
    return null;
  }
  if (architecture.includes('x64')) return 'x64';
  return null;
}

export function detectDistro(ua = '') {
  if (!ua) return null;
  for (const [pattern, id] of DISTRO_PATTERNS) {
    if (pattern.test(ua)) return id;
  }
  return null;
}

// Safari reports "MacIntel" on Apple Silicon too; the GPU renderer is the
// only reliable hint when User-Agent Client Hints are unavailable.
export function detectMacChip() {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '',
    );
    if (/apple/i.test(renderer)) return 'arm64';
    if (/intel|amd|radeon/i.test(renderer)) return 'x64';
  } catch {
    /* WebGL bisa diblokir; biarkan arch tetap tidak diketahui */
  }
  return null;
}

export function detectDeviceProfile() {
  if (typeof navigator === 'undefined') {
    return { os: null, arch: null, distro: null };
  }
  const ua = navigator.userAgent || '';
  const platform = navigator.userAgentData?.platform || navigator.platform || '';
  const os = detectOs(ua, platform);
  let arch = detectArch(`${platform} ${ua}`);
  if (os === 'macos' && !arch) {
    arch = detectMacChip();
  }
  return {
    os,
    arch,
    distro: os === 'linux' ? detectDistro(ua) : null,
  };
}

export function readStoredLinuxDistro() {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(LINUX_DISTRO_KEY);
    return LINUX_DISTROS.some((distro) => distro.id === value) ? value : null;
  } catch {
    return null;
  }
}

export function storeLinuxDistro(id) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LINUX_DISTRO_KEY, id);
  } catch {
    /* localStorage bisa dinonaktifkan; pilihan tetap berlaku sesi ini */
  }
}

function findFile(files, namePattern, labelPattern) {
  return (
    files.find((file) => namePattern.test(file.name || ''))
    || files.find((file) => labelPattern.test(file.label || ''))
    || null
  );
}

export function pickRecommendedFile(platform, device = {}) {
  const files = Array.isArray(platform?.files) ? platform.files : [];
  if (!files.length) return null;
  const id = platform.id;
  let file = null;

  // Only reuse the visitor's CPU architecture on the platform they actually
  // run; a Linux x86_64 desktop should not make Android recommend the
  // emulator build or macOS recommend the Intel build.
  const ownDevice = device.os === id;
  if (id === 'android') {
    const arch = ownDevice ? device.arch : null;
    if (arch === 'arm32') {
      file = findFile(files, /armeabi-v7a\.apk$/i, /^armeabi-v7a$/i);
    } else if (arch === 'x86' || arch === 'x64') {
      file = findFile(files, /x86_64\.apk$/i, /^x86_64$/i);
    } else {
      // Modern Android phones are arm64; use that instead of the universal APK
      // when the browser cannot report the CPU bitness.
      file = findFile(files, /arm64-v8a\.apk$/i, /^arm64-v8a$/i);
    }
  } else if (id === 'macos') {
    const arch = ownDevice ? device.arch : null;
    if (arch === 'x64') {
      file = findFile(files, /macos-intel\.dmg$/i, /^Intel$/i);
    } else {
      file = findFile(files, /macos-apple-silicon\.dmg$/i, /^Apple Silicon$/i);
    }
  } else if (id === 'linux') {
    const distro = ownDevice ? device.linuxDistro || 'arch' : 'arch';
    if (distro === 'debian') {
      file = findFile(files, /\.deb$/i, /^Debian, Ubuntu$/i);
    } else if (distro === 'fedora') {
      file = findFile(files, /\.rpm$/i, /^Fedora, openSUSE$/i);
    } else if (distro === 'other') {
      file = findFile(files, /\.AppImage$/i, /^AppImage$/i);
    } else {
      file = findFile(files, /\.pkg\.tar\.zst$/i, /^Arch$/i);
    }
  } else if (id === 'windows') {
    file = findFile(files, /setup\.exe$/i, /^Installer$/i);
  }

  return file || files.find((candidate) => candidate.primary) || files[0] || null;
}
