"""하나은행 고시환율(매매기준율)을 네이버페이 증권에서 받아 fx/hana.json으로 저장합니다.
GitHub Actions에서 평일 09~18시(한국시간) 1시간마다 실행됩니다."""
import json, sys, urllib.request
from datetime import datetime, timezone, timedelta

API = "https://api.stock.naver.com/marketindex/exchange/FX_{}KRW"
WANT = ["USD", "EUR", "JPY", "CNY", "HKD", "TWD", "SGD", "THB", "VND", "GBP"]

rates, latest, rounds = {}, "", {}
for c in WANT:
    try:
        req = urllib.request.Request(API.format(c), headers={"User-Agent": "Mozilla/5.0"})
        info = json.loads(urllib.request.urlopen(req, timeout=20).read())["exchangeInfo"]
        if info.get("stockExchangeType", {}).get("code") != "HANA":
            continue
        per = 100 if "100" in (info.get("fullName") or "") else 1
        rates[c] = {"base": round(float(info["calcPrice"]) / per, 4)}
        t = info.get("localTradedAt", "")
        if t > latest: latest, rounds = t, info.get("degreeCount")
    except Exception as e:
        print("skip", c, e)

if "USD" not in rates:
    sys.exit("USD 환율을 받지 못했습니다.")

kst = timezone(timedelta(hours=9))
upd = datetime.fromisoformat(latest).astimezone(kst).strftime("%Y-%m-%d %H:%M") if latest else datetime.now(kst).strftime("%Y-%m-%d %H:%M")
out = {"source": "하나은행 고시환율 매매기준율 (네이버페이 증권)", "updated": f"{upd} 고시 ({rounds}회차)", "rates": rates}
json.dump(out, open("fx/hana.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False))
