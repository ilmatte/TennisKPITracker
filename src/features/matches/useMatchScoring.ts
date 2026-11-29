import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../services/supabase/client';
import { listSharingMembers } from '../families/familySharingApi';
import { memberFirstName } from '../families/sharingState';
import { logTechnicalDiagnostic } from '../../services/uiMessages';

/** Live state of the rally being played: kept only on the scorer's device (it is saved with the next point), so it
 *  reaches who follows the match through a Realtime broadcast, never through the database. */
export interface LiveRally {
  shotCount: number;
  secondServe: boolean;
}

const nameCache = new Map<string, string>();

/** First name of the scorer's account (Google name, else the email), read from the family members; null while unknown
 *  (offline, not synced). */
export function useScorerName(remoteFamilyId: string | null | undefined, scorerId: string | null | undefined): string | null {
  const key = remoteFamilyId && scorerId ? `${remoteFamilyId}:${scorerId}` : null;
  const [name, setName] = useState<string | null>(() => key ? nameCache.get(key) ?? null : null);
  useEffect(() => {
    if (!key || !remoteFamilyId || !scorerId) { setName(null); return; }
    const cached = nameCache.get(key);
    if (cached) { setName(cached); return; }
    setName(null);
    if (!supabase) return;
    let active = true;
    listSharingMembers(supabase, remoteFamilyId).then(members => {
      const member = members.find(item => item.user_id === scorerId);
      if (!member) return;
      const first = memberFirstName(member);
      nameCache.set(key, first);
      if (active) setName(first);
    }).catch(cause => logTechnicalDiagnostic('scorer-name', cause));
    return () => { active = false; };
  }, [key, remoteFamilyId, scorerId]);
  return name;
}

/** "Prendi il controllo": the signed-in account becomes the scorer of the match In corso (server side, then pulled by
 *  every device of the family through the sync). Needs a connection. */
export async function takeOverMatchScoring(remoteFamilyId: string, matchId: string): Promise<void> {
  if (!supabase) throw new Error('Connettiti al cloud per prendere il controllo della partita.');
  const { error } = await supabase.rpc('take_over_match_scoring', { _family_id: remoteFamilyId, _match_id: matchId });
  if (error) {
    logTechnicalDiagnostic('take-over-scoring', error);
    throw new Error('Impossibile prendere il controllo: verifica la connessione e riprova.');
  }
}

/** Shares the live rally of a match on a Realtime broadcast channel: the scorer sends it at every change (and to every
 *  device that joins), the others receive it. Returns the last rally received (viewer) or null. */
export function useLiveRally({ matchId, enabled, scorer, rally }: {
  matchId: string;
  /** Signed in with the family synced: there is someone to share with. */
  enabled: boolean;
  /** This device scores the match (sends) or follows it (receives). */
  scorer: boolean;
  rally: LiveRally;
}): LiveRally | null {
  const [received, setReceived] = useState<LiveRally | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const { shotCount, secondServe } = rally;
  const rallyRef = useRef(rally);
  useEffect(() => { rallyRef.current = { shotCount, secondServe }; }, [shotCount, secondServe]);

  useEffect(() => {
    const client = supabase;
    setReceived(null);
    if (!client || !enabled) return;
    const channel = client.channel(`match-live:${matchId}`, { config: { broadcast: { self: false } } });
    const send = () => void channel.send({ type: 'broadcast', event: 'rally', payload: rallyRef.current });
    if (scorer) {
      channel.on('broadcast', { event: 'hello' }, send);
    } else {
      channel.on('broadcast', { event: 'rally' }, ({ payload }) => {
        const value = payload as Partial<LiveRally> | undefined;
        if (typeof value?.shotCount === 'number') {
          setReceived({ shotCount: value.shotCount, secondServe: value.secondServe === true });
        }
      });
    }
    channel.subscribe(status => {
      if (status !== 'SUBSCRIBED') return;
      if (scorer) send();
      else void channel.send({ type: 'broadcast', event: 'hello', payload: {} });
    });
    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      void client.removeChannel(channel);
    };
  }, [matchId, enabled, scorer]);

  useEffect(() => {
    if (!scorer || !enabled) return;
    void channelRef.current?.send({ type: 'broadcast', event: 'rally', payload: { shotCount, secondServe } });
  }, [scorer, enabled, shotCount, secondServe]);

  return scorer ? null : received;
}
