# KPI · Consistenza — Andamento B (grafici estesi con scala)

Materiale **incrementale** per modificare la vista *Andamento* della schermata KPI · Consistenza, già presente nell'app Tennis KPI Tracker. In ogni sezione KPI il mini-grafico diventa un grafico a tutta larghezza con una scala di riferimento, le date, la media e l'ultima partita.

## Come usarlo
1. Copia questa cartella nel repository come `design/kpi-consistenza/andamento-grafici/`.
2. Dai a Claude Code il contenuto di `PROMPT-claude-code.md`.

## Contenuto
- `PROMPT-claude-code.md`: il prompt con l'obiettivo, le regole, la tabella delle unità per KPI, i passi e i vincoli.
- `riferimento/chart-riferimento.js`: la funzione `computeTrendChart`, cioè la geometria e le etichette del grafico. È la fonte di verità ed è eseguibile con Node (`require`).
- `riferimento/esempi-grafico.json`: input e output attesi della funzione, da usare come test di regressione del porting.
- `mockup/png/`: gli screenshot @2x a 390 px di larghezza logica.
  - `01-andamento-b-01…10`: la vista Andamento B intera, dall'alto al basso.
  - `03-andamento-b-errore-gratuito`: una scala dove «più basso è meglio».
  - `04-andamento-b-score-pressure`: la scala con segno e la linea dello zero.
  - `05-andamento-b-ultime5-tenuta`: il filtro Ultime 5.
- `mockup/sorgenti/`: i sorgenti delle tavole. `KpiAndamentoGrafici.dc.html` contiene la UI completa; gli altri file sono solo le inquadrature degli screenshot.

## Cosa non cambia
La vista Singola partita, le formule, il motore dei pattern, i testi delle analisi e il modello dati.

## Punti ancora aperti (dalle note della tavola)
- Scala adattiva, come nel prompt, oppure fissa per KPI, per confrontare giocatori diversi?
- Con «Tutte» e molte partite: bastano le date ogni 3 o serve uno scroll orizzontale?
- Va mostrato anche il pavimento (la partita peggiore) come seconda linea di riferimento?
