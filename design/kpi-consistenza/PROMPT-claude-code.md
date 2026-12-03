# Ruolo
Agisci come sviluppatore senior full-stack e come product designer attento al dettaglio. Consegni codice funzionante, testato e coerente con lo stile dell'app **Tennis KPI Tracker**: React/mobile, backend Supabase con login Google.

# Obiettivo
Implementare la nuova schermata **KPI · Consistenza** nella tab Statistiche. Mostra i KPI di **un giocatore alla volta**, in due viste:

1. **Andamento**: ultime 5 partite, ultime 10 o tutte, con media, ultima partita, pavimento (la partita peggiore) e mini-grafico.
2. **Singola partita**: vista statica della partita scelta, con lo scarto rispetto alla media delle ultime 10.

Ogni KPI ha un'**analisi tecnica** generata in automatico da un **algoritmo che riconosce pattern nei dati** e mostra testi predefiniti associati a ogni tipo di pattern.

Va aggiunto anche un dato nuovo da registrare durante la partita: il **contesto del punto**, cioè *In attacco* o *In difesa*.

Il principio guida del progetto è la **consistenza**: l'obiettivo non è migliorare il colpo migliore, ma ridurre la varianza e aumentare i punti giocati correttamente.

# Materiale di riferimento (fonte di verità)
Tutto il materiale è nella cartella `design/kpi-consistenza/` del repository (dallo zip `kpi-consistenza-materiale.zip`). Leggi prima il `README.md` della cartella.

- `riferimento/kpi-engine-riferimento.js`: **implementazione di riferimento eseguibile**, la stessa che gira nella tavola di design. Contiene: derivazione delle situazioni di pressione dal punteggio, formule dei KPI (`computeKpis`, `computeWindow`), catalogo dei 24 pattern con condizioni, soglie e testi, e motore di selezione (`detect`). È la fonte di verità per formule e testi. `simulateMatch()` e i giocatori demo (`PLAYERS`) esistono **solo** per il mockup e non vanno portati nell'app.
- `riferimento/catalogo-pattern.json`: i testi predefiniti di ogni pattern (titolo, "Cosa dicono i dati" con segnaposto, "Lettura tecnica", "Su cosa lavorare") e le soglie iniziali, in formato dati: usalo per popolare il catalogo dell'app.
- `riferimento/esempi-output.json`: output del motore di riferimento sui giocatori demo (KPI e pattern per andamento e per partita). Serve per capire la forma dei dati e come test di regressione del porting: se ri-esegui la simulazione di riferimento, il tuo porting di `computeKpis` e `detectPatterns` deve dare gli stessi risultati.
- `mockup/png/`: screenshot @2x (390 px di larghezza logica) di ogni stato, riferimento per layout, misure, colori e testi:
  - `01-andamento-01…07`: vista Andamento completa, dall'alto al basso
  - `02-singola-partita-01…07`: vista Singola partita completa
  - `03…05`: card con l'analisi tecnica aperta (punti puliti, errore gratuito, score pressure)
  - `06-scelta-giocatore`, `07-altro-giocatore-pressione`: i KPI sono per giocatore, e con un altro giocatore cambiano anche le analisi
  - `08-singola-partita-scelta`, `09-singola-partita-analisi-errori`
  - `10-esito-perso-contesto-attacco`, `11-esito-vinto-contesto-difesa`: chip del contesto nell'overlay dell'esito
- `mockup/sorgenti/*.dc.html`: sorgenti delle tavole (markup con stili inline e classe JS con la logica). `KpiConsistenza.dc.html` contiene la UI completa e lo stesso motore. Le immagini `/_blob/…` corrispondono alle icone in `mockup/sorgenti/assets/`, che sono le stesse della barra di navigazione dell'app.
- `mockup/note-tavola.md`: le note di razionale scritte accanto alle schermate, compresi i punti "Da decidere".

I nomi dei giocatori e i dati del mockup sono di esempio, e nell'app non ci sono dati simulati.

