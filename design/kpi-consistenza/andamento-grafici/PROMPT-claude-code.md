# Ruolo
Agisci come sviluppatore senior e product designer attento al dettaglio. Lavori sull'app **Tennis KPI Tracker**, dove la schermata **KPI · Consistenza** è già implementata (tab Statistiche, viste *Andamento* e *Singola partita*, analisi tecniche automatiche). Questa è una **modifica incrementale**: non rifare la schermata e non toccare il motore dei KPI.

# Obiettivo
Nella vista **Andamento** il mini-grafico di ogni sezione KPI diventa un **grafico grande con una scala di riferimento**. Lo chiamiamo "Andamento B".

Oggi ogni card KPI ha, accanto al valore principale, un mini-grafico di 112×44 px, con la linea e la fascia di oscillazione. La card **Punti puliti** ne ha uno di 132×64 px. Dopo la modifica:

1. Il grafico va **sotto** il valore principale (e sotto il chip «ultima …») e occupa **tutta la larghezza interna della card**: 326 px su uno schermo di 390 px, alto 172 px.
2. Ha una **scala verticale** con 4-5 tacche, le etichette a sinistra e una griglia orizzontale.
3. Ha un **asse orizzontale con le date** delle partite. Con più di 6 partite le date vengono diradate, e l'ultima data è sempre mostrata, in grassetto.
4. Il grafico mostra:
   - la linea del valore per partita, con un punto per ogni partita;
   - un'area tenue sotto la linea;
   - la **media del periodo** come linea tratteggiata;
   - l'**ultima partita** come punto verde più grande, con un'etichetta a pillola che ne riporta il valore.
5. Sopra il grafico, una riga con:
   - a sinistra **«Scala · <unità>»**: l'unità di ogni KPI è nella tabella sotto;
   - a destra la **direzione buona**: «più alto è meglio ↑» in verde scuro oppure «più basso è meglio ↓» in rosso scuro, su una sola riga.
6. Sotto il grafico, una **legenda**: «Valore per partita», «Media del periodo · <valore>», «Ultima partita». Il valore della media è nella legenda, non come etichetta dentro il grafico, perché lì copriva i punti.
7. **Regole della scala:**
   - è adattiva, cioè zoomata sui valori del periodo selezionato;
   - le percentuali non escono mai da 0–100%;
   - i valori senza segno non scendono sotto 0;
   - lo **Score pressure** (scarto con segno) include sempre lo zero e lo marca con una linea più scura: 0 vuol dire «come nei punti normali».
8. Nella card **Punti puliti** (sfondo blu) c'è lo stesso grafico in versione scura: linea verde acido, griglia bianca trasparente, legenda bianca. I tre riquadri Ultima / Media / Pavimento restano sotto il grafico.
9. La nota sotto i chip del periodo cambia testo in: «KPI di <Nome> su N partite · P punti. Ogni grafico ha la sua scala: tratteggio = media del periodo, punto verde = ultima partita.»

**Non cambiano:** la vista *Singola partita*, che resta senza grafici; il resto delle card (righe di dettaglio, barre, barra impilata del servizio +1, piè di card, analisi tecnica); i chip Ultime 5 / Ultime 10 / Tutte; la scelta del giocatore; le formule.

## Unità e direzione per KPI

| Card | Valore per partita (già calcolato oggi per il mini-grafico) | Etichetta «Scala ·» | Opzioni |
|---|---|---|---|
| Punti puliti | % punti puliti | % di punti puliti | `pct`, `unitShort: '%'`, `dec: 0`, `hb: true`, `dark: true` |
| 1 Servizio · Doppio fallo | doppi falli per game di servizio | doppi falli per game | `dec: 2`, `hb: false` |
| 2 Errore gratuito | errori gratuiti ogni 100 punti | errori ogni 100 punti | `dec: 1`, `hb: false` |
| 3 Tenuta dello scambio | % vinti negli scambi 9+ | % vinti negli scambi 9+ | `pct`, `unitShort: '%'`, `dec: 0`, `hb: true` |
| 4 Pattern dopo il servizio | % vinti entro servizio +1 | % vinti entro il +1 | `pct`, `unitShort: '%'`, `dec: 0`, `hb: true` |
| 5 Score pressure | scarto punti vinti pressione − base | pt di scarto vs punti normali | `signed`, `dec: 0`, `hb: true` |
| 6 Psicologia | % punti puliti dopo un errore | % punti puliti dopo un errore | `pct`, `unitShort: '%'`, `dec: 0`, `hb: true` |

