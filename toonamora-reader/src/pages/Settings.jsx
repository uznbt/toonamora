import { Navigate, useLocation } from 'react-router-dom';
import Settings from '../components/Settings';
import useMediaQuery from '../lib/useMediaQuery';
import './Settings.css';

export default function SettingsPage() {
  const location = useLocation();
  const isPhone = useMediaQuery('(max-width: 767px)');

  if (isPhone) {
    const params = new URLSearchParams(location.search);
    params.set('mobile_view', 'settings');
    return <Navigate to={`/?${params.toString()}`} replace />;
  }

  return <Settings layout="desktop" />;
}