# Passo 0 — Prima di scrivere codice
1. Studia il modello dati attuale: tabelle Supabase e tipi per partite, punti, giocatori e avversari. Per ogni punto ricostruisci come sono salvati chi serve, prima o seconda, numero di colpi, vincitore, esito (Ace, Doppio fallo, Errore gratuito, Bel colpo, Vinto, Perso), set, game, tie-break e punteggio prima del punto.
2. Verifica la **convenzione dei colpi**: il colpo sbagliato è contato? (un errore in risposta vale 2 colpi). Su questa convenzione si basano la parità dei colpi e i KPI del servizio +1. Se è diversa, adatta le formule e segnalalo.
3. Verifica come una partita è legata a un **giocatore** dell'anagrafica Giocatori (es. `player_id`). Tutti i KPI si calcolano dal punto di vista del giocatore selezionato: in `kpi-engine-riferimento.js` è `'tu'`.
4. Verifica se il punteggio usa i vantaggi o il punto decisivo (no-ad): serve per riconoscere parità e palle break.
5. Scrivi un breve piano (file da creare e modificare, migration) e poi procedi.

# Passo 1 — Dato nuovo: contesto del punto
- Aggiungi al punto il campo `contesto` con valori `'attacco' | 'difesa' | null`, con migration Supabase. Le partite già registrate restano `null`: nei KPI vanno trattate come **dato assente**, non come zero.
- UI nell'overlay dell'esito, **sia nel Classico sia nel Gestuale**, solo quando i colpi sono più di 1:
  - Sezione "CONTESTO · facoltativo · prima dell'esito" con due chip grandi (almeno 52 px): **In attacco** e **In difesa**.
  - Si sceglie uno solo alla volta e si toglie ritoccandolo.
  - Il chip va toccato **prima** dell'esito, perché toccare l'esito salva subito il punto con il contesto scelto.
  - Toccare un chip **mette in pausa** la chiusura automatica dell'overlay (sottotitolo: "In pausa · scegli l'esito quando vuoi").
  - I chip sono disponibili su tutti gli esiti, compresi Vinto e Bel colpo: servono a calcolare la resa dell'attacco.
  - Sui pulsanti dell'esito compare un'etichetta "ATTACCO" o "DIFESA" quando il chip è attivo.
- "Annulla ultimo punto" e "Modifica colpi" devono conservare il contesto, o permettere di modificarlo.
- Lo spettatore (chi non ha avviato la partita) non vede i chip, come per gli altri controlli.

# Passo 2 — Modulo di calcolo KPI (funzioni pure, testabili)
Crea un modulo indipendente dalla UI, ad esempio `src/kpi/`:
- `computeKpis(points)` → KPI di un insieme di punti (una partita).
- `computeWindow(matches)` → KPI aggregati su più partite **sommando i punti**, non facendo la media delle medie. Per le serie dell'andamento usa invece i valori di ogni singola partita.
- `deriveContext(points)` → arricchisce ogni punto con: situazioni di pressione dal punteggio prima del punto (`30-30`, `deuce` o punto decisivo, `bpContro` quando serve il giocatore, `bpFavore` quando risponde, `tb`), chi ha servito il game e chi l'ha vinto.

Formule (dettaglio e casi limite in `kpi-engine-riferimento.js`). "Errore del giocatore" = Doppio fallo o Errore gratuito del giocatore.

| KPI | Valore principale | Altri valori |
|---|---|---|
| **Punti puliti** (in cima) | punti senza errore del giocatore ÷ punti giocati | ultima, media, pavimento (valore peggiore della finestra) |
| **1 · Servizio · Doppio fallo** | doppi falli ÷ game al servizio (tie-break esclusi) | % prime in campo; seconda sicura = 1 − DF ÷ seconde |
| **2 · Errore gratuito** | errori gratuiti ogni 100 punti | tasso per fase = gratuiti ÷ punti della fase (DF esclusi): 1–4, 5–8, 9+ colpi; errore in attacco = gratuiti in attacco ÷ attacchi; % punti in difesa |
| **3 · Tenuta dello scambio** | % punti vinti con 9+ colpi | % vinti 5–8; risposte in campo (punti in risposta senza DF né ace in cui la risposta passa o chiude il punto); resa dell'attacco = punti vinti in attacco ÷ attacchi |
| **4 · Pattern dopo il servizio** | % punti al servizio (DF esclusi) vinti entro 3 colpi | barra: ace o non risposto (vinto con 2 colpi o meno), vinto al +1 (3 colpi), errore al +1 (3 colpi, errore gratuito), lo scambio continua; con la 1ª e con la 2ª |
| **5 · Score pressure** | Δ % punti vinti (pressione − base) | solo **scarti**: Δ prime, Δ DF ogni 100 servizi, Δ gratuiti ogni 100 punti, Δ lunghezza media; % vinti a 30-30, parità, palle break salvate, palle break trasformate, tie-break |
| **6 · Psicologia** | % punti puliti subito dopo un errore | indice di reset = puliti dopo errore ÷ punti puliti generali; errori a catena (2 o più di fila); punti puliti nel game dopo un break subito; max punti persi di fila |

