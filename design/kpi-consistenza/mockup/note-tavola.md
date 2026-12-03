# Note della tavola · KPI Consistenza

Testo delle note affiancate alle schermate nella tavola di design.

Schermata KPI · per giocatore

• È la tab Statistiche. In alto a destra il selettore del giocatore: tutti i numeri, le partite, l'andamento e le analisi sono sempre di un solo giocatore.
• Due viste: Andamento (ultime 5 / 10 / tutte) e Singola partita.
• In cima Punti puliti: media sul periodo, ultima partita, pavimento (partita peggiore). Linea = andamento, fascia = oscillazione.
• Poi «Su cosa lavorare adesso»: i 3 pattern più rilevanti da allenare + 1 punto di forza. Toccandoli si apre la card del KPI.
• 6 card: Servizio, Errore gratuito, Tenuta, Servizio +1, Score pressure, Psicologia. Ogni card ha l'analisi tecnica espandibile.

---

Analisi tecniche · come nascono

Ogni analisi è un pattern di un catalogo fisso (id, KPI, condizione, soglie, campione minimo, testi).
1. Si calcolano i KPI del periodo o della partita.
2. Si valutano tutte le condizioni; senza punti sufficienti il pattern non scatta.
3. Pattern alternativi dello stesso gruppo (es. fretta / passività / avversario più forte sotto pressione): vince quello con lo scarto più forte.
4. Punteggio = gravità × peso del KPI × intensità.
5. Testo = «Cosa dicono i dati» (con i numeri) + «Lettura tecnica» + «Su cosa lavorare», con il nome del giocatore.
I dati della tavola sono simulati, ma calcoli e pattern sono veri: cambiando giocatore o partita le analisi cambiano.

---

Singola partita

• Si sceglie la partita del giocatore dal riquadro in alto (lista con risultato e punti puliti).
• Stesse card in versione statica: valore della partita e scarto rispetto alla media delle ultime 10 (verde = meglio, rosso = peggio, tenendo conto se il KPI è «più alto è meglio» o no).
• Le analisi usano solo i pattern validi per una partita (es. «Errori a catena»); quelli di tendenza (pavimento, livello altalenante) compaiono solo in Andamento.
• Ingresso suggerito anche da Fine partita: «KPI di questa partita».

---

Contesto del punto · In attacco / In difesa

• Nell'overlay dell'esito, solo con più di 1 colpo, sia nel Classico sia nel Gestuale.
• Si tocca PRIMA dell'esito (l'esito salva subito). Toccare un chip mette in pausa la chiusura automatica.
• Uno solo alla volta; si toglie ritoccandolo. Nessun chip = punto senza contesto.
• Va offerto anche su Vinto e Bel colpo: serve per la resa dell'attacco (KPI 3).
• Un errore In difesa è quasi sempre forzato: va registrato come «Perso», non come «Errore gratuito».

---

Da decidere

• Soglie dei pattern: sono valori iniziali, da tarare con l'allenatore dopo qualche settimana di dati reali (meglio se modificabili per giocatore).
• «Ultime 10» con meno di 10 partite: oggi mostra tutte quelle disponibili.
• Vista Andamento: filtrare anche per superficie o tipo di partita (torneo / allenamento)?
• Partite registrate prima dei chip: attacco e difesa risultano senza dati, non a zero.
