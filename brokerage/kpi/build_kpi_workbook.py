"""Build the TruckBroker.io KPI Engine workbook.

Usage: python3 build_kpi_workbook.py [output.xlsx]

All numbers are starting assumptions (see KPI-ENGINE.md). Formulas are kept to functions that
work in both Excel and Google Sheets. Example rows are marked EXAMPLE; delete them once real
loads exist.
"""
import datetime
import sys
from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

OUT = sys.argv[1] if len(sys.argv) > 1 else "TruckBroker-KPI-Engine.xlsx"

HEAD = PatternFill("solid", fgColor="1F2937")
INPUT = PatternFill("solid", fgColor="FEF3C7")
GREEN = PatternFill("solid", fgColor="D1FAE5")
YELLOW = PatternFill("solid", fgColor="FEF9C3")
RED = PatternFill("solid", fgColor="FEE2E2")
WHITE_BOLD = Font(bold=True, color="FFFFFF")
BOLD = Font(bold=True)
LOG_ROWS = 500  # Load_Log capacity

wb = Workbook()


def header(ws, row, cols):
    for i, c in enumerate(cols, 1):
        cell = ws.cell(row=row, column=i, value=c)
        cell.fill, cell.font = HEAD, WHITE_BOLD
        cell.alignment = Alignment(wrap_text=True, vertical="center")


