/* learning_store.js
   - Persistent learning memory (local)
   - Stores: Q/A pairs + rating + embeddings-ish tokens
   - Uses: AICore.tokenizeJP, AICore.searchKB style scoring

   Exports:
     window.AILearn = {
       createStore({storageKey}),
       addTurn(query, answer),
       rateLast(isGood),
       search(query, limit),
       export(), import()
     }
*/
(function(){
  "use strict";

  const now = ()=>Date.now();
  const clamp = (v,min,max)=>Math.max(min, Math.min(max, v));

  function normalize(t){
    return (window.AICore?.normalizeText ? window.AICore.normalizeText(t) : String(t||"").trim());
  }

  function safeJsonParse(s, fallback=null){
    try{ return JSON.parse(s); }catch(e){ return fallback; }
  }

  function load(storageKey){
    try{
      const raw = localStorage.getItem(storageKey);
      if(!raw) return [];
      const obj = safeJsonParse(raw, []);
      return Array.isArray(obj) ? obj : [];
    }catch(e){
      return [];
    }
  }

  function save(storageKey, arr){
    try{
      localStorage.setItem(storageKey, JSON.stringify(arr));
      return true;
    }catch(e){
      return false;
    }
  }

  function makeItem(query, answer){
    const q = normalize(query);
    const a = normalize(answer);

    // tokens used for search
    const tokens = window.AICore?.tokenizeJP ? window.AICore.tokenizeJP(q) : q.split(/\s+/);

    return {
      id: "learn_" + Math.random().toString(16).slice(2) + "_" + (now()),
      q,
      a,
      tokens,
      createdAt: now(),
      updatedAt: now(),
      // rating: -1 bad / 0 neutral / +1 good
      rating: 0,
      // strength: how strong this memory is
      strength: 1.0
    };
  }

  function buildIdf(items){
    // like AICore.buildGlobalIdf but for learning items
    const N = Math.max(1, items.length);
    const df = new Map();

    for(const it of items){
      const uniq = new Set(it.tokens||[]);
      for(const t of uniq){
        df.set(t, (df.get(t)||0)+1);
      }
    }
    const idf = new Map();
    for(const [t, d] of df.entries()){
      idf.set(t, Math.log((N+1)/(d+1)) + 1);
    }
    return idf;
  }

  function tf(tokens){
    const m = new Map();
    for(const t of tokens) m.set(t, (m.get(t)||0)+1);
    return m;
  }

  function cosineTfidf(qTokens, docTokens, idf){
    const qtf = tf(qTokens);
    const dtf = tf(docTokens);

    let dot=0, nq=0, nd=0;
    for(const [t, qv] of qtf.entries()){
      const w = (idf.get(t)||1) * qv;
      nq += w*w;
      const dv = dtf.get(t)||0;
      const dw = (idf.get(t)||1) * dv;
      dot += w*dw;
    }
    for(const [t, dv] of dtf.entries()){
      const dw = (idf.get(t)||1) * dv;
      nd += dw*dw;
    }
    if(nq<=0 || nd<=0) return 0;
    return dot / (Math.sqrt(nq)*Math.sqrt(nd));
  }

  function recencyBoost(ts){
    // newer = slightly stronger
    const age = Math.max(0, now() - ts);
    const days = age / (1000*60*60*24);
    // 0 days => 1.15, 30 days => 1.0, 120 days => 0.9
    return clamp(1.15 - (days/200), 0.85, 1.15);
  }

  function ratingBoost(r){
    if(r>=1) return 1.35;
    if(r<=-1) return 0.55;
    return 1.0;
  }

  function strengthBoost(s){
    return clamp(0.7 + Math.log1p(Math.max(0, s))*0.6, 0.7, 2.0);
  }

  function createStore(opts={}){
    const storageKey = opts.storageKey || "AI_LEARN_STORE_V1";
    let items = load(storageKey);
    let lastId = null;

    function persist(){
      save(storageKey, items);
    }

    function addTurn(query, answer){
      const it = makeItem(query, answer);
      items.push(it);
      lastId = it.id;

      // limit
      const limit = clamp(+opts.maxItems||400, 50, 5000);
      if(items.length > limit){
        items.splice(0, items.length - limit);
      }
      persist();
      return it;
    }

    function rateLast(isGood){
      if(!lastId) return null;
      const it = items.find(x=>x.id===lastId);
      if(!it) return null;

      it.rating = isGood ? 1 : -1;
      it.strength = clamp((it.strength||1) + (isGood ? 0.6 : -0.3), 0.2, 30);
      it.updatedAt = now();
      persist();
      return it;
    }

    function search(query, limit=5){
      const q = normalize(query);
      if(!q) return [];
      if(!items.length) return [];

      const qTokens = window.AICore?.tokenizeJP ? window.AICore.tokenizeJP(q) : q.split(/\s+/);
      const idf = buildIdf(items);

      const scored = [];
      for(const it of items){
        const sim = cosineTfidf(qTokens, it.tokens||[], idf);

        // This is where learning really matters:
        // rating + strength + recency influence search result
        const score =
          sim
          * ratingBoost(it.rating||0)
          * strengthBoost(it.strength||1)
          * recencyBoost(it.updatedAt||it.createdAt||now());

        if(score > 0.0001){
          scored.push({item:it, score});
        }
      }

      scored.sort((a,b)=>b.score-a.score);
      return scored.slice(0, clamp(+limit||5, 1, 20));
    }

    function exportAll(){
      return {
        v: 1,
        t: now(),
        items
      };
    }

    function importAll(obj){
      if(!obj || typeof obj!=="object") return false;
      if(!Array.isArray(obj.items)) return false;
      items = obj.items;
      lastId = null;
      persist();
      return true;
    }

    function clear(){
      items = [];
      lastId = null;
      persist();
    }

    return {
      storageKey,
      addTurn,
      rateLast,
      search,
      export: exportAll,
      import: importAll,
      clear,
      _getItems: ()=>items
    };
  }

  window.AILearn = { createStore };

})();


