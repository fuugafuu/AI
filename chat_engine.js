/* chat_engine.js
   - Local chat engine (no API)
   - Uses: AICore (search/summarize), KB, Memory, Persona
   - Provides: AIChat.ask()

   Expected global:
     - window.AICore (from ai_core.js)
     - window.AICrypto (optional)
*/

(function(){
  "use strict";

  // ========= Utils =========
  const now = ()=>Date.now();

  const normalize = (t)=>{
    return (window.AICore?.normalizeText ? window.AICore.normalizeText(t) : String(t||"").trim());
  };

  const safeJsonParse = (s, fallback=null)=>{
    try{ return JSON.parse(s); }catch(e){ return fallback; }
  };

  const clamp = (v,min,max)=>Math.max(min, Math.min(max, v));

  function escapeHtml(s){
    return String(s||"")
      .replaceAll("&","&amp;")
      .replaceAll("<","&lt;")
      .replaceAll(">","&gt;")
      .replaceAll('"',"&quot;")
      .replaceAll("'","&#39;");
  }

  // ========= Default Persona =========
  function defaultPersona(){
    return {
      name: "LocalAI",
      tone: "friendly",
      style: "structured",
      lang: "ja",
      verbosity: "normal",
      safety: "basic",
      rules: [
        "分からないことは分からないと言う",
        "推測は推測だと明記する",
        "手順は箇条書きで簡潔に",
        "コードは必要な時だけ出す"
      ]
    };
  }

  // ========= Memory =========
  // short memory: last N turns
  function createMemory(maxTurns=18){
    return {
      maxTurns,
      turns: [] // {role:'user'|'assistant', text, t}
    };
  }

  function memoryPush(mem, role, text){
    if(!mem) return;
    mem.turns.push({role, text, t: now()});
    if(mem.turns.length > mem.maxTurns){
      mem.turns.splice(0, mem.turns.length - mem.maxTurns);
    }
  }

  function memoryToText(mem){
    if(!mem || !mem.turns.length) return "";
    // compact transcript
    const lines = [];
    for(const tr of mem.turns){
      const tag = tr.role==="user" ? "User" : "AI";
      const tx = normalize(tr.text).replace(/\n{3,}/g,"\n\n");
      if(!tx) continue;
      lines.push(`${tag}: ${tx}`);
    }
    return lines.join("\n");
  }

  // ========= Intent Guess =========
  function guessIntent(q){
    const s = normalize(q).toLowerCase();

    if(/直して|修正|バグ|動かない|エラー|原因|なんで/i.test(s)) return "debug";
    if(/作って|作成|実装|コード|html|css|js|javascript/i.test(s)) return "code";
    if(/要約|まとめ|短く|簡単に/i.test(s)) return "summarize";
    if(/説明|教えて|とは|意味/i.test(s)) return "explain";
    if(/アイデア|提案|おすすめ/i.test(s)) return "idea";
    if(/雑談|話そう|ひま/i.test(s)) return "chat";

    return "general";
  }

  // ========= Answer Builder =========
  function buildSystemPreface(persona){
    const p = persona || defaultPersona();
    // This is not a real system prompt; just internal guidance.
    const rules = (p.rules||[]).map(r=>"- "+r).join("\n");
    return `Persona: ${p.name}
Tone: ${p.tone}
Style: ${p.style}
Lang: ${p.lang}
Verbosity: ${p.verbosity}
Rules:
${rules}`;
  }

  function makeContextPack({kb, memory, query, persona, hits}){
    // pack for debugging / transparency
    return {
      query: normalize(query),
      persona: persona || defaultPersona(),
      memoryTurns: memory?.turns?.length || 0,
      kbSize: kb?.length || 0,
      hits: (hits||[]).map(h=>({
        id: h.item?.id,
        title: h.item?.title,
        score: h.score
      }))
    };
  }

  function simpleChatFallback(query, persona){
    const q = normalize(query);
    const p = persona || defaultPersona();

    if(!q) return "入力が空っぽだよ。何か聞いて！";

    // very small talk
    if(/こんにちは|こんちは|やあ|hi|hello/i.test(q)) return "こんにちは！今日は何作ってる？";
    if(/ありがとう|助かった|サンキュ/i.test(q)) return "どういたしまして。次も一緒に直そう。";

    // default
    if(p.style==="structured"){
      return [
        "了解。",
        "もう少し情報があると正確に答えられる。",
        "",
        "・今の状況",
        "・やりたいこと",
        "・出ているエラー（あれば）",
        "",
        "この3つを教えて。"
      ].join("\n");
    }
    return "了解。もう少し詳しく教えて！";
  }

  function formatAnswer(query, intent, hits, kb, persona, memory){
    // 1) if KB hits exist -> use AICore.buildAnswer
    if(window.AICore && hits && hits.length){
      const base = window.AICore.buildAnswer(query, hits);

      // Add intent-specific finishing
      if(intent==="debug"){
        return base + "\n\n【次の一手】\n・F12 → Consoleの赤いエラーを貼ってください\n・もしくは該当HTMLのscript部分を分割で送ってください";
      }
      if(intent==="summarize"){
        return base + "\n\n必要なら、要約の長さ（1行/3行/10行）も指定してOK。";
      }
      return base;
    }

    // 2) no KB -> fallback
    return simpleChatFallback(query, persona);
  }

  // ========= Public Chat Engine =========
  function createChatEngine(opts={}){
    const engine = {
      persona: opts.persona || defaultPersona(),
      memory: opts.memory || createMemory(opts.maxTurns || 18),
      kb: Array.isArray(opts.kb) ? opts.kb : [],
      lastHits: [],
      lastQuery: "",
      lastAnswer: "",
      lastDebug: null,

      setKB(newKB){
        this.kb = Array.isArray(newKB) ? newKB : [];
      },

      setPersona(p){
        this.persona = p || defaultPersona();
      },

      clearMemory(){
        this.memory = createMemory(this.memory?.maxTurns || 18);
      },

      exportState(){
        return {
          persona: this.persona,
          memory: this.memory,
          kb: this.kb,
          t: now()
        };
      },

      importState(state){
        if(!state || typeof state!=="object") return;
        if(state.persona) this.persona = state.persona;
        if(state.memory) this.memory = state.memory;
        if(Array.isArray(state.kb)) this.kb = state.kb;
      },

      // ---- main: ask ----
      ask(query, options={}){
        const q = normalize(query);
        const persona = this.persona || defaultPersona();
        const intent = guessIntent(q);

        // push user turn
        memoryPush(this.memory, "user", q);

        // decay weights (optional)
        if(window.AICore && typeof window.AICore.reweightAll==="function"){
          try{ window.AICore.reweightAll(this.kb); }catch(e){}
        }

        // build context
        let hits = [];
        let idf = null;

        if(window.AICore && this.kb && this.kb.length){
          try{
            const pack = window.AICore.pickBestContext(this.kb, q, {});
            idf = pack.idf;
            hits = pack.hits || [];
          }catch(e){
            hits = [];
          }
        }

        // compose answer
        const answer = formatAnswer(q, intent, hits, this.kb, persona, this.memory);

        // push assistant turn
        memoryPush(this.memory, "assistant", answer);

        // store last
        this.lastHits = hits;
        this.lastQuery = q;
        this.lastAnswer = answer;

        // debug pack
        this.lastDebug = {
          sys: buildSystemPreface(persona),
          intent,
          context: makeContextPack({
            kb: this.kb,
            memory: this.memory,
            query: q,
            persona,
            hits
          })
        };

        // return
        return {
          ok: true,
          query: q,
          answer,
          intent,
          hits,
          debug: options.debug ? this.lastDebug : null
        };
      },

      // ---- feedback: good/bad ----
      feedback(isGood, lr=1.0){
        if(!window.AICore) return {ok:false, error:"AICore missing"};
        if(!this.lastQuery) return {ok:false, error:"No last query"};
        try{
          window.AICore.applyFeedback(this.kb, this.lastHits, !!isGood, lr);
          return {ok:true};
        }catch(e){
          return {ok:false, error:e.message || String(e)};
        }
      }
    };

    return engine;
  }

  // Export
  window.AIChat = {
    createChatEngine,
    defaultPersona
  };

})();