/* aistore.js (script版 / file://対応 / chat + editor 共通)
   - export/import 一切なし
   - window.AIStore を提供
   - localStorage で chat.html と aide-editor.html を連動
*/

(function(){
  "use strict";

  function now(){ return Date.now(); }
  function clamp(n,a,b){ return Math.max(a, Math.min(b,n)); }

  function safeJsonParse(s, fallback=null){
    try{ return JSON.parse(s); }catch(e){ return fallback; }
  }

  function normalizeText(s){
    return String(s||'')
      .replace(/\r/g,'')
      .replace(/[ \t]+/g,' ')
      .trim();
  }

  function tokenizeJaSimple(s){
    // 超軽量トークナイザ（日本語/英数）
    const t = normalizeText(s);
    if(!t) return [];
    const parts = t.split(/[^ぁ-んァ-ヴー一-龠々A-Za-z0-9]+/).filter(Boolean);
    const out = [];
    for(const p of parts){
      const w = p.trim();
      if(w.length <= 1) continue;
      out.push(w.toLowerCase());
    }
    return out.slice(0,60);
  }

  function isProbablyNoise(text){
    const t = normalizeText(text);
    if(!t) return true;
    if(t.length < 2) return true;
    if(t.length > 2000) return true;
    const sym = (t.match(/[^ぁ-んァ-ヴー一-龠々A-Za-z0-9]/g)||[]).length;
    if(sym > t.length * 0.65) return true;
    return false;
  }

  function makeId(prefix){
    return prefix + "_" + now() + "_" + Math.random().toString(16).slice(2);
  }

  class AIStore {
    constructor(storageKey='AIdeta_shared_plain'){
      this.storageKey = storageKey;
      this.data = this._newData();
      this.loadFromLocal();
    }

    _newData(){
      return {
        v: 1,
        meta: { created: now(), name: "LocalAIStore" },

        // 辞典（PDF）由来
        dict: {
          loaded: false,
          pages: 0,
          headwords: 0,
          items: [] // {id, head, text, page}
        },

        // ユーザー学習
        kb: [],

        // 会話ログ
        conv: [],

        // 設定
        settings: {
          kbOnlyMode: false, // 学習データしか使わないモード
          topK: 4
        }
      };
    }

    ensureShape(){
      if(!this.data || typeof this.data !== 'object') this.data = this._newData();
      if(!this.data.meta) this.data.meta = {created: now(), name:"LocalAIStore"};

      if(!this.data.dict || typeof this.data.dict !== 'object'){
        this.data.dict = {loaded:false,pages:0,headwords:0,items:[]};
      }
      if(!Array.isArray(this.data.dict.items)) this.data.dict.items = [];

      if(!Array.isArray(this.data.kb)) this.data.kb = [];
      if(!Array.isArray(this.data.conv)) this.data.conv = [];

      if(!this.data.settings || typeof this.data.settings !== 'object'){
        this.data.settings = {kbOnlyMode:false, topK:4};
      }
      if(typeof this.data.settings.kbOnlyMode !== 'boolean') this.data.settings.kbOnlyMode = false;
      if(!Number.isFinite(this.data.settings.topK)) this.data.settings.topK = 4;
    }

    loadFromLocal(){
      const raw = localStorage.getItem(this.storageKey);
      if(!raw) return false;
      const obj = safeJsonParse(raw, null);
      if(!obj || typeof obj !== 'object') return false;
      this.data = obj;
      this.ensureShape();
      return true;
    }

    saveToLocal(){
      this.ensureShape();
      localStorage.setItem(this.storageKey, JSON.stringify(this.data));
      return true;
    }

    loadObject(obj){
      if(!obj || typeof obj !== 'object') throw new Error("Invalid AIdeta");
      this.data = obj;
      this.ensureShape();
      return true;
    }

    exportPlain(){
      this.ensureShape();
      return JSON.stringify(this.data, null, 2);
    }

    importPlain(text){
      const obj = safeJsonParse(text, null);
      if(!obj) throw new Error("Invalid JSON");
      this.loadObject(obj);
      this.saveToLocal();
      return true;
    }

    /* -----------------------------
       会話ログ
    ----------------------------- */
    addConv(role, text){
      this.ensureShape();
      this.data.conv.push({role, text: String(text||''), time: now()});
      if(this.data.conv.length > 4000){
        this.data.conv.splice(0, this.data.conv.length - 4000);
      }
      this.saveToLocal();
    }

    clearConv(){
      this.ensureShape();
      this.data.conv = [];
      this.saveToLocal();
    }

    /* -----------------------------
       学習（ユーザーKB）
    ----------------------------- */
    addKB(text, tags=[]){
      this.ensureShape();
      const t = normalizeText(text);
      if(!t) return {ok:false, reason:"empty"};
      if(isProbablyNoise(t)) return {ok:false, reason:"filtered"};

      const item = {
        id: makeId("kb"),
        title: t.slice(0, 80),
        text: t,
        tags: Array.isArray(tags) ? tags.slice(0,8) : [],
        weight: 1,
        created: now()
      };
      this.data.kb.push(item);
      this.saveToLocal();
      return {ok:true, item};
    }

    cleanKB(){
      this.ensureShape();
      const before = (this.data.kb||[]).length;
      const seen = new Set();
      const out = [];
      for(const it of (this.data.kb||[])){
        const txt = normalizeText(it.text||it.title||'');
        if(!txt) continue;
        if(seen.has(txt)) continue;
        seen.add(txt);
        out.push(it);
      }
      this.data.kb = out;
      this.saveToLocal();
      return {before, after: out.length};
    }

    maybeLearnFromUser(userText){
      const t = normalizeText(userText);
      if(!t) return {learned:false, reason:'empty'};

      // トリガ
      // 例:
      // 覚えて 〇〇は△△
      // 学習 〇〇は△△
      // 追加 〇〇は△△
      const m = t.match(/^(覚えて|学習|追加)\s*(.+)$/);
      if(!m) return {learned:false, reason:'no-trigger'};

      const payload = normalizeText(m[2]||'');
      if(!payload) return {learned:false, reason:'empty-payload'};
      if(isProbablyNoise(payload)) return {learned:false, reason:'filtered'};

      const r = this.addKB(payload);
      return {learned:r.ok, reason:r.ok?'ok':r.reason};
    }

    /* -----------------------------
       辞典（PDF）データ
    ----------------------------- */
    setDictItems(items, pages){
      this.ensureShape();
      this.data.dict.items = Array.isArray(items) ? items : [];
      this.data.dict.pages = Number(pages||0) || 0;
      this.data.dict.headwords = this.data.dict.items.length;
      this.data.dict.loaded = true;
      this.saveToLocal();
    }

    clearDict(){
      this.ensureShape();
      this.data.dict = {loaded:false,pages:0,headwords:0,items:[]};
      this.saveToLocal();
    }

    /* -----------------------------
       検索 / 回答生成
    ----------------------------- */
    _scoreTextAgainstQuery(text, q, qTokens){
      const txt = normalizeText(text);
      if(!txt) return 0;

      let score = 0;

      // 完全一致や包含
      if(txt === q) score += 10;
      if(txt.includes(q)) score += 6;

      const low = txt.toLowerCase();
      for(const qt of qTokens){
        if(!qt) continue;
        if(low.includes(qt)) score += 1.0;
      }

      // 少しだけ長さペナルティ（長文は弱め）
      if(txt.length > 600) score *= 0.85;
      if(txt.length > 1200) score *= 0.75;

      return score;
    }

    searchKB(userText, topK=4){
      this.ensureShape();
      const q = normalizeText(userText);
      if(!q) return [];

      const kb = this.data.kb || [];
      if(!kb.length) return [];

      const qTokens = tokenizeJaSimple(q);
      const scored = [];

      for(const it of kb){
        const txt = normalizeText((it.title||'') + "\n" + (it.text||''));
        const s = this._scoreTextAgainstQuery(txt, q, qTokens);
        if(s > 0){
          scored.push({score:s, it});
        }
      }

      scored.sort((a,b)=>b.score-a.score);
      return scored.slice(0, clamp(topK,1,8));
    }

    searchDict(userText, topK=4){
      this.ensureShape();
      const q = normalizeText(userText);
      if(!q) return [];

      const dict = this.data.dict || {};
      const items = Array.isArray(dict.items) ? dict.items : [];
      if(!items.length) return [];

      const qTokens = tokenizeJaSimple(q);
      const scored = [];

      for(const it of items){
        const txt = normalizeText((it.head||'') + "\n" + (it.text||''));
        const s = this._scoreTextAgainstQuery(txt, q, qTokens);
        if(s > 0){
          scored.push({score:s, it});
        }
      }

      scored.sort((a,b)=>b.score-a.score);
      return scored.slice(0, clamp(topK,1,8));
    }

    answer(userText, opts={}){
      this.ensureShape();
      const q = normalizeText(userText);
      if(!q) return {text:'（空です）', score:0, source:'none'};

      const topK = clamp(Number(opts.topK ?? this.data.settings.topK ?? 4), 1, 8);
      const kbOnly = !!(opts.kbOnly ?? this.data.settings.kbOnlyMode);

      // 学習トリガ
      const lr = this.maybeLearnFromUser(q);
      if(lr.learned){
        return {text:'了解。学習した。', score:10, source:'learn'};
      }

      // KB検索
      const kbHits = this.searchKB(q, topK);

      // kbOnlyMode
      if(kbOnly){
        if(!kbHits.length){
          return {text:'（学習データに該当がない）', score:0, source:'kb'};
        }
        let out = "【学習データ回答】\n";
        kbHits.forEach((h,i)=>{
          const t = normalizeText(h.it.text||h.it.title||'');
          out += `\n${i+1}. ${t}`;
        });
        return {text: out.trim(), score: kbHits[0].score, source:'kb'};
      }

      // 辞典検索
      const dictHits = this.searchDict(q, topK);

      // どっちが強いか
      const bestKB = kbHits[0]?.score || 0;
      const bestDict = dictHits[0]?.score || 0;

      // どっちも無い
      if(bestKB <= 0 && bestDict <= 0){
        return {text:'（学習データ/辞典に該当が見つからない）', score:0, source:'none'};
      }

      // KBが強い
      if(bestKB >= bestDict){
        let out = "【学習データ】\n";
        kbHits.forEach((h,i)=>{
          const t = normalizeText(h.it.text||h.it.title||'');
          out += `\n${i+1}. ${t}`;
        });
        return {text: out.trim(), score: bestKB, source:'kb'};
      }

      // 辞典が強い
      let out = "【国語辞典】\n";
      dictHits.forEach((h,i)=>{
        const head = normalizeText(h.it.head||'');
        const t = normalizeText(h.it.text||'');
        const p = Number(h.it.page||0);
        out += `\n${i+1}. ${head}\n${t}${p?`\n（p.${p}）`:''}\n`;
      });
      return {text: out.trim(), score: bestDict, source:'dict'};
    }
  }

  window.AIStore = AIStore;
})();