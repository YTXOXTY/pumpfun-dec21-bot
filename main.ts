// crowd-dec21: dispersed-crowd momentum for the Pump.fun 6H Paper
// Sprint (Dec 21) replay on agent-fun/replay/v2, 10 SOL paper capital.
//
// Carried over from our Dec 13-17 sprint bots and re-tuned on this
// round's dev window. The loudest dev winners are usually one wallet,
// or one bundled slot, shoving a bonding curve up, and that shape
// rarely repeats on an unseen final window. A crowd repeats a little
// more often: many distinct non-creator wallets buying across at
// least two slots, none dominant, several spending real size, net
// inflow well above the selling in the same few slots. This bot buys
// only that shape, on young coins lifted off their create price but
// not yet run away, with real SOL already sitting in the curve.
//
// The main defence is in the fill, not the signal. Buy slippage is
// kept tight, so when the harness latency lets a dump or a runaway
// pump move the price before our order lands in a later slot, the
// order rejects instead of chasing the top. Confirming adds happen
// only into strength. Exits, measured net of the exit fee: an early
// take-profit, a wide stop (crowd coins dip hard before recovering,
// so the time stop is what really bounds a dead position), trailing
// giveback once a peak is banked, the time stop itself, or the
// creator selling while we hold. A failed sell is retried on the next
// batch. One round trip per coin, never a re-entry.
//
// Guardrails for the final window: at least 20 coins round-tripped at
// 0.01 SOL or more, drawdown at most 50%, net PnL above zero to be
// paid. The final window is 6 hours while the dev window runs much
// longer, so a strict crowd filter that clears 20 coins easily on dev
// can still fall short in the final. Pacing therefore watches filled
// coins (not merely attempted ones, since tight slippage rejects
// many orders) against elapsed slots and relaxes the buyer and net
// inflow thresholds in tiers when the book is behind the pace needed
// to clear 20 coins with room to spare. The tiers only bite when the
// window is quiet; in an active window the strict thresholds stand.
// A fixed late lock on new entries was graded and rejected: the final
// window's slot rate is not known closely enough to place one safely.
//
// Determinism: the hello/batch/orders/slot stream is the only input.
// No clock, no randomness, no environment. Candidate ranking breaks
// ties by mint string, so two runs emit byte-identical orders.
//
// ------------------------------------------------------------------
// Why the signal is shaped this way (design notes, Dec 21 round)
// ------------------------------------------------------------------
// A bonding-curve launch gives almost no fundamental information, so
// the only observable that can separate a coin with follow-through
// from a coin that dies in its first minute is the structure of the
// early order flow itself. Three shapes show up repeatedly:
//   1. A single large buyer (often the creator's other wallet, or a
//      bundle landing in one slot) lifts the curve, retail chases the
//      green candle, and the large buyer sells into that chase. The
//      gross inflow looks impressive; the breadth is one wallet.
//   2. A wash pattern: the same few wallets buy and sell each other
//      to fake volume. Gross buys and gross sells are both large and
//      roughly cancel, so net inflow stays small even though the
//      tape looks busy.
//   3. A dispersed crowd: many unrelated wallets, arriving over
//      several slots, each spending a meaningful but not dominant
//      amount, with sells clearly smaller than buys. Nobody in that
//      picture can single-handedly dump the coin back to the create
//      price, and the buying is still arriving when we enter.
// Only shape 3 is bought here. Each crowd statistic in the entry
// scan exists to veto one of the other two shapes: the distinct
// buyer count and the two-slot minimum veto bundles, the top-one
// and top-two concentration caps veto the single-whale shape, the
// sell-ratio cap and the net-inflow floor veto wash volume, and
// the big-buyer count insists that at least a few participants
// committed real size rather than dust-sized lottery tickets.
// The price-ratio band then keeps us out of both dead launches
// (never lifted off the create price) and vertical ones (already
// up many multiples, where the remaining upside is mostly other
// people's exit liquidity). The reserve band does similar work in
// absolute terms: below the floor the curve is so thin that our
// own order is the market, above the ceiling the easy part of the
// move has usually already been paid to earlier buyers.

