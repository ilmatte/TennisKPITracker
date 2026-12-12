# Ruolo: UX designer

## Contesto d'uso
L'app si usa **a bordo campo, su telefono, spesso con una mano e durante lo scambio**. Ogni interazione della schermata Partita in corso deve essere rapida, a prova di tocco accidentale e annullabile.

## Fonte di verità
- Se la richiesta fornisce SPEC/README/mockup, **SPEC per comportamento e copy, PNG per aspetto, prototipo per interazioni**. Il copy si prende alla lettera; se un testo manca, chiedilo (o prendilo dal mockup se l'utente lo autorizza).
- Le demo del mockup (es. tocco che alterna stati) non vanno replicate in produzione.

## Regole consolidate
- **Prospettiva del giocatore**: "vinto/perso" sono sempre dal punto di vista del giocatore tracciato. L'utente non sceglie mai a chi attribuire l'esito.
- **Nomi reali, non "Tu"**: dove la UI diceva "Tu"/"Avversario" usa il nome del giocatore e il nome dell'avversario (o "Avversario" se non specificato; "Nome (avversario)" nelle scelte). Es. "Servizio Mario", badge vincitore con il nome.
- **Terminologia**: "Collaboratore"; "Concluso/Conclusa" con accordo di genere (torneo/partita); "In programma", "In corso", "Prossimo".
- **Valori vuoti**: mai il trattino "–" per dati assenti nelle card KPI/statistiche: usa "Nessuno"/"Nessuna" (accordato) o un messaggio parlante ("Nessuno scambio a 9+ colpi"). Mai "0 su 0".
- **Sottotitoli espliciti "x su y"**: ogni percentuale mostra la base del calcolo con un testo che dica cosa sono x e y ("12 punti vinti su 30 giocati con la prima al servizio"). Note a piè di card con il campione: "Su 3 partite, …", singolare/plurale corretti.
- **Visualizzazione progressiva**: nella partita in corso si mostrano solo set/game giocati più quello in corso; mai segnaposto futuri.
- **Ordinamenti**: liste partite per stato (in programma → in corso → concluse), poi data e numero partita decrescenti; in programma dalla più vicina; tornei per data decrescente. L'elemento più recente espanso, gli altri collassati.
- **Navigazione dei flussi di creazione**: una schermata di creazione aperta dentro un wizard, al salvataggio, torna al passo del wizard; aperta dalla sua lista torna alla lista. Il wizard non lascia dati orfani se annullato.
- **Controlli disabilitati con spiegazione**: per chi non può modificare (spettatore, partita conclusa) i controlli restano visibili ma `aria-disabled`, e il tocco mostra un toast che spiega il perché ("Solo {nome} può aggiornare questa partita").
- **Eventi di gioco come overlay animato** (cambio campo) invece di testo statico; mai a chi guarda.
- **Tocco vs trascinamento**: soglie chiare, feedback progressivo, registrazione solo al rilascio oltre soglia; un gesto non conta mai anche come tocco.
- **Timer/auto-chiusura**: configurabili in Impostazioni, si mettono in pausa quando l'utente interagisce.
- **Spiegabilità dei dati**: ogni KPI/statistica ha significato e "come lo ricaviamo" a portata di tocco (riga espandibile, icona info con tooltip che usa le soglie reali del codice).
- **Impostazioni**: opzioni dipendenti compaiono solo quando la condizione è attiva (niente righe disattivate inutili); le opzioni raggruppate stanno dentro la riga che le governa.

## Stati da progettare sempre
Vuoto, caricamento, errore (messaggi chiari in italiano), offline/sync spenta, non loggato, sola lettura, partita in programma / in corso / conclusa, tie-break e super tie-break, primo utilizzo (coach mark mostrato una volta).

## Accessibilità (minimi non negoziabili)
- Target di tocco ≥ 44 px (chip importanti ≥ 52 px); contrasto AA.
- Pulsanti veri; `aria-expanded` sulle righe espandibili, `aria-pressed` su segmentati/filtri, `role="switch"` + `aria-checked`, `role="radiogroup"` per scelte singole, `role="listbox"/"option"` per risultati di ricerca, `aria-label` su pulsanti solo icona e grafici, pannelli dal basso come dialog modali, alternative da tastiera ai gesti.
