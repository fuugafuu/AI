/* app.js
   - UI wiring for Advanced Local AI — Ultimate Dashboard
   - Requires globals: AICore (ai_core.js), AICrypto (crypto_aideta.js)
   - Uses pdfjs (loaded via CDN in index.html)
*/

(function(){
  'use strict';

  // --- LocalStorage keys ---
  const LS_KB = 'adv_kb_dashboard_v1';
  const LS_MEM = 'adv_mem_dashboard_v1';
  const LS_CONV = 'adv_conv_dashboard_v1';
  const LS_TRAIN = 'adv_train_dashboard_v1';
  const LS_META = 'adv_meta_dashboard_v1';

  // --- State ---
  let KB = JSON.parse(localStorage.getItem(LS_KB) || '[]');
  let MEM = JSON.parse(localStorage.getItem(LS_MEM) || '{}');
  let CONV = JSON.parse(localStorage.getItem(LS_CONV) || '[]');
  let TRAIN = JSON.parse(localStorage.getItem(LS_TRAIN) || '[]');
  let META = JSON.parse(localStorage.getItem(LS_META) || JSON.stringify({name:'Advanced Local AI Dashboard', created:Date.now()}));

  // --- DOM refs ---
  const $ = id => document.getElementById(id);
  const sysStatus = $('sysStatus');
  const kuStatus = $('kuStatus');

  // ingest
  const urlInput = $('urlInput');
  const btnFetch = $('btnFetch');
  const useProxy = $('useProxy');
  const proxyUrl = $('proxyUrl');
  const htmlPaste = $('htmlPaste');
  const btnParsePaste = $('btnParsePaste');
  const btnUploadHtml = $('btnUploadHtml');
  const fileHtml = $('fileHtml');
  const pdfFile = $('pdfFile');
  const btnParsePdf = $('btnParsePdf');
  const pdfStatus = $('pdfStatus');
  const summRadios = document.getElementsByName('summAlg');
  const trWindow = $('trWindow');
  const trDamping = $('trDamping');
  const trIter = $('trIter');
  const trTopN = $('trTopN');
  const bertEndpointInput = $('bertEndpoint'); // settings input
  const bertHeadersInput = $('bertHeaders'); // settings input
  const bertUrl = $('bertUrl'); // ingest-local (if present)
  const bertHeader = $('bertHeader');

  const autoAddKbCheckbox = $('autoAddKb');
  const autoAddMemCheckbox = $('autoAddMem');

  // sidebar controls & KB list
  const kbSearch = $('kbSearch');
  const kbSort = $('kbSort');
  const minWeight = $('minWeight');
  const btnApplyFilter = $('btnApplyFilter');
  const btnClearFilter = $('btnClearFilter');

  const btnExportAll = $('btnExportAll');
  const btnClearAll = $('btnClearAll');

  // KB tab
  const kbInput = $('kbInput');
  const btnAddKb = $('btnAddKb');
  const btnExportKb = $('btnExportKb');
  const btnImportKb = $('btnImportKb');
  const fileKb = $('fileKb');
  const kbListSearch = $('kbListSearch');
  const kbListSort = $('kbListSort');
  const btnKbRefresh = $('btnKbRefresh');
  const kbList = $('kbList');
  const kbDetail = $('kbDetail');

  // Training
  const trainInput = $('trainInput');
  const btnAddTrain = $('btnAddTrain');
  const btnExportTrain = $('btnExportTrain');
  const btnImportTrain = $('btnImportTrain');
  const fileTrain = $('fileTrain');
  const btnRetrain = $('btnRetrain');
  const btnAutoTrainToggle = $('btnAutoTrainToggle');
  const learningRate = $('learningRate');
  const lrVal = $('lrVal');
  const btnEval = $('btnEval');
  const evalRes = $('evalRes');

  // AIdeta
  const aidePass = $('aidePass');
  const btnExportAide = $('btnExportAide');
  const btnImportAide = $('btnImportAide');
  const fileAide = $('fileAide');

  // Chat
  const chatBox = $('chatBox');
  const btnSend = $('btnSend');
  const chatLog = $('log');
  const mainLog = $('mainLog');
  const btnGood = $('btnGood');
  const btnBad = $('btnBad');

  // CodeGen
  const codeIntent = $('codeIntent');
  const codeEditor = $('codeEditor');
  const btnGenCode = $('btnGenCode');
  const btnPreviewCode = $('btnPreviewCode');
  const btnDownloadCode = $('btnDownloadCode');
  const previewFrame = $('previewFrame');

  // chart / stats
  const weightChartContainer = $('weightChartContainer');
  const statConv = $('statConv');
  const statKb = $('statKb');
  const statMem = $('statMem');

  // settings
  const enableIndexAutoRebuild = $('enableIndexAutoRebuild');

  // tabs
  const tabs = document.querySelectorAll('.tab');
  const panes = document.querySelectorAll('.tabPane');
  function showTab(name){
    panes.forEach(p => p.style.display = p.id === 'tab-' + name ? '' : 'none');
    tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  }
  tabs.forEach(t => t.addEventListener('click', ()=> showTab(t.dataset.tab)));

  // --- helpers ---
  function uid(prefix='id'){ return prefix + '_' + Math.random().toString(36).slice(2,10); }
  function saveAll(){
    localStorage.setItem(LS_KB, JSON.stringify(KB));
    localStorage.setItem(LS_MEM, JSON.stringify(MEM));
    localStorage.setItem(LS_CONV, JSON.stringify(CONV));
    localStorage.setItem(LS_TRAIN, JSON.stringify(TRAIN));
    localStorage.setItem(LS_META, JSON.stringify(META));
    renderStats();
    if(enableIndexAutoRebuild && enableIndexAutoRebuild.checked){
      try{ AICore.buildGlobalIdf(KB); }catch(e){}
    }
  }
  function renderStats(){
    if(statConv) statConv.textContent = CONV.length;
    if(statKb) statKb.textContent = KB.length;
    if(statMem) statMem.textContent = Object.keys(MEM).length;
  }
  function appendMainLog(text){
    if(!mainLog) return;
    const d = document.createElement('div');
    d.className = 'kvSmall';
    d.textContent = text;
    mainLog.appendChild(d);
    mainLog.scrollTop = mainLog.scrollHeight;
    console.log('[mainLog]', text);
  }
  function appendLog(role, text){
    if(!chatLog) return;
    const div = document.createElement('div');
    div.className = 'kvSmall';
    div.innerHTML = `<strong>${role==='user' ? 'あなた' : role==='ai' ? 'AI' : 'SYS'}:</strong> ${escapeHtml(String(text))}`;
    chatLog.appendChild(div);
    chatLog.scrollTop = chatLog.scrollHeight;
    console.log('[chat]', role, text);
  }
  function escapeHtml(s){ return String(s).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

  // Render weight chart (simple bars)
  function renderWeightChart(){
    if(!weightChartContainer) return;
    weightChartContainer.innerHTML = '';
    if(KB.length === 0){
      weightChartContainer.innerHTML = '<div class="small">KBが空です。データを追加してください。</div>';
      return;
    }
    const items = KB.slice().sort((a,b)=> (b.weight||1) - (a.weight||1)).slice(0,50);
    const maxW = Math.max(...items.map(i=>i.weight||1), 1);
    items.forEach(it=>{
      const row = document.createElement('div');
      row.className = 'barRow';
      const label = document.createElement('div');
      label.className = 'barLabel';
      label.textContent = (it.title || it.text || '').slice(0,60);
      const barWrap = document.createElement('div');
      barWrap.style.flex = '1';
      const bar = document.createElement('div');
      bar.className = 'bar';
      const pct = Math.max(4, Math.round(((it.weight||1) / maxW) * 100));
      bar.style.width = pct + '%';
      barWrap.appendChild(bar);
      const w = document.createElement('div');
      w.className = 'kvSmall';
      w.style.minWidth = '60px';
      w.textContent = (it.weight||1).toFixed(2);
      row.appendChild(label);
      row.appendChild(barWrap);
      row.appendChild(w);
      weightChartContainer.appendChild(row);
    });
  }

  // Render KB list
  function renderKbListFiltered(){
    if(!kbList) return;
    const q = (kbListSearch && kbListSearch.value) ? kbListSearch.value.toLowerCase() : '';
    const sideQ = (kbSearch && kbSearch.value) ? kbSearch.value.toLowerCase() : '';
    const combinedQ = q || sideQ;
    const sort = (kbListSort && kbListSort.value) ? kbListSort.value : (kbSort? kbSort.value : 'new');
    const minWVal = parseFloat(minWeight && minWeight.value) || -Infinity;

    let items = KB.slice();
    if(combinedQ) items = items.filter(i => (i.text||'').toLowerCase().includes(combinedQ) || (i.title||'').toLowerCase().includes(combinedQ));
    if(isFinite(minWVal)) items = items.filter(i => (i.weight||1) >= minWVal);
    if(sort === 'new') items.sort((a,b)=> (b.createdAt || 0) - (a.createdAt || 0));
    if(sort === 'weight_desc') items.sort((a,b)=> (b.weight||1) - (a.weight||1));
    if(sort === 'weight_asc') items.sort((a,b)=> (a.weight||1) - (b.weight||1));

    kbList.innerHTML = '';
    items.forEach(it=>{
      const el = document.createElement('div');
      el.className = 'kb-item';
      el.innerHTML = `<div style="flex:1">${escapeHtml((it.title||'').slice(0,200))}</div>
        <div style="min-width:140px;text-align:right">
          <span class="kvSmall">w:${(it.weight||1).toFixed(2)}</span>
          <button class="smallbtn edit-kb" data-id="${it.id}">編集</button>
        </div>`;
      el.querySelector('.edit-kb').addEventListener('click', (e)=>{
        e.stopPropagation();
        showKbDetail(it.id);
      });
      el.addEventListener('click', ()=> appendLog('ai', (it.text||'').slice(0,300)));
      kbList.appendChild(el);
    });
  }

  function showKbDetail(id){
    const it = KB.find(x=>x.id===id);
    if(!it) return;
    if(!kbDetail) return;
    kbDetail.innerHTML = `
      <div class="meta">
        <strong>Title</strong>
        <div style="margin-top:6px">${escapeHtml(it.title || '')}</div>
        <div style="margin-top:8px"><strong>Text</strong><div style="margin-top:6px;white-space:pre-wrap">${escapeHtml(it.text || '')}</div></div>
        <div style="margin-top:8px"><strong>Weight:</strong> ${Number(it.weight||1).toFixed(3)}</div>
        <div style="margin-top:8px">
          <button id="incW" class="smallbtn">+</button>
          <button id="decW" class="smallbtn">-</button>
          <button id="editKB" class="smallbtn">編集</button>
          <button id="delKB" class="smallbtn">削除</button>
        </div>
      </div>
    `;
    const inc = $('incW'), dec = $('decW'), del = $('delKB'), edit = $('editKB');
    if(inc) inc.addEventListener('click', ()=>{
      it.weight = (it.weight||1) + 1;
      saveAll(); renderKbListFiltered(); renderWeightChart(); showKbDetail(id);
    });
    if(dec) dec.addEventListener('click', ()=>{
      it.weight = Math.max(0.05, (it.weight||1) - 1);
      saveAll(); renderKbListFiltered(); renderWeightChart(); showKbDetail(id);
    });
    if(del) del.addEventListener('click', ()=>{
      if(!confirm('削除しますか？')) return;
      KB = KB.filter(k=>k.id !== id);
      saveAll(); renderKbListFiltered(); renderWeightChart();
      kbDetail.innerHTML = '削除しました';
    });
    if(edit) edit.addEventListener('click', ()=>{
      // show simple inline editor
      const newText = prompt('テキストを編集してください', it.text || '');
      if(newText !== null){
        it.text = String(newText).trim();
        it.title = (it.text||'').slice(0,24);
        it.updatedAt = Date.now();
        saveAll(); renderKbListFiltered(); renderWeightChart(); showKbDetail(id);
      }
    });
  }

  // Add KB item (normalized)
  function addKbItem(text, source='manual'){
    const t = String(text||'').trim();
    if(!t) return null;
    const item = {
      id: uid('kb'),
      title: (t.slice(0,40) || 'KB'),
      text: t,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      weight: 1,
      source
    };
    KB.unshift(item);
    saveAll();
    renderKbListFiltered();
    renderWeightChart();
    return item;
  }

  function addMemItem(key, val){
    if(!key) return;
    MEM[String(key)] = String(val || '');
    saveAll();
  }

  // --- Summarization (TextRank or BERT) ---
  async function callBertSummarizer(text, endpoint, headers){
    const payload = { text };
    const res = await fetch(endpoint, {
      method:'POST',
      headers: Object.assign({'Content-Type':'application/json'}, headers||{}),
      body: JSON.stringify(payload)
    });
    if(!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    if(j.summary) return j.summary;
    if(j.summaries && Array.isArray(j.summaries)) return j.summaries.join('\n');
    return JSON.stringify(j).slice(0,2000);
  }

  async function summarizeText(rawText){
    const text = String(rawText || '').trim();
    if(!text) return '';
    const alg = Array.from(summRadios).find(r=>r.checked)?.value || 'textrank';
    if(alg === 'bert'){
      // prefer settings bertEndpoint, else local bertUrl
      const ep = (bertEndpointInput && bertEndpointInput.value && bertEndpointInput.value.trim()) ||
                 (bertUrl && bertUrl.value && bertUrl.value.trim());
      if(!ep){
        appendMainLog('BERT endpoint 未設定。TextRank にフォールバックします');
        return AICore.textrankSummarize(text, {
          topN: Number(trTopN.value||3),
          windowSize: Number(trWindow.value||2),
          damping: Number(trDamping.value||0.85),
          iterations: Number(trIter.value||100)
        });
      }
      let hdrs = {};
      try{
        const s1 = (bertHeadersInput && bertHeadersInput.value) ? bertHeadersInput.value.trim() : '';
        const s2 = (bertHeader && bertHeader.value) ? bertHeader.value.trim() : '';
        hdrs = Object.assign({}, JSON.parse(s1 || '{}'), JSON.parse(s2 || '{}'));
      }catch(e){
        appendMainLog('BERT headers JSON parse error; ignoring headers');
        hdrs = {};
      }
      try{
        const out = await callBertSummarizer(text.slice(0, 20000), ep, hdrs);
        return String(out || '').trim() || text.slice(0, 800);
      }catch(e){
        appendMainLog('BERT call failed: ' + (e && e.message ? e.message : e));
        return AICore.textrankSummarize(text, {
          topN: Number(trTopN.value||3),
          windowSize: Number(trWindow.value||2),
          damping: Number(trDamping.value||0.85),
          iterations: Number(trIter.value||100)
        });
      }
    }

    // default: TextRank via AICore
    return AICore.textrankSummarize(text, {
      topN: Number(trTopN.value||3),
      windowSize: Number(trWindow.value||2),
      damping: Number(trDamping.value||0.85),
      iterations: Number(trIter.value||100)
    });
  }

  // --- PDF parsing helper (pdfjs-dist) ---
  async function parsePdfArrayBuffer(arrayBuffer){
    try{
      if(window.pdfjsLib && !window.pdfjsLib.GlobalWorkerOptions.workerSrc){
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://unpkg.com/pdfjs-dist/build/pdf.worker.min.js';
      }
      const pdf = await window.pdfjsLib.getDocument({data: arrayBuffer}).promise;
      const N = pdf.numPages;
      let fullText = '';
      for(let p=1;p<=N;p++){
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        fullText += content.items.map(i=>i.str).join(' ') + '\n\n';
      }
      return { ok: true, text: fullText };
    }catch(e){
      return { ok:false, error: String(e) };
    }
  }

  // --- Search / Reply ---
  function buildIndex(){
    try{
      // AICore provides buildGlobalIdf but returns idf map; keep simple
      return AICore.buildGlobalIdf(KB);
    }catch(e){
      console.warn('buildIndex failed', e);
      return null;
    }
  }

  function generateReply(prompt){
    if(!prompt) return '質問を入力してください';
    const pick = AICore.pickBestContext(KB, prompt);
    const ans = AICore.buildAnswer(prompt, pick.hits);
    return ans;
  }

  // --- Code preview / download ---
  let lastPreviewURL = null;
  function updatePreview(){
    const code = codeEditor ? (codeEditor.value || '') : '';
    if(!previewFrame) return;
    if(lastPreviewURL) URL.revokeObjectURL(lastPreviewURL);
    const blob = new Blob([code], { type:'text/html' });
    lastPreviewURL = URL.createObjectURL(blob);
    previewFrame.src = lastPreviewURL;
  }
  function downloadText(filename, text){
    const blob = new Blob([text], { type:'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  // --- Wire events (single place) ---
  function wireEvents(){
    // Summ UI toggle
    Array.from(summRadios).forEach(r => r.addEventListener('change', ()=>{
      const v = Array.from(summRadios).find(x=>x.checked)?.value;
      const tex = document.getElementById('textrankParams');
      const bert = document.getElementById('bertParams');
      if(tex) tex.style.display = (v==='textrank') ? '' : 'none';
      if(bert) bert.style.display = (v==='bert') ? '' : 'none';
    }));

    // Sidebar filters
    if(btnApplyFilter) btnApplyFilter.addEventListener('click', ()=>{ renderKbListFiltered(); renderWeightChart(); appendMainLog('フィルタ適用'); });
    if(btnClearFilter) btnClearFilter.addEventListener('click', ()=>{ if(kbSearch) kbSearch.value=''; if(minWeight) minWeight.value=''; renderKbListFiltered(); renderWeightChart(); appendMainLog('フィルタクリア'); });

    // KB refresh
    if(btnKbRefresh) btnKbRefresh.addEventListener('click', ()=>{ renderKbListFiltered(); renderWeightChart(); appendMainLog('KB更新'); });

    // Ingest: fetch URL
    if(btnFetch){
      btnFetch.addEventListener('click', async ()=>{
        const url = (urlInput && urlInput.value) ? urlInput.value.trim() : '';
        if(!url){ appendMainLog('URL を入力してください'); return; }
        appendMainLog('fetch: ' + url);
        try{
          let target = url;
          if(useProxy && useProxy.checked && proxyUrl && proxyUrl.value.trim()){
            target = proxyUrl.value.trim() + encodeURIComponent(url);
          }
          const res = await fetch(target, { mode:'cors' });
          if(!res.ok) throw new Error('HTTP ' + res.status);
          const html = await res.text();
          const txt = AICore.normalizeText( (new DOMParser()).parseFromString(html, 'text/html').body.innerText || '' );
          appendMainLog('抽出:' + txt.length + ' chars');
          const summary = await summarizeText(txt);
          appendLog('ai', '要約: ' + summary.slice(0,600));
          if(autoAddKbCheckbox && autoAddKbCheckbox.checked){
            addKbItem(summary, 'fetch:' + url);
            appendMainLog('KBに追加しました');
          }
          if(autoAddMemCheckbox && autoAddMemCheckbox.checked){
            addMemItem('fetch:'+url, summary);
            appendMainLog('MEMに追加しました');
          }
        }catch(e){
          appendMainLog('Fetch失敗: ' + (e && e.message ? e.message : e));
        }
      });
    }

    // Paste parse
    if(btnParsePaste){
      btnParsePaste.addEventListener('click', async ()=>{
        const html = htmlPaste ? (htmlPaste.value || '') : '';
        if(!html.trim()){ appendMainLog('HTML を貼り付けてください'); return; }
        appendMainLog('貼り付けを解析');
        try{
          const txt = AICore.normalizeText(AICore.splitSentencesJP(html).join('\n'));
          // fallback: extract visible text by parsing
          const extracted = (new DOMParser()).parseFromString(html, 'text/html').body.innerText || html;
          const summary = await summarizeText(extracted);
          appendLog('ai', '要約: ' + summary.slice(0,600));
          if(autoAddKbCheckbox && autoAddKbCheckbox.checked){
            addKbItem(summary, 'paste');
            appendMainLog('KBに追加しました');
          }
          if(autoAddMemCheckbox && autoAddMemCheckbox.checked){
            addMemItem('paste_' + Date.now(), summary);
            appendMainLog('MEMに追加しました');
          }
        }catch(e){
          appendMainLog('貼付け解析失敗: ' + (e && e.message ? e.message : e));
        }
      });
    }

    // Upload HTML file
    if(btnUploadHtml && fileHtml){
      btnUploadHtml.addEventListener('click', ()=> fileHtml.click());
      fileHtml.addEventListener('change', async ()=>{
        const f = fileHtml.files && fileHtml.files[0];
        if(!f) return;
        try{
          const html = await f.text();
          htmlPaste.value = html.slice(0, 500000);
          appendMainLog('HTMLファイル読み込み完了（貼り付け欄へ）');
        }catch(e){
          appendMainLog('HTML 読み込み失敗: ' + e.message);
        }
      });
    }

    // PDF parse
    if(btnParsePdf && pdfFile){
      btnParsePdf.addEventListener('click', async ()=>{
        const f = pdfFile.files && pdfFile.files[0];
        if(!f){ appendMainLog('PDF を選択してください'); return; }
        pdfStatus.textContent = '解析中...';
        appendMainLog('PDF解析: ' + f.name);
        try{
          const buf = await f.arrayBuffer();
          const res = await parsePdfArrayBuffer(buf);
          if(!res.ok){ appendMainLog('PDF解析失敗: ' + res.error); pdfStatus.textContent = '解析失敗'; return; }
          pdfStatus.textContent = '解析完了（長さ:' + res.text.length + '）';
          const summary = await summarizeText(res.text);
          appendLog('ai', 'PDF要約: ' + summary.slice(0,800));
          if(autoAddKbCheckbox && autoAddKbCheckbox.checked){
            addKbItem(summary, 'pdf:' + f.name);
            appendMainLog('PDF要約をKBに追加しました');
          }
        }catch(e){
          appendMainLog('PDF失敗: ' + (e && e.message ? e.message : e));
          pdfStatus.textContent = '解析失敗';
        }
      });
    }

    // KB add / export / import
    if(btnAddKb) btnAddKb.addEventListener('click', ()=>{ const t = kbInput ? kbInput.value.trim() : ''; if(!t){ appendMainLog('KB入力が空です'); return; } addKbItem(t, 'manual'); if(kbInput) kbInput.value=''; appendMainLog('KBに追加しました'); });
    if(btnExportKb) btnExportKb.addEventListener('click', ()=>{ downloadText('kb.json', JSON.stringify(KB, null, 2)); appendMainLog('KBエクスポート'); });
    if(btnImportKb && fileKb){ btnImportKb.addEventListener('click', ()=> fileKb.click()); fileKb.addEventListener('change', async ()=>{ const f = fileKb.files && fileKb.files[0]; if(!f) return; try{ const txt = await f.text(); const j = JSON.parse(txt); if(!Array.isArray(j)) throw new Error('配列ではありません'); KB = j; saveAll(); renderKbListFiltered(); renderWeightChart(); appendMainLog('KBインポート完了'); }catch(e){ appendMainLog('KBインポート失敗: ' + (e && e.message ? e.message : e)); } }); }

    // TRAIN add / export / import
    if(btnAddTrain) btnAddTrain.addEventListener('click', ()=>{ const raw = trainInput ? trainInput.value.trim() : ''; if(!raw){ appendMainLog('TRAIN入力が空です'); return; } try{ const arr = JSON.parse(raw); if(!Array.isArray(arr)) throw new Error('配列で'); TRAIN = TRAIN.concat(arr.map(o=>({ prompt: o.prompt||o.q||o.p, label: o.label||o.a||o.ans }))); saveAll(); trainInput.value=''; appendMainLog('TRAINに追加'); }catch(e){ appendMainLog('TRAIN parse error: ' + (e && e.message ? e.message : e)); } });
    if(btnExportTrain) btnExportTrain.addEventListener('click', ()=>{ downloadText('train.json', JSON.stringify(TRAIN, null, 2)); appendMainLog('TRAINエクスポート'); });
    if(btnImportTrain && fileTrain){ btnImportTrain.addEventListener('click', ()=> fileTrain.click()); fileTrain.addEventListener('change', async ()=>{ const f = fileTrain.files && fileTrain.files[0]; if(!f) return; try{ const txt = await f.text(); const j = JSON.parse(txt); if(!Array.isArray(j)) throw new Error('配列で'); TRAIN = j; saveAll(); appendMainLog('TRAINインポート完了'); }catch(e){ appendMainLog('TRAIN import fail: ' + e.message); } }); }

    // Retrain (reweight) & AutoTrain toggle
    if(learningRate && lrVal) learningRate.addEventListener('input', ()=> lrVal.textContent = Number(learningRate.value).toFixed(1));
    if(btnRetrain) btnRetrain.addEventListener('click', ()=>{ const lr = Number(learningRate.value || 1); // use AICore.reweightAll or similar heuristic
      const logs = AICore.reweightAll(KB); // returns kb in ai_core - but if not, we still call
      appendMainLog('reweight done'); renderWeightChart(); renderKbListFiltered(); saveAll(); });
    if(btnAutoTrainToggle) btnAutoTrainToggle.addEventListener('click', ()=>{ const on = btnAutoTrainToggle.textContent.indexOf('ON') === -1; btnAutoTrainToggle.textContent = 'AutoTrain: ' + (on ? 'ON' : 'OFF'); appendMainLog('AutoTrain ' + (on ? 'ON' : 'OFF')); });

    // Eval
    if(btnEval) btnEval.addEventListener('click', ()=>{ try{ const res = (function(){ if(!TRAIN || TRAIN.length===0) return { total:0, matched:0, acc:0 }; let matched=0; for(const s of TRAIN){ const pred = generateReply(s.prompt||s.q||s.p||''); const lbl = s.label||s.a||s.ans||''; if(pred && lbl && pred.includes((lbl||'').slice(0,40))) matched++; } return { total: TRAIN.length, matched, acc: TRAIN.length ? matched / TRAIN.length : 0 }; })(); evalRes.textContent = `total=${res.total} matched=${res.matched} acc=${(res.acc*100).toFixed(1)}%`; appendMainLog('評価完了'); }catch(e){ appendMainLog('評価失敗: ' + e.message); } });

    // AIdeta export / import using AICrypto
    if(btnExportAide) btnExportAide.addEventListener('click', async ()=> {
      try{
        const pass = (aidePass && aidePass.value) ? aidePass.value : '';
        const bundle = { meta: META, kb: KB, mem: MEM, conv: CONV, train: TRAIN, exportedAt: Date.now() };
        const out = await AICrypto.encryptBundle(bundle, pass);
        downloadText(((META && META.name) ? META.name : 'adv') + '.AIdeta', out);
        appendMainLog('AIdeta エクスポート完了');
      }catch(e){
        appendMainLog('AIdeta export failed: ' + (e && e.message ? e.message : e));
      }
    });
    if(btnImportAide && fileAide){ btnImportAide.addEventListener('click', ()=> fileAide.click()); fileAide.addEventListener('change', async ()=>{ const f = fileAide.files && fileAide.files[0]; if(!f) return; try{ const txt = await f.text(); // try decrypt first
        let parsed = null;
        try{ parsed = JSON.parse(txt); }catch(e){}
        let bundle = null;
        if(parsed && parsed.data && parsed.salt && parsed.iv){
          // encrypted
          const pass = (aidePass && aidePass.value) ? aidePass.value : '';
          bundle = await AICrypto.decryptBundle(txt, pass);
        }else if(parsed && (parsed.kb || parsed.KB)){
          bundle = parsed;
        }else{
          // try decrypt with default pass
          try{ bundle = await AICrypto.decryptBundle(txt, (aidePass && aidePass.value) ? aidePass.value : ''); }catch(e){ throw e; }
        }
        if(bundle){
          KB = Array.isArray(bundle.kb) ? bundle.kb : (bundle.KB || []);
          MEM = bundle.mem || bundle.MEM || {};
          CONV = bundle.conv || bundle.CONV || [];
          TRAIN = bundle.train || bundle.TRAIN || [];
          META = bundle.meta || bundle.META || META;
          saveAll(); renderKbListFiltered(); renderWeightChart();
          appendMainLog('AIdeta インポート完了');
        }else appendMainLog('AIdeta インポート: 解析できませんでした');
      }catch(e){ appendMainLog('AIdeta import failed: ' + (e && e.message ? e.message : e)); alert('import失敗: ' + (e && e.message ? e.message : e)); } }); }

    // Chat send
    if(btnSend) btnSend.addEventListener('click', ()=>{ sendChat(); });
    if(chatBox) chatBox.addEventListener('keydown', (e)=>{ if(e.key === 'Enter'){ e.preventDefault(); sendChat(); }});
    if(btnGood) btnGood.addEventListener('click', ()=>{ feedback(true); });
    if(btnBad) btnBad.addEventListener('click', ()=>{ feedback(false); });

    // Code gen
    if(btnGenCode) btnGenCode.addEventListener('click', ()=> { const code = AICore.generateTemplate(codeIntent.value || ''); codeEditor.value = code; appendMainLog('テンプレ生成'); });
    if(btnPreviewCode) btnPreviewCode.addEventListener('click', ()=> { updatePreview(); appendMainLog('プレビュー反映'); });
    if(btnDownloadCode) btnDownloadCode.addEventListener('click', ()=> { downloadText('generated.html', codeEditor.value || ''); appendMainLog('生成コードをDL'); });

    // Export all / clear all
    if(btnExportAll) btnExportAll.addEventListener('click', ()=> { const all = { meta: META, kb: KB, mem: MEM, conv: CONV, train: TRAIN, exportedAt: Date.now() }; downloadText('all_bundle.json', JSON.stringify(all, null, 2)); appendMainLog('全エクスポート'); });
    if(btnClearAll) btnClearAll.addEventListener('click', ()=> { if(!confirm('localStorage を全て消去しますか？')) return; localStorage.removeItem(LS_KB); localStorage.removeItem(LS_MEM); localStorage.removeItem(LS_CONV); localStorage.removeItem(LS_TRAIN); localStorage.removeItem(LS_META); KB=[]; MEM={}; CONV=[]; TRAIN=[]; META={name:'Advanced Local AI Dashboard', created:Date.now()}; renderKbListFiltered(); renderWeightChart(); appendMainLog('全データ消去'); });

    // list searches
    if(kbListSearch) kbListSearch.addEventListener('input', debounce(()=> renderKbListFiltered(), 250));
    if(kbListSort) kbListSort.addEventListener('change', ()=> renderKbListFiltered());
  }

  // debounce helper
  function debounce(fn, wait=300){
    let t=null;
    return function(...args){ clearTimeout(t); t=setTimeout(()=>fn.apply(this,args), wait); };
  }

  // sendChat implementation
  function sendChat(){
    const q = (chatBox && chatBox.value) ? chatBox.value.trim() : '';
    if(!q) return;
    if(chatBox) chatBox.value = '';
    appendLog('user', q);
    CONV.push({ role:'user', text:q, time:Date.now() });
    saveAll();
    let ans = '';
    try{
      ans = generateReply(q);
    }catch(e){
      ans = '返信生成でエラー: ' + (e && e.message ? e.message : e);
    }
    appendLog('ai', ans);
    CONV.push({ role:'ai', text:ans, time:Date.now() });
    saveAll();
    // optionally auto-add to KB
    if(autoAddKbCheckbox && autoAddKbCheckbox.checked){
      addKbItem(`Q: ${q}\nA: ${ans}`, 'conv');
      appendMainLog('会話をKBに追加しました');
    }
    renderWeightChart();
  }

  // feedback
  function feedback(isGood){
    // simple feedback: apply to top hits for last user query
    const lastUser = [...CONV].reverse().find(c=>c.role==='user');
    if(!lastUser){ appendMainLog('フィードバック対象が見つかりません'); return; }
    const pick = AICore.pickBestContext(KB, lastUser.text);
    AICore.applyFeedback(KB, pick.hits, isGood ? 1 : 0, Number(learningRate ? learningRate.value : 1));
    saveAll();
    renderWeightChart();
    appendMainLog(isGood ? '👍 反映しました' : '👎 反映しました');
    // if good, save to MEM
    if(isGood){
      const lastAi = [...CONV].reverse().find(c=>c.role==='ai' && c.time > (lastUser.time || 0));
      if(lastAi) addMemItem(lastUser.text, lastAi.text);
    }
  }

  // --- Boot / init ---
  async function boot(){
    appendMainLog('ブート開始 — Kuromoji読み込み...');
    try{
      await AICore.loadKuromoji();
      if(kuStatus) kuStatus.textContent = '準備完了';
      appendMainLog('Kuromoji 読み込み完了');
    }catch(e){
      appendMainLog('Kuromoji 読み込み失敗: ' + (e && e.message ? e.message : e));
    }
    renderStats();
    renderWeightChart();
    renderKbListFiltered();
    wireEvents();
    sysStatus.textContent = 'ready';
    appendMainLog('Ready.');
  }

  // run
  boot();

  // expose some helpers for debugging
  window.AdvLocal = {
    saveAll, addKbItem, generateReply, renderKbListFiltered, renderWeightChart, buildIndex
  };

})();