import urllib.request, json
for c in ["USD","JPY"]:
    u=f"https://api.stock.naver.com/marketindex/exchange/FX_{c}KRW"
    d=json.loads(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"Mozilla/5.0"}),timeout=20).read())
    def walk(o,p=""):
        if isinstance(o,dict):
            for k,v in o.items(): walk(v,p+"."+k)
        elif isinstance(o,list):
            if o: walk(o[0],p+"[0]")
        else:
            if "url" not in p.lower() and "chart" not in p.lower(): print(c,p,"=",str(o)[:60])
    walk(d)
