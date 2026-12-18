import type {InventoryValue,ValueGroup} from '../inventoryValue';

export type WorkflowMetric='amount'|'quantity';
export interface WorkflowComparison {day:string; prior:InventoryValue|null; status?:'loading'|'missing'|'error'|'expired'}
const known=(value:InventoryValue,metric:WorkflowMetric)=>metric==='quantity'||value.count===0||value.unpricedCount<value.count;
const total=(value:InventoryValue,metric:WorkflowMetric)=>metric==='amount'?value.total:value.quantity;

/** Missing captures/groups and incompatible scopes never become zero-valued changes. */
export function workflowComparison(current:InventoryValue,prior:InventoryValue,metric:WorkflowMetric) {
  const compatible=current.version===prior.version;
  const cell=(value:InventoryValue,group:ValueGroup|undefined)=>{
    const amount=group&&known(value,metric)?group[metric]:null;
    return {value:amount,quantity:group?.quantity??null,skuCount:group?.skuCount??null,percent:amount!==null&&total(value,metric)>0?amount/total(value,metric)*100:null};
  };
  const templates=new Map([...current.groups,...prior.groups].map(group=>[group.key,group]));
  return {
    compatible,
    quantityChange:compatible?current.quantity-prior.quantity:null,
    skuChange:compatible&&current.skuCount!==undefined&&prior.skuCount!==undefined?current.skuCount-prior.skuCount:null,
    change:compatible&&known(current,metric)&&known(prior,metric)?total(current,metric)-total(prior,metric):null,
    rows:[...templates.values()].map(group=>{
      const now=cell(current,current.groups.find(item=>item.key===group.key));
      const before=cell(prior,prior.groups.find(item=>item.key===group.key));
      return {key:group.key,label:group.label,color:group.color,current:now,prior:before,
        change:compatible&&now.value!==null&&before.value!==null?now.value-before.value:null,
        quantityChange:compatible&&now.quantity!==null&&before.quantity!==null?now.quantity-before.quantity:null,
        skuChange:compatible&&now.skuCount!==null&&before.skuCount!==null?now.skuCount-before.skuCount:null,
        points:compatible&&now.percent!==null&&before.percent!==null?now.percent-before.percent:null};
    }),
  };
}
