// 선적서류 교차검증
// 흐름: Invoice·Packing List·B/L 입력(텍스트 또는 PDF/이미지) → (AI 또는 규칙) 항목 구조화 → 코드로 교차검증 → (AI 또는 템플릿) 정정 요청 메일

const DOC_SCHEMA = `{"doc_type":"invoice|packing_list|bl","invoice_no":string|null,"bl_no":string|null,"shipper":string|null,"consignee":string|null,
"pol":string|null,"pod":string|null,"incoterms":string|null,"freight_term":"PREPAID|COLLECT|null","currency":string|null,
"items":[{"desc":string,"hs":string|null,"qty":number|null,"unit_price":number|null,"amount":number|null,"packages":number|null,"nw":number|null,"gw":number|null,"cbm":number|null}],
"total_amount":number|null,"total_packages":number|null,"total_nw":number|null,"total_gw":number|null,"total_cbm":number|null,"description":string|null}`;

// 규칙 기반 파서(데모 모드): "항목: 값" 형식과 "|" 구분 품목 줄을 읽음
function ruleParse(text, type) {
  const get = (re) => { const m = text.match(re); return m ? m[1].trim() : null; };
  const d = {
    doc_type: type,
    invoice_no: get(/invoice\s*no\.?\s*[:：]\s*(.+)/i),
    bl_no: get(/b\/?l\s*no\.?\s*[:：]\s*(.+)/i),
    shipper: get(/shipper\s*[:：]\s*(.+)/i),
    consignee: get(/consignee\s*[:：]\s*(.+)/i),
    pol: get(/port\s*of\s*loading\s*[:：]\s*(.+)/i),
    pod: get(/port\s*of\s*discharge\s*[:：]\s*(.+)/i),
    incoterms: get(/(?:incoterms?|terms\s*of\s*delivery)\s*[:：]\s*(.+)/i),
    freight_term: (get(/freight\s*[:：]\s*(.+)/i) || "").toUpperCase().includes("COLLECT") ? "COLLECT" : (/(prepaid)/i.test(text) ? "PREPAID" : null),
    currency: get(/\b(USD|EUR|JPY|CNY|KRW)\b/),
    description: get(/description\s*(?:of\s*goods)?\s*[:：]\s*(.+)/i),
    items: [], total_amount: null, total_packages: null, total_nw: null, total_gw: null, total_cbm: null
  };
  for (const ln of text.split("\n")) {
    if (!/^\s*\d+\s*\|/.test(ln)) continue;
    const c = ln.split("|").map(s => s.trim());
    const it = { desc: c[1], hs: null, qty: null, unit_price: null, amount: null, packages: null, nw: null, gw: null, cbm: null };
    c.slice(2).forEach(v => {
      if (/^hs/i.test(v)) it.hs = v.replace(/^hs\s*/i, "");
      else if (/pcs|ea|sets?/i.test(v)) it.qty = num(v);
      else if (/ctns?|cartons?|plts?|pkgs?/i.test(v)) it.packages = num(v);
      else if (/n\.?w/i.test(v)) it.nw = num(v);
      else if (/g\.?w/i.test(v)) it.gw = num(v);
      else if (/cbm/i.test(v)) it.cbm = num(v);
      else if (/usd|eur|\$/i.test(v)) { if (it.unit_price == null) it.unit_price = num(v); else it.amount = num(v); }
    });
    d.items.push(it);
  }
  const tot = text.match(/^\s*total\s*[:：](.+)$/im);
  if (tot) {
    const t = tot[1];
    if (type === "invoice") d.total_amount = num(t);
    t.split("|").forEach(v => {
      if (/ctns?|pkgs?|cartons?/i.test(v)) d.total_packages = num(v);
      else if (/n\.?w/i.test(v)) d.total_nw = num(v);
      else if (/g\.?w/i.test(v)) d.total_gw = num(v);
      else if (/cbm/i.test(v)) d.total_cbm = num(v);
    });
  }
  const pk = get(/(?:no\.?\s*of\s*packages|packages)\s*[:：]\s*(.+)/i); if (pk) d.total_packages = num(pk);
  const gw = get(/gross\s*weight\s*[:：]\s*(.+)/i); if (gw) d.total_gw = num(gw);
  const ms = get(/measurement\s*[:：]\s*(.+)/i); if (ms) d.total_cbm = num(ms);
  return d;
}

