/* ai_core.js
   - Kuromoji tokenize
   - TextRank summarizer
   - TF-IDF like search
   - KB weighting / training
   - Response generator (local heuristic)
   - Code template generator
*/

(function(){
  "use strict";

  // ========= Utilities =========
  const now = ()=> Date.now();
  const clamp = (v,min,max)=> Math.max(min, Math.min(max, v));
  const safeJsonParse = (s, fallback=null)=>{
    try{ return JSON.parse(s); }catch(e){ return fallback; }
  };

  const hash32 = (str)=>{
    // simple non-crypto hash
    let h = 2166136261 >>> 0;
    for(let i=0;i<str.length;i++){
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  const uniq = (arr)=>{
    const s = new Set();
    const out = [];
    for(const v of arr){
      if(!s.has(v)){ s.add(v); out.push(v); }
    }
    return out;
  };

  const normalizeText = (t)=>{
    if(!t) return "";
    return String(t)
      .replace(/\r\n/g,"\n")
      .replace(/\u3000/g," ")
      .replace(/[ \t]+/g," ")
      .replace(/\n{3,}/g,"\n\n")
      .trim();
  };

  const splitSentencesJP = (text)=>{
    // sentence split for Japanese-ish text
    const t = normalizeText(text);
    if(!t) return [];
    const parts = t
      .replace(/([。！？\?！])\s*/g, "$1\n")
      .split("\n")
      .map(s=>s.trim())
      .filter(Boolean);
    // fallback if it is one giant line
    if(parts.length<=1 && t.length>120){
      // split by punctuation + commas
      return t
        .replace(/([。！？\?！、,])\s*/g, "$1\n")
        .split("\n")
        .map(s=>s.trim())
        .filter(s=>s.length>=4);
    }
    return parts;
  };

  // ========= Kuromoji =========
  let kuromojiTokenizer = null;
  let kuromojiLoading = false;

  async function loadKuromoji(dictPath="https://unpkg.com/kuromoji@0.1.2/dict/"){
    if(kuromojiTokenizer) return kuromojiTokenizer;
    if(kuromojiLoading){
      // wait until loaded
      let tries=0;
      while(!kuromojiTokenizer && tries<120){
        await new Promise(r=>setTimeout(r, 100));
        tries++;
      }
      return kuromojiTokenizer;
    }

    kuromojiLoading = true;
    return new Promise((resolve)=>{
      if(!window.kuromoji){
        kuromojiLoading = false;
        resolve(null);
        return;
      }
      window.kuromoji.builder({ dicPath: dictPath }).build((err, tokenizer)=>{
        kuromojiLoading = false;
        if(err){
          console.warn("Kuromoji build error:", err);
          resolve(null);
          return;
        }
        kuromojiTokenizer = tokenizer;
        resolve(tokenizer);
      });
    });
  }

  function tokenizeJP(text){
    const t = normalizeText(text);
    if(!t) return [];
    if(!kuromojiTokenizer){
      // fallback: naive split
      return t.split(/[\s,、。！？\n]+/).filter(Boolean);
    }
    const tokens = kuromojiTokenizer.tokenize(t);
    // keep nouns / verbs / adjectives mainly
    const out = [];
    for(const tk of tokens){
      const pos = tk.pos || "";
      if(pos==="名詞" || pos==="動詞" || pos==="形容詞" || pos==="副詞"){
        const base = tk.basic_form && tk.basic_form!=="*" ? tk.basic_form : tk.surface_form;
        if(base && base.length>=1) out.push(base);
      }
    }
    return out.length ? out : t.split(/[\s,、。！？\n]+/).filter(Boolean);
  }

  // ========= TextRank =========
  function buildCooccurrenceGraph(tokens, windowSize=2){
    const w = Math.max(1, windowSize|0);
    const g = new Map(); // token -> Map(nei -> weight)
    const addEdge = (a,b)=>{
      if(a===b) return;
      if(!g.has(a)) g.set(a, new Map());
      const m = g.get(a);
      m.set(b, (m.get(b)||0)+1);
    };

    for(let i=0;i<tokens.length;i++){
      const a = tokens[i];
      for(let j=i+1;j<=i+w && j<tokens.length;j++){
        const b = tokens[j];
        addEdge(a,b);
        addEdge(b,a);
      }
    }
    return g;
  }

  function textrankKeywords(tokens, opts={}){
    const windowSize = clamp(+opts.windowSize||2, 1, 10);
    const damping = clamp(+opts.damping||0.85, 0.1, 0.99);
    const iterations = clamp(+opts.iterations||100, 10, 1000);

    if(!tokens || tokens.length<3) return [];

    const g = buildCooccurrenceGraph(tokens, windowSize);
    const nodes = Array.from(g.keys());
    if(nodes.length<2) return [];

    let score = new Map();
    for(const n of nodes) score.set(n, 1);

    for(let it=0; it<iterations; it++){
      const next = new Map();
      for(const n of nodes){
        let sum = 0;
        // neighbors
        const neigh = g.get(n);
        if(neigh){
          for(const [m, w] of neigh.entries()){
            const outDeg = g.get(m) ? g.get(m).size : 1;
            sum += (score.get(m)||0) * (w / Math.max(1, outDeg));
          }
        }
        next.set(n, (1-damping) + damping * sum);
      }
      score = next;
    }

    const arr = nodes.map(n=>({term:n, score:score.get(n)||0}));
    arr.sort((a,b)=>b.score-a.score);
    return arr;
  }

  function sentenceVector(sentenceTokens, keywordScores){
    // vector as map term->weight (keyword score)
    const map = new Map();
    const kw = new Map();
    for(const k of keywordScores){
      kw.set(k.term, k.score);
    }
    for(const t of sentenceTokens){
      if(!kw.has(t)) continue;
      map.set(t, (map.get(t)||0) + kw.get(t));
    }
    return map;
  }

  function cosineSimMap(a,b){
    // maps term->weight
    let dot=0, na=0, nb=0;
    for(const [k,v] of a.entries()){
      na += v*v;
      if(b.has(k)) dot += v * b.get(k);
    }
    for(const v of b.values()) nb += v*v;
    if(na<=0 || nb<=0) return 0;
    return dot / (Math.sqrt(na)*Math.sqrt(nb));
  }

  function textrankSummarize(text, opts={}){
    const topN = clamp(+opts.topN||3, 1, 10);
    const sentences = splitSentencesJP(text);
    if(sentences.length<=topN) return sentences.join("\n");

    // tokens
    const allTokens = tokenizeJP(text);
    const kws = textrankKeywords(allTokens, opts);
    if(!kws.length){
      // fallback: first sentences
      return sentences.slice(0, topN).join("\n");
    }

    // sentence vectors
    const vecs = sentences.map(s=> sentenceVector(tokenizeJP(s), kws));
    const n = vecs.length;

    // build similarity graph between sentences
    const sim = Array.from({length:n}, ()=> Array(n).fill(0));
    for(let i=0;i<n;i++){
      for(let j=i+1;j<n;j++){
        const v = cosineSimMap(vecs[i], vecs[j]);
        sim[i][j]=v;
        sim[j][i]=v;
      }
    }

    // sentence rank (pagerank)
    const damping = clamp(+opts.damping||0.85, 0.1, 0.99);
    const iterations = clamp(+opts.iterations||100, 10, 1000);

    let sScore = new Array(n).fill(1);
    for(let it=0; it<iterations; it++){
      const next = new Array(n).fill(0);
      for(let i=0;i<n;i++){
        let sum=0;
        for(let j=0;j<n;j++){
          if(i===j) continue;
          const outSum = sim[j].reduce((a,b)=>a+b,0);
          if(outSum<=0) continue;
          sum += sScore[j] * (sim[j][i]/outSum);
        }
        next[i] = (1-damping) + damping*sum;
      }
      sScore = next;
    }

    const scored = sScore.map((v,i)=>({i, score:v, text:sentences[i]}));
    scored.sort((a,b)=>b.score-a.score);
    const picked = scored.slice(0, topN).sort((a,b)=>a.i-b.i).map(x=>x.text);
    return picked.join("\n");
  }

  // ========= KB & Search =========
  function kbNormalizeItem(item){
    const t = normalizeText(item?.text||"");
    const title = normalizeText(item?.title||"");
    return {
      id: item?.id || ("kb_"+hash32((title||"")+":"+t+":"+Math.random())),
      title: title || (t.slice(0, 24) + (t.length>24 ? "…" : "")),
      text: t,
      createdAt: item?.createdAt || now(),
      updatedAt: now(),
      weight: typeof item?.weight==="number" ? item.weight : 1,
      tags: Array.isArray(item?.tags) ? item.tags : [],
      source: item?.source || "manual",
      meta: item?.meta || {}
    };
  }

  function buildTf(tokens){
    const m = new Map();
    for(const t of tokens){
      m.set(t, (m.get(t)||0)+1);
    }
    return m;
  }

  function tfidfScore(queryTokens, docTokens, globalIdf){
    // cosine between tf*idf
    const qtf = buildTf(queryTokens);
    const dtf = buildTf(docTokens);

    let dot=0, nq=0, nd=0;
    for(const [t, qv] of qtf.entries()){
      const idf = globalIdf.get(t) || 1;
      const qw = qv * idf;
      nq += qw*qw;
      const dv = dtf.get(t)||0;
      const dw = dv * idf;
      dot += qw * dw;
    }
    for(const [t, dv] of dtf.entries()){
      const idf = globalIdf.get(t) || 1;
      const dw = dv * idf;
      nd += dw*dw;
    }
    if(nq<=0 || nd<=0) return 0;
    return dot / (Math.sqrt(nq)*Math.sqrt(nd));
  }

  function buildGlobalIdf(kb){
    // idf = log((N+1)/(df+1))+1
    const N = Math.max(1, kb.length);
    const df = new Map();
    for(const it of kb){
      const tokens = uniq(tokenizeJP(it.title + "\n" + it.text));
      for(const t of tokens){
        df.set(t, (df.get(t)||0)+1);
      }
    }
    const idf = new Map();
    for(const [t, d] of df.entries()){
      const v = Math.log((N+1)/(d+1)) + 1;
      idf.set(t, v);
    }
    return idf;
  }

  function searchKB(kb, query, opts={}){
    const q = normalizeText(query);
    if(!q) return [];
    const queryTokens = tokenizeJP(q);
    if(!queryTokens.length) return [];

    const idf = opts.idf || buildGlobalIdf(kb);
    const scored = [];
    for(const it of kb){
      const docTokens = tokenizeJP(it.title + "\n" + it.text);
      const sim = tfidfScore(queryTokens, docTokens, idf);
      // weight influences
      const w = typeof it.weight==="number" ? it.weight : 1;
      const score = sim * (0.55 + Math.log1p(Math.max(0,w))*0.45);
      if(score>0.0001){
        scored.push({ item: it, score });
      }
    }
    scored.sort((a,b)=>b.score-a.score);
    const limit = clamp(+opts.limit||8, 1, 50);
    return scored.slice(0, limit);
  }

  // ========= Response Generator =========
  function pickBestContext(kb, query, opts={}){
    const idf = opts.idf || buildGlobalIdf(kb);
    const hits = searchKB(kb, query, {idf, limit: 6});
    return { idf, hits };
  }

  function buildAnswer(query, hits){
    const q = normalizeText(query);
    if(!q) return "入力が空です。";

    if(!hits || hits.length===0){
      return "KBに関連情報が見つかりませんでした。\n\n・別の言い方で質問する\n・Ingestで記事/PDFを追加する\n・KBに手動追加する\n\nのどれかを試してみてください。";
    }

    // Build structured answer
    const top = hits[0];
    const lines = [];
    lines.push("関連度が高いKBから回答します。");
    lines.push("");

    // Merge top 2-3 contexts
    const use = hits.slice(0,3);
    for(let i=0;i<use.length;i++){
      const it = use[i].item;
      lines.push(`【参照KB ${i+1}】${it.title}（weight=${(it.weight||1).toFixed(2)}）`);
      const t = it.text || "";
      const snip = t.length>360 ? t.slice(0,360)+"…" : t;
      lines.push(snip);
      lines.push("");
    }

    lines.push("----");
    lines.push("【回答】");
    // simple heuristic: show bullet suggestions
    const bullets = [];

    // if query seems code
    if(/html|css|js|javascript|エラー|バグ|直して|修正|コード/i.test(q)){
      bullets.push("エラー箇所（Consoleの赤文字）を確認して、該当行を特定する。");
      bullets.push("イベント登録（addEventListener）が二重になっていないか確認する。");
      bullets.push("IDが一致しているか（HTMLのidとJSのgetElementById）を確認する。");
    }else{
      bullets.push("まず要点を短くまとめる。");
      bullets.push("不足している前提を追加する。");
      bullets.push("次の行動（手順）を提示する。");
    }

    lines.push(bullets.map(b=>"・"+b).join("\n"));
    lines.push("");
    lines.push("必要なら、KBの該当部分をそのまま引用して、さらに深掘りもできます。");
    return lines.join("\n");
  }

  // ========= Training =========
  function applyFeedback(kb, hits, isGood, lr=1.0){
    // simple weight update:
    // good -> increase top hits
    // bad -> decrease top hits
    const rate = clamp(+lr||1, 0.1, 3.0);
    const sign = isGood ? 1 : -1;

    const used = (hits||[]).slice(0,3);
    for(let idx=0; idx<used.length; idx++){
      const it = used[idx].item;
      const k = kb.find(x=>x.id===it.id);
      if(!k) continue;

      const base = 0.25 * (1/(idx+1));
      const delta = sign * base * rate;
      const next = clamp((k.weight||1) + delta, 0.05, 50);
      k.weight = next;
      k.updatedAt = now();
    }
    return kb;
  }

  function reweightAll(kb){
    // decay weights gently
    for(const it of kb){
      it.weight = clamp((it.weight||1) * 0.995, 0.05, 50);
    }
    return kb;
  }

  // ========= CodeGen Templates =========
  function generateTemplate(intent){
    const s = normalizeText(intent).toLowerCase();
    if(!s) return "";

    if(s.includes("todo")){
      return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Todo</title>
<style>
body{font-family:system-ui;margin:20px}
input,button{padding:10px;font-size:16px}
li{margin:6px 0}
</style>
</head>
<body>
<h1>Todo</h1>
<div>
  <input id="task" placeholder="やること" />
  <button id="add">追加</button>
</div>
<ul id="list"></ul>

<script>
const task = document.getElementById("task");
const add = document.getElementById("add");
const list = document.getElementById("list");

function addItem(){
  const t = task.value.trim();
  if(!t) return;
  const li = document.createElement("li");
  li.textContent = t;
  li.onclick = ()=> li.remove();
  list.appendChild(li);
  task.value="";
  task.focus();
}
add.onclick = addItem;
task.addEventListener("keydown", (e)=>{ if(e.key==="Enter") addItem(); });
</script>
</body>
</html>`;
    }

    if(s.includes("タイマー") || s.includes("timer")){
      return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Timer</title>
<style>
body{font-family:system-ui;margin:20px}
#time{font-size:42px;font-weight:900}
button,input{padding:10px;font-size:16px}
</style>
</head>
<body>
<h1>Timer</h1>
<div id="time">00:00</div>
<input id="sec" type="number" value="60" min="1" />
<button id="start">Start</button>
<button id="stop">Stop</button>
<script>
const timeEl = document.getElementById("time");
const secEl = document.getElementById("sec");
let t=0, timer=null;

function fmt(x){
  const m = Math.floor(x/60);
  const s = x%60;
  return String(m).padStart(2,"0")+":"+String(s).padStart(2,"0");
}
function render(){ timeEl.textContent = fmt(t); }

document.getElementById("start").onclick=()=>{
  t = Math.max(1, Number(secEl.value||60)|0);
  render();
  if(timer) clearInterval(timer);
  timer = setInterval(()=>{
    t--;
    render();
    if(t<=0){
      clearInterval(timer);
      timer=null;
      alert("時間です");
    }
  }, 1000);
};
document.getElementById("stop").onclick=()=>{
  if(timer) clearInterval(timer);
  timer=null;
};
render();
</script>
</body>
</html>`;
    }

    // default
    return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Generated Template</title>
<style>
body{font-family:system-ui;margin:20px;line-height:1.5}
textarea{width:100%;min-height:180px}
button{padding:10px;font-size:16px}
</style>
</head>
<body>
<h1>Template</h1>
<p>Intent:</p>
<pre>${intent.replace(/</g,"&lt;")}</pre>
<textarea id="input" placeholder="入力"></textarea>
<button id="run">実行</button>
<pre id="out"></pre>
<script>
document.getElementById("run").onclick=()=>{
  const t = document.getElementById("input").value;
  document.getElementById("out").textContent = "入力文字数: " + t.length;
};
</script>
</body>
</html>`;
  }

  // ========= Public API =========
  window.AICore = {
    normalizeText,
    splitSentencesJP,
    loadKuromoji,
    tokenizeJP,
    textrankSummarize,
    kbNormalizeItem,
    buildGlobalIdf,
    searchKB,
    pickBestContext,
    buildAnswer,
    applyFeedback,
    reweightAll,
    generateTemplate,
    safeJsonParse
  };

})();