# TruckBroker.io KPI Engine

Owner: Stanley Cooper (COO). Data: Ike Navarro. Workbook: `TruckBroker-KPI-Engine.xlsx`
(built by `build_kpi_workbook.py`, also uploaded to Google Sheets).

**How to read the targets.** Every KPI has a **Floor** (minimum acceptable), a **Target** (where we
plan to be), a **Stretch** (great), and a **Hard limit** for "lower is better" metrics. Status:
GREEN at or better than Target, YELLOW between Floor and Target, RED worse than Floor / past the
hard limit. These are **starting assumptions for a new dry-van brokerage**, based on public 2026
market reports (DAT dry-van linehaul ran roughly $2.00–$2.40/mi in 2026; brokers commonly
report ~10–15% gross margin). Re-baseline after the first 50 loads using our own data.

## 1. Profit (the scoreboard)
| KPI | Formula | Floor | Target | Stretch / Limit | Cadence | If RED |
|---|---|---|---|---|---|---|
| Gross margin % (per load) | (Shipper rate − Carrier cost) ÷ Shipper rate | 10% | 15% | 20%+ | Every load | Ike reprices lane; Stanley approves any load under floor |
| Gross margin $ (per load) | Shipper rate − Carrier cost | $150 | $250 | $400+ | Every load | Skip loads under $100 unless strategic |
| Margin per mile | GM$ ÷ loaded miles | $0.20 | $0.35 | $0.50 | Every load | Raise lane floor |
| Weekly GM$ | Sum of GM$ for loads delivered in week | Ramp table | Ramp table | — | Weekly | Sales + pricing review |
| Blended GM% (weekly) | Weekly GM$ ÷ weekly revenue | 12% | 15% | 18% | Weekly | Lane-by-lane review |
| Sub-floor loads | Loads with GM% < 10% ÷ all loads | — | ≤ 5% | Limit 10% | Weekly | Stop quoting that lane at that price |
| Accessorial capture | Accessorials billed ÷ accessorials paid to carriers | 95% | 100% | 105% | Weekly | Fix rate con + invoice template |

**Load-count ramp (starting assumption):** Month 1: 5–10 loads total. Month 2: 5/week. Month 3:
10/week. Month 6: 25/week. Month 12: 50/week. Weekly GM$ target = loads × $250.

**Pricing guardrails (in the Load Calculator tab):**
- Minimum shipper quote = Expected carrier cost ÷ (1 − Target GM%).
- Maximum carrier pay = Shipper rate × (1 − Floor GM%). Never offer above this without approval.
- Start carrier negotiation at the market low; walk to max only if time-to-cover is at risk.

## 2. Sales (Cal)
| KPI | Floor | Target | Stretch | Cadence |
|---|---|---|---|---|
| Outbound dials / rep / day | 60 | 100 | 150 | Daily |
| Live conversations / day | 6 | 12 | 20 | Daily |
| Quotes sent / day | 2 | 5 | 10 | Daily |
| Quote → win rate | 10% | 20% | 30% | Weekly |
| New shippers (first load) / month | 1 | 3 | 5 | Monthly |
| Pipeline coverage (pipeline GM$ ÷ next-month GM$ goal) | 2x | 3x | 4x | Weekly |
| Top customer share of GM$ | — | ≤ 30% | Limit 40% | Monthly |
| Shipper retention (shipped this month and last) | 70% | 85% | 95% | Monthly |
| Quote turnaround | Limit 60 min | 15 min | 5 min | Every quote |

## 3. Operations (Rosa)
| KPI | Floor | Target | Stretch / Limit | Cadence |
|---|---|---|---|---|
| Time to cover (booked → carrier assigned) | Limit 4 h | 2 h | 30 min | Every load |
| On-time pickup % | 90% | 95% | 98% | Weekly |
| On-time delivery % | 90% | 95% | 98% | Weekly |
| Tracking compliance (live tracking whole trip) | 85% | 95% | 100% | Weekly |
| Fall-off rate (carrier cancels after booking) | Limit 5% | ≤ 2% | 0% | Weekly |
| POD received within 24 h | 85% | 95% | 100% | Weekly |
| Claims ratio (claims ÷ loads) | Limit 1% | ≤ 0.5% | 0% | Monthly |
| Touches per load (manual steps) | Limit 25 | 15 | 10 | Monthly |
| Detention / TONU incidents billed to shipper | 80% | 100% | — | Monthly |

