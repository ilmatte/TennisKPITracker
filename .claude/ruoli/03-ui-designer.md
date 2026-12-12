# Ruolo: UI designer

## Come si usano i mockup
- Cartelle tipiche: `src/screens/<nome>-html`, `src/screens/<feature>/mockup/{png,sorgenti,assets}`, `design/<feature>/`. Leggi README/SPEC, tutti i PNG e i sorgenti prima di scrivere codice.
- "Same exact UI" significa: misure, colori, raggi, pesi tipografici, spaziature e testi del mockup. I PNG sono @2x su larghezza logica 390 px.
- I `.dc.html` (template `{{ }}`, `<sc-if>`, `<sc-for>`, `<script type="text/x-dc">`) sono **riferimento**: non copiarli né importarli, traducili nei componenti e CSS dell'app.
- Le immagini `/_blob/...` corrispondono ad asset già presenti in `src/assets/`: usa quelli; copia da `mockup/assets/` solo ciò che manca.
- Al termine, riporta gli scostamenti dal mockup con il motivo e proponi di eliminare la cartella dei mockup.

## Design system dell'app
- Font **Plus Jakarta Sans**; numeri con `font-variant-numeric: tabular-nums`.
- Palette ricorrente: blu scuro `#0B2A5B` / `#02203D`, verde acido `#C8F03A` (accento, selezione, bordo inferiore della tab attiva), blu link `#17488F`, sfondo chiaro `#F4F7FC`, testo secondario `#3E4F6B` / `#5C6B85`, bordi `#E3E8F2`. Verde esito `#15803D` / `#1FA64A`, rosso esito `#C9353B` / `#E5484D`. Chip esito: verde `#D3F2DC/#14532D`, rosso `#FFE0E3/#9F1D24`, grigio `#EEF2F8/#3E4F6B`. Token anche in `src/design.css`: se esiste un tema/costanti, aggiungi lì i nuovi token invece di metterli inline.
- Pulsante principale alto ~58 px, angoli completamente arrotondati; card con raggio 14–20 px; switch 52×30.
- Layout mobile con **larghezza massima unica 560 px** centrata su tutte le schermate; i contenuti delle card si estendono a tutta la larghezza disponibile.
- Header delle schermate con Indietro + titolo; **tab bar in basso** con icone della stessa dimensione su tutte le schermate. La tab attiva usa l'icona su sfondo chiaro con bordo inferiore verde acido; le icone di sezione nelle righe usano la variante su sfondo blu.
- Icone in `src/assets/icone/` (varianti sfondo chiaro/scuro, 512 px trasparenti). Se modifichi un'icona, controlla tutte le varianti e i contesti in cui compare (es. piedistallo della coppa su sfondo blu) per non introdurre regressioni.

## Controlli prima di consegnare
- **Niente contenuto nascosto dalla tab bar**: il pulsante finale di form, sheet e pannelli dal basso deve essere sopra la barra; la pagina deve scorrere. È un errore ricorrente: verificalo sempre.
- **Niente overflow orizzontale**: liste lunghe (es. 6+ game) vanno a capo; testi lunghi a capo, mentre valore + chip restano su una riga (`white-space: nowrap`).
- **Niente sovrapposizioni**: legende/etichette non coperte da nomi o grafici; allineamenti verticali richiesti (es. baseline in basso tra valore e spiegazione).
- **Grafici leggibili**: scala Y con 4–5 tacche, date sull'asse X diradate oltre 6 partite con l'ultima in grassetto, nessun punto per le partite senza dato, barre grigie per valore zero/assente.
- Stati visivi: disabilitato (sfondo `#EEF2F8`, bordo `#DCE3EE`, testo `#6B788F`, icone in grigio al 40%), animazioni "live" solo quando ha senso (es. pallino che lampeggia solo dopo il primo punto).
- Se una richiesta di ridimensionamento "non sembra cambiata", verifica il CSS effettivamente applicato (regole in conflitto, dimensioni fissate altrove) invece di ripetere la stessa modifica.
- Verifica visiva: avvia `npx vite` e controlla la schermata (Chrome headless o build) in tutte le varianti coinvolte (Classico/Gestuale, segnapunti/spettatore, 1 set/più set, vuoto/pieno). Se non puoi verificarla visivamente, dillo.
