import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { persistSnapshotStorage } from './db/database';
import './features/sports/sports.css';
import AuthStatus from './features/auth/AuthStatus';
import { useFamily } from './features/families/FamilyContextDefinition';
import { inviteTokenFromHash, storePendingInviteToken } from './features/families/inviteLink';
import './features/families/FamilyManager.css';
import matchesNavIcon from './assets/icone/trasparente/512/partite.png';
import matchesActiveIcon from './assets/icone/chiaro/256/partite.png';
import tournamentsActiveIcon from './assets/icone/chiaro/256/tornei.png';
// Same trophy with a light blue pedestal (the gradient of the statistics icon's third bar): the standard one has a
// dark blue pedestal that disappears on the dark nav bar.
import matchesDarkNavIcon from './assets/icone/trasparente/512/partite-sfondo-scuro.png';
import statisticsIcon from './assets/icone/trasparente/512/statistiche.png';
import homeActiveIcon from './assets/icone/scuro/512/home.png';
import homeIcon from './assets/icone/trasparente/512/home.png';
import settingsIcon from './assets/icone/trasparente/512/impostazioni.png';
import settingsActiveIcon from './assets/icone/chiaro/256/impostazioni.png';
import settingsActiveLightNavIcon from './assets/icone/scuro/256/impostazioni.png';
import playersActiveIcon from './assets/icone/scuro/256/players.png';
import clubsActiveIcon from './assets/icone/scuro/256/campo.png';
import './design.css';
import { HomeRoute } from './screens/HomeScreen';
import { Matches } from './screens/MatchesScreen';
import { Tournaments } from './screens/TournamentsScreen';
import { Players } from './screens/PlayersScreen';
import { Clubs } from './screens/ClubsScreen';
import { Tracker } from './screens/TrackerScreen';
import { MatchStats } from './screens/MatchStatsScreen';
import { KpiConsistency } from './screens/KpiConsistencyScreen';
import { Settings } from './screens/SettingsScreen';
import { Sharing } from './screens/SharingScreen';
import { InviteAcceptance } from './screens/InviteScreen';
import { SharedResource, SharedWithMe } from './screens/SharedScreens';
import { sharedIdFromHash, shareTokenFromHash } from './features/shares/shareState';
import { storePendingSharedId } from './features/shares/shareStorage';

