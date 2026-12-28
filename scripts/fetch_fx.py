"""하나은행 고시환율(네이버 금융 환전 고시 환율)을 받아 fx/hana.json으로 저장합니다.
GitHub Actions에서 평일 영업시간에 1시간마다 실행됩니다."""
import json, re, sys, urllib.request
from datetime import datetime, timezone, timedelta

LIST_URL = "https://finance.naver.com/marketindex/exchangeList.naver"
MAIN_URL = "https://finance.naver.com/marketindex/"
WANT = ["USD", "EUR", "JPY", "CNY", "HKD", "TWD", "SGD", "VND", "THB", "GBP"]
UA = {"User-Agent": "Mozilla/5.0 (rate-sheet bot; daily FX reference)"}

def get(url):
    req = urllib.request.Request(url, headers=UA)
    raw = urllib.request.urlopen(req, timeout=20).read()
    for enc in ("euc-kr", "cp949", "utf-8"):
        try: return raw.decode(enc)
        except UnicodeDecodeError: pass
    return raw.decode("utf-8", "ignore")

def num(s):
    s = re.sub(r"<[^>]+>", "", s).replace(",", "").strip()
    try: return float(s)
    except ValueError: return None

html = get(LIST_URL)
rates = {}
for row in re.findall(r"<tr[^>]*>(.*?)</tr>", html, re.S):
    m = re.search(r"marketindexCd=FX_([A-Z]{3})KRW", row)
    if not m: continue
    cur = m.group(1)
    if cur not in WANT: continue
    tds = [num(x) for x in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)[1:]]
    if len(tds) < 5 or tds[0] is None: continue
    per = 100 if re.search(r"100", re.sub(r"<[^>]+>", "", re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)[0])) else 1
    keys = ["base", "cashBuy", "cashSell", "tts", "ttb"]
    rates[cur] = {k: round(v / per, 4) for k, v in zip(keys, tds) if v is not None}
    rates[cur]["unit"] = 1

if "USD" not in rates:
    sys.exit("환율 표를 읽지 못했습니다: 네이버 페이지 구조를 확인하세요.")

kst = datetime.now(timezone(timedelta(hours=9)))
updated = kst.strftime("%Y-%m-%d %H:%M") + " 조회"
try:
    main = get(MAIN_URL)
    m = re.search(r"(\d{4}\.\d{2}\.\d{2}\s+\d{2}:\d{2}).{0,80}?하나은행", main, re.S) or re.search(r"하나은행.{0,200}?(\d{4}\.\d{2}\.\d{2}\s+\d{2}:\d{2})", main, re.S)
    if m: updated = m.group(1).replace(".", "-") + " 고시"
except Exception:
    pass

out = {"source": "하나은행 고시환율 (네이버 금융)", "updated": updated, "fetchedAt": kst.isoformat(timespec="minutes"), "rates": rates}
json.dump(out, open("fx/hana.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False)[:400])
