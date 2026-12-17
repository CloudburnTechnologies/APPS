# Market Scan Cadence (Ike Navarro, Pricing & Data)

Each scan below is written so it can become a scheduled Claude task later. Scans read public
data and our own load log; they never log in to load boards, scrape them, or post loads.
Load-board data (Direct Freight, Trulos) is pulled by a human or an official API/export only.

Results go to the `Lane_Scan` tab of the KPI workbook and a short note to Stanley.

| Scan | When (Central) | Inputs | Output | Triggers |
|---|---|---|---|---|
| **Morning market scan** | Weekdays 6:30 AM | National van/reefer/flatbed spot trend (DAT/FreightWaves public posts), diesel (EIA), NWS alerts on our lanes, state 511 closures | 10-line brief + Lane_Scan rows for active lanes | Any lane moved > 5%, severe weather on an active load |
| **Active-load risk sweep** | Every 4 h while loads are in transit (6 AM–10 PM) | Load_Log rows in transit, weather, closures, check-call times | List of loads at risk with recommended shipper message | Missed check call > 1 h, ETA slip > 2 h |
| **Pre-quote check** | On demand, every quote | Lane market range, our last 5 loads on that lane, LTR signal | Min quote, target quote, max carrier pay, confidence | Realized GM% under floor on 2 of last 5 |
| **Weekly KPI review** | Mondays 7:00 AM | Dashboard + KPI_Targets | Table of every KPI, status, owner, action; PDCA item for the week | Any RED two weeks running |
| **Diesel + fuel surcharge** | Mondays 2:00 PM (after EIA weekly release) | EIA national/regional diesel | Updated fuel surcharge table, open quotes to refresh | Change > 10¢/gal |
| **Carrier re-verification** | Daily 6:00 AM | Carriers tendered in next 48 h not checked in 30 days | Re-check authority, insurance, contact changes | Any change = hold tender |
| **Weekly cash review** | Fridays 10:00 AM | AR aging, carrier payables, bank balance | Cash forecast, runway weeks, collections list | DSO > 45, runway < 3 months |
| **Monthly lane strategy** | 1st business day | All loads, lane GM%, market trend, seasonality | Lanes to grow, hold, or drop; next month's targets | Lane GM% under floor for the month |
| **Quarterly macro scan** | First week of Jan/Apr/Jul/Oct | Tender rejections, Class 8 orders, ISM, regulatory changes (FMCSA, Motus, broker rules) | Outlook memo and target re-baseline | — |

## Seasonal watch list
- **Produce season** (spring in the South, summer in the North): reefer tightens, van follows.
- **Memorial Day, July 4, Labor Day, Thanksgiving, Christmas weeks:** capacity drops, theft rises
  at unattended trailers. Avoid weekend drop-trailer staging of high-value freight.
- **CVSA Roadcheck week (usually May)** and **Operation Safe Driver (July):** capacity dips as
  carriers park trucks.
- **Hurricane season (Jun–Nov):** Gulf and Atlantic lanes; FEMA freight pulls capacity.
- **Winter:** chain laws in the Rockies and Sierra, I-80/I-90/I-70 closures, longer transit.
- **Quarter-end and peak retail (Aug–Dec):** volume spikes; pre-book carriers.

## Turning these into scheduled tasks
When Jason approves, each row becomes one scheduled Claude task whose prompt is: "You are Ike
Navarro (see brokerage/team). Run the <scan name> scan as defined in brokerage/scans/
SCAN-CADENCE.md. Write results to the Lane_Scan tab and post a summary to Stanley." Start with
the morning market scan and weekly KPI review only; add the rest once loads are moving.