def widths(ws, ws_widths):
    for i, w in enumerate(ws_widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w


def status_colors(ws, rng):
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"GREEN"'], fill=GREEN))
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"YELLOW"'], fill=YELLOW))
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"RED"'], fill=RED))


# ---------------------------------------------------------------- README
ws = wb.active
ws.title = "README"
lines = [
    ("TruckBroker.io KPI Engine", BOLD),
    ("Owner: Stanley Cooper (COO). Data: Ike Navarro (Pricing). Definitions: brokerage/kpi/KPI-ENGINE.md", None),
    ("", None),
    ("Tabs", BOLD),
    ("Settings: margin floors/targets and fixed costs. Yellow cells are inputs.", None),
    ("Load_Calculator: price one load. Shows min quote, max carrier pay, margin and a GO / NO-GO.", None),
    ("Load_Log: one row per load. Margin, RPM, on-time and status calculate automatically.", None),
    ("Dashboard: live totals from Load_Log vs targets, color coded GREEN / YELLOW / RED.", None),
    ("KPI_Targets: every KPI with floor, target, stretch, owner, cadence and the action when red.", None),
    ("Lane_Scan: market rates per lane from the daily scan, with our quote floor per lane.", None),
    ("Carrier_Vetting: pass/fail checklist per carrier. Any FAIL = no tender.", None),
    ("Budget: startup and monthly costs, breakeven loads per month.", None),
    ("", None),
    ("Rules", BOLD),
    ("Rows marked EXAMPLE are sample data. Delete them once real loads are logged.", None),
    ("Targets are starting assumptions for a new dry-van brokerage. Re-baseline after 50 loads.", None),
    ("Never paste passwords, bank numbers or API keys in this workbook.", None),
]
for r, (text, font) in enumerate(lines, 1):
    c = ws.cell(row=r, column=1, value=text)
    if font:
        c.font = font
ws.column_dimensions["A"].width = 110

# ---------------------------------------------------------------- Settings
st = wb.create_sheet("Settings")
header(st, 1, ["Setting", "Value", "Notes"])
settings = [
    ("Floor GM %", 0.10, "Minimum acceptable gross margin per load"),
    ("Target GM %", 0.15, "Planned gross margin per load"),
    ("Stretch GM %", 0.20, "Great load"),
    ("Floor GM $ per load", 150, ""),
    ("Target GM $ per load", 250, ""),
    ("Target margin per mile", 0.35, "$ per loaded mile"),
    ("Target loads per week", 10, "Month 3 ramp target; update monthly"),
    ("On-time target %", 0.95, ""),
    ("On-time floor %", 0.90, ""),
    ("Monthly fixed costs", "=Budget!C20", "Pulled from Budget tab"),
    ("Week start (Monday)", "=TODAY()-WEEKDAY(TODAY(),3)", "Dashboard week; overwrite with a date to look back"),
]
for r, (k, v, n) in enumerate(settings, 2):
    st.cell(row=r, column=1, value=k)
    c = st.cell(row=r, column=2, value=v)
    if not (isinstance(v, str) and v.startswith("=")):
        c.fill = INPUT
    st.cell(row=r, column=3, value=n)
for r in (2, 3, 4, 9, 10):
    st.cell(row=r, column=2).number_format = "0%"
for r in (5, 6, 11):
    st.cell(row=r, column=2).number_format = "$#,##0"
st["B7"].number_format = "$0.00"
st["B12"].number_format = "yyyy-mm-dd"
widths(st, [28, 16, 60])
S_FLOOR, S_TARGET, S_STRETCH = "Settings!$B$2", "Settings!$B$3", "Settings!$B$4"
S_FLOOR_D, S_TARGET_D = "Settings!$B$5", "Settings!$B$6"

# ---------------------------------------------------------------- Load_Calculator
lc = wb.create_sheet("Load_Calculator")
header(lc, 1, ["Input / Output", "Value", "How it works"])
calc = [
    ("Lane (origin → destination)", "Chicago, IL → Atlanta, GA", "Input"),
    ("Equipment", "Dry van", "Input"),
    ("Loaded miles", 716, "Input"),
    ("Market carrier rate low ($/mi)", 2.05, "Input from Lane_Scan / load board"),
    ("Market carrier rate high ($/mi)", 2.45, "Input"),
    ("Expected carrier cost (all-in $)", "=ROUND(AVERAGE(B5:B6)*B4,0)", "Midpoint of market range × miles"),
    ("Accessorials expected (detention, lumper $)", 0, "Input"),
    ("Minimum shipper quote ($)", f"=ROUND((B7+B8)/(1-{S_FLOOR}),0)", "Hits the floor GM%"),
    ("Recommended shipper quote ($)", f"=ROUND((B7+B8)/(1-{S_TARGET}),0)", "Hits the target GM%"),
    ("Shipper rate agreed ($)", 1950, "Input: what the shipper accepted"),
    ("Maximum carrier pay ($)", f"=ROUND(B11*(1-{S_FLOOR})-B8,0)", "Never offer above this without COO approval"),
    ("Opening carrier offer ($)", "=ROUND(B5*B4,0)", "Start at market low"),
    ("Carrier rate booked ($)", 1640, "Input: what the carrier accepted"),
    ("Gross margin $", "=B11-B14-B8", ""),
    ("Gross margin %", "=IFERROR(B15/B11,0)", ""),
    ("Shipper rate per mile", "=IFERROR(B11/B4,0)", ""),
    ("Margin per mile", "=IFERROR(B15/B4,0)", ""),
    ("Decision", f'=IF(B14>B12,"NO-GO: carrier pay above max",IF(B16>={S_TARGET},"GO",IF(B16>={S_FLOOR},"GO (below target)","NO-GO: below floor")))', ""),
]
for r, (k, v, n) in enumerate(calc, 2):
    lc.cell(row=r, column=1, value=k)
    c = lc.cell(row=r, column=2, value=v)
    if n.startswith("Input"):
        c.fill = INPUT
    lc.cell(row=r, column=3, value=n)
for r in (5, 6, 17, 18):
    lc.cell(row=r, column=2).number_format = "$0.00"
for r in (7, 8, 9, 10, 11, 12, 13, 14, 15):
    lc.cell(row=r, column=2).number_format = "$#,##0"
lc["B16"].number_format = "0.0%"
lc["B19"].font = BOLD
lc.conditional_formatting.add("B19", FormulaRule(formula=['LEFT(B19,5)="NO-GO"'], fill=RED))
lc.conditional_formatting.add("B19", FormulaRule(formula=['B19="GO"'], fill=GREEN))
lc.conditional_formatting.add("B19", FormulaRule(formula=['B19="GO (below target)"'], fill=YELLOW))
widths(lc, [42, 26, 55])

# ---------------------------------------------------------------- Load_Log
ll = wb.create_sheet("Load_Log")
cols = [
    "Load #", "Week of", "Pickup date", "Shipper", "Origin", "Destination", "Equipment",
    "Loaded miles", "Shipper rate $", "Carrier", "Carrier MC", "Carrier cost $", "Accessorials billed $",
    "Accessorials paid $", "GM $", "GM %", "Shipper RPM", "Carrier RPM", "Margin / mile",
    "Picked up on time (Y/N)", "Delivered on time (Y/N)", "Fell off (Y/N)", "Claim (Y/N)",
    "POD in 24h (Y/N)", "Booked→covered (hrs)", "Status", "Notes",
]
header(ll, 1, cols)
ll.freeze_panes = "B2"
examples = [
    ("EX-001", "2026-12-14", "Acme Foods (EXAMPLE)", "Chicago, IL", "Atlanta, GA", "Dry van", 716, 1950, "Sample Carrier A", "", 1640, 0, 0, "Y", "Y", "N", "N", "Y", 1.5),
    ("EX-002", "2026-12-15", "Midwest Paper (EXAMPLE)", "Dallas, TX", "Houston, TX", "Dry van", 239, 780, "Sample Carrier B", "", 720, 75, 75, "Y", "N", "N", "N", "Y", 3.0),
    ("EX-003", "2026-12-16", "Lone Star Bev (EXAMPLE)", "Memphis, TN", "Columbus, OH", "Reefer", 573, 1700, "Sample Carrier C", "", 1430, 0, 0, "Y", "Y", "N", "N", "N", 0.75),
]
for i in range(LOG_ROWS):
    r = i + 2
    if i < len(examples):
        e = examples[i]
        vals = {1: e[0], 3: e[1], 4: e[2], 5: e[3], 6: e[4], 7: e[5], 8: e[6], 9: e[7], 10: e[8],
                11: e[9], 12: e[10], 13: e[11], 14: e[12], 20: e[13], 21: e[14], 22: e[15], 23: e[16],
                24: e[17], 25: e[18]}
        for col, v in vals.items():
            if col == 3:
                v = datetime.date.fromisoformat(v)
            ll.cell(row=r, column=col, value=v)
    ll.cell(row=r, column=2, value=f'=IF(C{r}="","",C{r}-WEEKDAY(C{r},3))')
    ll.cell(row=r, column=15, value=f'=IF(I{r}="","",I{r}+M{r}-L{r}-N{r})')
    ll.cell(row=r, column=16, value=f'=IF(OR(I{r}="",I{r}=0),"",O{r}/(I{r}+M{r}))')
    ll.cell(row=r, column=17, value=f'=IF(OR(H{r}="",H{r}=0),"",I{r}/H{r})')
    ll.cell(row=r, column=18, value=f'=IF(OR(H{r}="",H{r}=0),"",L{r}/H{r})')
    ll.cell(row=r, column=19, value=f'=IF(OR(H{r}="",H{r}=0),"",O{r}/H{r})')
    ll.cell(row=r, column=26, value=(
        f'=IF(I{r}="","",IF(V{r}="Y","RED",IF(P{r}<{S_FLOOR},"RED",'
        f'IF(OR(P{r}<{S_TARGET},U{r}="N",W{r}="Y"),"YELLOW","GREEN"))))'))
    ll.cell(row=r, column=2).number_format = "yyyy-mm-dd"
    ll.cell(row=r, column=3).number_format = "yyyy-mm-dd"
    for col in (9, 12, 13, 14, 15):
        ll.cell(row=r, column=col).number_format = "$#,##0"
    ll.cell(row=r, column=16).number_format = "0.0%"
    for col in (17, 18, 19):
        ll.cell(row=r, column=col).number_format = "$0.00"
yn = DataValidation(type="list", formula1='"Y,N"', allow_blank=True)
ll.add_data_validation(yn)
yn.add(f"T2:X{LOG_ROWS + 1}")
eq = DataValidation(type="list", formula1='"Dry van,Reefer,Flatbed,Step deck,Power only,Box truck"', allow_blank=True)
ll.add_data_validation(eq)
eq.add(f"G2:G{LOG_ROWS + 1}")
status_colors(ll, f"Z2:Z{LOG_ROWS + 1}")
widths(ll, [9, 11, 11, 22, 16, 16, 10, 9, 11, 18, 10, 11, 11, 11, 10, 8, 9, 9, 9, 9, 9, 8, 8, 8, 10, 9, 30])

# ---------------------------------------------------------------- Dashboard
db = wb.create_sheet("Dashboard", 1)
L = f"Load_Log!$A$2:$A${LOG_ROWS + 1}"
rng = lambda col: f"Load_Log!${col}$2:${col}${LOG_ROWS + 1}"  # noqa: E731
WK = rng("B")
W = "Settings!$B$12"
db["A1"] = "TruckBroker.io Dashboard"
db["A1"].font = Font(bold=True, size=14)
db["A2"] = "Week of"
db["B2"] = f"={W}"
db["B2"].number_format = "yyyy-mm-dd"
header(db, 4, ["KPI", "This week", "All time", "Floor", "Target", "Status (this week)", "Lower is better?"])
rows = [
    ("Loads delivered", f"=COUNTIFS({WK},{W},{rng('I')},\">0\")", f"=COUNTIF({rng('I')},\">0\")", "=ROUND(Settings!$B$8*0.6,0)", "=Settings!$B$8", "N", "0"),
    ("Revenue $", f"=SUMIFS({rng('I')},{WK},{W})+SUMIFS({rng('M')},{WK},{W})", f"=SUM({rng('I')})+SUM({rng('M')})", "", "", "", "$#,##0"),
    ("Gross margin $", f"=SUMIFS({rng('O')},{WK},{W})", f"=SUM({rng('O')})", f"=B5*{S_FLOOR_D}", f"=Settings!$B$8*{S_TARGET_D}", "N", "$#,##0"),
    ("Blended GM %", "=IFERROR(B7/B6,0)", "=IFERROR(C7/C6,0)", "=0.12", f"={S_TARGET}", "N", "0.0%"),
    ("Avg GM $ per load", "=IFERROR(B7/B5,0)", "=IFERROR(C7/C5,0)", f"={S_FLOOR_D}", f"={S_TARGET_D}", "N", "$#,##0"),
    ("Margin per mile", f"=IFERROR(B7/SUMIFS({rng('H')},{WK},{W}),0)", f"=IFERROR(C7/SUM({rng('H')}),0)", "=0.2", "=Settings!$B$7", "N", "$0.00"),
    ("On-time pickup %", f"=IFERROR(COUNTIFS({WK},{W},{rng('T')},\"Y\")/COUNTIFS({WK},{W},{rng('T')},\"?\"),0)", f"=IFERROR(COUNTIF({rng('T')},\"Y\")/COUNTIF({rng('T')},\"?\"),0)", "=Settings!$B$10", "=Settings!$B$9", "N", "0%"),
    ("On-time delivery %", f"=IFERROR(COUNTIFS({WK},{W},{rng('U')},\"Y\")/COUNTIFS({WK},{W},{rng('U')},\"?\"),0)", f"=IFERROR(COUNTIF({rng('U')},\"Y\")/COUNTIF({rng('U')},\"?\"),0)", "=Settings!$B$10", "=Settings!$B$9", "N", "0%"),
    ("Fall-off rate", f"=IFERROR(COUNTIFS({WK},{W},{rng('V')},\"Y\")/B5,0)", f"=IFERROR(COUNTIF({rng('V')},\"Y\")/C5,0)", "=0.05", "=0.02", "Y", "0.0%"),
    ("Claims ratio", f"=IFERROR(COUNTIFS({WK},{W},{rng('W')},\"Y\")/B5,0)", f"=IFERROR(COUNTIF({rng('W')},\"Y\")/C5,0)", "=0.01", "=0.005", "Y", "0.0%"),
    ("POD within 24h %", f"=IFERROR(COUNTIFS({WK},{W},{rng('X')},\"Y\")/B5,0)", f"=IFERROR(COUNTIF({rng('X')},\"Y\")/C5,0)", "=0.85", "=0.95", "N", "0%"),
    ("Avg hours to cover", f"=IFERROR(AVERAGEIFS({rng('Y')},{WK},{W}),0)", f"=IFERROR(AVERAGE({rng('Y')}),0)", "=4", "=2", "Y", "0.0"),
    ("Sub-floor loads %", f"=IFERROR(COUNTIFS({WK},{W},{rng('P')},\"<\"&{S_FLOOR})/B5,0)", f"=IFERROR(COUNTIF({rng('P')},\"<\"&{S_FLOOR})/C5,0)", "=0.10", "=0.05", "Y", "0.0%"),
    ("Breakeven loads / month", "", f"=IFERROR(ROUNDUP(Settings!$B$11/C9,0),0)", "", "", "", "0"),
]
for i, (name, wk, allt, flo, tgt, lower, fmt) in enumerate(rows):
    r = 5 + i
    db.cell(row=r, column=1, value=name)
    for col, v in ((2, wk), (3, allt), (4, flo), (5, tgt)):
        c = db.cell(row=r, column=col, value=v if v else None)
        c.number_format = fmt
    db.cell(row=r, column=7, value=lower)
    if lower:
        db.cell(row=r, column=6, value=(
            f'=IF(B5=0,"NO DATA",IF(G{r}="Y",IF(B{r}<=E{r},"GREEN",IF(B{r}<=D{r},"YELLOW","RED")),'
            f'IF(B{r}>=E{r},"GREEN",IF(B{r}>=D{r},"YELLOW","RED"))))'))
status_colors(db, "F5:F18")
widths(db, [26, 14, 14, 12, 12, 18, 14])

# ---------------------------------------------------------------- KPI_Targets
kt = wb.create_sheet("KPI_Targets")
header(kt, 1, ["Dept", "KPI", "Owner", "Unit", "Floor", "Target", "Stretch / Hard limit", "Direction", "Cadence", "Action when RED"])
kpis = [
    ("Profit", "Gross margin % per load", "Ike", "%", 0.10, 0.15, 0.20, "Higher", "Every load", "Reprice lane; COO approves sub-floor loads"),
    ("Profit", "Gross margin $ per load", "Ike", "$", 150, 250, 400, "Higher", "Every load", "Skip loads under $100 unless strategic"),
    ("Profit", "Margin per mile", "Ike", "$/mi", 0.20, 0.35, 0.50, "Higher", "Every load", "Raise lane floor"),
    ("Profit", "Blended GM % (week)", "Stanley", "%", 0.12, 0.15, 0.18, "Higher", "Weekly", "Lane-by-lane review"),
    ("Profit", "Sub-floor loads %", "Stanley", "%", 0.10, 0.05, 0, "Lower", "Weekly", "Stop quoting that lane at that price"),
    ("Profit", "Accessorial capture", "Rosa", "%", 0.95, 1.0, 1.05, "Higher", "Weekly", "Fix rate con and invoice template"),
    ("Sales", "Dials per rep per day", "Cal", "#", 60, 100, 150, "Higher", "Daily", "Block call time; review list quality"),
    ("Sales", "Live conversations per day", "Cal", "#", 6, 12, 20, "Higher", "Daily", "Change call windows; test openers"),
    ("Sales", "Quotes per day", "Cal", "#", 2, 5, 10, "Higher", "Daily", "Discovery script review"),
    ("Sales", "Quote → win rate", "Cal", "%", 0.10, 0.20, 0.30, "Higher", "Weekly", "Loss-reason review with Ike"),
    ("Sales", "New shippers per month", "Cal", "#", 1, 3, 5, "Higher", "Monthly", "Offer and ICP review"),
    ("Sales", "Pipeline coverage", "Cal", "x", 2, 3, 4, "Higher", "Weekly", "Add prospecting volume"),
    ("Sales", "Top customer share of GM$", "Cal", "%", 0.40, 0.30, 0.20, "Lower", "Monthly", "Diversify: 2 new shippers this month"),
    ("Sales", "Quote turnaround (min)", "Cal", "min", 60, 15, 5, "Lower", "Every quote", "Pre-price top lanes"),
    ("Ops", "Hours to cover", "Rosa", "hrs", 4, 2, 0.5, "Lower", "Every load", "Build lane carrier lists"),
    ("Ops", "On-time pickup %", "Rosa", "%", 0.90, 0.95, 0.98, "Higher", "Weekly", "Carrier scorecard review"),
    ("Ops", "On-time delivery %", "Rosa", "%", 0.90, 0.95, 0.98, "Higher", "Weekly", "Route-risk check at dispatch"),
    ("Ops", "Tracking compliance %", "Rosa", "%", 0.85, 0.95, 1.0, "Higher", "Weekly", "Tracking required in rate con"),
    ("Ops", "Fall-off rate", "Rosa", "%", 0.05, 0.02, 0, "Lower", "Weekly", "Drop carriers with 2+ fall-offs"),
    ("Ops", "POD within 24h %", "Rosa", "%", 0.85, 0.95, 1.0, "Higher", "Weekly", "Auto POD request at delivery"),
    ("Ops", "Claims ratio", "Rosa", "%", 0.01, 0.005, 0, "Lower", "Monthly", "Root cause; carrier review"),
    ("Carrier", "Vetting compliance", "Marcus", "%", 1.0, 1.0, 1.0, "Higher", "Every load", "Stop: no tender until fixed"),
    ("Carrier", "Repeat-carrier share of loads", "Marcus", "%", 0.30, 0.50, 0.70, "Higher", "Monthly", "Lane carrier outreach"),
    ("Carrier", "Carriers onboarded per week", "Marcus", "#", 3, 5, 10, "Higher", "Weekly", "Carrier recruiting campaign"),
    ("Finance", "Hours from POD to invoice", "Linda", "hrs", 48, 24, 4, "Lower", "Every load", "Automate invoice on POD"),
    ("Finance", "DSO (days)", "Linda", "days", 45, 30, 21, "Lower", "Weekly", "Collections calls; tighten terms"),
    ("Finance", "Cash-conversion gap (days)", "Linda", "days", 20, 5, 0, "Lower", "Weekly", "Factoring or terms change"),
    ("Finance", "Bad-debt % of revenue", "Linda", "%", 0.01, 0.0025, 0, "Lower", "Monthly", "Credit check every new shipper"),
    ("Finance", "Opex vs budget", "Linda", "%", 0.10, 0.05, 0, "Lower", "Monthly", "Cut or defer spend"),
    ("Finance", "Cash runway (months)", "Linda", "mo", 3, 6, 12, "Higher", "Monthly", "Freeze discretionary spend"),
    ("Marketing", "Shipper leads per month", "Dev", "#", 20, 50, 100, "Higher", "Monthly", "New lead magnet or channel"),
    ("Marketing", "Carrier sign-ups per month", "Dev", "#", 10, 25, 50, "Higher", "Monthly", "Carrier recruiting ads/posts"),
    ("Marketing", "Cost per shipper lead", "Dev", "$", 150, 75, 40, "Lower", "Monthly", "Pause worst channel"),
    ("Marketing", "Cold email reply rate", "Dev", "%", 0.02, 0.05, 0.08, "Higher", "Weekly", "Rewrite first line; re-check list"),
    ("Support", "First response (min)", "Tina", "min", 60, 15, 5, "Lower", "Daily", "Auto-acknowledge + triage rota"),
    ("Support", "Time to resolution (hrs)", "Tina", "hrs", 24, 4, 1, "Lower", "Weekly", "Escalation path review"),
    ("Support", "CSAT (1-5)", "Tina", "score", 4.0, 4.5, 4.8, "Higher", "Monthly", "Call every detractor"),
    ("HR", "Training completion on time", "Grace", "%", 0.80, 1.0, 1.0, "Higher", "Weekly", "1:1 with manager"),
    ("HR", "Days to first booked load (new rep)", "Grace", "days", 45, 30, 14, "Lower", "Per hire", "Shadowing plan"),
    ("HR", "90-day retention", "Grace", "%", 0.70, 0.90, 1.0, "Higher", "Quarterly", "Exit interview themes"),
]
for r, k in enumerate(kpis, 2):
    for c, v in enumerate(k, 1):
        cell = kt.cell(row=r, column=c, value=v)
        if c in (5, 6, 7) and k[3] == "%":
            cell.number_format = "0.0%"
kt.freeze_panes = "C2"
widths(kt, [10, 34, 9, 7, 9, 9, 12, 9, 11, 44])

# ---------------------------------------------------------------- Lane_Scan
ls = wb.create_sheet("Lane_Scan")
header(ls, 1, ["Scan date", "Origin", "Destination", "Equipment", "Miles", "Market low $/mi", "Market avg $/mi",
               "Market high $/mi", "Load-to-truck", "Trend vs last scan", "Our quote floor $/mi", "Our target quote $/mi",
               "Our realized GM% (last 5)", "Action", "Source"])
lane_ex = [("2026-12-17", "Chicago, IL", "Atlanta, GA", "Dry van", 716, 2.05, 2.25, 2.45, "", "flat", "", "", "", "", "EXAMPLE: replace with scan data")]
for i in range(200):
    r = i + 2
    if i < len(lane_ex):
        for c, v in enumerate(lane_ex[i], 1):
            ls.cell(row=r, column=c, value=v)
    ls.cell(row=r, column=11, value=f'=IF(G{r}="","",ROUND(G{r}/(1-{S_FLOOR}),2))')
    ls.cell(row=r, column=12, value=f'=IF(G{r}="","",ROUND(G{r}/(1-{S_TARGET}),2))')
    ls.cell(row=r, column=14, value=(
        f'=IF(G{r}="","",IF(J{r}="up","Quote high, lock carriers early",'
        f'IF(J{r}="down","Buy low, protect shipper pricing","Hold")))'))
    for c in (6, 7, 8, 11, 12):
        ls.cell(row=r, column=c).number_format = "$0.00"
    ls.cell(row=r, column=13).number_format = "0.0%"
trend = DataValidation(type="list", formula1='"up,flat,down"', allow_blank=True)
ls.add_data_validation(trend)
trend.add("J2:J201")
ls.freeze_panes = "D2"
widths(ls, [11, 16, 16, 10, 7, 10, 10, 10, 10, 10, 11, 11, 11, 32, 30])

# ---------------------------------------------------------------- Carrier_Vetting
cv = wb.create_sheet("Carrier_Vetting")
checks = ["Authority ACTIVE", "Authority ≥ 90 days", "Auto liability ≥ $1M", "Cargo ≥ $100K",
          "COI from agent", "Safety rating OK", "Vehicle OOS ≤ natl avg", "Driver OOS ≤ natl avg",
          "Phone/email/address match FMCSA", "Payee verified by call", "Carrier agreement signed", "W-9 on file"]
header(cv, 1, ["Carrier name", "MC #", "USDOT #", "Vetted on", "Vetted by"] + checks + ["Result", "Notes"])
res_col = 5 + len(checks) + 1
first_chk, last_chk = get_column_letter(6), get_column_letter(5 + len(checks))
for r in range(2, 302):
    cv.cell(row=r, column=res_col, value=(
        f'=IF(A{r}="","",IF(COUNTIF({first_chk}{r}:{last_chk}{r},"FAIL")>0,"FAIL - NO TENDER",'
        f'IF(COUNTIF({first_chk}{r}:{last_chk}{r},"PASS")={len(checks)},"APPROVED","INCOMPLETE")))'))
pf = DataValidation(type="list", formula1='"PASS,FAIL"', allow_blank=True)
cv.add_data_validation(pf)
pf.add(f"{first_chk}2:{last_chk}301")
rc = get_column_letter(res_col)
cv.conditional_formatting.add(f"{rc}2:{rc}301", CellIsRule(operator="equal", formula=['"APPROVED"'], fill=GREEN))
cv.conditional_formatting.add(f"{rc}2:{rc}301", CellIsRule(operator="equal", formula=['"INCOMPLETE"'], fill=YELLOW))
cv.conditional_formatting.add(f"{rc}2:{rc}301", CellIsRule(operator="equal", formula=['"FAIL - NO TENDER"'], fill=RED))
cv.conditional_formatting.add(f"{first_chk}2:{last_chk}301", CellIsRule(operator="equal", formula=['"FAIL"'], fill=RED))
cv.conditional_formatting.add(f"{first_chk}2:{last_chk}301", CellIsRule(operator="equal", formula=['"PASS"'], fill=GREEN))
cv.freeze_panes = "B2"
widths(cv, [22, 10, 10, 11, 10] + [11] * len(checks) + [18, 30])
for c in range(6, 6 + len(checks)):
    cv.cell(row=1, column=c).alignment = Alignment(wrap_text=True, vertical="center")
cv.row_dimensions[1].height = 45

# ---------------------------------------------------------------- Budget
bg = wb.create_sheet("Budget")
header(bg, 1, ["Item", "One-time (startup) $", "Monthly $", "Notes (estimates; replace with real quotes)"])
budget = [
    ("FMCSA broker authority filing fee", 300, 0, "Verify current fee in Motus"),
    ("BOC-3 process agent filing", 50, 0, "Typical $25-$100"),
    ("BMC-84 surety bond premium ($75K bond)", 0, 125, "Roughly 1-12% of $75K per year depending on credit; ~$938/yr quoted for strong credit"),
    ("Contingent cargo + general liability insurance", 0, 300, "Quote from a transportation insurance agent"),
    ("UCR registration (broker)", 0, 0, "Annual; enter when filed"),
    ("Business entity (LLC) + registered agent", 300, 0, "State dependent"),
    ("Load boards (Direct Freight, Trulos, others)", 0, 200, "Enter actual plan prices"),
    ("Carrier onboarding / fraud monitoring tool", 0, 150, "Optional; e.g. a carrier-verification service"),
    ("TMS / load management", 0, 0, "TruckBroker.io app + GHL to start"),
    ("GoHighLevel", 0, 297, "Enter actual plan"),
    ("Phone / SMS / email usage", 0, 100, ""),
    ("Credit checks (shipper)", 0, 50, ""),
    ("Accounting / bookkeeping software", 0, 50, ""),
    ("Claude / AI tools", 0, 100, "Enter actual plan"),
    ("Website and domain", 50, 20, ""),
    ("Marketing spend", 0, 300, "Start small; scale on CPL"),
    ("Professional services (CPA, attorney review of contracts)", 500, 0, ""),
    ("Contingency (10%)", "=ROUND(SUM(B2:B18)*0.1,0)", "=ROUND(SUM(C2:C18)*0.1,0)", ""),
]
for r, (k, a, m, n) in enumerate(budget, 2):
    bg.cell(row=r, column=1, value=k)
    for col, v in ((2, a), (3, m)):
        c = bg.cell(row=r, column=col, value=v)
        c.number_format = "$#,##0"
        if not (isinstance(v, str) and v.startswith("=")):
            c.fill = INPUT
    bg.cell(row=r, column=4, value=n)
bg["A20"] = "TOTAL"
bg["A20"].font = BOLD
bg["B20"] = "=SUM(B2:B19)"
bg["C20"] = "=SUM(C2:C19)"
bg["A22"] = "Breakeven loads per month at target GM$"
bg["C22"] = f"=ROUNDUP(C20/{S_TARGET_D},0)"
bg["A23"] = "Breakeven loads per month at floor GM$"
bg["C23"] = f"=ROUNDUP(C20/{S_FLOOR_D},0)"
bg["A24"] = "Recommended cash reserve (startup + 6 months opex + 2 weeks carrier pay float)"
bg["C24"] = f"=B20+C20*6+Settings!$B$8*2*1700"
for c in ("B20", "C20", "C24"):
    bg[c].number_format = "$#,##0"
    bg[c].font = BOLD
widths(bg, [58, 20, 14, 70])

wb.save(OUT)
print("wrote", OUT)