## 4. Carrier vetting (Marcus) — every item must pass before a tender
| Check | Pass rule |
|---|---|
| Operating authority | ACTIVE common/contract authority on FMCSA; no pending revocation |
| Authority age | ≥ 90 days (≥ 180 days for high-value or theft-prone freight) |
| Insurance | Auto liability ≥ $1,000,000 and cargo ≥ $100,000, certificate from the agent, broker named as certificate holder |
| Safety rating | Not "Unsatisfactory"; "Conditional" needs Stanley's approval |
| Out-of-service rates | Vehicle OOS ≤ national average (about 22%), driver OOS ≤ about 6% (check current FMCSA averages) |
| Identity match | Phone, email domain, and address match FMCSA registration; no recent unexplained contact changes |
| Payee match | Pay-to entity is the carrier or its known factor, verified by a call to the number on FMCSA |
| Signed broker-carrier agreement | On file, with a no-rebrokering clause |
| W-9 | On file |

Carrier scorecard KPIs: repeat-carrier % (target ≥ 50% of loads to carriers we've used before),
carrier on-time %, carrier fall-offs, carrier claims, carriers onboarded per week (target 5+ in
month 1, focused on our lanes).

## 5. Finance (Linda)
| KPI | Floor | Target | Stretch / Limit | Cadence |
|---|---|---|---|---|
| Invoice sent after POD | Limit 48 h | 24 h | Same day | Every load |
| Days sales outstanding (shipper pays us) | Limit 45 | ≤ 30 | ≤ 21 | Weekly |
| Days to pay carriers (standard terms) | — | 30 | Quickpay 1–3 days for a fee | Weekly |
| Cash-conversion gap (DSO − days to pay carriers) | Limit +20 days | ≤ +5 | ≤ 0 | Weekly |
| Bad-debt % of revenue | Limit 1% | ≤ 0.25% | 0% | Monthly |
| Factoring / financing cost % of revenue | Limit 3% | ≤ 2% | 0% | Monthly |
| Opex vs budget | Limit +10% | ±5% | Under budget | Monthly |
| Cash runway (cash ÷ monthly burn) | 3 months | 6 months | 12 months | Monthly |
| Breakeven loads / month | Monthly fixed costs ÷ average GM$ per load | — | — | Monthly |

New-shipper rule: credit check and approved credit limit before the first load.

## 6. Marketing (Dev)
| KPI | Floor | Target | Stretch | Cadence |
|---|---|---|---|---|
| Shipper leads / month | 20 | 50 | 100 | Monthly |
| Carrier sign-ups / month | 10 | 25 | 50 | Monthly |
| Cost per shipper lead | Limit $150 | $75 | $40 | Monthly |
| Lead → discovery call % | 10% | 20% | 30% | Monthly |
| Cold email reply rate | 2% | 5% | 8% | Weekly |
| Landing page conversion % | 2% | 5% | 10% | Weekly |

## 7. Support (Tina)
| KPI | Floor | Target | Stretch / Limit | Cadence |
|---|---|---|---|---|
| First response (business hours) | Limit 60 min | 15 min | 5 min | Daily |
| Time to resolution | Limit 24 h | 4 h | 1 h | Weekly |
| CSAT (1–5) | 4.0 | 4.5 | 4.8 | Monthly |
| Repeat-issue rate | Limit 15% | ≤ 5% | 0% | Monthly |

## 8. HR & Training (Grace)
| KPI | Floor | Target | Stretch | Cadence |
|---|---|---|---|---|
| Training modules completed on time | 80% | 100% | — | Weekly |
| Time to first booked load (new rep) | Limit 45 days | 30 days | 14 days | Per hire |
| Quota attainment (reps at ≥ 100%) | 50% | 70% | 85% | Monthly |
| 90-day retention | 70% | 90% | 100% | Quarterly |

## 9. Market signals (Ike's scans; inputs, not goals)
National and lane spot rates (van/reefer/flatbed), load-to-truck ratio, tender rejection rate,
diesel average (EIA weekly, Mondays), weather and closures on active lanes, cargo-theft alerts,
regulatory changes. How to use them:
- **Load-to-truck rising fast** → carriers gain pricing power: quote higher, lock carriers early.
- **Load-to-truck falling** → capacity is loose: buy lower, protect shipper relationships.
- **Diesel up > 10¢/gal week over week** → refresh fuel surcharge tables and open quotes.
- **Spot above contract** → contract freight gets squeezed; push shippers toward spot/mini-bids
  on volatile lanes.