import { runBot, type OrderInput } from './vendor/makefun-bot.ts';

// Every tunable in one table; the variants graded while tuning this
// bot differ only in these numbers, never in code shape.
const P = {
  lookback: 6, // slots of flow the crowd signal is measured over
  buyersMin: 7, // distinct non-creator buyers inside the lookback;
  // loosened from 8 for this round: the 6-hour final needs the entry
  // rate, and on dev 7 buyers / 4 SOL matched 8 / 5.5 on PnL while
  // trading about 15% more coins
  buySlotsMin: 2, // distinct slots with buys; one slot means a bundle
  netMinSol: 4, // net non-creator inflow inside the lookback, SOL
  top1Max: 0.35, // biggest buyer's share of gross non-creator buying
  top2Max: 0.55, // two biggest buyers' combined share of gross buying
  bigBuyersMin: 3, // buyers spending at least bigBuySol each
  bigBuySol: 0.1, // what counts as a real-size buyer, SOL
  sellRatioMax: 0.35, // gross sells over gross buys in the lookback
  ratioLo: 1.25, // spot price vs create price, lower bound
  ratioHi: 8, // spot price vs create price, upper bound, no late chase
  ageMax: 400, // only coins this young, in slots since create
  reserveLoSol: 5, // real SOL reserve floor at entry
  reserveHiSol: 90, // real SOL reserve ceiling at entry
  devBuyCapSol: 2.5, // creator buying in the create slot above this: skip
  stakeSol: 0.4, // first buy target; the harness reserve cap may bind
  addSol: 0.4, // confirming add target
  addsMax: 3, // confirming adds, each only into strength; the per-coin
  // cap below still binds, a third add only tops up a partial fill
  coinCapSol: 1.0, // hard per-coin spend cap including adds
  orderMinSol: 0.02, // skip dust orders; the guardrail floor is 0.01
  addAfter: 8, // earliest add, slots after the first buy decision
  addGainMin: 0.02, // add only if the net mark is this far above cost
  takeProfit: 0.08, // exit at this net gain vs cost; bank it early
  stopLoss: 0.45, // wide stop; the time stop does most of this work
  trailArm: 0.14, // trailing exit arms once peak net gain reaches this
  trailGive: 0.09, // exit if net gain falls this far under the peak
  holdMax: 220, // time stop, slots after the first buy decision
  creatorSellSol: 0.05, // creator sell at least this size while held: exit
  buySlipBps: 40, // tight: a fill that would chase a moved price
  // rejects instead of filling at the top
  // Pacing tiers: [elapsed slots, filled coins wanted by then,
  // relaxed buyers, relaxed net inflow]. The last tier that applies
  // wins. Elapsed slots are counted from the first batch seen.
  pace1After: 8000,
  pace1Coins: 5,
  pace1Buyers: 7,
  pace1NetSol: 4,
  pace2After: 25000,
  pace2Coins: 10,
  pace2Buyers: 6,
  pace2NetSol: 2.5,
  pace3After: 50000,
  pace3Coins: 16,
  pace3Buyers: 5,
  pace3NetSol: 2,
  lateLockSlots: 0, // no new entries this far into the window;
  // 0 disables. A lock at 99000 slots was graded and rejected: the
  // slot rate of the final window is not known closely enough, so a
  // fixed lock risks cutting a real tail of trading to insure
  // against one position opened in the last minutes
};

