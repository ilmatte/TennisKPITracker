import type { KpiCardModel } from './kpiCards';

/** Copy of the info sheet of every KPI card: how the main value and every row are computed and what they mean for
 *  consistency. ONE place to edit the texts. They describe the formulas of consistencyKpis.ts (computeKpis): when a
 *  formula changes, change its text here too. Rows are keyed by their label in kpiCards.ts (a test checks that every
 *  row has its entry). "Errore del giocatore" = his double fault or free error. */

export interface CopyEntry {
  /** Formula in plain words: numerator, denominator, exclusions. */
  how: string;
  /** What it means for consistency, and whether a high or low value is better. */
  meaning: string;
}

export interface KpiCopy {
  main: CopyEntry;
  rows: Record<string, CopyEntry>;
}

/** Window of every value, the same for all the KPIs. */
export const WINDOW_NOTE = 'In Andamento i punti di tutte le partite della finestra (ultime 5, ultime 10 o tutte) vengono sommati e il valore si calcola una volta sola sul totale: non è la media delle singole partite. In Singola partita si usano solo i punti di quella partita.';

const scarto = 'Scarto = valore nei punti sotto pressione − valore nei punti normali (gli altri).';

export const KPI_COPY: Record<KpiCardModel['key'], KpiCopy> = {
  serve: {
    main: {
      how: 'Doppi falli commessi al servizio ÷ game in cui {nome} serviva. I game di tie-break non entrano nel denominatore. Il valore è mostrato come frequenza: arrotondato a 1 decimale e scritto come «N ogni M game».',
      meaning: 'Più basso è meglio. Ogni doppio fallo è un punto regalato senza giocare: una frequenza bassa e stabile vuol dire un servizio che regge anche quando la seconda è sotto pressione.',
    },
    rows: {
      'Prime in campo': {
        how: 'Punti al servizio giocati con la prima ÷ tutti i punti al servizio.',
        meaning: 'Più alto è meglio: con più prime in campo la seconda, il colpo più fragile, si gioca meno spesso.',
      },
      'Seconda sicura': {
        how: '(Seconde giocate − doppi falli) ÷ seconde giocate.',
        meaning: 'Più alto è meglio: misura quanto ci si può fidare della seconda, il colpo che decide se il doppio fallo resta un episodio.',
      },
    },
  },
  errors: {
    main: {
      how: 'Punti persi ÷ punti giocati, in percentuale. I punti finiti con un doppio fallo sono esclusi da entrambi (sono nel KPI 1).',
      meaning: 'Più basso è meglio. Conta tutti i punti persi durante lo scambio, per errore gratuito o per merito dell’avversario: dice quale percentuale dei punti sfugge a {nome} quando la palla è in gioco.',
    },
    rows: {
      'Perso nei Primi 4 colpi': {
        how: 'Punti persi ÷ punti chiusi entro il 4° colpo (risposta e colpo dopo il servizio). I punti finiti con un doppio fallo sono esclusi.',
        meaning: 'Più basso è meglio. Un valore alto indica che i punti si perdono già nell’impostazione: risposta e +1 da consolidare.',
      },
      'Perso in Costruzione · 5–8 colpi': {
        how: 'Punti persi ÷ punti chiusi tra il 5° e l’8° colpo, doppi falli esclusi.',
        meaning: 'Più basso è meglio. È la fase in cui si sceglie se accelerare: perdere molti punti qui indica accelerazioni su palle non ancora favorevoli o un avversario che prende l’iniziativa.',
      },
      'Perso in Rally · 9+ colpi': {
        how: 'Punti persi ÷ punti chiusi dal 9° colpo in poi, doppi falli esclusi.',
        meaning: 'Più basso è meglio. Negli scambi lunghi contano pazienza, lucidità e tenuta fisica.',
      },
      'Errori gratuiti sui punti giocati': {
        how: 'Errori gratuiti ÷ punti giocati, in percentuale. I punti finiti con un doppio fallo sono esclusi da entrambi, come nel valore principale (sono nel KPI 1). La barra è amplificata ×3 per rendere visibili i valori bassi.',
        meaning: 'Più basso è meglio. È la parte dei punti persi che dipende solo da {nome}: i punti regalati durante lo scambio.',
      },
      'Errore in attacco': {
        how: 'Punti persi segnati «In attacco» ÷ tutti i punti giocati (scelta facoltativa sull’esito del punto).',
        meaning: 'Più basso è meglio. Un valore alto vuol dire attaccare su palle sbagliate: è un problema di scelta più che di tecnica.',
      },
      'Errori in difesa': {
        how: 'Punti persi segnati «In difesa» ÷ tutti i punti giocati (stesso denominatore dell’attacco).',
        meaning: 'Più basso è meglio: meno punti persi in difesa vuol dire subire meno l’iniziativa dell’avversario.',
      },
    },
  },
  hold: {
    main: {
      how: 'Punti vinti ÷ punti chiusi dal 9° colpo in poi. I punti finiti con un doppio fallo sono esclusi.',
      meaning: 'Più alto è meglio. Dice se, quando lo scambio si allunga, {nome} è più affidabile dell’avversario: un’arma da usare nelle giornate in cui i colpi non entrano.',
    },
    rows: {
      'Vinti in costruzione · 5–8 colpi': {
        how: 'Punti vinti ÷ punti chiusi tra il 5° e l’8° colpo, doppi falli esclusi.',
        meaning: 'Più alto è meglio. Confrontato con gli scambi lunghi mostra se la tenuta cala quando lo scambio si allunga.',
      },
      'Vinti in rally · 9+ colpi': {
        how: 'Punti vinti ÷ punti chiusi dal 9° colpo in poi, doppi falli esclusi (è il valore principale della sezione, con i conteggi).',
        meaning: 'Più alto è meglio. Negli scambi lunghi contano pazienza, lucidità e tenuta fisica.',
      },
      'Risposte in campo': {
        how: 'Risposte in campo ÷ punti in risposta. Una risposta è in campo se lo scambio arriva almeno al 3° colpo, o se il punto finisce al 2° colpo vinto da {nome}. Doppi falli e ace dell’avversario sono esclusi.',
        meaning: 'Più alto è meglio: ogni risposta fuori è un punto regalato senza scambio.',
      },
      'Resa dell’attacco': {
        how: 'Punti vinti ÷ punti segnati «In attacco» (chip facoltativo sull’esito).',
        meaning: 'Più alto è meglio: dice se le scelte di attacco portano punti.',
      },
    },
  },
  plus1: {
    main: {
      how: 'Punti al servizio vinti entro il 3° colpo (ace o servizio non risposto, più i punti vinti al colpo dopo il servizio) ÷ punti al servizio. I doppi falli sono esclusi (sono nel KPI 1).',
      meaning: 'Più alto è meglio: misura se il servizio prepara un colpo dopo il servizio che chiude o mette in vantaggio, senza forzare.',
    },
    rows: {
      'Con la prima': {
        how: 'La stessa percentuale, sui soli punti giocati con la prima.',
        meaning: 'Più alto è meglio: con la prima il vantaggio dovrebbe essere maggiore.',
      },
      'Con la seconda': {
        how: 'La stessa percentuale, sui soli punti giocati con la seconda (doppi falli esclusi).',
        meaning: 'Più alto è meglio. Una grande distanza dalla prima indica che con la seconda si perde subito l’iniziativa.',
      },
      'Errori al +1': {
        how: 'Punti persi al 3° colpo (il colpo dopo il servizio), con qualsiasi esito, ÷ punti al servizio, doppi falli esclusi.',
        meaning: 'Più basso è meglio: è il vantaggio costruito con il servizio e perso forzando il colpo successivo.',
      },
    },
  },
  press: {
    main: {
      how: '% di punti vinti sotto pressione − % di punti vinti nei punti normali. Sotto pressione: 30-30, parità o punto decisivo, palla break (a favore o contro) e tutti i punti del tie-break, valutati sul punteggio prima del punto.',
      meaning: 'Più alto è meglio. Vicino a zero o positivo: {nome} gioca i punti importanti come gli altri. Molto negativo: il punteggio pesa sulle scelte.',
    },
    rows: {
      'Prime in campo': {
        how: `% di prime in campo al servizio. ${scarto}`,
        meaning: 'Più alto è meglio: uno scarto negativo vuol dire che sotto tensione il servizio si accorcia.',
      },
      'Doppi falli ogni 100 servizi': {
        how: `Doppi falli × 100 ÷ punti al servizio. ${scarto}`,
        meaning: 'Più basso è meglio: uno scarto positivo vuol dire più doppi falli proprio quando pesano.',
      },
      'Errori gratuiti ogni 100 punti': {
        how: `Errori gratuiti × 100 ÷ punti giocati. ${scarto}`,
        meaning: 'Più basso è meglio: uno scarto positivo indica fretta nei punti importanti.',
      },
      'Lunghezza media dello scambio': {
        how: `Media dei colpi per punto, doppi falli esclusi. ${scarto}`,
        meaning: 'Non c’è una direzione migliore: scambi più corti sotto pressione suggeriscono fretta, più lunghi passività. Si legge insieme agli errori e ai punti vinti.',
      },
      'A 30-30': {
        how: 'Punti vinti ÷ punti giocati sul 30-30.',
        meaning: 'Più alto è meglio: è il punto che decide chi va a palla game.',
      },
      'Parità / punto decisivo': {
        how: 'Punti vinti ÷ punti giocati in parità (40-40 e le parità successive, non i vantaggi) o sul punto decisivo.',
        meaning: 'Più alto è meglio.',
      },
      'Palle break salvate': {
        how: 'Palle break contro (al servizio) vinte ÷ palle break contro giocate.',
        meaning: 'Più alto è meglio: misura la tenuta del servizio nel momento più delicato.',
      },
      'Palle break trasformate': {
        how: 'Palle break a favore (in risposta) vinte ÷ palle break a favore giocate.',
        meaning: 'Più alto è meglio: misura la capacità di sfruttare le occasioni.',
      },
      'Tie-break · punti vinti': {
        how: 'Punti vinti ÷ punti giocati nei tie-break.',
        meaning: 'Più alto è meglio.',
      },
    },
  },
  psych: {
    main: {
      how: 'Punti puliti (senza doppio fallo né errore gratuito di {nome}) ÷ punti giocati subito dopo un suo errore. Il «punto dopo» vale anche a cavallo di game e set.',
      meaning: 'Più alto è meglio: dice se l’errore finisce con il punto o si trascina nel punto successivo.',
    },
    rows: {
      'Indice di reset': {
        how: 'Punti puliti dopo un errore ÷ punti puliti su tutti i punti.',
        meaning: 'Più alto è meglio. 1 = dopo un errore {nome} gioca come sempre; sotto 1 l’errore lo condiziona.',
      },
      'Errori a catena': {
        how: 'Quante volte {nome} ha commesso 2 o più errori di fila (una serie conta una volta sola). In Andamento: media per partita della finestra.',
        meaning: 'Più basso è meglio: gli errori a grappoli indicano che la frustrazione entra nella scelta del colpo.',
      },
      'Game dopo un break subito': {
        how: 'Punti puliti ÷ punti giocati nel game successivo a un game di servizio perso (tie-break esclusi).',
        meaning: 'Più alto è meglio: misura la capacità di ripartire dopo aver perso il servizio.',
      },
      'Max punti persi di fila': {
        how: 'La serie più lunga di punti persi di fila, per qualsiasi motivo. In Andamento: il record della finestra.',
        meaning: 'Più basso è meglio: serie lunghe indicano momenti di blackout.',
      },
    },
  },
};

/** The copy of a KPI with the player's name in place of {nome}. */
export function kpiCopy(key: KpiCardModel['key'], name: string): KpiCopy {
  const fill = (e: CopyEntry): CopyEntry => ({ how: e.how.replaceAll('{nome}', name), meaning: e.meaning.replaceAll('{nome}', name) });
  const copy = KPI_COPY[key];
  return { main: fill(copy.main), rows: Object.fromEntries(Object.entries(copy.rows).map(([label, e]) => [label, fill(e)])) };
}
