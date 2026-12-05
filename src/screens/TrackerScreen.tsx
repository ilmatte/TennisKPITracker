import './Tracker.css';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getMatchPoints } from '../db/database';
import { STATUS } from '../features/statuses/statuses';
import { nextPointNumber } from '../db/pointNumbers';
import { courtChangeBeforeGame, tiebreakCourtChange, deriveGameScore, gameStatusId, setStatusId, visibleGameNumbers, visibleSetNumbers, deriveSetScore, getGameServer, getServer, isActionAvailable, matchWinner, serverOverrideKey, tiebreakServer, type ServerOverrides, type Side, isSetComplete, unavailableReason, isSuperTiebreakSet, nextGameNumber, pointsToGame, tiebreakTarget, resolvePointAction, sortedPoints, latestMatchPoint, type PointAction, type PointActionResult } from '../features/scoring/scoring';
import { resolvePointOutcome } from '../features/scoring/gestureOutcome';
import { useTrackerPreferences } from '../features/settings/trackerPreferences';
import { GesturePanel, type GestureRecord } from './GestureTracker';
import { countGameDescendants, countMatchDescendants, countSetDescendants, softDeleteGame, softDeleteMatch, softDeletePoint, softDeleteSet, updateGame, updateMatch, updatePoint, updateSet, type PointChanges } from '../db/sportsMutations';
import { useFamily } from '../features/families/FamilyContextDefinition';
import { pointTypeWon, POINT_TYPES } from '../features/scoring/pointTypes';
import { playerFullName } from '../features/players/playerNames';
import currentGameBackground from '../assets/background-currentgame/background-currentgame-3x.png';
import currentGameFooter from '../assets/footer-currentgame/footer-currentgame-3x.png';
import freeErrorIcon from '../assets/icone/currentgame/errore-gratuito-chiaro.svg';
import doubleFaultIcon from '../assets/icone/currentgame/doppio-fallo-chiaro.svg';
import pointLostIcon from '../assets/icone/currentgame/perso-chiaro.svg';
import greatShotIcon from '../assets/icone/currentgame/bel-colpo-chiaro.svg';
import pointWonIcon from '../assets/icone/currentgame/vinto-chiaro.svg';
import aceIcon from '../assets/icone/currentgame/ace-chiaro.svg';
import servingIcon from '../assets/icone/trasparente/512/tennista-servizio-trasparente-512.png';
import trophyIcon from '../assets/icone/currentgame/vinto-scuro.svg';
import { MatchClock } from '../features/matches/MatchClock';
import { matchDurationSeconds, matchStartedAt, withStatusTiming } from '../features/matches/matchTime';
import { MatchEditor } from './MatchesScreen';
import { UpcomingMatch } from './UpcomingMatchScreen';
import { stamp, mutationError, queueOperation } from './shared';
import { MatchProgress } from './MatchProgress';
import { ConcludedHero, ConcludedPanel } from './MatchConcluded';
import { useAuth } from '../features/auth/AuthContext';
import { useSync } from '../sync/SyncContextDefinition';
import { assertCanScore, getSignedInUserId, isScoringLocked, scorerAfterChange } from '../features/matches/matchScorer';
import { takeOverMatchScoring, useLiveRally, useScorerName } from '../features/matches/useMatchScoring';
import { ContextChips } from './PointContextChips';
import { contextAllowed, contextTag, POINT_CONTEXT, pointContextId } from '../features/scoring/pointContext';
import type { Game, Match, Point, PointContext, PointContextId, ScoredPoint, TennisSet } from '../types';
export function Tracker() {
  const { id } = useParams();
  const { activeFamily } = useFamily();
  const match = useLiveQuery(async () => {
    if (!activeFamily || !id) return undefined;
    const record = await db.matches.get(id);
    return record?.family_id === activeFamily.id && !record.deleted ? record : undefined;
  }, [id, activeFamily?.id]);
  // The match's player (also when deleted), for its name.
  const matchPlayer = useLiveQuery(async () => match ? db.players.get(match.player_id) : undefined, [match?.player_id]);
  const points = useLiveQuery(
    () => activeFamily && id ? getMatchPoints(activeFamily.id, id) : Promise.resolve([] as ScoredPoint[]),
    [id, activeFamily?.id],
  ) ?? [];
  const hierarchy = useLiveQuery(async () => {
    if (!activeFamily || !id) return { sets: [] as TennisSet[], games: [] as Game[] };
    const sets = (await db.sets.where('family_id').equals(activeFamily.id).toArray())
      .filter(set => set.match_id === id && !set.deleted);
    const setIds = new Set(sets.map(set => set.id));
    const games = (await db.games.where('family_id').equals(activeFamily.id).toArray())
      .filter(game => setIds.has(game.set_id) && !game.deleted);
    return { sets, games };
  }, [id, activeFamily?.id]) ?? { sets: [], games: [] };
  const [setNumber, setSetNumber] = useState(1);
  const [selectedGame, setSelectedGame] = useState<number | null>(null);
  const [trackerError, setTrackerError] = useState<string | null>(null);
  const [editingSet, setEditingSet] = useState<TennisSet | null>(null);
  const [editingGame, setEditingGame] = useState<Game | null>(null);
  const [editingPoint, setEditingPoint] = useState<ScoredPoint | null>(null);
  const [matchMenuOpen, setMatchMenuOpen] = useState(false);
  const [editingMatch, setEditingMatch] = useState(false);
  // Shot counter for the rally being played: +1 per shot, saved with the next point, then reset.
  const [shotCount, setShotCount] = useState(0);
  // Server corrections for games with no points yet (once a point is saved, its stored `serving` is the reference).
  const [serverOverrides, setServerOverrides] = useState<ServerOverrides>({});
  const [shotSheetOpen, setShotSheetOpen] = useState(false);
  const [shotDraft, setShotDraft] = useState(0);
  // "Servizio" selector: whether the server also played the second ball. Saved in second_serve, then reset.
  const [secondServe, setSecondServe] = useState(false);
  // Classic screen: "In attacco" / "In difesa" chip for the rally being played (only with more than 1 shot). Chosen
  // before the outcome, saved with the next point, then reset.
  const [pointContext, setPointContext] = useState<PointContext | null>(null);
  // Change-of-ends popup: the key of the last changeover the user dismissed (so each changeover shows once).
  const [dismissedChangeover, setDismissedChangeover] = useState<string | null>(null);
  const swipeStartX = useRef<number | null>(null);
  const [preferences, setPreferences] = useTrackerPreferences();
  const gestureLayout = preferences.layout === 'gesture';
  const swipeHandled = useRef(false);

  // Match scorer: while the match is In corso only its scorer updates it; everyone else follows it read-only, with the
  // score pulled in real time (Realtime on the family row, plus a slow poll as a fallback) and the rally being played
  // (shots, ball) broadcast by the scorer's device.
  const { user } = useAuth();
  const { mapping, syncNow } = useSync();
  const remoteFamilyId = mapping?.enabled && mapping.user_id === user?.id ? mapping.remote_family_id : null;
  const readOnly = match ? isScoringLocked(match, user?.id ?? null) : false;
  const scorerName = useScorerName(remoteFamilyId, readOnly ? match?.started_by : null) ?? 'il segnapunti';
  const liveRally = useLiveRally({
    matchId: id ?? '',
    enabled: Boolean(remoteFamilyId && match?.status_id === STATUS.in_progress),
    scorer: !readOnly,
    rally: { shotCount, secondServe },
  });
  const [blockedNotice, setBlockedNotice] = useState(0);
  const [takingOver, setTakingOver] = useState(false);
  useEffect(() => {
    if (!readOnly) return;
    // Losing the scoring (another member took over): the rally in progress and any open sheet are dropped.
    setShotCount(0);
    setSecondServe(false);
    setPointContext(null);
    setShotSheetOpen(false);
    setMatchMenuOpen(false);
    setEditingMatch(false);
    setEditingSet(null);
    setEditingGame(null);
    setEditingPoint(null);
    const poll = window.setInterval(() => { void syncNow(); }, 15000);
    return () => window.clearInterval(poll);
  }, [readOnly, syncNow]);

  // Only the sets listed by visibleSetNumbers can be selected: when the selected one is no longer listed (e.g. the
  // point that concluded the previous set was undone), the selection falls back to the last listed set.
  const shownSetNumbers = match
    ? visibleSetNumbers(points, match, matchWinner(points, match) !== null || match.status_id === STATUS.completed)
    : [1];
  const selectedSetNumber = shownSetNumbers.includes(setNumber) ? setNumber : shownSetNumbers[shownSetNumbers.length - 1];
  const currentGameNumber = match ? nextGameNumber(points, selectedSetNumber, match) : 1;
  // A finished set has no game in progress: nextGameNumber then points at its last game.
  const selectedSetFinished = match ? isSetComplete(deriveSetScore(points, selectedSetNumber, match), match, selectedSetNumber) : false;
  // Game buttons: the games played in the selected set and, while the set is open, only the first game not concluded.
  // A selected game no longer listed (e.g. its points were deleted) falls back to the game being played.
  const shownGameNumbers = match
    ? visibleGameNumbers(points, match, selectedSetNumber,
      selectedSetFinished || matchWinner(points, match) !== null || match.status_id === STATUS.completed)
    : [1];
  const gameNumber = selectedGame !== null && shownGameNumbers.includes(selectedGame) ? selectedGame : currentGameNumber;
  const currentSet = hierarchy.sets.find(set => set.set_number === selectedSetNumber);
  const currentGame = hierarchy.games.find(game => game.set_id === currentSet?.id && game.game_number === gameNumber);
  const gamePoints = sortedPoints(points, selectedSetNumber, gameNumber);
  const currentTiebreak = match ? tiebreakTarget(points, match, selectedSetNumber, gameNumber) : null;
  const gameComplete = match ? Boolean(pointsToGame(gamePoints, 'player', match.deuce_single_point, currentTiebreak)) : false;
  const currentServer = match ? getServer(match, points, selectedSetNumber, gameNumber, serverOverrides) : 'player';
  const gameServer = match ? getGameServer(match, points, selectedSetNumber, gameNumber, serverOverrides) : 'player';
  const setScore = match ? deriveSetScore(points, selectedSetNumber, match) : { player: 0, opponent: 0 };

  const completedSets = match
    ? hierarchy.sets.filter(set => isSetComplete(deriveSetScore(points, set.set_number, match), match, set.set_number))
    : [];
  const winnerSide = match ? matchWinner(points, match) : null;
  const matchHasWinner = winnerSide !== null;
  // A match with a winner is completed automatically (also for matches finished before this rule existed).
  useEffect(() => {
    if (match && matchHasWinner && match.status_id === STATUS.in_progress && !isScoringLocked(match, user?.id ?? null)) {
      void setMatchStatus(match.family_id, match.id, STATUS.completed, matchStartedAt(match, points)).catch(cause =>
        setTrackerError(cause instanceof Error ? cause.message : 'Impossibile completare la partita.'));
    }
  }, [match?.id, match?.status_id, matchHasWinner, readOnly]);
  useEffect(() => {
    // A finished match has no next set to move to (it would show a non-existent deciding set and its changeover).
    if (!match || matchHasWinner) return;
    const latestCompleted = Math.max(0, ...completedSets.map(set => set.set_number));
    if (latestCompleted > 0 && (setNumber === 1 || completedSets.some(set => set.set_number === setNumber))) {
      setSetNumber(Math.min(match.number_of_sets, latestCompleted + 1));
      setSelectedGame(null);
    }
  }, [completedSets.map(set => set.set_number).join(','), match?.id, match?.number_of_sets, matchHasWinner]);

  if (!match || !activeFamily) return <div className="page"><div className="empty-state">Partita non trovata</div></div>;
  // A match In programma shows its detail, with "Avvia partita"; once started, this same route shows the tracker.
  if (match.status_id === STATUS.upcoming) return <UpcomingMatch match={match} player={matchPlayer} />;
  // A finished match accepts no more points: outcome buttons, shot counter and first/second ball selector are disabled.
  const matchOver = matchHasWinner || match.status_id === STATUS.completed;
  const activeMatch = match;

  async function savePoint(action: PointAction) {
    if (matchOver || gameComplete || !isActionAvailable(action, currentServer, shotCount)) return;
    await persistPoint(server => {
      const reason = unavailableReason(action, server, shotCount);
      if (reason) throw new Error(`${action === 'ace' ? 'Ace' : 'Doppio fallo'}: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}.`);
      const result = resolvePointAction(action, server);
      return {
        won: result.won, pointTypeId: result.pointTypeId,
        // The first/second ball selector is shown for both servers (end-of-match serve and return statistics).
        secondServe: result.secondServe || secondServe,
        shotCount: shotCount > 0 ? shotCount : result.shotCount,
      };
    }, pointContext);
  }

  /** Gesture screen: saves a point ended by dragging the pad (or with the alternative buttons). */
  async function saveGesturePoint({ direction, choice, shotCount: shots, context }: GestureRecord): Promise<boolean> {
    if (matchOver || gameComplete) return false;
    return persistPoint(server => resolvePointOutcome({ server, shotCount: shots, direction, choice, secondBall: secondServe }), context ?? null);
  }

  /** Saves a point of the selected game (shared by the classic and the gesture screen, so that both write the same
   *  data). `resolve` receives who serves the point, read again inside the transaction. `context` (In attacco / In
   *  difesa) is saved only for rallies of more than 1 shot. */
  async function persistPoint(resolve: (server: Side) => Pick<PointActionResult, 'won' | 'pointTypeId' | 'secondServe' | 'shotCount'>,
    context: PointContext | null = null): Promise<boolean> {
    const created_at = stamp();
    try {
      await db.transaction('rw', [db.matches, db.sets, db.games, db.points, db.syncQueue], async () => {
        const currentMatch = await db.matches.get(activeMatch.id);
        if (!currentMatch || currentMatch.family_id !== activeMatch.family_id || currentMatch.deleted) {
          throw new Error('La partita non è più attiva nello spazio corrente.');
        }
        assertCanScore(currentMatch);
        const existingSet = await db.sets.where('[match_id+set_number]').equals([currentMatch.id, selectedSetNumber]).first();
        const tennisSet: TennisSet = existingSet ? {
          ...existingSet,
          player_games: existingSet.deleted ? 0 : existingSet.player_games,
          opponent_games: existingSet.deleted ? 0 : existingSet.opponent_games,
          deleted: false,
        } : {
          id: crypto.randomUUID(), family_id: currentMatch.family_id, match_id: currentMatch.id, set_number: selectedSetNumber,
          player_games: 0, opponent_games: 0, status_id: STATUS.upcoming, created_at, updated_at: created_at, version: 1, deleted: false,
        };
        if (tennisSet.family_id !== currentMatch.family_id) {
          throw new Error('Il set selezionato non appartiene alla famiglia attiva.');
        }
        const existingGame = await db.games.where('[set_id+game_number]').equals([tennisSet.id, gameNumber]).first();
        const tennisGame: Game = existingGame ? {
          ...existingGame,
          player_points: existingGame.deleted ? 0 : existingGame.player_points,
          opponent_points: existingGame.deleted ? 0 : existingGame.opponent_points,
          deleted: false,
        } : {
          id: crypto.randomUUID(), family_id: currentMatch.family_id, set_id: tennisSet.id, game_number: gameNumber,
          player_points: 0, opponent_points: 0, status_id: STATUS.upcoming, created_at, updated_at: created_at, version: 1, deleted: false,
        };
        if (tennisGame.family_id !== currentMatch.family_id) {
          throw new Error('Il game selezionato non appartiene alla famiglia attiva.');
        }
        await db.sets.put(tennisSet);
        await db.games.put(tennisGame);

        const matchSets = await db.sets.where('family_id').equals(currentMatch.family_id)
          .filter(set => set.match_id === currentMatch.id && !set.deleted).toArray();
        const setIds = new Set(matchSets.map(set => set.id));
        const matchGames = await db.games.where('family_id').equals(currentMatch.family_id)
          .filter(game => setIds.has(game.set_id) && !game.deleted).toArray();
        const gameIds = new Set(matchGames.map(game => game.id));
        const storedPoints = gameIds.size ? await db.points.where('game_id').anyOf([...gameIds]).toArray() : [];
        const setById = new Map(matchSets.map(set => [set.id, set]));
        const gameById = new Map(matchGames.map(game => [game.id, game]));
        const scoredPoints: ScoredPoint[] = storedPoints.flatMap(stored => {
          const game = gameById.get(stored.game_id);
          const set = game ? setById.get(game.set_id) : undefined;
          return set && game && !stored.deleted && stored.family_id === currentMatch.family_id
            ? [{ ...stored, set_number: set.set_number, game_number: game.game_number }]
            : [];
        });
        const server = getServer(currentMatch, scoredPoints, selectedSetNumber, gameNumber, serverOverrides);
        const result = resolve(server);
        const historicalGamePoints = await db.points.where('game_id').equals(tennisGame.id).toArray();
        const point: Point = {
          id: crypto.randomUUID(), family_id: activeMatch.family_id, game_id: tennisGame.id,
          point_number: nextPointNumber(historicalGamePoints),
          won: result.won, serving: server === 'player',
          second_serve: result.secondServe, point_type_id: result.pointTypeId,
          shot_count: result.shotCount,
          context_id: contextAllowed(result.shotCount) ? pointContextId(context) : null,
          created_at, updated_at: created_at, version: 1, deleted: false,
        };
        const updatedPoints: ScoredPoint[] = [...scoredPoints, { ...point, set_number: selectedSetNumber, game_number: gameNumber }];
        const updatedGamePoints = sortedPoints(updatedPoints, selectedSetNumber, gameNumber);
        const updatedSetScore = deriveSetScore(updatedPoints, selectedSetNumber, currentMatch);
        const updatedGame: Game = {
          ...tennisGame,
          player_points: updatedGamePoints.filter(existing => existing.won).length,
          opponent_points: updatedGamePoints.filter(existing => !existing.won).length,
          // The game now has at least one point: In corso, or Concluso when this point wins it.
          status_id: gameStatusId(updatedGamePoints, currentMatch.deuce_single_point,
            tiebreakTarget(updatedPoints, currentMatch, selectedSetNumber, gameNumber)),
          updated_at: created_at,
          version: existingGame ? existingGame.version + 1 : 1,
        };
        const updatedSet: TennisSet = {
          ...tennisSet,
          player_games: updatedSetScore.player,
          opponent_games: updatedSetScore.opponent,
          // The set now has at least one point: In corso, or Concluso when this point wins it.
          status_id: setStatusId(updatedSetScore, true, currentMatch, selectedSetNumber),
          updated_at: created_at,
          version: existingSet ? existingSet.version + 1 : 1,
        };

      await db.sets.put(updatedSet);
      await db.games.put(updatedGame);
      await db.points.add(point);
      // The match clock starts with the first point scored (older matches take the time of their first point), and a
      // match In corso with no scorer yet is scored from now on by who records this point.
      const scorer = getSignedInUserId();
      const claimsScoring = currentMatch.status_id === STATUS.in_progress && !currentMatch.started_by && scorer !== null;
      if (!currentMatch.started_at || claimsScoring) {
        const startedMatch: Match = {
          ...currentMatch, started_at: currentMatch.started_at ?? matchStartedAt(currentMatch, scoredPoints) ?? created_at,
          ...(claimsScoring ? { started_by: scorer } : {}),
          updated_at: created_at, version: currentMatch.version + 1,
        };
        await db.matches.put(startedMatch);
        await db.syncQueue.put(queueOperation(currentMatch.family_id, 'matches', startedMatch, created_at));
      }
      await db.syncQueue.bulkPut([
        queueOperation(currentMatch.family_id, 'sets', updatedSet, created_at),
        queueOperation(currentMatch.family_id, 'games', updatedGame, created_at),
        queueOperation(currentMatch.family_id, 'points', point, created_at),
      ]);
      });
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile salvare il punto.');
      return false;
    }
    setShotCount(0);
    setSecondServe(false);
    setPointContext(null);
    setTrackerError(null);
    return true;
  }

  // "+1 Colpo": a tap adds one shot; so does a horizontal swipe across the button.
  function shotPointerDown(event: PointerEvent<HTMLButtonElement>) {
    swipeStartX.current = event.clientX;
    swipeHandled.current = false;
  }
  function shotPointerUp(event: PointerEvent<HTMLButtonElement>) {
    if (matchOver) return;
    if (swipeStartX.current !== null && Math.abs(event.clientX - swipeStartX.current) > 24) {
      swipeHandled.current = true;
      setShotCount(count => Math.min(99, count + 1));
    }
    swipeStartX.current = null;
  }
  function shotClick() {
    if (matchOver) return;
    if (swipeHandled.current) {
      swipeHandled.current = false;
      return;
    }
    setShotCount(count => Math.min(99, count + 1));
  }
  function openShotSheet() {
    if (readOnly) return;
    setShotDraft(shotCount);
    setShotSheetOpen(true);
  }

  /** A touch on a control of the read-only screen: the "Solo … può aggiornare" notice (re-shown on every touch). */
  function showBlocked() {
    setBlockedNotice(Date.now());
  }

  /** "Prendi il controllo": this account becomes the scorer; whoever scored until now gets the read-only screen. */
  async function takeOver() {
    if (!remoteFamilyId || !window.confirm(`Vuoi segnare tu i punti di questa partita? ${scorerName} passerà alla sola visualizzazione.`)) return;
    setTakingOver(true);
    try {
      await takeOverMatchScoring(remoteFamilyId, activeMatch.id);
      await syncNow();
      setTrackerError(null);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile prendere il controllo.');
    } finally {
      setTakingOver(false);
    }
  }

  /** Corrects who serves the selected game; the following games keep alternating from this one. */
  async function swapGameServer() {
    const newServer: Side = gameServer === 'player' ? 'opponent' : 'player';
    if (!gamePoints.length) {
      setServerOverrides(current => ({ ...current, [serverOverrideKey(selectedSetNumber, gameNumber)]: newServer }));
      return;
    }
    try {
      for (const [index, point] of gamePoints.entries()) {
        const server = currentTiebreak ? tiebreakServer(newServer, index) : newServer;
        if (point.serving === (server === 'player')) continue;
        await updatePoint(activeMatch.family_id, point.id, {
          won: point.won, serving: server === 'player', second_serve: point.second_serve, point_type_id: point.point_type_id,
          shot_count: point.shot_count,
        });
      }
      setTrackerError(null);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile cambiare chi serve.');
    }
  }

  /** Deleting the deciding point of a match completed by its result reopens the match. */
  async function deletePointAndReopen(point: ScoredPoint) {
    const hadWinner = matchWinner(points, activeMatch) !== null;
    await softDeletePoint(activeMatch.family_id, point.id);
    const remaining = points.filter(existing => existing.id !== point.id);
    if (activeMatch.status_id === STATUS.completed && hadWinner && matchWinner(remaining, activeMatch) === null) {
      await setMatchStatus(activeMatch.family_id, activeMatch.id, STATUS.in_progress);
    }
  }

  async function removePoint(point: ScoredPoint) {
    if (!window.confirm(`Eliminare logicamente il punto ${point.point_number}? I punteggi e i KPI saranno ricalcolati.`)) return;
    try {
      await deletePointAndReopen(point);
      setTrackerError(null);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile eliminare il punto.');
    }
  }

  async function undoLatestPoint() {
    const latestPoint = gamePoints.at(-1);
    if (!latestPoint) return;
    try {
      await deletePointAndReopen(latestPoint);
      setTrackerError(null);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile annullare il punto.');
    }
  }

  /** Gesture screen "Annulla": undoes the latest point of the match, also when it concluded a game or a set. */
  async function undoLatestMatchPoint() {
    const latestPoint = latestMatchPoint(points);
    if (!latestPoint) return;
    try {
      await deletePointAndReopen(latestPoint);
      setSelectedGame(null);
      setTrackerError(null);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile annullare il punto.');
    }
  }

  async function removeSet(set: TennisSet) {
    try {
      const count = await countSetDescendants(activeMatch.family_id, set.id);
      if (!window.confirm(`Eliminare logicamente il set? Verranno marcati come cancellati anche ${count.games} game e ${count.points} punti.`)) return;
      await softDeleteSet(activeMatch.family_id, set.id);
      setTrackerError(null);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile eliminare il set.');
    }
  }

  async function removeGame(game: Game) {
    try {
      const count = await countGameDescendants(activeMatch.family_id, game.id);
      if (!window.confirm(`Eliminare logicamente il game? Verranno marcati come cancellati anche ${count} punti.`)) return;
      await softDeleteGame(activeMatch.family_id, game.id);
      setSelectedGame(null);
      setTrackerError(null);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile eliminare il game.');
    }
  }

  async function savePointChanges(changes: PointChanges) {
    if (!editingPoint) return;
    await updatePoint(activeMatch.family_id, editingPoint.id, changes);
    setEditingPoint(null);
    setTrackerError(null);
  }

  async function completeMatch() {
    try {
      await setMatchStatus(activeMatch.family_id, activeMatch.id, STATUS.completed, matchStartedAt(activeMatch, points));
      setTrackerError(null);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : 'Impossibile completare la partita.');
    }
  }

  async function removeCurrentMatch() {
    const count = await countMatchDescendants(activeMatch.family_id, activeMatch.id);
    const detail = `${count.sets} set, ${count.games} game e ${count.points} punti`;
    if (!window.confirm(`Eliminare questa partita e i relativi ${detail}?`)) return;
    await softDeleteMatch(activeMatch.family_id, activeMatch.id);
    window.history.back();
  }

  // Header set list: every concluded set plus the set being played (and the selected one), always ordered from the
  // most recent at the top down to set 1. The lime row marks the selected set without moving it.
  const completedSetNumbers = completedSets.map(set => set.set_number);
  const playingSetNumber = matchHasWinner ? null : Math.min(match.number_of_sets, Math.max(0, ...completedSetNumbers) + 1);
  const headerSets = [...new Set([...completedSetNumbers, selectedSetNumber, ...(playingSetNumber ? [playingSetNumber] : [])])]
    .sort((a, b) => b - a)
    .map(number => ({ number, score: deriveSetScore(points, number, match), completed: completedSetNumbers.includes(number) }));
  const hasConcludedSets = completedSetNumbers.length > 0;
  const gameScore = deriveGameScore(gamePoints, match.deuce_single_point, currentTiebreak);
  // Change of ends: before every even game of a set (after the odd ones), every 6 points of a tie-break, and at the
  // start of a set when the previous set ended with an odd number of games (a tie-break counts as one game).
  // The popup is only for the scorer: who follows the match sees the change as a row of the match progress.
  const changeBeforeGame = gamePoints.length === 0 && courtChangeBeforeGame(points, match, selectedSetNumber, gameNumber);
  const startOfSetChange = changeBeforeGame && gameNumber === 1;
  const tiebreakChange = tiebreakCourtChange(currentTiebreak, gamePoints.length);
  const courtChangeDue = !readOnly && !matchOver && selectedGame === null && !gameComplete && (changeBeforeGame || tiebreakChange);
  const changeoverKey = courtChangeDue ? `${match.id}:${selectedSetNumber}:${gameNumber}:${gamePoints.length}` : null;
  const changeoverReason = startOfSetChange ? 'inizio set' : tiebreakChange ? `tie-break · ${gamePoints.length} punti` : 'game dispari';
  // Match time in the top bar: runs from the first point, frozen at the total duration once the match is completed.
  // A completed match with no recorded time shows a 0m duration rather than a running clock.
  const clockStartedAt = matchStartedAt(match, points) ?? (match.status_id === STATUS.completed ? match.updated_at : null);
  const clockEndedAt = match.status_id === STATUS.completed && clockStartedAt
    ? new Date(Date.parse(clockStartedAt) + (matchDurationSeconds(match, points) ?? 0) * 1000).toISOString()
    : null;
  const playerName = playerFullName(matchPlayer);
  const opponentName = match.opponent || 'Avversario';
  const tiebreakLabel = isSuperTiebreakSet(match, selectedSetNumber) ||
    (match.number_of_sets === 5 && match.last_set_type === 'super-tiebreak' && selectedSetNumber === 5 && currentTiebreak === match.super_tiebreak_target)
    ? 'Super tie-break' : 'Tie-break';
  const lostActions: { action: PointAction; label: string; icon: string }[] = [
    { action: 'free_error', label: 'Errore gratuito', icon: freeErrorIcon },
    { action: 'double_fault', label: 'Doppio fallo', icon: doubleFaultIcon },
    { action: 'lost', label: 'Perso', icon: pointLostIcon },
  ];
  /** Classic screen: tag on the outcome buttons that save the chosen context (not on ace and double fault: 1 shot). */
  const classicContextTag = (action: PointAction) => pointContext && contextAllowed(shotCount) && action !== 'ace' && action !== 'double_fault'
    ? <span className="pc-tag">{contextTag(pointContext)}</span> : null;
  const wonActions: { action: PointAction; label: string; icon: string }[] = [
    { action: 'great_shot', label: 'Bel colpo', icon: greatShotIcon },
    { action: 'ace', label: 'Ace', icon: aceIcon },
    { action: 'won', label: 'Vinto', icon: pointWonIcon },
  ];

  return <div className={`cg-page${matchOver ? ' cg-concluded' : hasConcludedSets ? ' has-sets' : ''}`} style={{ '--cg-wave': `url(${currentGameBackground})` } as CSSProperties}>
    <header className="cg-hero">
      <button className="cg-round-button cg-back" onClick={() => window.history.back()} aria-label="Indietro">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <h1 className="cg-visually-hidden">{matchOver ? 'Partita conclusa' : currentTiebreak ? tiebreakLabel : 'Partita in corso'}</h1>
      <MatchClock startedAt={clockStartedAt} endedAt={clockEndedAt} />
      {readOnly
        ? <div className="cg-round-button cg-menu cg-viewer-eye" title="Stai guardando">
          <svg role="img" aria-label="Solo visualizzazione" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#C8F03A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
        </div>
        : <button className="cg-round-button cg-menu" onClick={() => setMatchMenuOpen(true)} aria-label="Menu partita">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><circle cx="12" cy="5" r="2.2" /><circle cx="12" cy="12" r="2.2" /><circle cx="12" cy="19" r="2.2" /></svg>
        </button>}
      {/* A concluded match shows the sets won and the set scores instead of the game score. */}
      {matchOver ? <ConcludedHero match={match} points={points} /> : <>
      <div className="cg-scores">
        <div className="cg-score-card">
          <span>{playerName}</span>
          <div className="cg-score-value">
            {matchOver
              ? winnerSide === 'player' && <img className="cg-serving cg-trophy left" src={trophyIcon} alt="Vincitore" title="Vincitore" />
              : currentServer === 'player' && <img className="cg-serving left" src={servingIcon} alt="Al servizio" title="Al servizio" />}
            <strong>{gameScore.player}</strong>
            <strong className="cg-score-sizer" aria-hidden="true">AD</strong>
          </div>
        </div>
        <div className="cg-score-card">
          <span>{match.opponent || 'Avversario'}</span>
          <div className="cg-score-value">
            {matchOver
              ? winnerSide === 'opponent' && <img className="cg-serving cg-trophy right" src={trophyIcon} alt="Vincitore" title="Vincitore" />
              : currentServer === 'opponent' && <img className="cg-serving right" src={servingIcon} alt="Al servizio" title="Al servizio" />}
            <strong>{gameScore.opponent}</strong>
            <strong className="cg-score-sizer" aria-hidden="true">AD</strong>
          </div>
        </div>
      </div>
      <div className="cg-ball" aria-hidden="true">
        <svg width="28.9" height="28.9" viewBox="0 0 48 48"><defs><radialGradient id="cg-pb" cx=".35" cy=".3" r=".85"><stop offset="0" stopColor="#E9FB78" /><stop offset=".55" stopColor="#C8F03A" /><stop offset="1" stopColor="#9CCB1B" /></radialGradient><clipPath id="cg-pc"><circle cx="24" cy="24" r="22" /></clipPath></defs><circle cx="24" cy="24" r="22" fill="url(#cg-pb)" /><g clipPath="url(#cg-pc)" fill="none" stroke="#fff" strokeWidth="3.2"><path d="M10 0C24 14 24 34 10 48" /><path d="M38 0C24 14 24 34 38 48" /></g></svg>
      </div>
      {hasConcludedSets
        ? <div className="cg-set-list">
          {headerSets.map(set => <div key={set.number} className={`cg-set-row${set.number === selectedSetNumber ? ' current' : ''}`}
            aria-current={set.number === selectedSetNumber ? 'true' : undefined}>
            <span className={set.completed && set.score.player > set.score.opponent ? 'won' : ''}>{set.score.player}</span>
            <b>SET {set.number}</b>
            <span className={set.completed && set.score.opponent > set.score.player ? 'won' : ''}>{set.score.opponent}</span>
          </div>)}
        </div>
        : <div className="cg-set-pills">
          <div className="cg-set-pill"><span className="cg-dot" />Set {selectedSetNumber}&nbsp;&nbsp;•&nbsp;&nbsp;{setScore.player}-{setScore.opponent}</div>
        </div>}
      </>}
    </header>
    <div className="cg-scroll-wrap">
    {blockedNotice > 0 && <ReadOnlyNotice key={blockedNotice} scorerName={scorerName} onDone={() => setBlockedNotice(0)} />}
    <div className="cg-scroll">
    <div className="cg-scroll-inner">
    <img className="cg-wave" src={currentGameBackground} alt="" />
    <div className="cg-body">
      <section className={`cg-panel${matchOver ? '' : `${gestureLayout ? ' gs-layout' : ''}${readOnly ? ' cg-readonly' : ''}`}`}>
        {matchOver ? <ConcludedPanel match={match} points={points} canEdit={!readOnly} /> : <>
        {readOnly && !gestureLayout && <div className="cg-viewer-card">
          <span className="cg-viewer-icon" aria-hidden="true">{eyeIcon(24)}</span>
          <div className="cg-viewer-text">
            <strong>Stai guardando</strong>
            <span>La aggiorna <b>{scorerName}</b>. Punteggio in tempo reale.</span>
          </div>
        </div>}
        {readOnly && remoteFamilyId && <button type="button" className="cg-take-over" disabled={takingOver} onClick={() => void takeOver()}>
          Prendi il controllo
        </button>}
        {gestureLayout ? <GesturePanel
          server={currentServer}
          shotCount={readOnly ? liveRally?.shotCount ?? 0 : shotCount}
          onShotCountChange={setShotCount}
          secondBall={readOnly ? liveRally?.secondServe ?? false : secondServe}
          onSecondBallChange={setSecondServe}
          disabled={matchOver || gameComplete}
          locked={shotSheetOpen || matchMenuOpen || editingPoint !== null || editingMatch || editingSet !== null || editingGame !== null}
          lastPoint={latestMatchPoint(points)}
          onUndo={undoLatestMatchPoint}
          onEditShots={openShotSheet}
          onRecord={saveGesturePoint}
          alternativeButtons={preferences.alternativeButtons}
          showCoach={!preferences.gestureCoachSeen && !matchOver}
          onCoachDismiss={() => setPreferences({ gestureCoachSeen: true })}
          outcomeChoice={preferences.outcomeChoice}
          outcomeCountdownMs={preferences.outcomeCountdownSeconds ? preferences.outcomeCountdownSeconds * 1000 : null}
          readOnly={readOnly ? { scorerName, onBlocked: showBlocked } : undefined}
        /> : readOnly ? <ReadOnlyControls
          shotCount={liveRally?.shotCount ?? 0}
          secondServe={liveRally?.secondServe ?? false}
          scorerName={scorerName}
          lostActions={lostActions}
          wonActions={wonActions}
          onBlocked={showBlocked}
        /> : <>
        <div className="cg-shots">
          <button className="cg-shots-count" onClick={openShotSheet} disabled={matchOver} aria-label={`Modifica numero di colpi: ${shotCount}`}>
            <span>Colpi</span>
            <strong>{shotCount}</strong>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16z" /></svg>
          </button>
          <button className="cg-shots-add" aria-label="Aggiungi un colpo" disabled={matchOver} onClick={shotClick} onPointerDown={shotPointerDown} onPointerUp={shotPointerUp} onPointerCancel={() => { swipeStartX.current = null; }}>
            <span className="cg-shots-plus">+1</span>
            <span className="cg-shots-label"><strong>Colpo</strong><small>tocca o scorri</small></span>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 6l6 6-6 6M12 6l6 6-6 6" /></svg>
          </button>
        </div>
        <div className="cg-serve-balls" role="group" aria-label="Servizio">
          <span>Servizio</span>
          <button className={secondServe ? '' : 'selected'} aria-pressed={!secondServe} disabled={matchOver} onClick={() => setSecondServe(false)}>Solo 1ª palla</button>
          <button className={secondServe ? 'selected' : ''} aria-pressed={secondServe} disabled={matchOver} onClick={() => setSecondServe(true)}>Anche 2ª palla</button>
        </div>
        {contextAllowed(shotCount) && <ContextChips value={pointContext} onChange={setPointContext} disabled={matchOver || gameComplete} variant="panel" />}
        <div className="cg-actions" role="group" aria-label="Punto perso">
          {lostActions.map(item => <button key={item.action} className="cg-action lost" onClick={() => { if (item.action === 'double_fault') setSecondServe(true); void savePoint(item.action); }} disabled={matchOver || gameComplete || !isActionAvailable(item.action, currentServer, shotCount)}
            title={unavailableReason(item.action, currentServer, shotCount) ?? undefined}>
            {classicContextTag(item.action)}
            <img src={item.icon} alt="" /><span>{item.label}</span>
          </button>)}
        </div>
        <div className="cg-spacer" />
        <div className="cg-actions" role="group" aria-label="Punto vinto">
          {wonActions.map(item => <button key={item.action} className="cg-action won" onClick={() => void savePoint(item.action)} disabled={matchOver || gameComplete || !isActionAvailable(item.action, currentServer, shotCount)}
            title={unavailableReason(item.action, currentServer, shotCount) ?? undefined}>
            {classicContextTag(item.action)}
            <img src={item.icon} alt="" /><span>{item.label}</span>
          </button>)}
        </div>
        <button className="cg-undo" onClick={() => void undoLatestPoint()} disabled={!gamePoints.length}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12" /></svg>
          Annulla ultimo punto
        </button>
        </>}
        {gameComplete && <p className="cg-note">Game concluso.</p>}
        </>}
        {trackerError && <p className="family-feedback error" role="alert">{trackerError}</p>}

        <MatchProgress match={match} points={points} matchOver={matchOver} playerName={playerName} opponentName={opponentName}
          pointActions={readOnly ? undefined : { onEdit: point => setEditingPoint(point), onDelete: point => void removePoint(point) }} />
      </section>
    </div>
    <img className="cg-footer" src={currentGameFooter} alt="" aria-hidden="true" />
    </div>
    </div>
    </div>
    {changeoverKey && changeoverKey !== dismissedChangeover && <CourtChangeOverlay key={changeoverKey}
      subtitle={`Set ${selectedSetNumber}  •  ${setScore.player}-${setScore.opponent}  ·  ${changeoverReason}`}
      playerName={playerName} opponentName={opponentName} onClose={() => setDismissedChangeover(changeoverKey)} />}
    {shotSheetOpen && <div className="cg-sheet-backdrop" onClick={() => setShotSheetOpen(false)}>
      <section className="cg-sheet" role="dialog" aria-modal="true" aria-labelledby="cg-sheet-title" onClick={event => event.stopPropagation()}>
        <div className="cg-sheet-handle" aria-hidden="true" />
        <div className="cg-sheet-head">
          <h3 id="cg-sheet-title">Colpi dello scambio</h3>
          <button className="cg-sheet-close" aria-label="Chiudi" onClick={() => setShotSheetOpen(false)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <p className="cg-sheet-note">Conteggio automatico: <b>{shotCount}</b>. Correggilo scegliendo un numero.</p>
        <div className="cg-sheet-label">Numeri comuni</div>
        <div className="cg-sheet-presets">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30].map(value =>
            <button key={value} className={value === shotDraft ? 'selected' : ''} aria-pressed={value === shotDraft} onClick={() => setShotDraft(value)}>{value}</button>)}
        </div>
        <div className="cg-sheet-label custom">Numero personalizzato</div>
        <div className="cg-sheet-stepper">
          <button aria-label="Meno uno" onClick={() => setShotDraft(value => Math.max(0, value - 1))}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
          </button>
          <output aria-live="polite">{shotDraft}</output>
          <button aria-label="Più uno" onClick={() => setShotDraft(value => Math.min(99, value + 1))}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        </div>
        <button className="cg-sheet-confirm" onClick={() => { setShotCount(shotDraft); setShotSheetOpen(false); }}>Conferma {shotDraft} {shotDraft === 1 ? 'colpo' : 'colpi'}</button>
      </section>
    </div>}
    {editingSet && <SetEditor set={editingSet} onClose={() => setEditingSet(null)} onSave={async set_number => {
      await updateSet(activeMatch.family_id, editingSet.id, { set_number });
      setSetNumber(set_number);
      setEditingSet(null);
      setTrackerError(null);
    }} />}
    {editingGame && <GameEditor game={editingGame} onClose={() => setEditingGame(null)} onSave={async game_number => {
      await updateGame(activeMatch.family_id, editingGame.id, { game_number });
      setSelectedGame(game_number);
      setEditingGame(null);
      setTrackerError(null);
    }} />}
    {editingPoint && <PointEditor point={editingPoint} playerName={playerName} opponentName={opponentName} onClose={() => setEditingPoint(null)} onSave={savePointChanges} />}
    {editingMatch && <MatchEditor match={activeMatch} error={trackerError} onClose={() => setEditingMatch(false)} onSave={async changes => {
      try { await updateMatch(activeMatch.family_id, activeMatch.id, changes); setEditingMatch(false); setTrackerError(null); }
      catch (cause) { setTrackerError(cause instanceof Error ? cause.message : 'Impossibile modificare la partita.'); }
    }} />}
    {matchMenuOpen && <div className="tracker-menu-backdrop" onClick={() => setMatchMenuOpen(false)}>
      <div className="tracker-action-menu" role="dialog" aria-label="Menu partita" onClick={event => event.stopPropagation()}>
        <span className="menu-section-label">GAME</span>
        <button onClick={() => { setMatchMenuOpen(false); void swapGameServer(); }}>⇄ <span>Fai servire {gameServer === 'player' ? opponentName : playerName}</span></button>
        <button onClick={() => { setMatchMenuOpen(false); if (currentGame) setEditingGame(currentGame); }}>✎ <span>Modifica game</span></button>
        <button className="menu-delete" onClick={() => { setMatchMenuOpen(false); if (currentGame) void removeGame(currentGame); }}>⌫ <span>Elimina game</span></button>
        <hr /><span className="menu-section-label">SET</span>
        <button onClick={() => { setMatchMenuOpen(false); if (currentSet) setEditingSet(currentSet); }}>✎ <span>Modifica set</span></button>
        <button className="menu-delete" onClick={() => { setMatchMenuOpen(false); if (currentSet) void removeSet(currentSet); }}>⌫ <span>Elimina set</span></button>
        <hr /><span className="menu-section-label">PARTITA</span>
        <button onClick={() => { setMatchMenuOpen(false); setEditingMatch(true); }}>✎ <span>Modifica partita</span></button>
        <button className="menu-delete" onClick={() => { setMatchMenuOpen(false); void removeCurrentMatch(); }}>⌫ <span>Elimina partita</span></button>
        {match.status_id === STATUS.in_progress && <button onClick={() => { setMatchMenuOpen(false); void completeMatch(); }}>✓ <span>Termina partita</span></button>}
      </div>
    </div>}
  </div>;
}

