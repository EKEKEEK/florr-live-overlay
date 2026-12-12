# florr-live-overlay (FlorrDpsCal Live v0.3, test build)

A read-only overlay for florr.io. Under the mob you're fighting it shows:
- your live DPS (measured from the mob's health bar), and the DPS [FlorrDpsCal](https://ekekeek.github.io/FlorrDpsCal/) calculates for the petals and talents you have equipped
- how much of the mob's health you dealt, your rank among the players hitting it, and every contributor's share
- whether you're lootable: 15% + top 4 (Common–Ultra) or 1% + top 25 (Super+), freeloot when 25 or fewer flowers hit a Super+ mob, within 2,000 units, resets after 60 s without damage
- time until you're lootable and until the mob dies

It only reads the game's memory. It never writes memory, never presses keys or clicks, and never touches network traffic.

## Install (Chrome)
1. On this page click **Code → Download ZIP**, then unzip it.
2. Open chrome://extensions and turn on Developer mode (top right).
3. Click "Load unpacked" and pick the unzipped folder (the one with manifest.json in it).
4. Open or reload florr.io. A small "FlorrDpsCal Live" box appears in the bottom-right corner.

## Use
- A small box in the bottom-right corner shows the DPS FlorrDpsCal calculates for the petals you have equipped, against the mob you're fighting (or a nearby Target Dummy). Your level and talents are read from the game automatically.
- Fight a mob: a card appears under it with your live DPS, the calculated DPS, your share and rank, whether you're lootable, and when it dies.
- Summoned mobs (from Eggs, Mysterious Stick and the like) are ignored.
- There are no buttons or settings.

## Tested
On 11 Dec 2026, against an Ultra Target Dummy, FlorrDpsCal calculated 149,246 DPS for a level 84 Glass/Lentil build; the game's own dummy readout showed 146,769.

## Files
- `live.js`: the overlay (memory reader, damage tracking, labels)
- `data.js`: max health of every mob at every rarity, from FlorrDpsCal
- `engine.html`: the FlorrDpsCal calculator plus `bridge.js`, run in a hidden sandboxed frame for the "Calculated" number
- `base.js`: tells the overlay where the extension's files are

## Limits
- Target Dummies heal every tick, so live DPS can't be measured on them; use the game's own DPS readout under the dummy. The "Your build" line still shows the calculated DPS for that dummy's rarity.
- The game only sends each mob's health as a fraction in 1/255 steps, and doesn't say who dealt the damage. Damage is credited to the flowers whose petals are touching the mob at that moment, split evenly; poison and lightning go to whoever touched it in the last 3 s. It's an estimate when several players fight the same mob.
- Memory offsets are for game build cf6185d2. When florr updates, the box says "game updated — needs new offsets" and does nothing until updated.
- Unofficial; not made by or affiliated with M28. Using client-side tools is at your own risk.
