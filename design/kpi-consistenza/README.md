# KPI · Consistenza — materiale di riferimento

Materiale per implementare nell'app **Tennis KPI Tracker** la schermata dei KPI per giocatore, con analisi tecniche automatiche, e il contesto del punto (In attacco / In difesa).

## Come usarlo
1. Copia questa cartella nel repository in `design/kpi-consistenza/`.
2. Dai a Claude Code il contenuto di `PROMPT-claude-code.md`.

## Contenuto
| Percorso | Cosa contiene |
|---|---|
| `PROMPT-claude-code.md` | Prompt completo: dati da aggiungere, formule, algoritmo pattern → analisi, schermata, test, criteri di accettazione |
| `riferimento/kpi-engine-riferimento.js` | Implementazione di riferimento eseguibile (formule KPI, 24 pattern, motore). Fonte di verità. La simulazione serve solo al mockup |
| `riferimento/catalogo-pattern.json` | Testi predefiniti dei pattern e soglie iniziali, in formato dati |
| `riferimento/esempi-output.json` | Output del motore sui giocatori demo, come esempio e per test di regressione |
| `mockup/png/` | Screenshot @2x di tutti gli stati (vista Andamento e Singola partita complete, analisi aperte, selettori, chip del contesto) |
| `mockup/sorgenti/` | Sorgenti delle tavole (`.dc.html`) e icone della barra di navigazione (`assets/`) |
| `mockup/note-tavola.md` | Note di razionale e punti da decidere |

Esegui il motore di riferimento con:
```bash
node -e "const E=require('./riferimento/kpi-engine-riferimento.js'); const p=E.PLAYERS[0]; console.log(E.detect({k:p.matches.at(-1).k},'match',p.first))"
```

I giocatori (Marco Rossi, Luca Bianchi) e i loro dati sono simulati: calcoli e pattern invece sono quelli reali.
Tavola di design: https://claude.ai/artifact/BCLTpDbNQcMdVKurxZaGyq (sezione "KPI Consistenza").