/** Saves the match status (and queues it for sync). Completing it freezes its total duration, reopening it clears it;
 *  `startedAt` fills started_at for matches started before the clock existed. */
async function setMatchStatus(familyId: string, matchId: string, statusId: Match['status_id'], startedAt?: string | null): Promise<void> {
  await db.transaction('rw', db.matches, db.syncQueue, async () => {
    const current = await db.matches.get(matchId);
    if (!current || current.family_id !== familyId || current.deleted) {
      throw new Error('La partita non è più attiva nello spazio corrente.');
    }
    if (current.status_id === statusId) return;
    assertCanScore(current);
    const updated_at = stamp();
    const updated = withStatusTiming(current, {
      ...current, started_at: current.started_at ?? startedAt ?? null, status_id: statusId, updated_at, version: current.version + 1,
      // Reopening a match (In corso again) makes whoever reopens it the scorer.
      started_by: scorerAfterChange(current, statusId),
    }, updated_at);
    await db.matches.put(updated);
    await db.syncQueue.put(queueOperation(familyId, 'matches', updated, updated_at));
  });
}

const eyeIcon = (size: number) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#C8F03A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const lockIcon = (size: number, color: string) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
const READ_ONLY_NOTICE_MS = 2500;

/** Non-blocking notice shown when a control of the read-only screen is touched; it closes by itself. */
function ReadOnlyNotice({ scorerName, onDone }: { scorerName: string; onDone: () => void }) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    const timer = window.setTimeout(() => onDoneRef.current(), READ_ONLY_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className="cg-readonly-toast" role="status">
    <span className="cg-readonly-toast-icon">{lockIcon(18, '#C8F03A')}</span>
    <span>Solo {scorerName} può aggiornare questa partita</span>
  </div>;
}

