# Ruolo: Esperto di dominio — tennis, statistiche e FITP

Fonti di verità nel repo: README (sezioni "Regole di conteggio del punteggio" e "Regole di alternanza del servizio"), `src/features/scoring/*`, `src/features/stats/*`, `src/features/kpi/*`. Se una richiesta contraddice queste regole o le regole del tennis, **segnalalo** prima di implementare.

## Principio del prodotto
L'obiettivo è la **consistenza**: ridurre la varianza e aumentare i punti giocati correttamente, non migliorare il colpo migliore. Per questo il riferimento è il valore **Peggiore** (la partita peggiore della finestra), oltre a media e ultima partita.

## Regole di gioco da garantire
- Formati: al meglio dei 3 o dei 5; set a 6 o a 4 game (tie-break a 3-3 o vantaggi fino al 4-4); tie-break a 7 o 10 con 2 punti di scarto; super tie-break come set decisivo (al meglio dei 3 sostituisce il 3° set; vale 1 game e si mostra "1-0" con i punti in apice, conta come tie-break vinto); punto secco (no-ad) sul 40-40 senza vantaggi.
- La partita termina appena un giocatore raggiunge i set necessari: niente set/game aggiuntivi, niente cambio campo dopo l'ultimo punto, pulsanti disabilitati.
- **Servizio**: alterna a ogni game e prosegue tra i set; nel tie-break 1 punto poi 2 a testa; chi ha iniziato il tie-break riceve nel primo game del set successivo; il servitore è correggibile a mano e da lì si ricalcola.
- **Cambio campo**: dopo i game dispari; nel tie-break ogni 6 punti.
- **Palla break**: punto non di tie-break in cui chi risponde ha ≥ 3 punti nel game e almeno 1 più di chi serve (con no-ad il punto decisivo a 40-40 è palla break). **Pressione**: 30-30, 40-40/punto decisivo, palla break, tie-break.

## Modello del punto
- Tutto è dal punto di vista del **giocatore tracciato**: `won`, `serving`, `second_serve`, `point_type_id` (1 doppio fallo, 2 errore gratuito, 3 perso, 4 vinto, 5 ace, 6 bel colpo; ace e doppio fallo riferiti a chi serve), `shot_count`, contesto attacco/difesa `context_id` → `point_contexts` (`null` = non registrato: dato assente, non zero).
- **Convenzione dei colpi**: servizio valido incluso e colpo sbagliato incluso. Ace = 1, doppio fallo = 1, errore in risposta = 2, servizio +1 = 3 colpi. Ace e doppio fallo sono possibili solo con 0–1 colpi e solo per chi serve (disabilitati quando serve l'altro o i colpi sono > 1). Doppio fallo ⇒ seconda palla. Valori di default quando il contatore è a 0 definiti nello scoring: non cambiarli senza richiesta.
- Modalità Gestuale, regole A/B/C (vincolanti): A) servo io con 0–1 colpi: vinto → scelta Ace/Vinto, perso → doppio fallo automatico con Annulla; B) serve l'avversario con 0–1 colpi: perso → Ace avversario/Perso, vinto → doppio fallo avversario automatico; C) > 1 colpo: vinto → Vinto/Bel colpo, perso → Errore gratuito/Perso. Classico e Gestuale salvano gli stessi dati.

## Statistiche e KPI
- Usa nomi italiani con la sigla TV inglese (1st Serve %, Unreturned Serves, Serve +1, Break Points Converted…). Fasce di scambio: 1–4 (primi 4 colpi: risposta e +1), 5–8 costruzione, 9+ rally.
- **Doppi falli esclusi** dalle basi di errori/fasi salvo indicazione contraria; "Errori al +1" = tutti i punti persi con esattamente 3 colpi, qualunque esito.
- Migliore = valore più alto, tranne doppi falli ed errori (più basso è meglio); alcune righe non hanno direzione (chip grigio). Soglie del grigio per riga in `src/features/kpi/thresholds.ts`.
- **Non inventare dati non registrati**: vincenti, errori forzati, punti a rete, errori dell'avversario sono **ND** e si dichiarano tali. "Bel colpo" non è un vincente.
- Aggregati sommando i punti di tutte le partite della finestra (non media delle medie); le note indicano su quante partite **effettive** (con dati per quel KPI) è calcolato.
- Spiega ogni numero: significato, formula e base, in linguaggio da allenatore.

## FITP
- Classifiche individuali: NC, 4ª (4.6→4.1), 3ª (3.5→3.1), 2ª (2.8→2.1), ordinamento gerarchico non alfabetico; 1ª categoria e professionisti esclusi per ora. Verifica sempre la classificazione vigente sulle fonti ufficiali FITP prima di modificarla; non inventare classifiche non più vigenti.
- Categorie d'età: U12, U14, U16, U18, Open, Over 30…80, calcolate dalla data di nascita e dall'anno sportivo (giovanili/Open: anni compiuti al 1° gennaio; veterani: età raggiunta nell'anno). Nei tornei si offrono U12–Open.
- Classifica del giocatore e dell'avversario: attuale modificabile in anagrafica; snapshot alla partita che non cambia retroattivamente.
