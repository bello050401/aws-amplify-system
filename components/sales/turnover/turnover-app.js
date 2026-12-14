import {DEFAULT_SETTINGS,CATEGORY_SPECS} from './turnover-stats.js';
import {SIMULATION_DEFAULTS} from './turnover-engine.js';
import {showSettings,readSettings} from './turnover-settings.js';
import {renderHistory,renderValidation,bindEvidenceRows} from './turnover-evidence.js';
import {renderOverview,renderStockRows} from './turnover-overview.js';
import {turnoverSettings} from './turnover-calculation.js';

const endpoint='/api/inventory/turnover/';
const pageSize=50;

async function request(path,options) {
  const response=await fetch(endpoint+path,{cache:'no-store',...options});
  if (response.ok) return response.json();
  if (response.status===403 || response.status===401) throw new Error('自社システムの管理者でログインしてください。');
  if (response.status===409) throw new Error('別の管理者が条件を更新しました。「読み込みを再試行」で最新の条件を取得してください。');
  if (response.status===400) throw new Error('試算条件を確認してください。保有期間・原価率・スペース係数には正の値が必要です。');
  throw new Error('売上データまたは試算条件を取得できませんでした。時間をおいて再試行してください。');
}

export function mountTurnover(root) {
  const events=new AbortController();
  const one=id=>root.querySelector('#'+id);
  const listen=(element,type,fn)=>element.addEventListener(type,fn,{signal:events.signal});
  const notice=one('notice'),form=one('conditions'),retry=one('retry');
  let dataset,defaults,settings,result,worker,revision,manualKeys=[];
  let active='overview',selection='category',page=0,saving=false,loading=false;

  function stock() {
    const category=one('inv-cat').value,kind=one('inv-filter').value;
    const needle=one('inv-search').value.normalize('NFKC').toLocaleLowerCase().trim();
    const rows=result.simulation.candidates.filter(row=>
      (!category||row.category===category) && (kind==='all'||row[kind]) &&
      (!needle||[row.name,row.brand].join(' ').normalize('NFKC').toLocaleLowerCase().includes(needle)));
    const pages=Math.ceil(rows.length/pageSize);
    page=Math.max(0,Math.min(page,pages-1));
    one('stock-results').innerHTML=renderStockRows(rows.slice(page*pageSize,(page+1)*pageSize));
    one('page-label').textContent=rows.length.toLocaleString('ja-JP')+'件'+(pages?' ／ '+(page+1)+' / '+pages+'ページ':'');
    one('prev').disabled=page===0;
    one('next').disabled=page+1>=pages;
  }
  function show() {
    if (!result) return;
    const {history,verification,simulation}=result;
    if (active==='overview') one('performance').innerHTML=renderOverview(simulation,settings,selection);
    if (active==='history') one('category-analysis').innerHTML=renderHistory(history,simulation,one('hist-cat').value);
    if (active==='inventory') stock();
    if (active==='validation') {
      const el=one('validation-results');
      el.innerHTML=renderValidation(history,verification,dataset,settings,simulation);
      bindEvidenceRows(el,dataset);
    }
  }
  function switchTo(tab) {
    active=tab;
    root.querySelectorAll('[data-tab]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.tab===tab)));
    root.querySelectorAll('[data-panel]').forEach(el=>{el.hidden=el.dataset.panel!==tab;});
    show();
  }
  function categories(select,names,includeAll) {
    const old=select.value;
    select.replaceChildren(...(includeAll?[new Option('すべて','')]:[]),...names.map(n=>new Option(n,n)));
    if ([...select.options].some(o=>o.value===old)) select.value=old;
  }
  function failed(error) {
    if (events.signal.aborted) return;
    notice.textContent=error.message||'分析の計算に失敗しました。';
    retry.hidden=false;
  }
  function calculate() {
    worker?.terminate();
    notice.textContent='実績から販売確率を集計し、保有期間ごとの利益を比較しています。';
    worker=new Worker(new URL('./turnover-runner.js',import.meta.url),{type:'module'});
    worker.onerror=()=>{failed(new Error('試算を完了できませんでした。もう一度読み込んでください。'));};
    worker.onmessage=({data})=>{
      if (events.signal.aborted) return;
      worker.terminate();
      if (data.error) { failed(new Error(data.error)); return; }
      result=data;
      notice.textContent='';
      const names=result.history.groups.map(g=>g.category);
      categories(one('hist-cat'),names,true);
      categories(one('inv-cat'),[...new Set(result.simulation.candidates.map(r=>r.category))],true);
      show();
    };
    worker.postMessage({records:dataset.records,asOf:dataset.asOf,settings,markdownEvidence:dataset.markdownEvidence,
      financialEvidence:dataset.settingsEvidence,manualKeys});
  }
  function apply(overrides) {
    manualKeys=Object.keys(overrides||{});
    settings=turnoverSettings(dataset.settingsEvidence,overrides);
    showSettings(one('setting-fields'),settings,CATEGORY_SPECS);
  }
  async function load() {
    if (loading||saving) return;
    loading=true;retry.hidden=true;
    form.querySelector('[type=submit]').disabled=true;
    one('reset-settings').disabled=true;
    notice.textContent='販売・仕入れ・保有中の在庫を取得しています。';
    try {
      const opts={signal:events.signal};
      const [data,saved]=await Promise.all([request('data',opts),request('settings',opts)]);
      dataset=data;revision=saved.revision;
      defaults={...DEFAULT_SETTINGS,...SIMULATION_DEFAULTS,...data.settingsEvidence?.values};
      apply(saved.overrides);
      form.querySelector('[type=submit]').disabled=false;
      one('reset-settings').disabled=false;
      one('asof').textContent=data.asOf+' 時点 ／ 使用明細 '+data.records.length.toLocaleString('ja-JP')+'件';
      calculate();
    } catch (error) {failed(error);} finally {loading=false;}
  }
  listen(root,'click',event=>{
    const button=event.target.closest('button');
    if (button?.dataset.tab||button?.dataset.open) switchTo(button.dataset.tab||button.dataset.open);
  });
  listen(root,'change',event=>{
    if (event.target.id==='scenario-select') {selection=event.target.value;show();}
    if (event.target.id==='hist-cat') show();
    if (event.target.id==='inv-cat'||event.target.id==='inv-filter') {page=0;show();}
  });
  listen(one('inv-search'),'input',()=>{page=0;show();});
  listen(one('prev'),'click',()=>{page--;show();});
  listen(one('next'),'click',()=>{page++;show();});
  listen(retry,'click',load);
  listen(one('reset-settings'),'click',()=>{
    showSettings(one('setting-fields'),defaults,CATEGORY_SPECS);
    one('settings-status').textContent='実績と初期設定の値を入力しました。保存すると反映されます。';
  });
  listen(form,'submit',async event=>{
    event.preventDefault();
    if (saving||loading||!defaults) return;
    const overrides=readSettings(form,defaults,CATEGORY_SPECS);
    saving=true;
    const submit=form.querySelector('[type=submit]');
    submit.disabled=true;
    try {
      const saved=await request('settings',{method:'PUT',signal:events.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,overrides})});
      revision=saved.revision;apply(overrides);
      one('settings-status').textContent='試算条件を保存しました。';
      calculate();
    } catch (error) {failed(error);} finally {saving=false;submit.disabled=false;}
  });
  load();
  return ()=>{events.abort();worker?.terminate();};
}
