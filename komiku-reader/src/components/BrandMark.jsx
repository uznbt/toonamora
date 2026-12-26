import { useSyncExternalStore } from 'react';
import {
  celebrationIconUrl,
  getCelebrationThemeSnapshot,
  subscribeCelebrationTheme,
} from '../lib/celebrationIcons';

/**
 * The ToonAmora app mark. It follows the celebration calendar shared by the
 * web icon, Android launcher, and desktop shell so the logo changes with the
 * season and falls back to the original crab outside celebration windows.
 */
export default function BrandMark({ className = '', decorative = true }) {
  const theme = useSyncExternalStore(
    subscribeCelebrationTheme,
    getCelebrationThemeSnapshot,
    getCelebrationThemeSnapshot,
  );
  return (
    <img
      src={celebrationIconUrl(theme, 512)}
      alt={decorative ? '' : 'ToonAmora'}
      width="512"
      height="512"
      className={className}
      aria-hidden={decorative ? 'true' : undefined}
      draggable="false"
      decoding="async"
      data-celebration-theme={theme}
    />
  );
}