Regola **"una metrica, una casa"**: i livelli assoluti del servizio stanno solo nel KPI 1, il KPI 5 mostra solo scarti. Il "punto successivo" della psicologia vale anche a cavallo tra due game o due set.

Ogni valore porta con sé `n`, il numero di punti su cui è calcolato. Nella UI va mostrato tra parentesi. Se il denominatore è 0, il valore è `null` e si mostra "–".

# Passo 3 — Algoritmo: pattern → analisi tecniche predefinite
Implementa il motore di regole in modo **guidato dai dati**: aggiungere un pattern non deve richiedere modifiche al motore.

## 3.1 Catalogo (`src/kpi/patternCatalog.ts`)
Ogni pattern è un oggetto:
```ts
type Pattern = {
  id: string;                 // es. 'R01'
  kpi: 'clean'|'serve'|'errors'|'hold'|'plus1'|'press'|'psych';
  scope: 'match'|'trend'|'both';
  polarity: 'neg'|'pos';      // da allenare | punto di forza
  severity: 1|2|3;
  group: string;              // pattern mutuamente esclusivi
  minSample: (ctx) => boolean;
  when: (ctx) => null | { magnitude: number /*0..1*/, vars: Record<string, string|number> };
  title: string;
  evidence: string;           // template con {segnaposto} e {nome}
  reading: string;            // lettura tecnica (testo fisso)
  work: string;               // su cosa lavorare (testo fisso)
};
```
`ctx` = `{ k: KPI della partita o della finestra, series: serie per partita (solo trend), player }`.

Porta **tutti i 24 pattern** di `kpi-engine-riferimento.js` con gli stessi testi. Riepilogo:

| ID | KPI | Scope | Tipo | Gruppo | Condizione (soglie iniziali) | Campione minimo |
|---|---|---|---|---|---|---|
| P01 Livello altalenante | clean | trend | neg | cleanVar | max − min punti puliti nella finestra ≥ 10 pt | ≥ 4 partite |
| P02 Il pavimento si alza | clean | trend | pos | cleanFloor | minimo della 2ª metà − minimo della 1ª metà ≥ 3 pt | ≥ 6 partite |
| S01 Seconda a rischio | serve | both | neg | srvDf | DF/game > 0,5 | ≥ 5 game al servizio |
| S02 Prima e DF salgono insieme | serve | trend | neg | srvTrend | 2ª metà vs 1ª: prime ≥ +3 pt e DF/game ≥ +0,12 | ≥ 4 partite |
| S03 Poche prime | serve | both | neg | srvFirst | prime < 55% | ≥ 30 punti al servizio |
| E01 Regala nei primi colpi | errors | both | neg | ePhase | fase 1–4 è quella con il tasso più alto e ≥ 9% | ≥ 12 punti nella fase |
| E02 Cede in costruzione | errors | both | neg | ePhase | come E01, fase 5–8 | ≥ 12 |
| E03 Cala nel rally lungo | errors | both | neg | ePhase | come E01, fase 9+ | ≥ 12 |
| E04 Attacco precipitoso | errors | both | neg | eAtt | errore in attacco ≥ 30% | ≥ 6 attacchi |
| T01 Solido nei lunghi | hold | both | pos | tLong | vinti 9+ ≥ 55% | ≥ 12 punti 9+ |
| T02 Perde campo nei lunghi | hold | both | neg | tLong | vinti 9+ < 45% e minore dei vinti 5–8 | ≥ 12 |
| T03 Attacca troppo poco | hold | both | neg | tAtt | attacchi < 12% dei punti e resa ≥ 60% | ≥ 40 punti, ≥ 3 attacchi |
| T04 Risposta instabile | hold | both | neg | tRet | risposte in campo < 75% | ≥ 20 punti in risposta |
| V01 Il servizio non costruisce | plus1 | both | neg | vBuild | errori al +1 ≥ 6% dei punti al servizio | ≥ 25 |
| V02 Seconda passiva | plus1 | both | neg | vSec | entro +1: prima − seconda ≥ 15 pt | ≥ 15 / ≥ 10 |
| R01 Fretta sotto pressione | press | both | neg | rMain | Δ gratuiti ≥ +4 e Δ lunghezza ≤ −0,8 colpi | ≥ 14 punti di pressione |
| R02 Passivo sotto pressione | press | both | neg | rMain | Δ lunghezza ≥ +1, Δ vinti ≤ −8, Δ gratuiti < +4 | ≥ 14 |
| R03 L'avversario alza il livello | press | both | neg | rMain | Δ vinti ≤ −8, \|Δ gratuiti\| < 4, \|Δ lunghezza\| < 1 | ≥ 14 |
| R05 Regge la pressione | press | both | pos | rMain | Δ vinti ≥ 0 e Δ gratuiti ≤ +1 | ≥ 14 |
| R04 Servizio teso | press | both | neg | rServe | Δ prime ≤ −8 pt oppure Δ DF ≥ +4 ogni 100 servizi | ≥ 14 |
| Y01 Si porta dietro l'errore | psych | both | neg | yReset | indice di reset < 0,92 | ≥ 8 punti dopo errore |
| Y04 Reset solido | psych | both | pos | yReset | indice di reset ≥ 1,00 | ≥ 8 |
| Y02 Errori a catena | psych | match | neg | yChain | errori a catena ≥ 3 | – |
| Y03 Crollo dopo il break | psych | both | neg | yBreak | punti puliti nel game dopo un break subito − livello ≤ −10 pt | ≥ 8 punti |