/** Classic screen, read-only: the shot counter, the ball selector and the six outcomes stay visible but disabled
 *  (aria-disabled, so that a touch shows the notice); the shots and the ball are the scorer's live values. */
function ReadOnlyControls({ shotCount, secondServe, scorerName, lostActions, wonActions, onBlocked }: {
  shotCount: number;
  secondServe: boolean;
  scorerName: string;
  lostActions: { action: PointAction; label: string; icon: string }[];
  wonActions: { action: PointAction; label: string; icon: string }[];
  onBlocked: () => void;
}) {
  return <div className="cg-ro-controls" role="group" aria-label="Controlli di gioco, disattivati">
    <div className="cg-shots cg-ro-shots">
      <button type="button" className="cg-shots-count" aria-disabled="true" onClick={onBlocked} aria-label={`Colpi dello scambio: ${shotCount}. Non modificabile`}>
        <span>Colpi</span>
        <strong>{shotCount}</strong>
      </button>
      <button type="button" className="cg-ro-add" aria-disabled="true" onClick={onBlocked} aria-label="Aggiungi un colpo. Non disponibile">
        {lockIcon(20, '#0B2A5B')}
        <span className="cg-ro-add-label"><strong>Colpo</strong><small>aggiorna {scorerName}</small></span>
      </button>
    </div>
    <div className="cg-serve-balls" role="group" aria-label="Servizio">
      <span>Servizio</span>
      <button type="button" className={secondServe ? '' : 'selected'} aria-pressed={!secondServe} aria-disabled="true" onClick={onBlocked}>Solo 1ª palla</button>
      <button type="button" className={secondServe ? 'selected' : ''} aria-pressed={secondServe} aria-disabled="true" onClick={onBlocked}>Anche 2ª palla</button>
    </div>
    <div className="cg-actions" role="group" aria-label="Punto perso">
      {lostActions.map(item => <button type="button" key={item.action} className="cg-action" aria-disabled="true" onClick={onBlocked}>
        <img src={item.icon} alt="" /><span>{item.label}</span>
      </button>)}
    </div>
    <div className="cg-spacer" />
    <div className="cg-actions" role="group" aria-label="Punto vinto">
      {wonActions.map(item => <button type="button" key={item.action} className="cg-action" aria-disabled="true" onClick={onBlocked}>
        <img src={item.icon} alt="" /><span>{item.label}</span>
      </button>)}
    </div>
  </div>;
}

