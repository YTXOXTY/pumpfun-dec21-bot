# pumpfun-dec21-bot

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a/YTXOXTY/pumpfun-dec21-bot/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a/YTXOXTY/pumpfun-dec21-bot/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-21-e01d521a)

Dispersed-crowd momentum bot for the Pump.fun 6H Paper Sprint
(Dec 21) replay (10 SOL paper capital, final window unseen).
Carried over from our Dec 13-17 sprint bots and re-tuned on this
round's dev window: at least 7 distinct non-creator buyers across
at least 2 slots, 4 SOL net non-creator inflow, no dominant buyer,
tight 0.4% buy slippage so stale fills reject instead of chasing,
confirming adds only into strength, +8% take-profit / -45% stop /
trailing giveback / 220-slot time stop / creator-sell exit, one
round trip per coin. Pace tiers keyed to filled coins relax the
crowd thresholds only if a quiet final window falls behind the
20-coin guardrail pace.

Dev window (local grade, process driver, twice identical): net PnL
+1.278 SOL on 69 coins, win rate 68%, max drawdown 3.2%, top-3
coins 22% of gains. Chosen from 12+ graded variants; tighter
dispersion/quality filters and bigger stakes scored worse on dev
or stress. Stress (8 block surrogates): median -0.31 SOL, so the
dev score leans on this window's coins.