export default function TennisApp() {
  const [online, setOnline] = useState(navigator.onLine);
  const location = useLocation();
  const navigate = useNavigate();
  const { activeFamily, loading: workspaceLoading, error: workspaceError } = useFamily();

  useEffect(() => {
    void persistSnapshotStorage();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Invitation link (`#invite=<token>`): keep the token for the session (it must survive the Google sign-in
  // redirect), drop it from the URL and open the acceptance screen.
  useEffect(() => {
    const token = inviteTokenFromHash(location.hash);
    if (!token) return;
    storePendingInviteToken(token);
    navigate('/invite', { replace: true });
  }, [location.hash, navigate]);

  // Email share link (`#shared=<id>`): keep the id for the session (it must survive the Google sign-in redirect) and
  // open the shared resource. A public link (`#share=`) opened inside the running app reloads into the viewer.
  useEffect(() => {
    const sharedId = sharedIdFromHash(location.hash);
    if (sharedId) {
      storePendingSharedId(sharedId);
      navigate(`/condivisi/${encodeURIComponent(sharedId)}`, { replace: true });
    } else if (shareTokenFromHash(location.hash)) {
      window.location.reload();
    }
  }, [location.hash, navigate]);

  const tracking = location.pathname.startsWith('/match/');
  const onInvite = location.pathname === '/invite';
  const onSharing = location.pathname === '/settings/sharing';
  // Condivisi con me (list and shared resource): a section of Condivisioni, inside Impostazioni.
  const onSharedList = location.pathname === '/condivisi';
  const onSharedResource = location.pathname.startsWith('/condivisi/');
  const onHome = location.pathname === '/';
  // Tornei is a section of Partite: same theme; its own item replaces Partite in the bottom bar.
  const onTournaments = location.pathname === '/tournaments';
  const onMatches = location.pathname === '/matches' || onTournaments;
  const onSettings = location.pathname === '/settings';
  const onPlayers = location.pathname === '/players';
  const onClubs = location.pathname === '/clubs';
  const onStatistics = location.pathname === '/dashboard';
  const darkNav = onMatches || onSettings;

  // Screens that paint their own background down to the bottom edge, and the colour of the side bands.
  const fullBleed = tracking || onInvite || onMatches || onSettings || onSharing || onPlayers || onClubs || onStatistics || onSharedList || onSharedResource;
  const shellTheme = tracking || onInvite || onMatches || onSettings ? ' shell-dark' : onHome ? ' shell-light' : onPlayers || onClubs || onSharing || onStatistics || onSharedList || onSharedResource ? ' shell-soft' : '';

  return <div className={`app-shell${fullBleed ? ' full-bleed' : ''}${shellTheme}`}>
    <header className="topbar">
      <img className="brand-logo" src="/tennis-kpi-logo.svg" alt="Tennis KPI Tracker" />
      <div className="topbar-actions">
        <span className={`status ${online ? 'online' : 'offline'}`}>{online ? 'Online' : 'Offline'}</span>
        <AuthStatus />
      </div>
    </header>
    <aside className="desktop-sidebar">
      <NavLink to="/" end>Dashboard</NavLink>
      <NavLink to="/matches">Le mie partite</NavLink>
      <NavLink to="/players">Giocatori</NavLink>
      <NavLink to="/dashboard">Statistiche</NavLink>
      <NavLink to="/settings">Impostazioni</NavLink>
    </aside>
    {!workspaceLoading && !activeFamily && (
      <p className="family-feedback error" role="alert">
        {workspaceError ?? 'Impossibile inizializzare lo spazio locale.'}
      </p>
    )}
    <main><Routes>
      <Route path="/" element={<HomeRoute />} />
      <Route path="/matches" element={<Matches />} />
      <Route path="/tournaments" element={<Tournaments />} />
      <Route path="/players" element={<Players />} />
      <Route path="/clubs" element={<Clubs />} />
      <Route path="/match/:id" element={<Tracker />} />
      <Route path="/match/:id/stats" element={<MatchStats />} />
      <Route path="/dashboard" element={<KpiConsistency />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/settings/sharing" element={<Sharing />} />
      <Route path="/invite" element={<InviteAcceptance />} />
      <Route path="/condivisi" element={<SharedWithMe />} />
      <Route path="/condivisi/:id" element={<SharedResource />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes></main>
    <nav className={`bottom-nav${tracking || onInvite ? ' tracker-hidden' : ''}${darkNav ? ' nav-dark' : ''}`}>
      <NavLink to="/" end><img src={onHome ? homeActiveIcon : homeIcon} alt="" />Home</NavLink>
      <NavLink to="/dashboard"><img src={statisticsIcon} alt="" />Statistiche</NavLink>
      {/* Tornei, a section of Partite, replaces its item with its own, in the same icon style. */}
      {onTournaments
        ? <NavLink to="/tournaments"><img src={tournamentsActiveIcon} alt="" />Tornei</NavLink>
        : <NavLink to="/matches"><img src={onMatches ? matchesActiveIcon : darkNav ? matchesDarkNavIcon : matchesNavIcon} alt="" />Partite</NavLink>}
      {/* Sections of Impostazioni (Giocatori, Club) replace its item with their own, in the same icon style. */}
      {onPlayers
        ? <NavLink to="/players"><img src={playersActiveIcon} alt="" />Giocatori</NavLink>
        : onClubs
          ? <NavLink to="/clubs"><img src={clubsActiveIcon} alt="" />Club</NavLink>
          : <NavLink to="/settings" className={onSharedList || onSharedResource ? 'active' : undefined}><img src={onSettings ? settingsActiveIcon : onSharing || onSharedList || onSharedResource ? settingsActiveLightNavIcon : settingsIcon} alt="" />Impostazioni</NavLink>}
    </nav>
  </div>;
}
