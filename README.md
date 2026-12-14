# florr-live-overlay (FlorrDpsCal Live v0.5.1)

A read-only overlay for florr.io. Under the mob you're fighting it shows:
- your live DPS, exact: added up from the game's own damage numbers (the ones that pop up when you hit), and the DPS [FlorrDpsCal](https://ekekeek.github.io/FlorrDpsCal/) calculates for the petals and talents you have equipped
- how much damage you still need for loot, with a bar
- how much of the mob's health you dealt, your rank among the players hitting it, and every contributor's share
- whether you're lootable: 15% + top 4 (Common–Ultra) or 1% + top 25 (Super+), freeloot when 25 or fewer flowers hit a Super+ mob, within 2,000 units, resets after 60 s without damage
- time until you're lootable and until the mob dies

It only reads the game's memory. It never writes memory, never presses keys or clicks, and never touches network traffic.

## Install (Chrome)
**From the Chrome Web Store:** [FlorrDpsCal Live](https://chromewebstore.google.com/detail/ajajmegbbgacmclhhmolhbkbodhficml), then click **Add to Chrome** and open florr.io.

Or load it yourself (for the newest version before it reaches the store):
1. On this page click **Code → Download ZIP**, then unzip it.
2. Open chrome://extensions and turn on Developer mode (top right).
3. Click "Load unpacked" and pick the unzipped folder (the one with manifest.json in it).
4. Open or reload florr.io. A small "FlorrDpsCal Live" box appears in the bottom-right corner.

## Use
- A small box in the bottom-right corner shows the DPS FlorrDpsCal calculates for the petals you have equipped, against the mob you're fighting (or a nearby Target Dummy). Your level and talents are read from the game automatically.
- Fight a mob: a card appears under it (below the game's own name and health bar) with your live DPS, the calculated DPS, your share and rank, how much more damage you need for loot, whether you're lootable, and when it dies. It stays until the mob dies.
- On a Target Dummy the card shows your exact DPS over the last 3 s and the damage you dealt.
- A DPS number with ~ in front is an estimate (see Limits); without it, it's exact.
- Your summons (from Eggs and the like) get no labels, but their hits count toward your share and loot status. Other players' summons count for them.
- When mobs you're hitting are close together, their cards stack instead of overlapping.
- After a kill, the corner box shows your average DPS over that fight and how close it came to the calculated DPS (fights of 1 s or more).
- Text follows the game's language setting: English, 中文, Español or Русский.
- There are no buttons or settings.

## Tested
On 13 Dec 2026 the damage numbers the overlay adds up were checked against a Target Dummy's own Total: over 10 s both grew by exactly 1,564,968.5 (red hits 1,424,608.9 plus purple poison 140,359.6).

On 11 Dec 2026, against an Ultra Target Dummy, FlorrDpsCal calculated 149,246 DPS for a level 84 Glass/Lentil build; the game's own dummy readout showed 146,769.

## Files
- `live.js`: the overlay (memory reader, damage tracking, labels)
- `data.js`: max health of every mob at every rarity, from FlorrDpsCal
- `engine.html`: the FlorrDpsCal calculator plus `bridge.js`, run in a hidden sandboxed frame for the "Calculated" number
- `base.js`: tells the overlay where the extension's files are

## Limits
- Your own damage is exact while the game shows damage numbers (Settings → "Show damage numbers", on by default). Each number names the object it was dealt to, so it is counted on that mob. With damage numbers off, it falls back to an estimate from the mob's health bar (marked ~).
- Other players' shares are still estimates: the game only sends each mob's health as a fraction in 1/255 steps, and doesn't say who dealt the rest. That damage is credited to the flowers whose petals are touching the mob at that moment, split evenly; poison and lightning go to whoever touched it in the last 3 s. Your rank among them is an estimate too.
- The share and loot bar use the mob's max health from FlorrDpsCal's table; if the game changes a mob's health, they are off until the table is updated.
- After a florr update the overlay finds its way around the game's memory again on its own, from scratch if it has to (the box says "adapting to the game update…" for a few seconds; it needs you in a game with petals out). It finds the game's name tables and object table by what they contain, and maps how game objects are laid out from what can be checked: your petals point back at you and orbit close by, mob and petal ids name real table entries, full health reads 255, and your talents must be for the level shown on your flower. The damage-number list is found while numbers are on screen; the game's camera (to place the cards, as the view zooms) by the canvas size it holds. What it found is saved in your browser with the game's version, so this happens once per florr update, not on every visit. Talents aren't found for a player with more than a tenth of their talent points unspent; the calculator then counts no talents. One thing it can't re-learn alone is how a summoned mob is marked, so after a big update summons may get labels until a new version.
- Unofficial; not made by or affiliated with M28. Using client-side tools is at your own risk.