const CHANGEOVER_SECONDS = 90;

/** "Cambio campo" popup: animated in, closed by the button or automatically after 90 seconds. */
function CourtChangeOverlay({ subtitle, playerName, opponentName, onClose }: {
  subtitle: string;
  playerName: string;
  opponentName: string;
  onClose: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(CHANGEOVER_SECONDS);
  const [closing, setClosing] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => { confirmRef.current?.focus(); }, []);
  useEffect(() => {
    if (closing) return;
    if (secondsLeft <= 0) { setClosing(true); return; }
    const timer = window.setTimeout(() => setSecondsLeft(seconds => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [secondsLeft, closing]);
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => onCloseRef.current(), 200); // matches the fade-out duration in Tracker.css
    return () => window.clearTimeout(timer);
  }, [closing]);

  const swapArrows = (size: number, color: string, top: number) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={`M4 ${top}h14M14 ${top - 4}l4 4-4 4`} /><path d={`M20 ${top + 8}H6M10 ${top + 4}l-4 4 4 4`} />
  </svg>;

  return <div className={`cg-changeover${closing ? ' closing' : ''}`} onKeyDown={event => { if (event.key === 'Escape') setClosing(true); }}>
    <section className="cg-changeover-card" role="alertdialog" aria-modal="true" aria-labelledby="cg-changeover-title" aria-describedby="cg-changeover-subtitle">
      <div className="cg-changeover-badge">{swapArrows(36, '#0B2A5B', 8)}</div>
      <h2 id="cg-changeover-title">Cambio campo</h2>
      <p id="cg-changeover-subtitle" className="cg-changeover-subtitle">{subtitle}</p>
      <div className="cg-changeover-sides">
        <span>{playerName}</span>
        <span className="cg-changeover-swap">{swapArrows(34, '#C8F03A', 9)}</span>
        <span>{opponentName}</span>
      </div>
      <button ref={confirmRef} className="cg-changeover-ok" onClick={() => setClosing(true)}>Ok, ho cambiato campo</button>
      <p className="cg-changeover-timer">Si chiude da solo tra {secondsLeft} {secondsLeft === 1 ? 'secondo' : 'secondi'}</p>
    </section>
  </div>;
}

