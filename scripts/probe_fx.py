import urllib.request, json
for u in ["https://m.stock.naver.com/front-api/marketIndex/productDetail?category=exchange&reutersCode=FX_USDKRW",
          "https://m.stock.naver.com/front-api/marketIndex/exchange/FX_USDKRW/info",
          "https://api.stock.naver.com/marketindex/exchange/FX_USDKRW/basic"]:
    try: d=json.loads(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"Mozilla/5.0"}),timeout=20).read())
    except Exception as e: print("ERR",u,e); continue
    def walk(o,p=""):
        if isinstance(o,dict):
            for k,v in o.items(): walk(v,p+"."+k)
        elif isinstance(o,list):
            for i,x in enumerate(o[:12]): walk(x,p+f"[{i}]")
        else:
            if not any(w in p.lower() for w in ("url","chart","stockexchangetype","fluct")): print("P",p,"=",str(o)[:60])
    print("URL",u); walk(d)