Tieni le soglie in un oggetto di configurazione unico (`KPI_THRESHOLDS`) con override facoltativo **per giocatore**: tabella o JSON su Supabase `kpi_thresholds(player_id nullable, key, value)`. Sono valori iniziali, da tarare con l'allenatore.

## 3.2 Motore (`detectPatterns(ctx, scope, player)`)
1. Filtra i pattern compatibili con lo scope: `match` per la singola partita, `trend` per l'andamento, `both` per entrambi.
2. Scarta quelli che non hanno il campione minimo: **nessuna analisi senza dati sufficienti**.
3. Valuta `when(ctx)`. Le eccezioni vanno intercettate e il pattern ignorato, senza far cadere la schermata.
4. Calcola il punteggio: `score = severity × pesoKPI × (0,5 + magnitude)`, con pesi `clean 1,2 · serve 1 · errors 1,1 · hold 1 · plus1 0,9 · press 1,1 · psych 1,1`.
5. **Risolvi i gruppi**: per ogni `group` tieni solo il pattern con il punteggio più alto. Esempio: sotto pressione Fretta, Passività, Avversario più forte e Regge la pressione si escludono a vicenda.
6. Ordina prima i negativi e poi i positivi, ciascun blocco per punteggio decrescente.
7. Componi i testi: sostituisci `{segnaposto}` con i valori formattati in italiano (virgola decimale, segno "−" tipografico) e `{nome}` con il nome del giocatore selezionato.
8. Output: lista di `{ id, kpi, polarity, title, evidence, reading, work, score }`.

Utilizzo nella UI:
- **"Su cosa lavorare adesso"** (Andamento) o **"Cosa è emerso in questa partita"** (Singola partita): i primi 3 negativi più 1 positivo. Toccando una voce si apre la card del KPI e si scorre fino a lei.
- **In ogni card**: tutti i pattern di quel KPI, in una sezione espandibile "Analisi tecnica" con un contatore rosso se c'è almeno un negativo, verde acido se ci sono solo positivi. Ogni analisi mostra: etichetta (Da allenare / Punto di forza), id del pattern, titolo, "Cosa dicono i dati", "Lettura tecnica", "Su cosa lavorare" (riquadro verde chiaro).
- I pattern dei punti puliti (P01, P02) vanno nell'analisi espandibile della card scura in cima.
- Nessun pattern: "Nessun pattern rilevato: i valori sono nella norma o i punti non bastano per una lettura affidabile."
- In fondo, la nota: le analisi sono generate in automatico con soglie predefinite e sono un supporto all'allenatore, non una diagnosi.