# Materiale di riferimento
Copia nel repository la cartella dello zip come `design/kpi-consistenza/andamento-grafici/`. Leggi prima il `README.md`.

- `riferimento/chart-riferimento.js`: è l'**implementazione di riferimento eseguibile** della geometria del grafico (`computeTrendChart`) ed è la **fonte di verità**. Contiene il dominio, il passo «bello» delle tacche (1 / 2 / 2,5 / 5 / 10 × 10ⁿ), il formato delle etichette (virgola decimale, segno «−» tipografico, «+» sui positivi, «0» senza segno), le posizioni dei punti, la media, la gestione dei dati mancanti (`null` interrompe la linea), il diradamento delle date e la posizione della pillola dell'ultima partita (sopra il punto, o sotto se è troppo vicino al bordo alto).
- `riferimento/esempi-grafico.json`: input e output attesi di `computeTrendChart` su cinque casi, uno per tipo di scala più un caso con dati mancanti. **Usalo come test**: il tuo porting deve dare le stesse etichette della scala, le stesse date mostrate, la stessa media, la stessa ultima e la stessa direzione.
- `mockup/png/`: screenshot @2x a 390 px di larghezza logica. Sono il riferimento per layout, misure, colori e testi:
  - `01-andamento-b-01…10`: la vista Andamento B intera, dall'alto al basso;
  - `03-andamento-b-errore-gratuito`: una scala dove «più basso è meglio»;
  - `04-andamento-b-score-pressure`: la scala con segno e la linea dello zero;
  - `05-andamento-b-ultime5-tenuta`: il filtro Ultime 5, con tutte le date mostrate.
- `mockup/sorgenti/KpiAndamentoGrafici.dc.html`: il sorgente della tavola, cioè il markup con gli stili inline e la logica (funzione `chart` dentro `renderVals`). Gli altri `.dc.html` sono le inquadrature degli screenshot. I nomi e i dati sono di esempio: nell'app non ci sono dati simulati.

# Come procedere
1. **Leggi prima di scrivere.** Trova nel codice la card Punti puliti, le card KPI della vista Andamento e il componente del mini-grafico attuale, e capisci da dove arrivano le serie per partita: oggi alimentano già il mini-grafico. Riusa quelle serie e le date delle partite della finestra selezionata.
2. **Porta `computeTrendChart`** in un modulo puro e tipizzato, senza dipendenze dalla UI. Scrivi i test con `esempi-grafico.json`.
3. **Crea il componente** `TrendChart` (o il nome coerente con il progetto), con le varianti chiara e scura e le props `values`, `dates`, `options`, `ariaLabel`. Disegnalo con la stessa tecnologia già usata per i grafici nell'app: SVG o `react-native-svg`. Non aggiungere librerie di grafici solo per questo, a meno che il progetto non ne usi già una.
   - La larghezza deve seguire quella della card: non fissare 326 px, che è il valore a 390 px di schermo. L'altezza resta 172 px.
   - L'accessibilità va curata: `role="img"` e un'etichetta tipo «Andamento di errori gratuiti ogni 100 punti nelle ultime 10 partite». Le etichette sovrapposte al grafico vanno nascoste agli screen reader.
4. **Sostituisci il mini-grafico** nelle 7 card della vista Andamento con la nuova riga scala/direzione, il grafico e la legenda. Rimuovi il vecchio componente solo se non è più usato altrove.
5. **Aggiorna** il testo della nota sotto i chip del periodo.
6. **Verifica:**
   - i test del modulo;
   - il confronto visivo con gli screenshot su uno schermo di 390 px;
   - un giocatore con 1 sola partita: un punto centrato, nessuna linea, la media coincide con l'ultima;
   - un giocatore con dati mancanti in una partita (es. nessuno scambio 9+): la linea si interrompe e la media ignora il valore mancante;
   - le finestre Ultime 5 / Ultime 10 / Tutte;
   - il cambio di giocatore;
   - la vista Singola partita, che deve restare identica a prima.

# Vincoli
- Non modificare le formule dei KPI, il motore dei pattern, i testi delle analisi o il modello dati: questa modifica è solo di presentazione.
- Non introdurre dati simulati.
- Nessuna migration Supabase.
- Mantieni palette e tipografia esistenti: blu #0B2A5B, verde #2F8F3E, verde acido #C8F03A, Plus Jakarta Sans.

# Consegna
Al termine riepiloga:
- i file toccati;
- dove vive il nuovo componente;
- come hai eseguito i test;
- le differenze rispetto agli screenshot, se ce ne sono, con il motivo.
