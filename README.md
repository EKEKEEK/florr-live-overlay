# FlorrDpsCal Live v0.5.0

A read-only overlay for [florr.io](https://florr.io/). Compare your estimated damage per second with the [FlorrDpsCal](https://ekekeek.github.io/FlorrDpsCal/) prediction for your equipped petals and talents.

## Install in Chrome

Use the [Chrome Web Store](https://chromewebstore.google.com/detail/ajajmegbbgacmclhhmolhbkbodhficml) for the published version. The source here may be newer.

To try this version locally, download **Code → Download ZIP** and extract it. Disable any other copy of FlorrDpsCal Live to avoid duplicate overlays. Open `chrome://extensions`, turn on Developer mode, select **Load unpacked**, and choose the folder containing `manifest.json`. Reload florr.io.

## Controls

- Drag the panel header to move it. Double-click the header to return it to the bottom right.
- Use **−** to collapse the panel and **+** to expand it.
- Click **Detailed** to cycle through Compact, Hidden and Detailed. Hidden removes the mob labels while keeping the panel available.
- The panel remembers its position, size mode and label preference locally. Text follows the game language in English, Chinese, Spanish or Russian.

## Reading a fight

**Live DPS** estimates your recent damage from changes in mob health over a rolling three-second window. **Calc DPS** predicts damage for your build against the current target. Target Dummies heal every tick, so use the game's own readout to measure actual dummy DPS.

The progress bar compares your estimated share with the damage threshold. Rank and distance also matter. The overlay checks 15% and a top-four rank through Ultra, or 1% and a top-25 rank for Super and above. It checks a range of 2,000 units and expires contributions after 60 seconds without damage. The game decides who receives loot.

Detailed mode shows the primary target's damage, other contributors, and estimated time to kill. Secondary targets use smaller labels. After a fight lasting at least one second, the panel shows your average DPS for ten seconds.

## Limitations

- The game reports health in steps of 1/255 without identifying the attacker. The overlay splits damage among nearby attackers and uses recent contact to estimate delayed hits. Summons count toward their owner's share. Shared fights, indirect damage, healing and disappearing mobs can affect accuracy.
- Game updates can interrupt detection. The overlay caches game layout information by version. Talent detection may fail when many points are unspent. The calculator then uses defaults.
- v0.5.0 passed 16 simulated browser checks covering the calculator, combat accounting and controls. Live gameplay validation is still pending. An earlier test on 11 December 2026 predicted 149,246 DPS for a level 84 Glass/Lentil build against an Ultra Target Dummy. The game showed 146,769.

## Files

`live.js` handles tracking and display. `data.js` contains mob stats and names. `base.js` locates the packaged files. `engine.html` includes the calculator and a copy of `bridge.js`. Keep both copies of the bridge in sync.

The overlay reads game state locally and does not write game memory, automate input or intercept network traffic. See the [privacy policy](PRIVACY.md). This project is unofficial and unaffiliated with M28. Use client-side tools at your own risk.
