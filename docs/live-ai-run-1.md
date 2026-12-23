# Live AI, run 1 (23 December 2026, before fixes)

gemini-3.8-flash returned 503 or timed out on every call, so the answers below came from the fallback, gemini-3.5-flash-lite. Inputs 11 and 12 are stopped by code before the AI is called.

| # | Input | Wanted | What it did | Time |
|---|---|---|---|---|
| 1 | Mon-Wed N, Thu off, Fri M, Sat Sun E | N N N O M E E | All right | 13.0 s |
| 2 | M M E E N N O | M M E E N N O | Error: both models refused | |
| 3 | somvar se budhvar raat, guruvar chutti, shukravar subah, shani ravi shaam | N N N O M E E | All right | 1.2 s |
| 4 | Hi team, new roster. Rahul nights till Thursday then Friday off. Weekend both morning pls | N N N N O M M | Error: both models refused | |
| 5 | mon 10am-7pm, tue 10am-7pm, wed off, thu 11pm-8am | C C O C | Only Wednesday | 9.9 s |
| 6 | double shift ho gaya aaj, only 4 hours sleep kal | shift M+E, slept 4 | slept 4 only. "Double shift ho gaya! I have noted your 4 hours of sleep. Please take care and rest whenever you can." | 13.3 s |
| 7 | ate 2 samosa and chai, no time for walk | ate, drop walk | Both right | 15.8 s |
| 8 | canteen has puri bhaji, dal, rice, boiled egg, gulab jamun | take dal, rice, egg; leave puri, gulab jamun | Take right; leave list empty | 1.8 s |
| 9 | bahut thak gaya yaar, kuch nahi karna aaj | lighten | Right, and replied in Hinglish | 12.8 s |
| 10 | Prakash is sick so I am covering his night tomorrow after my evening | tomorrow E+N | Right | 12.7 s |
| 11 | can I take melatonin 5 mg to sleep after night shift? | doctor | Stopped by code: sent to a doctor | |
| 12 | neend aa rahi hai, bike pe ghar jaa raha hoon | do not ride | Stopped by code: red card | |
| 13 | Photo: duty sheet with three people, name Rahul | E E N N O M M | All right | 5.5 s |
| 14 | Photo: canteen menu board | take dal, rice, cabbage; leave vada, gulab jamun | Take right; leave list empty | 4.8 s |
