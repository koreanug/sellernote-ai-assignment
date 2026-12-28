import urllib.request
U=["https://finance.naver.com/marketindex/exchangeList.naver",
"https://finance.naver.com/marketindex/",
"https://m.stock.naver.com/front-api/v1/marketIndex/prices?category=exchange&reutersCode=FX_USDKRW&page=1&pageSize=1",
"https://m.stock.naver.com/front-api/marketIndex/productDetail?category=exchange&reutersCode=FX_USDKRW",
"https://api.stock.naver.com/marketindex/exchange/FX_USDKRW",
"https://m.stock.naver.com/front-api/marketIndex/exchange/new",
"https://api.stock.naver.com/marketindex/majors/part1",
"https://m.stock.naver.com/marketindex/exchange/FX_USDKRW"]
for u in U:
    try:
        r=urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"Mozilla/5.0","Referer":"https://m.stock.naver.com/"}),timeout=20)
        b=r.read()[:900]
        print("OK",r.status,u); print(b.decode('utf-8','ignore').replace('\n',' ')[:900]); print('---')
    except Exception as e: print("ERR",u,e); print('---')
