# FlorrDpsCal Live v0.5.3

A read-only overlay for [florr.io](https://florr.io/). Compare your exact damage per second, added up from the damage numbers the game shows when you hit, with the [FlorrDpsCal](https://ekekeek.github.io/FlorrDpsCal/) prediction for your equipped petals and talents.

## Install in Chrome

Use the [Chrome Web Store](https://chromewebstore.google.com/detail/ajajmegbbgacmclhhmolhbkbodhficml) for the published version. The source here may be newer.

To try this version locally, download **Code → Download ZIP** and extract it. Disable any other copy of FlorrDpsCal Live to avoid duplicate overlays. Open `chrome://extensions`, turn on Developer mode, select **Load unpacked**, and choose the folder containing `manifest.json`. Reload florr.io.

## Controls

- Drag the panel header to move it. Double-click the header to return it to the bottom right.
- Use **−** to collapse the panel and **+** to expand it.
- Click **Detailed** to cycle through Compact, Hidden and Detailed. Hidden removes the mob labels while keeping the panel available.
- The panel remembers its position, size mode and label preference locally. Text follows the game language in English, Chinese, Spanish or Russian.

## Reading a fight

**Live DPS** is your damage over a rolling three-second window. It is exact while the game shows damage numbers (Settings → "Show damage numbers", on by default): each number names the mob it was dealt to, and the overlay adds them up. With damage numbers off it falls back to an estimate from the mob's health bar, marked ≈. **Calc DPS** predicts damage for your build against the current target. On a Target Dummy the label shows your exact DPS and the damage you dealt.

The progress bar compares your share with the damage threshold, and the label says how much more damage you need for loot. Rank and distance also matter. The overlay checks 15% and a top-four rank through Ultra, or 1% and a top-25 rank for Super and above. It checks a range of 2,000 units and expires contributions after 60 seconds without damage. The game decides who receives loot.

A mob you hit keeps its label until it dies. Labels are placed with the game's own camera (it zooms as you play), below the game's name and health bar. Detailed mode shows the primary target's damage, other contributors, and estimated time to kill. Secondary targets use smaller labels. After a fight lasting at least one second, the panel shows your average DPS for ten seconds.

## Limitations

- Your own damage is exact; other players' damage is not. The game shows (and sends) damage numbers only for your hits, and reports mob health in steps of 1/255 without identifying the attacker. For the others, the overlay splits damage among nearby attackers and uses recent contact to estimate delayed hits. Summons count toward their owner's share. Shared fights, indirect damage, healing and disappearing mobs can affect accuracy.
- Game updates can interrupt detection. The overlay finds its way around the game's memory again on its own, and caches what it found by game version. The damage-number list is found while numbers are on screen. Your level and talents are read live, so the calculated DPS follows when you add or remove talent points or switch talent presets. If the game's camera can't be found around you for 10 seconds, the overlay maps object positions again, so labels that land in the wrong place after a game update fix themselves. Talent detection may fail when many points are unspent. The calculator then uses defaults.
- On 13 December 2026 the damage numbers were checked against a Target Dummy's own Total: over 10 seconds both grew by exactly 1,564,968.5 (red hits 1,424,608.9 plus purple poison 140,359.6). While other players hit the same Ultra Soldier Ant, its health fell 33% and your exact share rose only 0.7%, so their hits are not counted as yours.
- Share and the loot bar use mob max health from FlorrDpsCal's table.
- v0.5.0 passed 16 simulated browser checks covering the calculator, combat accounting and controls. Live gameplay validation is still pending. An earlier test on 11 December 2026 predicted 149,246 DPS for a level 84 Glass/Lentil build against an Ultra Target Dummy. The game showed 146,769.

## Files

`live.js` handles tracking and display. `data.js` contains mob stats and names. `base.js` locates the packaged files. `engine.html` includes the calculator and a copy of `bridge.js`. Keep both copies of the bridge in sync.

The overlay reads game state locally and does not write game memory, automate input or intercept network traffic. See the [privacy policy](PRIVACY.md). This project is unofficial and unaffiliated with M28. Use client-side tools at your own risk.