function SetEditor({ set, onClose, onSave }: {
  set: TennisSet;
  onClose: () => void;
  onSave: (number: number) => Promise<void>;
}) {
  const [number, setNumber] = useState(String(set.set_number));
  const [error, setError] = useState<string | null>(null);
  return <div className="modal-backdrop"><div className="modal-sheet">
    <div className="modal-heading"><h2>Modifica set</h2><button className="icon-button" onClick={onClose}>×</button></div>
    <label>Numero set<input type="number" min="1" value={number} onChange={event => setNumber(event.target.value)} /></label>
    <p className="family-feedback">I punteggi sono calcolati dai game e dai punti registrati.</p>
    {error && <p className="family-feedback error" role="alert">{error}</p>}
    <button className="primary wide" disabled={!Number.isInteger(Number(number)) || Number(number) < 1}
      onClick={() => void onSave(Number(number)).catch(cause => setError(mutationError(cause, 'Impossibile modificare il set.', 'Esiste già un set con questo numero.')))}>Salva modifiche</button>
  </div></div>;
}

function GameEditor({ game, onClose, onSave }: {
  game: Game;
  onClose: () => void;
  onSave: (number: number) => Promise<void>;
}) {
  const [number, setNumber] = useState(String(game.game_number));
  const [error, setError] = useState<string | null>(null);
  return <div className="modal-backdrop"><div className="modal-sheet">
    <div className="modal-heading"><h2>Modifica game</h2><button className="icon-button" onClick={onClose}>×</button></div>
    <label>Numero game<input type="number" min="1" value={number} onChange={event => setNumber(event.target.value)} /></label>
    <p className="family-feedback">I punteggi sono calcolati dai punti registrati.</p>
    {error && <p className="family-feedback error" role="alert">{error}</p>}
    <button className="primary wide" disabled={!Number.isInteger(Number(number)) || Number(number) < 1}
      onClick={() => void onSave(Number(number)).catch(cause => setError(mutationError(cause, 'Impossibile modificare il game.', 'Esiste già un game con questo numero nel set.')))}>Salva modifiche</button>
  </div></div>;
}