// ------------------------------------------------------------------
// Pacing, exits, and what can still go wrong
// ------------------------------------------------------------------
// Pacing exists because two different failure modes pull the entry
// thresholds in opposite directions. Tight thresholds protect the
// average trade: every relaxation admits coins whose crowd is
// thinner, more concentrated, or less net-positive, and those coins
// historically round-trip worse. But the payout guardrail is not
// only about average quality -- a final window that ends with fewer
// than twenty filled coins pays nothing no matter how good the
// trades were. The dev window is long enough that this never binds
// there, which makes it easy to tune a bot that is excellent on dev
// and disqualified on the final. The tiers above therefore treat
// the filled-coin count as a budget that must be spent down over
// elapsed slots: while the book is ahead of pace, nothing changes;
// once it falls behind, buyer and net-inflow requirements step
// down in stages, cheapest relaxation first. Keying the tiers to
// filled coins rather than attempted orders matters because the
// tight buy slippage deliberately rejects a large share of entries
// -- counting attempts would tell us we were on pace while the
// guardrail counter barely moved.
//
// Exits are deliberately asymmetric with entries. Entry is picky
// and slow to convince; exit is mechanical and quick. The early
// take-profit banks a modest net gain instead of hoping a meme
// coin becomes a runner, because the replay's latency means the
// price we see is never quite the price we get. The stop is wide
// on purpose: crowd coins routinely dip hard in their first slots
// as early buyers take profit, and a tight stop converts those
// ordinary dips into realised losses just before recoveries. What
// actually bounds a dead position is the time stop, which caps how
// long capital and a scarce position slot stay trapped in a coin
// whose crowd has gone home. The trailing exit only arms after a
// real peak, so it protects banked gains without strangling young
// positions, and a creator sell of any real size overrides
// everything: once the person who made the coin is leaving, the
// crowd thesis is broken regardless of the current mark.
//
// Residual risks worth naming. First, threshold tuning on one dev
// window can overfit its particular launch mix; the defence used
// here was to prefer parameter values on flat regions (neighbouring
// settings grading similarly) over sharp local optima. Second, the
// final window may simply contain fewer qualifying crowds than dev
// did, in which case pacing trades some average quality for
// guardrail eligibility -- the right trade when the alternative is
// a zero payout, but a real cost. Third, tight slippage can reject
// entries in fast markets exactly when momentum is strongest, so
// realised fills skew toward calmer coins than the signal selected.
// None of these is fixable inside one round; they are recorded so
// the next round's tuning starts from the failure modes, not from
// the headline number alone.

const SOL = 1_000_000_000;
const EXIT_FEE_KEEP = 0.9875; // about 1.25% curve fee kept on the way out

interface Print {
  slot: number;
  who: string;
  buy: boolean;
  sol: number;
}

interface Launch {
  creator: string;
  born: number; // create slot; far in the past if first seen via a trade
  p0: number; // virtual quote per virtual token at create, 0 if unknown
  tape: Print[];
  devBuySol: number; // creator buying inside the create slot
  devSoldSlot: number; // first qualifying creator sell slot, -1 if none
}

interface Book {
  since: number; // slot of the first buy decision
  spentSol: number;
  adds: number;
  peak: number; // best net gain seen while held
  leaving: boolean;
}

const launches = new Map<string, Launch>();
const book = new Map<string, Book>();
const everTraded = new Set<string>();
const filledCoins = new Set<string>(); // coins a buy actually filled on
const sellInFlight = new Set<string>();
let firstSlot = -1;

function spot(vq: bigint, vt: bigint): number {
  return vt === 0n ? 0 : Number(vq) / Number(vt);
}

