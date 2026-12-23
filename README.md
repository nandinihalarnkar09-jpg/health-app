# Ulta Din

**[TO DO: your full name]** · Roll No. **[TO DO: roll number]** · MAI-594 Introduction to Vibe Coding · AY 2026–27

> **For hotel staff on rotating shifts: paste the roster as it reached you, and Ulta Din plans sleep, food and tea around it, tracks water, rest and energy, and re-plans when the day goes wrong.**

- **Live app, with AI:** https://health-app-pied-delta.vercel.app
- **Backup copy, without AI:** https://nandinihalarnkar09-jpg.github.io/health-app/
- **Report:** [REPORT.md](REPORT.md)

For a quick look, press **Try with sample data**. Not medical advice: the app does not diagnose or prescribe. All data shown is made up.

## How it works

| File | Job |
|---|---|
| `api/ai.js` | Asks Google Gemini to turn a messy roster or message into a short list of actions. Holds the key on the server. |
| `lib/guard.js` | Safety rules in plain code: red flags, and a filter on everything the AI returns. |
| `lib/planner.js` | Works out the day's times from the shifts. No AI. |
| `lib/basic.js` | Demo mode: simple rules that read tidy messages when the AI is unavailable. |
| `app.js`, `app.css`, `index.html` | The screens. No build step. |

## Put it online with the AI on

1. Import this repository at [vercel.com](https://vercel.com) (framework preset: Other).
2. In **Settings → Environment Variables**, add `GEMINI_API_KEY` with a key from Google AI Studio. Set a low spending limit. Redeploy.
3. Check the AI: open `/test/live.html` on your site and press **Run the test**. Results so far are in [docs](docs/).

Without a key, or on GitHub Pages, the app still opens and runs in demo mode.

Tests: `npm test` (Node 20 or later, nothing to install).

## Credits

- Google Gemini API; Vercel for hosting.
- Fonts: Bricolage Grotesque and Mukta, SIL Open Font License (texts in `fonts/`), packaged by Fontsource.
- Meal and sleep timing draws on NIOSH's night-shift training for nurses and Drake et al. (2013); see the report.
- Code written with Claude (Anthropic). See the AI-use disclosure in the report.