async function aiParse(input, type) {
  const label = { invoice: "Commercial Invoice", packing_list: "Packing List", bl: "Bill of Lading" }[type];
  const system = `당신은 포워딩사 수출입 운영 담당자를 돕는 AI입니다. 주어진 ${label}에서 값을 읽어 정해진 JSON으로 옮깁니다.
규칙: 문서에 적힌 값만 옮기고 계산하거나 추정하지 않습니다(합계가 틀려 보여도 적힌 그대로). 없는 값은 null. 숫자는 쉼표 없이 숫자로.
스키마: ${DOC_SCHEMA}`;
  let content;
  if (input.file) {
    const b64 = await fileToBase64(input.file);
    const block = input.file.type === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } }
      : { type: "image", source: { type: "base64", media_type: input.file.type, data: b64 } };
    content = [block, { type: "text", text: `이 ${label}의 값을 스키마대로 추출하세요.` }];
  } else content = input.text;
  const d = await AI.json(system, content, 2500);
  d.doc_type = type;
  d.items = Array.isArray(d.items) ? d.items : [];
  return d;
}

// ---------- 교차검증 (전부 코드) ----------
const norm = s => (s || "").toLowerCase().replace(/co\.?,?\s*ltd\.?|corp(oration)?\.?|inc\.?|limited|company|[^a-z0-9가-힣]/g, "");
const sameName = (a, b) => { const x = norm(a), y = norm(b); return x && y && (x === y || x.includes(y) || y.includes(x)); };
const portKey = s => norm((s || "").split(/[,(]/)[0]);
const close = (a, b, tol) => Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * tol + 1e-9;
const sum = (arr, k) => arr.reduce((s, x) => s + (+x[k] || 0), 0);

function crossCheck(inv, pl, bl) {
  const R = [];
  // title/detail: 국문, en: 영문 정정 요청 메일용
  const add = (level, area, title, detail, en) => R.push({ level, area, title, detail, en });
  const have = { inv: !!inv, pl: !!pl, bl: !!bl };
  const n = (v, d = 0) => fmt.num(v, d);

  if (have.inv && have.pl) {
    if (inv.invoice_no && pl.invoice_no && inv.invoice_no.replace(/\s/g, "") !== pl.invoice_no.replace(/\s/g, ""))
      add("err", "Invoice ↔ P/L", "Invoice 번호 불일치", `Invoice ${inv.invoice_no} / P/L ${pl.invoice_no}`,
        `Invoice number differs: Invoice shows ${inv.invoice_no}, Packing List shows ${pl.invoice_no}.`);
    inv.items.forEach((it, i) => {
      const p = pl.items.find(x => sameName(x.desc, it.desc)) || pl.items[i];
      if (!p) { add("err", "Invoice ↔ P/L", `품목 누락: ${it.desc}`, "P/L에 해당 품목이 없습니다.", `"${it.desc}" is on the Invoice but not on the Packing List.`); return; }
      if (it.qty != null && p.qty != null && it.qty !== p.qty)
        add("err", "Invoice ↔ P/L", `수량 불일치: ${it.desc}`, `Invoice ${n(it.qty)} / P/L ${n(p.qty)}`,
          `Quantity of "${it.desc}": Invoice ${n(it.qty)}, Packing List ${n(p.qty)}.`);
    });
  }
  if (have.inv) {
    inv.items.forEach(it => {
      if (it.qty != null && it.unit_price != null && it.amount != null && !close(it.qty * it.unit_price, it.amount, 0.001))
        add("err", "Invoice", `금액 계산 오류: ${it.desc}`, `${n(it.qty)} × ${n(it.unit_price, 2)} = ${n(it.qty * it.unit_price, 2)}인데 ${n(it.amount, 2)}로 기재`,
          `Line amount of "${it.desc}": ${n(it.qty)} x ${n(it.unit_price, 2)} = ${n(it.qty * it.unit_price, 2)}, but ${n(it.amount, 2)} is stated.`);
      if (!it.hs) add("warn", "Invoice", `HS Code 없음: ${it.desc}`, "수입신고 품목분류를 위해 HS Code 기재를 요청하세요.",
        `Please add the HS code for "${it.desc}" on the Invoice.`);
    });
    const s = sum(inv.items, "amount");
    if (inv.total_amount != null && s && !close(s, inv.total_amount, 0.001))
      add("err", "Invoice", "총액 불일치", `품목 금액 합계 ${n(s, 2)} / 기재된 총액 ${n(inv.total_amount, 2)}`,
        `Invoice total: the line amounts add up to ${inv.currency || ""} ${n(s, 2)}, but the total is stated as ${n(inv.total_amount, 2)}.`);
  }
  if (have.pl) {
    [["packages", "total_packages", "포장 수", "number of packages"], ["nw", "total_nw", "순중량", "net weight"], ["gw", "total_gw", "총중량", "gross weight"], ["cbm", "total_cbm", "CBM", "measurement (CBM)"]].forEach(([k, t, lb, le]) => {
      const s = sum(pl.items, k);
      if (pl[t] != null && s && !close(s, pl[t], 0.005)) add("err", "P/L", `${lb} 합계 불일치`, `품목 합계 ${n(s, 2)} / 기재된 합계 ${n(pl[t], 2)}`,
        `Packing List ${le}: the lines add up to ${n(s, 2)}, but the total is stated as ${n(pl[t], 2)}.`);
    });
    pl.items.forEach(it => { if (it.nw != null && it.gw != null && it.nw > it.gw) add("err", "P/L", `순중량이 총중량보다 큼: ${it.desc}`, `N.W ${it.nw} > G.W ${it.gw}`,
      `Net weight of "${it.desc}" (${it.nw} kg) is greater than its gross weight (${it.gw} kg).`); });
  }
  if (have.pl && have.bl) {
    if (pl.total_packages != null && bl.total_packages != null && pl.total_packages !== bl.total_packages)
      add("err", "P/L ↔ B/L", "포장 수 불일치", `P/L ${n(pl.total_packages)} / B/L ${n(bl.total_packages)} — B/L 정정 필요`,
        `Number of packages: Packing List ${n(pl.total_packages)}, B/L ${n(bl.total_packages)}. Please confirm the actual count and correct the B/L.`);
    if (pl.total_gw != null && bl.total_gw != null && !close(pl.total_gw, bl.total_gw, 0.005))
      add("err", "P/L ↔ B/L", "총중량 불일치", `P/L ${n(pl.total_gw, 1)}kg / B/L ${n(bl.total_gw, 1)}kg`,
        `Gross weight: Packing List ${n(pl.total_gw, 1)} kg, B/L ${n(bl.total_gw, 1)} kg.`);
    if (pl.total_cbm != null && bl.total_cbm != null && !close(pl.total_cbm, bl.total_cbm, 0.02))
      add("warn", "P/L ↔ B/L", "CBM 차이", `P/L ${n(pl.total_cbm, 2)} / B/L ${n(bl.total_cbm, 2)}`,
        `Measurement: Packing List ${n(pl.total_cbm, 2)} CBM, B/L ${n(bl.total_cbm, 2)} CBM.`);
  }
  const docs = [["Invoice", inv], ["P/L", pl], ["B/L", bl]].filter(x => x[1]);
  ["shipper", "consignee"].forEach(k => {
    const base = docs.find(x => x[1][k]);
    if (!base) return;
    const L = k === "shipper" ? "Shipper" : "Consignee";
    docs.forEach(([nm, d]) => { if (d[k] && !sameName(d[k], base[1][k])) add("err", "전체", `${L} 불일치`, `${base[0]}: ${base[1][k]} / ${nm}: ${d[k]}`,
      `${L} name: ${base[0]} shows "${base[1][k]}", ${nm} shows "${d[k]}".`); });
  });
  ["pol", "pod"].forEach(k => {
    const vals = docs.filter(x => x[1][k]);
    const L = k === "pol" ? "Port of loading" : "Port of discharge";
    for (let i = 1; i < vals.length; i++) if (portKey(vals[i][1][k]) !== portKey(vals[0][1][k]))
      add("err", "전체", `${k === "pol" ? "선적항(POL)" : "도착항(POD)"} 불일치`, `${vals[0][0]}: ${vals[0][1][k]} / ${vals[i][0]}: ${vals[i][1][k]}`,
        `${L}: ${vals[0][0]} shows ${vals[0][1][k]}, ${vals[i][0]} shows ${vals[i][1][k]}.`);
  });
  if (have.inv && have.bl && inv.incoterms && bl.freight_term) {
    const term = inv.incoterms.toUpperCase().match(/EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP/);
    if (term) {
      const expect = ["EXW", "FCA", "FAS", "FOB"].includes(term[0]) ? "COLLECT" : "PREPAID";
      if (bl.freight_term !== expect) add("err", "Invoice ↔ B/L", "운임 조건 불일치", `인코텀즈 ${term[0]}이면 B/L은 FREIGHT ${expect}여야 하는데 ${bl.freight_term}로 기재`,
        `Freight term: Incoterms are ${term[0]}, so the B/L should read FREIGHT ${expect}, but it reads FREIGHT ${bl.freight_term}.`);
    }
  }
  if (have.inv && have.bl && bl.description) {
    const words = inv.items.map(it => (it.desc || "").split(/\s+/)[0].toLowerCase()).filter(Boolean);
    const miss = words.filter(w => !bl.description.toLowerCase().includes(w));
    if (miss.length) add("warn", "Invoice ↔ B/L", "B/L 품명 확인", `B/L 품명(${bl.description})에 Invoice 품목 '${miss.join(", ")}' 표현이 없습니다. 통관 시 품명 일치 여부 확인`,
      `Description of goods on the B/L (${bl.description}) does not mention: ${miss.join(", ")}.`);
  }
  const passed = [];
  const has = w => R.some(r => r.title.includes(w));
  if (!has("포장 수")) passed.push("포장 수");
  if (!has("총중량")) passed.push("총중량");
  if (!has("Consignee")) passed.push("Consignee");
  if (!has("Shipper")) passed.push("Shipper");
  if (!has("수량")) passed.push("품목별 수량");
  if (!has("POL") && !has("POD")) passed.push("선적·도착항");
  return { issues: R, passed };
}

function templateMails(res, inv, bl) {
  const errs = res.issues.filter(i => i.level === "err"), warns = res.issues.filter(i => i.level === "warn");
  const list = errs.map((i, n) => `${n + 1}. ${i.title} (${i.area}): ${i.detail}`).join("\n");
  const ref = [inv && inv.invoice_no && `Invoice No. ${inv.invoice_no}`, bl && bl.bl_no && `B/L No. ${bl.bl_no}`].filter(Boolean).join(" / ");
  const en = errs.length ? `Subject: Document discrepancies — ${ref}

Dear Shipper,

While reviewing the shipping documents (${ref}), we found the following discrepancies. Please check and send us the corrected documents before the vessel arrives, as they may cause a customs hold or B/L correction charges.

${errs.map((i, n) => `${n + 1}. ${i.en}`).join("\n")}

Please let us know which figures are correct if you have any questions.

Best regards,` : "No discrepancy found.";
  const ko = `[화주 안내] ${ref}
서류 교차검증 결과 정정이 필요한 항목 ${errs.length}건, 확인 권장 ${warns.length}건이 있습니다.
${list || "정정이 필요한 항목은 없습니다."}
Shipper에게 정정본을 요청했으며, 도착 전까지 받으면 통관 일정에는 영향이 없도록 진행하겠습니다.`;
  return { en, ko };
}

async function aiMails(res, inv, pl, bl) {
  const system = `당신은 포워딩사 수출입 운영 담당자입니다. 코드가 찾은 서류 불일치 목록으로 두 개의 메일을 씁니다.
1) 해외 Shipper에게 보내는 영문 정정 요청 메일(제목 포함, 항목별로 어느 서류의 어떤 값을 확인해야 하는지 명확히).
2) 국내 화주에게 보내는 한국어 상황 안내(짧게, 통관 영향과 다음 조치).
규칙: 목록에 없는 문제를 만들지 말고, 숫자는 그대로 씁니다.
출력: {"en": "영문 메일 전문", "ko": "한국어 안내 전문"}`;
  const data = { 문서번호: { invoice: inv && inv.invoice_no, bl: bl && bl.bl_no }, 불일치: res.issues };
  return AI.json(system, JSON.stringify(data, null, 2), 2000);
}
