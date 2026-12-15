'use client';

import {useEffect,useRef} from 'react';
import './turnover.css';

const sections = [
  ['stopping','小売を待つ期限'],['inventory','商品ごとの判断'],['period','販売期間'],['history','カテゴリー実績'],
  ['validation','検証・データ'],['settings','試算条件'],
] as const;

export function TurnoverPanel() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active=true, cleanup:(()=>void)|undefined;
    import('./turnover-app.js').then(({mountTurnover})=>{
      if (active && root.current) cleanup=mountTurnover(root.current);
    }).catch(()=>{
      const status=root.current?.querySelector('#notice');
      if (active && status) status.textContent='分析画面の読み込みに失敗しました。ページを再読み込みしてください。';
    });
    return ()=>{active=false;cleanup?.();};
  }, []);
  return <div className="turnover-dashboard" ref={root}>
    <div className="intro">
      <div><h2>在庫回転・収益分析</h2><p>商品ごとに、小売を待つ追加費用と今業販する手取りを比較します。</p><p id="asof">販売・仕入れ・保有中の在庫を読み込んでいます。</p></div>
      <button type="button" data-open="settings">試算条件を変更</button>
    </div>
    <p role="status" id="notice" className="notice"/>
    <button type="button" id="retry" hidden>読み込みを再試行</button>
    <nav className="tabs" aria-label="在庫回転分析の表示">
      {sections.map(([id,label])=><button key={id} type="button" data-tab={id}
        aria-controls={'turnover-'+id} aria-pressed={id==='stopping'}>{label}</button>)}
    </nav>
    <section id="turnover-stopping" className="panel" data-panel="stopping"><div id="stopping-results"/></section>
    <section id="turnover-period" className="panel" data-panel="period" hidden>
      <h3>販売期間と月別仕入実績</h3>
      <label className="inline">カテゴリー <select id="period-cat"/></label><div id="period-results"/>
    </section>
    <section id="turnover-history" className="panel" data-panel="history" hidden>
      <h3>カテゴリー別の販売・収益実績</h3>
      <label className="inline">カテゴリー <select id="hist-cat"/></label><div id="category-analysis"/>
    </section>
    <section id="turnover-inventory" className="panel" data-panel="inventory" hidden>
      <h3>保有中の商品：今業販か、小売を待つか</h3>
      <div className="tools"><label>カテゴリー <select id="inv-cat"/></label>
        <label>商品名・ブランド <input type="search" id="inv-search"/></label>
      </div><div id="stock-results"/>
      <div className="pager"><button type="button" id="prev">前へ</button><span id="page-label"/><button type="button" id="next">次へ</button></div>
    </section>
    <section id="turnover-validation" className="panel" data-panel="validation" hidden>
      <h3>予測の検証と使用データ</h3><div id="validation-results"/>
    </section>
    <section id="turnover-settings" className="panel" data-panel="settings" hidden>
      <h3>試算条件</h3><form id="conditions"><div id="setting-fields"/>
        <div className="actions"><button className="primary" type="submit" disabled>条件を保存して再計算</button>
          <button type="button" id="reset-settings" disabled>初期条件に戻す</button></div>
        <p id="settings-status" role="status"/>
      </form>
    </section>
  </div>;
}