# Passo 4 — Schermata KPI · Consistenza (per giocatore)
Segui le tavole per misure, colori e testi: font Plus Jakarta Sans, blu #0B2A5B, header scuro #02203d→#011d38, verde acido #C8F03A, verde #2F8F3E, sfondo #F4F7FC.
- **Header**: kicker "KPI · CONSISTENZA", titolo "Statistiche", a destra il **selettore del giocatore** (avatar con iniziali, nome, freccia). Si apre un foglio dal basso "Di chi vuoi vedere i KPI?" con i giocatori dell'anagrafica (nome, categoria, numero di partite; il proprio con "(tu)"). Sotto c'è il controllo segmentato **Andamento | Singola partita**.
- **Tutto è filtrato per il giocatore selezionato**: partite, finestre, serie, medie di riferimento, pattern e testi (`{nome}`). Il giocatore scelto si ricorda tra una sessione e l'altra. Cambiando giocatore la vista si ricalcola e le card tornano chiuse. Le cache dei calcoli usano come chiave giocatore + finestra o partita.
- **Andamento**: chip Ultime 5 / Ultime 10 / Tutte (N), con la nota "KPI di {nome} su X partite · Y punti". Card scura Punti puliti con valore aggregato, mini-grafico (linea + fascia min–max) e i tre valori Ultima, Media, Pavimento. In ogni card KPI: valore aggregato, chip "ultima X" (verde se migliore della media, rosso se peggiore, considerando se per quel KPI conta il valore alto o basso) e mini-grafico per partita.
- **Singola partita**: riquadro per scegliere la partita (data, "Cognome vs Avversario", punteggio, numero di punti, Vinta/Persa). Si apre un foglio "Scegli la partita da analizzare" con le partite del giocatore dalla più recente. Ogni KPI mostra il valore della partita e lo scarto "vs media" delle ultime 10 partite del giocatore, sulla card e su ogni riga.
- Le 6 card nell'ordine: Servizio · Doppio fallo, Errore gratuito (righe con barra per fase), Tenuta dello scambio, Pattern dopo il servizio (barra a 4 segmenti con legenda), Score pressure, Psicologia. Ogni card ha una nota con il campione.
- Ingresso aggiuntivo: in **Fine partita**, una voce "KPI di questa partita" che apre la vista Singola partita su quella partita e su quel giocatore.
- Accessibilità: pulsanti veri con `aria-expanded` e `aria-pressed`, target di almeno 44 px, contrasto AA, `aria-label` sui mini-grafici.
- Prestazioni: i calcoli sulla finestra vanno memorizzati in cache. Con 10 partite (circa 2.000 punti) il ricalcolo deve restare sotto i 50 ms.

# Passo 5 — Test
- Test unitari di `computeKpis` su fixture piccole scritte a mano: doppio fallo, errore in risposta (2 colpi), +1 vinto e sbagliato, punto in attacco e in difesa, 30-30, parità, palla break contro e a favore, tie-break, errore seguito da un punto pulito, catena di errori, break subito.
- Test di `computeWindow`: aggregazione sommando i punti, non con la media delle medie.
- Test di `detectPatterns`: almeno un caso che fa scattare e uno che non fa scattare ogni pattern; campione minimo; risoluzione dei gruppi (R01 contro R02 contro R05); scope (Y02 solo in partita, P01 e P02 solo in andamento); interpolazione dei testi con `{nome}`.
- Test che due giocatori con dati diversi producano KPI e analisi diversi, senza contaminare le cache.
- Le partite senza `contesto` non generano E04, T03 o resa dell'attacco: dato assente.

# Criteri di accettazione
- Cambiando giocatore cambiano tutti i numeri e tutte le analisi, e non compaiono mai dati di un altro giocatore.
- Le analisi compaiono solo con campione sufficiente e mostrano sempre i numeri che le giustificano.
- I chip del contesto funzionano in Classico e Gestuale, si salvano su Supabase e sono sincronizzati tra chi aggiorna e chi guarda.
- Nessuna regressione nella registrazione dei punti, nelle statistiche di fine partita, nella condivisione o nella vista spettatore.
- Alla fine riassumi cosa hai fatto, le scelte prese dove il modello dati era diverso dalle ipotesi (convenzione dei colpi, no-ad, collegamento partita–giocatore) e cosa resta da tarare.