function PointEditor({ point, playerName, opponentName, onClose, onSave }: {
  point: ScoredPoint;
  playerName: string;
  opponentName: string;
  onClose: () => void;
  onSave: (changes: PointChanges) => Promise<void>;
}) {
  const [draft, setDraft] = useState<PointChanges>({
    won: point.won,
    serving: point.serving,
    second_serve: point.second_serve,
    point_type_id: point.point_type_id,
    shot_count: point.shot_count,
    context_id: point.context_id ?? null,
  });
  const field = <K extends keyof PointChanges>(key: K, value: PointChanges[K]) =>
    setDraft(current => ({ ...current, [key]: value }));
  const [error, setError] = useState<string | null>(null);

  return <div className="modal-backdrop"><div className="modal-sheet">
    <div className="modal-heading"><h2>Modifica punto {point.point_number}</h2><button className="icon-button" onClick={onClose}>×</button></div>
    <div className="form-grid">
      <label>Vincitore<select value={draft.won ? 'player' : 'opponent'} onChange={event => field('won', event.target.value === 'player')}><option value="player">{playerName}</option><option value="opponent">{opponentName}</option></select></label>
      <label>Battitore<select value={draft.serving ? 'player' : 'opponent'} onChange={event => field('serving', event.target.value === 'player')}><option value="player">{playerName}</option><option value="opponent">{opponentName}</option></select></label>
    </div>
    <label>Numero colpi<input type="number" min="1" value={draft.shot_count} onChange={event => field('shot_count', Number(event.target.value))} /></label>
    <label>Tipo di punto<select value={draft.point_type_id} onChange={event => {
      // The type decides who won the point (ace and double fault together with who served).
      const pointTypeId = Number(event.target.value);
      setDraft(current => ({ ...current, point_type_id: pointTypeId, won: pointTypeWon(pointTypeId, current.serving) }));
    }}>
      {POINT_TYPES.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}
    </select></label>
    <label className="toggle-row"><span>Seconda di servizio</span><input type="checkbox" checked={draft.second_serve} onChange={event => field('second_serve', event.target.checked)} /></label>
    {contextAllowed(draft.shot_count) && <label>Contesto<select value={draft.context_id ?? ''} onChange={event => field('context_id', event.target.value ? Number(event.target.value) as PointContextId : null)}>
      <option value="">Nessuno</option><option value={POINT_CONTEXT.attack}>In attacco</option><option value={POINT_CONTEXT.defense}>In difesa</option>
    </select></label>}
    <p className="family-feedback">Il punteggio del game, quello del set e i KPI saranno ricalcolati al salvataggio.</p>
    {error && <p className="family-feedback error" role="alert">{error}</p>}
    <button className="primary wide" disabled={!Number.isInteger(draft.shot_count) || draft.shot_count < 1}
      onClick={() => void onSave({ ...draft, context_id: contextAllowed(draft.shot_count) ? draft.context_id ?? null : null })
        .catch(cause => setError(mutationError(cause, 'Impossibile modificare il punto.', 'Modifica non consentita dal vincolo locale.')))}>Salva modifiche</button>
  </div></div>;
}