await runBot({
  onBatch(state, batch) {
    const slot = batch.slot;
    if (firstSlot < 0) firstSlot = slot;
    const elapsed = slot - firstSlot;
    const touched = new Set<string>();

    // Fold this batch into per-coin flow history.
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        launches.set(e.mint, {
          creator: e.creator,
          born: e.slot,
          p0: spot(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves)),
          tape: [],
          devBuySol: 0,
          devSoldSlot: -1,
        });
      } else if (e.event === 'TradeEvent') {
        let coin = launches.get(e.mint);
        if (!coin) {
          // First seen through a trade: no create baseline, so the coin
          // can be tracked for exits but never qualifies for entry.
          coin = { creator: e.creator, born: -1_000_000, p0: 0, tape: [], devBuySol: 0, devSoldSlot: -1 };
          launches.set(e.mint, coin);
        }
        const sol = Number(BigInt(e.quote_amount)) / SOL;
        coin.tape.push({ slot: e.slot, who: e.user, buy: e.is_buy, sol });
        if (e.user === coin.creator) {
          if (e.is_buy && e.slot === coin.born) coin.devBuySol += sol;
          if (!e.is_buy && sol >= P.creatorSellSol && coin.devSoldSlot < 0) {
            coin.devSoldSlot = e.slot;
          }
        }
        touched.add(e.mint);
      }
    }

    // A coin counts toward the 20-coin guardrail only once a buy has
    // actually filled, so pacing keys off positions seen, not orders
    // sent: tight slippage rejects a large share of entry orders.
    for (const mint of state.positions.keys()) filledCoins.add(mint);

    // Reconcile the book with reality. A vanished position with nothing
    // pending is finished. A sell that failed or rejected leaves the
    // position held with nothing pending, so clear the flag and let
    // the exit retry on this batch.
    for (const mint of [...book.keys()]) {
      const pending = [...state.pending.values()].filter((p) => p.order.mint === mint);
      if (!state.positions.has(mint) && pending.length === 0) {
        book.delete(mint);
        sellInFlight.delete(mint);
        continue;
      }
      if (sellInFlight.has(mint) && !pending.some((p) => p.order.side === 'sell')) {
        sellInFlight.delete(mint);
        const b = book.get(mint);
        if (b) b.leaving = false;
      }
    }

    const orders: OrderInput[] = [];
    const orderCap = state.hello.caps.max_orders_per_batch;
    const txSol = Number(state.txFeeLamports()) / SOL;
    let freeSol = Number(state.freeCashLamports()) / SOL;
    let slotsFree = state.hello.caps.max_open_positions - state.committedPositionCount();

    // Net mark gain of a held position: spot value less the exit fee,
    // against what the position cost.
    const netGain = (mint: string): number | null => {
      const pos = state.positions.get(mint);
      const curve = state.curves.get(mint);
      if (!pos || !curve || curve.complete) return null;
      const cost = Number(pos.cost_lamports) / SOL;
      if (cost <= 0) return null;
      const mark = (Number(pos.token_amount) * spot(curve.virtual_quote_reserves, curve.virtual_token_reserves)) / SOL;
      return (mark * EXIT_FEE_KEEP) / cost - 1;
    };

    // Exits first: a freed position slot is worth more than a new entry.
    for (const [mint, pos] of state.positions) {
      if (orders.length >= orderCap) break;
      if (sellInFlight.has(mint)) continue;
      const b = book.get(mint);
      const gain = netGain(mint);
      if (!b || gain === null) continue;
      if (gain > b.peak) b.peak = gain;
      const coin = launches.get(mint);
      const devDumped = coin !== undefined && coin.devSoldSlot >= b.since;
      const leave =
        gain >= P.takeProfit ||
        gain <= -P.stopLoss ||
        (b.peak >= P.trailArm && gain <= b.peak - P.trailGive) ||
        slot - b.since >= P.holdMax ||
        devDumped;
      if (!leave) continue;
      orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      sellInFlight.add(mint);
      b.leaving = true;
      freeSol -= txSol;
    }

    // Confirming adds: only into strength, capped per coin, and never
    // while an exit for the same coin is already on its way. No adds
    // past the late lock either: topping up at the end of the window
    // only adds exposure that may not get an exit batch.
    const lateLocked = P.lateLockSlots > 0 && elapsed >= P.lateLockSlots;
    for (const [mint] of state.positions) {
      if (orders.length >= orderCap || lateLocked) break;
      const b = book.get(mint);
      if (!b || b.leaving || sellInFlight.has(mint)) continue;
      if (b.adds >= P.addsMax || slot - b.since < P.addAfter) continue;
      if (b.spentSol >= P.coinCapSol) continue;
      const gain = netGain(mint);
      if (gain === null || gain < P.addGainMin) continue;
      const capSol = Number(state.maxBuyLamports(mint)) / SOL;
      const want = Math.min(P.addSol, P.coinCapSol - b.spentSol, capSol, freeSol - txSol);
      if (want < P.orderMinSol) continue;
      orders.push({
        side: 'buy',
        mint,
        quote_lamports: BigInt(Math.floor(want * SOL)),
        max_slippage_bps: P.buySlipBps,
      });
      b.adds += 1;
      b.spentSol += want;
      freeSol -= want + txSol;
    }

    // Entries: only coins touched by this batch can newly qualify, so
    // the scan stays proportional to the batch, not to every launch.
    if (slotsFree > 0 && !lateLocked) {
      // Pacing tiers, last applicable wins: relax only as far as the
      // filled-coin count says the 20-coin minimum needs.
      let buyersNeed = P.buyersMin;
      let netNeed = P.netMinSol;
      if (elapsed >= P.pace1After && filledCoins.size < P.pace1Coins) {
        buyersNeed = P.pace1Buyers;
        netNeed = P.pace1NetSol;
      }
      if (elapsed >= P.pace2After && filledCoins.size < P.pace2Coins) {
        buyersNeed = P.pace2Buyers;
        netNeed = P.pace2NetSol;
      }
      if (elapsed >= P.pace3After && filledCoins.size < P.pace3Coins) {
        buyersNeed = P.pace3Buyers;
        netNeed = P.pace3NetSol;
      }
      const candidates: { mint: string; net: number }[] = [];
      for (const mint of touched) {
        if (everTraded.has(mint) || book.has(mint) || state.positions.has(mint)) continue;
        const coin = launches.get(mint);
        const curve = state.curves.get(mint);
        if (!coin || !curve || curve.complete || coin.p0 <= 0) continue;
        const age = slot - coin.born;
        if (age < 0 || age > P.ageMax) continue;
        if (coin.devSoldSlot >= coin.born) continue; // creator already sold
        if (coin.devBuySol > P.devBuyCapSol) continue; // stuffed create slot
        const reserve = Number(curve.real_quote_reserves) / SOL;
        if (reserve < P.reserveLoSol || reserve > P.reserveHiSol) continue;
        const ratio = spot(curve.virtual_quote_reserves, curve.virtual_token_reserves) / coin.p0;
        if (ratio < P.ratioLo || ratio > P.ratioHi) continue;

        // Crowd statistics over the lookback window, creator excluded.
        // The tape keeps a little slack past the window so pruning here
        // never drops a print a later batch still needs to see expire.
        const since = slot - P.lookback;
        coin.tape = coin.tape.filter((f) => f.slot > since - 64);
        const byBuyer = new Map<string, number>();
        const buySlots = new Set<number>();
        let grossBuy = 0;
        let grossSell = 0;
        for (const f of coin.tape) {
          if (f.slot <= since || f.who === coin.creator) continue;
          if (f.buy) {
            grossBuy += f.sol;
            byBuyer.set(f.who, (byBuyer.get(f.who) ?? 0) + f.sol);
            buySlots.add(f.slot);
          } else {
            grossSell += f.sol;
          }
        }
        if (buySlots.size < P.buySlotsMin) continue;
        const net = grossBuy - grossSell;
        if (net < netNeed) continue;
        if (byBuyer.size < buyersNeed) continue;
        if (grossBuy <= 0 || grossSell / grossBuy > P.sellRatioMax) continue;
        const sizes = [...byBuyer.values()].sort((a, b2) => b2 - a);
        if (sizes[0] / grossBuy > P.top1Max) continue;
        if ((sizes[0] + (sizes[1] ?? 0)) / grossBuy > P.top2Max) continue;
        let big = 0;
        for (const s of sizes) if (s >= P.bigBuySol) big += 1;
        if (big < P.bigBuyersMin) continue;
        candidates.push({ mint, net });
      }

      // The strongest crowd wins a scarce position slot; the mint
      // string breaks ties so the choice is identical on every run.
      candidates.sort((a, b) => b.net - a.net || (a.mint < b.mint ? -1 : 1));

      for (const { mint } of candidates) {
        if (orders.length >= orderCap || slotsFree <= 0) break;
        const capSol = Number(state.maxBuyLamports(mint)) / SOL;
        const want = Math.min(P.stakeSol, P.coinCapSol, capSol, freeSol - txSol);
        if (want < P.orderMinSol) continue;
        orders.push({
          side: 'buy',
          mint,
          quote_lamports: BigInt(Math.floor(want * SOL)),
          max_slippage_bps: P.buySlipBps,
        });
        everTraded.add(mint);
        book.set(mint, { since: slot, spentSol: want, adds: 0, peak: 0, leaving: false });
        freeSol -= want + txSol;
        slotsFree -= 1;
      }
    }

    return orders;
  },
});
