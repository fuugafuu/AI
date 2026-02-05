/* chat_engine_learn_only.js
   - Learn-Only Chat Engine (NO KB)
   - Uses only: AILearn store (Q/A learning data)
   - Behavior:
       - search similar past Q
       - if strong match -> reuse/merge answers
       - else -> say "学習不足"

   Requires:
     - window.AICore
     - window.AILearn
*/

(function(){
  "use strict";

  const now = ()=>Date.now();
  const clamp = (v,min,max)=>Math.max(min, Math.min(max, v));

  function normalize(t){
    return (window.AICore?.normalizeText ? window.AICore.normalizeText(t) : String(t||"").trim());
  }

  function short(s, n=260){
    s = normalize(s);
    if(s.length<=n) return s;
    return s.slice(0,n)+"…";
  }

  function defaultPersona(){
    return {
      name: "LearnOnlyAI",
      lang: "ja",
      tone: "neutral",
      style: "direct",
      verbosity: "normal"
    };
  }

  function guessIntent(q){
    const s = normalize(q).toLowerCase();
    if(/直して|修正|バグ|動かない|エラー|原因/i.test(s)) return "debug";
    if(/作って|作成|実装|コード|html|css|js|javascript/i.test(s)) return "code";
    if(/要約|まとめ|短く/i.test(s)) return "summarize";
    if(/説明|教えて|とは|意味/i.test(s)) return "explain";
    return "general";
  }

  function createMemory(maxTurns=16){
    return { maxTurns, turns: [] };
  }
  function memoryPush(mem, role, text){
    if(!mem) return;
    mem.turns.push({role, text: normalize(text), t: now()});
    if(mem.turns.length > mem.maxTurns){
      mem.turns.splice(0, mem.turns.length - mem.maxTurns);
    }
  }

  function buildLearnOnlyAnswer(query, learnHits, intent){
    const q = normalize(query);
    if(!q) return "入力が空です。";

    if(!learnHits || learnHits.length===0){
      return [
        "学習データに一致する内容がありません。",
        "",
        "このモードは「学習した会話」だけで答えます。",
        "まずは何か質問 → AIの回答 → 👍で学習を増やしてください。",
        "",
        "【ヒント】",
        "・質問は短く具体的にすると学習が効きます",
        "・同じ言い方で繰り返すと強化されます"
      ].join("\n");
    }

    // best match
    const top = learnHits[0];

    // confidence from score (rough)
    const score = top.score || 0;
    const conf =
      score >= 1.2 ? "かなり高い" :
      score >= 0.75 ? "高い" :
      score >= 0.45 ? "中くらい" :
      "低い";

    // If score is too low -> refuse
    if(score < 0.28){
      return [
        "学習データは見つかりましたが、一致度が低いです。",
        "（このモードでは推測回答をしません）",
        "",
        "もう少し同じ言い方で質問するか、先にその話題を学習させてください。",
        "",
        "【見つかった学習】",
        `・質問: ${short(top.item.q, 80)}`,
        `・一致度: ${score.toFixed(3)}（${conf}）`
      ].join("\n");
    }

    // Use top 1-2 answers, merge if needed
    const use = learnHits.slice(0, 2);
    const merged = [];
    merged.push("学習データから回答します。");
    merged.push("");

    for(let i=0;i<use.length;i++){
      merged.push(`【学習参照 ${i+1}】一致度=${(use[i].score||0).toFixed(3)}`);
      merged.push("Q: " + short(use[i].item.q, 120));
      merged.push("A: " + short(use[i].item.a, 500));
      merged.push("");
    }

    // Provide final answer as the best answer, with optional tiny adaptation
    const bestAnswer = normalize(top.item.a);

    // Intent-based post-process: keep answer but add minimal structure
    if(intent==="debug"){
      return [
        "（学習済み回答）",
        "",
        bestAnswer,
        "",
        "※一致度が高い学習を元に返しています。"
      ].join("\n");
    }

    if(intent==="code"){
      return [
        "（学習済み回答）",
        "",
        bestAnswer
      ].join("\n");
    }

    return [
      bestAnswer,
      "",
      `（一致度: ${score.toFixed(3)} / ${conf}）`
    ].join("\n");
  }

  function createLearnOnlyEngine(opts={}){
    const engine = {
      persona: opts.persona || defaultPersona(),
      memory: createMemory(opts.maxTurns || 16),

      // Learn store (persistent)
      learn: null,

      // last
      lastQuery: "",
      lastAnswer: "",
      lastLearnHits: [],
      lastIntent: "general",

      init(){
        // create store
        if(!window.AILearn) throw new Error("AILearn missing (learning_store.js not loaded)");
        this.learn = window.AILearn.createStore({
          storageKey: opts.storageKey || "AI_LEARN_STORE_V1",
          maxItems: opts.maxItems || 1200
        });
        return this;
      },

      ask(query, options={}){
        const q = normalize(query);
        this.lastQuery = q;

        const intent = guessIntent(q);
        this.lastIntent = intent;

        memoryPush(this.memory, "user", q);

        // Search ONLY learning store
        const hits = this.learn.search(q, 6);
        this.lastLearnHits = hits;

        const answer = buildLearnOnlyAnswer(q, hits, intent);
        this.lastAnswer = answer;

        memoryPush(this.memory, "assistant", answer);

        // Save the turn as learning candidate ALWAYS (rating decides strength)
        // This is important: the store becomes your "brain".
        this.learn.addTurn(q, answer);

        return {
          ok: true,
          query: q,
          answer,
          intent,
          learnHits: hits,
          debug: options.debug ? {
            intent,
            learnHits: hits.map(h=>({score:h.score, q:h.item.q}))
          } : null
        };
      },

      feedback(isGood){
        if(!this.learn) return {ok:false, error:"learn store not initialized"};
        const it = this.learn.rateLast(!!isGood);
        if(!it) return {ok:false, error:"no last item"};
        return {ok:true, item:it};
      },

      exportLearning(){
        if(!this.learn) return null;
        return this.learn.export();
      },

      importLearning(obj){
        if(!this.learn) return false;
        return this.learn.import(obj);
      },

      clearLearning(){
        if(!this.learn) return false;
        this.learn.clear();
        return true;
      }
    };

    return engine.init();
  }

  window.AIChatLearnOnly = {
    createLearnOnlyEngine
  };

})();