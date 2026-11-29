import { useEffect, useMemo, useState } from 'react';
import Dexie, { type Table } from 'dexie';
import { calculatePricing, parsePrintTimeToHours, MAISUM3D_DEFAULT_PRICING_SETTINGS, type PricingInput, type PricingResult } from './maisum3d/pricing-core';
import { buildInstallmentSchedule } from './maisum3d/installments';

type Row = { id: string; [key: string]: any };
class MaisUmDB extends Dexie {
  filaments!: Table<Row, string>; pricedProducts!: Table<Row, string>; productSales!: Table<Row, string>;
  expenses!: Table<Row, string>; operatingProvisions!: Table<Row, string>; ledger!: Table<Row, string>; settings!: Table<Row, string>; installmentPlans!: Table<Row, string>;
  constructor() {
    super('MaisUm3D');
    this.version(1).stores({
      filaments:'id,material,brand', pricedProducts:'id,name,createdAt',
      productSales:'id,productId,date,status', expenses:'id,date,category',
      operatingProvisions:'id,saleId,kind,status,date', ledger:'id,type,date',
      settings:'key',
    });
    this.version(2).stores({ installmentPlans:'id,description,firstDate' });
    this.version(3).stores({
      filaments:'id,material,brand', pricedProducts:'id,name,createdAt',
      productSales:'id,productId,date,status',
      expenses:'id,date,category,installmentPlanId,provisionUse',
      operatingProvisions:'id,saleId,kind,status,date,sourceProvisionId,provisionUseId',
      ledger:'id,type,date,expenseId,linkedSaleId,installmentPlanId',
      settings:'key', installmentPlans:'id,description,firstDate',
    });
  }
}
const db = new MaisUmDB();
const uid = () => crypto.randomUUID();
const today = () => new Date().toISOString().slice(0,10);
const brl = (v:number) => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v || 0);
const num = (v:string|number) => { if(typeof v==='number') return v; const raw=String(v).trim().replace(/\s/g,''); if(!raw) return 0; const comma=raw.lastIndexOf(','),dot=raw.lastIndexOf('.'); const normalized=comma>=0&&dot>=0?(comma>dot?raw.replace(/\./g,'').replace(',','.'):raw.replace(/,/g,'')):raw.replace(',','.'); const parsed=Number(normalized); return Number.isFinite(parsed)?parsed:0; };
const moneyInput = (v:number) => String(v ?? 0).replace('.',',');
const defaultInput = (): PricingInput => ({...MAISUM3D_DEFAULT_PRICING_SETTINGS,quantity:1,printTime:'3,72',filaments:[]});
const defaultSettings = MAISUM3D_DEFAULT_PRICING_SETTINGS;
const pricingSettingLabels: Record<keyof typeof defaultSettings, string> = {
  averagePowerWatts: 'Potência média da impressora (W)',
  electricityCostPerKwh: 'Custo da energia elétrica (R$/kWh)',
  additionalWastePercent: 'Perda adicional de filamento (%)',
  purgeGramsPerPiece: 'Purga adicional por peça (g)',
  packagingCostPerPiece: 'Embalagem por peça (R$)',
  laborCostPerHour: 'Mão de obra por hora (R$/h)',
  jobPreparationMinutes: 'Tempo de preparação por pedido (min)',
  finishingMinutesPerPiece: 'Tempo de acabamento por peça (min)',
  manualAssemblyMinutesPerExtraColor: 'Montagem manual por cor extra (min)',
  machinePurchaseCost: 'Valor da máquina + AMS (R$)',
  machineUsefulLifeHours: 'Vida útil estimada da máquina (h)',
  maintenanceReservePerPrintHour: 'Reserva para manutenção por hora de impressão (R$/h)',
  indirectCostPercent: 'Custos indiretos (%)',
  platformFixedFeePerOrder: 'Taxa fixa da plataforma por pedido (R$)',
  platformPercent: 'Taxa percentual da plataforma (%)',
  taxPercent: 'Impostos sobre a venda (%)',
  desiredProfitMargin: 'Margem de lucro desejada (%)',
  simultaneousFilamentSlots: 'Quantidade de filamentos simultâneos',
};
const percentageSettingKeys = new Set(['additionalWastePercent','indirectCostPercent','platformPercent','taxPercent','desiredProfitMargin']);
const expenseCategories = ['Máquina','Outras despesas','Insumo'] as const;
type Tab = 'dashboard'|'patrimony'|'pricing'|'products'|'sales'|'expenses'|'movements'|'provisions'|'filaments'|'settings';

export default function App() {
  const [tab,setTab]=useState<Tab>('dashboard');
  const [ready,setReady]=useState(false);
  const [filaments,setFilaments]=useState<Row[]>([]);
  const [products,setProducts]=useState<Row[]>([]);
  const [sales,setSales]=useState<Row[]>([]);
  const [expenses,setExpenses]=useState<Row[]>([]);
  const [installmentPlans,setInstallmentPlans]=useState<Row[]>([]);
  const [provisions,setProvisions]=useState<Row[]>([]);
  const [ledger,setLedger]=useState<Row[]>([]);
  const [settings,setSettings]=useState<any>(defaultSettings);
  const [notice,setNotice]=useState('');
  const [pricing,setPricing]=useState<PricingInput>(defaultInput());
  const [result,setResult]=useState<PricingResult|null>(null);
  const [editingFilament,setEditingFilament]=useState<Row|null>(null);
  const [editingProductId,setEditingProductId]=useState<string|null>(null);
  const [editingSaleId,setEditingSaleId]=useState<string|null>(null);
  const [editingExpenseId,setEditingExpenseId]=useState<string|null>(null);
  const [editingInstallmentPlanId,setEditingInstallmentPlanId]=useState<string|null>(null);
  const [installmentForm,setInstallmentForm]=useState({description:'',totalAmount:'',count:'2',firstDate:today(),category:'Insumo',paymentMode:'Cartão'});
  const [filamentForm,setFilamentForm]=useState({color:'',material:'PLA',brand:'',price:'',weight:'1000'});
  const [saleForm,setSaleForm]=useState({productId:'',date:today(),quantity:'1',unitPrice:'',paymentMode:'Pix',customer:'',status:'received',notes:''});
  const [expenseForm,setExpenseForm]=useState({description:'',amount:'',date:today(),category:'Insumo',paymentMode:'Pix',status:'paid',notes:''});
  const [provisionForm,setProvisionForm]=useState({kind:'Manutenção',amount:'',date:today(),description:'',expenseId:''});
  const [query,setQuery]=useState('');
  const [movementModalOpen,setMovementModalOpen]=useState(false);
  const [editingLedgerId,setEditingLedgerId]=useState<string|null>(null);
  const [movementForm,setMovementForm]=useState({type:'expense',description:'',amount:'',unitPrice:'',date:today(),category:'Insumo',paymentMode:'Pix',status:'paid',notes:'',productId:'',quantity:'1',customer:'',cardName:'',installmentCount:'2',firstDate:today(),expenseClass:'Essencial'});
  const refresh=async()=>{
    const [f,p,s,e,o,l,st,ip]=await Promise.all([db.filaments.toArray(),db.pricedProducts.orderBy('createdAt').reverse().toArray(),db.productSales.toArray(),db.expenses.orderBy('date').reverse().toArray(),db.operatingProvisions.toArray(),db.ledger.toArray(),db.settings.get('pricing'),db.installmentPlans.toArray()]);
    const nextSettings={...defaultSettings,...(st?.value||{}),maintenanceReservePerPrintHour:0.94};
    if(!st||Number(st.value?.maintenanceReservePerPrintHour)!==0.94)await db.settings.put({id:'pricing',key:'pricing',value:nextSettings});
    const normalizedSales=s.map((sale:Row)=>{const quote=p.find((item:Row)=>item.id===sale.productId);if(!quote)return sale;const quotedQuantity=Math.max(1,Number(quote.input?.quantity)||1);const directCostTotal=Number(quote.result?.directProductionCost??((quote.result?.totalProductionCost??quote.result?.productionCostPerPiece*quotedQuantity)-(quote.result?.indirectOperatingCost||0)));const directCostPerPiece=directCostTotal/quotedQuantity;const fee=Number(quote.input?.platformFixedFeePerOrder||0)/Math.max(1,Number(sale.quantity)||1);const variableFees=Number(sale.unitPrice||0)*(Number(quote.input?.platformPercent||0)+Number(quote.input?.taxPercent||0));const maintenancePerPiece=Number(quote.input?.printTime?parsePrintTimeToHours(quote.input.printTime)*0.94/quotedQuantity:quote.result?.maintenanceProvisionPerPiece??sale.maintenancePerPiece??0);return {...sale,costPerPiece:directCostPerPiece,netProfitPerPiece:Number(sale.unitPrice||0)-directCostPerPiece-fee-variableFees,maintenancePerPiece,indirectPerPiece:0};});
    setFilaments(f);setProducts(p);setSales(normalizedSales);setExpenses(e);setProvisions(o);setLedger(l);setInstallmentPlans(ip);setSettings(nextSettings);
  };
  useEffect(()=>{(async()=>{await refresh();setReady(true)})().catch(e=>setNotice(String(e)))},[]);
  const saveSettings=async(next:any)=>{await db.settings.put({id:'pricing',key:'pricing',value:next});setSettings(next);};
  const updatePricing=(key:keyof PricingInput,value:any)=>setPricing(p=>({...p,[key]:value}));
  const calculate=()=>{try{const r=calculatePricing(pricing);setResult(r);setNotice('Cálculo atualizado.');}catch(e){setResult(null);setNotice(e instanceof Error?e.message:'Não foi possível calcular.')}};
  const saveQuote=async()=>{
    if(!result){setNotice('Calcule o preço antes de salvar.');return}
    const existing=editingProductId?await db.pricedProducts.get(editingProductId):undefined;
    const name=window.prompt('Nome do produto precificado:',existing?.name||'');if(!name?.trim())return;
    const record={id:editingProductId||uid(),name:name.trim(),createdAt:existing?.createdAt||new Date().toISOString(),input:pricing,result};
    await db.pricedProducts.put(record);setEditingProductId(null);await refresh();setTab('products');setNotice(existing?'Produto precificado atualizado.':'Produto precificado salvo.');
  };
  const saveFilament=async()=>{
    const price=num(filamentForm.price),weight=num(filamentForm.weight);
    if(!filamentForm.material.trim()||price<=0||weight<=0){setNotice('Informe material, preço e peso líquido válidos.');return}
    const row={id:editingFilament?.id||uid(),color:filamentForm.color.trim(),material:filamentForm.material.trim(),brand:filamentForm.brand.trim(),price,weight,costPerKg:price/weight*1000};
    await db.filaments.put(row);setEditingFilament(null);setFilamentForm({color:'',material:'PLA',brand:'',price:'',weight:'1000'});await refresh();setNotice('Filamento salvo.');
  };
  const startEditFilament=(f:Row)=>{setEditingFilament(f);setFilamentForm({color:f.color||'',material:f.material,brand:f.brand||'',price:moneyInput(f.price),weight:String(f.weight)})};
  const addPricingLine=()=>{const f=filaments[0];setPricing(p=>({...p,filaments:[...p.filaments,{id:f?.id||uid(),color:f?.color||f?.material||'',material:f?.material||'PLA',gramsPerPiece:0,costPerKg:f?.costPerKg||0}]}));};
  const changeLine=(i:number,key:string,value:any)=>setPricing(p=>({...p,filaments:p.filaments.map((f,j)=>j===i?{...f,[key]:value}:f)}));
  const syncSaleMaintenanceProvision=async(saleId:string,productName:string,date:string,expectedAmount:number)=>{
    const related=await db.operatingProvisions.where('saleId').equals(saleId).toArray();
    const used=related.filter(p=>p.kind==='Manutenção'&&p.status==='used');
    const usedTotal=used.reduce((sum,p)=>sum+Number(p.amount||0),0);
    const referenced=new Set(used.map(p=>p.sourceProvisionId).filter(Boolean));
    const sources=related.filter(p=>p.kind==='Manutenção'&&p.status!=='used');
    const preferred=sources.find(p=>referenced.has(p.id))||sources[0];
    const remaining=Math.max(0,Math.round((expectedAmount-usedTotal)*100)/100);
    for(const source of sources){
      if(source.id===preferred?.id){await db.operatingProvisions.update(source.id,{amount:remaining,status:remaining>0?'reserved':'consumed',date,description:'Provisão de manutenção da venda '+productName});}
      else if(referenced.has(source.id)){await db.operatingProvisions.update(source.id,{amount:0,status:'consumed'});}
      else{await db.operatingProvisions.delete(source.id);}
    }
    if(!preferred&&remaining>0)await db.operatingProvisions.add({id:uid(),saleId,kind:'Manutenção',amount:remaining,status:'reserved',date,description:'Provisão de manutenção da venda '+productName});
  };
  const startEditSale=(sale:Row)=>{
    setEditingSaleId(sale.id);setEditingExpenseId(null);setEditingInstallmentPlanId(null);setEditingLedgerId(null);
    setMovementForm({type:'income',description:'Venda: '+sale.productName,amount:moneyInput(sale.total),unitPrice:moneyInput(sale.unitPrice),date:sale.date,category:'Insumo',paymentMode:sale.paymentMode||'Pix',status:sale.status||'received',notes:sale.notes||'',productId:sale.productId,quantity:String(sale.quantity),customer:sale.customer||'',cardName:'',installmentCount:'1',firstDate:sale.date,expenseClass:'Essencial'});
    setTab('movements');setMovementModalOpen(true);
  };
  const addSale=async()=>{
    const product=products.find(p=>p.id===saleForm.productId),quantity=Math.floor(num(saleForm.quantity)),unitPrice=num(saleForm.unitPrice);
    if(!product||quantity<1||unitPrice<=0){setNotice('Selecione o produto e informe quantidade e preço válidos.');return}
    const existing=editingSaleId?sales.find(x=>x.id===editingSaleId):undefined,id=existing?.id||uid(),total=unitPrice*quantity,unit=product.result;
    const quoteQty=Math.max(1,Number(product.input?.quantity)||1),directCost=Number(unit.directProductionCost??((unit.totalProductionCost??unit.productionCostPerPiece*quoteQty)-(unit.indirectOperatingCost||0)))/quoteQty;
    const sale={id,productId:product.id,productName:product.name,date:saleForm.date,quantity,unitPrice,total,customer:saleForm.customer,paymentMode:saleForm.paymentMode,status:saleForm.status,notes:saleForm.notes,costPerPiece:directCost,netProfitPerPiece:unitPrice-directCost-Number(product.input?.platformFixedFeePerOrder||0)/quantity-unitPrice*(Number(product.input?.platformPercent||0)+Number(product.input?.taxPercent||0)),maintenancePerPiece:unit.maintenanceProvisionPerPiece,indirectPerPiece:0,quoteSnapshot:unit};
    const oldIncome=ledger.find(x=>x.linkedSaleId===id),income={id:oldIncome?.id||uid(),type:'income',description:'Venda: '+product.name,date:saleForm.date,amount:total,status:saleForm.status,paymentMode:saleForm.paymentMode,customer:saleForm.customer,linkedSaleId:id};
    await db.transaction('rw',db.productSales,db.ledger,db.operatingProvisions,async()=>{await db.productSales.put(sale);await db.ledger.put(income);await syncSaleMaintenanceProvision(id,product.name,saleForm.date,Number(unit.maintenanceProvisionPerPiece||0)*quantity)});
    setEditingSaleId(null);setSaleForm({productId:'',date:today(),quantity:'1',unitPrice:'',paymentMode:'Pix',customer:'',status:'received',notes:''});await refresh();setNotice(existing?'Venda atualizada.':'Venda registrada e provisão de manutenção gerada.');
  };
  const deleteSale=async(s:Row)=>{
    if(!window.confirm('Excluir esta venda e sua entrada? Utilizações de manutenção já registradas serão preservadas como histórico.'))return;
    await db.transaction('rw',db.productSales,db.ledger,db.operatingProvisions,async()=>{
      const related=await db.operatingProvisions.where('saleId').equals(s.id).toArray();
      const used=related.filter(p=>p.status==='used');
      const referenced=new Set(used.map(p=>p.sourceProvisionId).filter(Boolean));
      for(const row of related){
        if(row.status==='used')continue;
        if(referenced.has(row.id))await db.operatingProvisions.update(row.id,{amount:0,status:'consumed',description:'Reserva histórica da venda removida'});
        else await db.operatingProvisions.delete(row.id);
      }
      await db.productSales.delete(s.id);
      await db.ledger.where('linkedSaleId').equals(s.id).delete();
    });
    await refresh();setNotice('Venda excluída. As utilizações anteriores de manutenção foram mantidas no histórico.');
  };
  const addExpense=async()=>{
    const amount=num(expenseForm.amount);if(!expenseForm.description.trim()||amount<=0){setNotice('Informe descrição e valor válidos.');return}
    const existing=editingExpenseId?await db.expenses.get(editingExpenseId):undefined;
    const id=existing?.id||uid(),row={...existing,id,...expenseForm,amount};
    const oldLedger=ledger.find(x=>x.expenseId===id);
    await db.transaction('rw',db.expenses,db.ledger,async()=>{
      await db.expenses.put(row);
      await db.ledger.put({id:oldLedger?.id||uid(),type:'expense',description:expenseForm.description,date:expenseForm.date,amount,status:expenseForm.status,paymentMode:expenseForm.paymentMode,expenseId:id,installmentPlanId:existing?.installmentPlanId});
    });
    setEditingExpenseId(null);await refresh();setExpenseForm({description:'',amount:'',date:today(),category:'Insumo',paymentMode:'Pix',status:'paid',notes:''});setNotice(existing?'Saída atualizada.':'Saída registrada.');
  };
  const startEditExpense=(e:Row)=>{if(e.provisionUse){setNotice('Utilizações de provisão são editadas pelo histórico de provisões para manter o saldo reservado correto.');setTab('provisions');return}setEditingExpenseId(e.id);setEditingSaleId(null);setEditingInstallmentPlanId(null);setEditingLedgerId(null);setMovementForm({type:'expense',description:e.description,amount:moneyInput(e.amount),unitPrice:'',date:e.date,category:e.category||'Insumo',paymentMode:e.paymentMode||'Pix',status:e.status||'paid',notes:e.notes||'',productId:'',quantity:'1',customer:'',cardName:e.cardName||'',installmentCount:'1',firstDate:e.date,expenseClass:e.expenseClass||'Essencial'});setTab('movements');setMovementModalOpen(true)};
  const deleteSingleInstallment=async(e:Row)=>{
    if(!window.confirm('Excluir somente esta parcela do parcelamento?'))return;
    const planId=e.installmentPlanId as string;
    await db.transaction('rw',db.installmentPlans,db.expenses,db.ledger,async()=>{
      await db.expenses.delete(e.id);await db.ledger.where('expenseId').equals(e.id).delete();
      const remaining=(await db.expenses.toArray()).filter(row=>row.installmentPlanId===planId).sort((a,b)=>a.date.localeCompare(b.date)||a.installmentNumber-b.installmentNumber);
      if(!remaining.length){await db.installmentPlans.delete(planId);return}
      const newTotal=Math.round(remaining.reduce((sum,row)=>sum+Number(row.amount||0),0)*100)/100;
      for(let i=0;i<remaining.length;i++)await db.expenses.update(remaining[i].id,{installmentNumber:i+1,installmentCount:remaining.length,installmentTotalAmount:newTotal});
      await db.installmentPlans.update(planId,{totalAmount:newTotal,installmentCount:remaining.length});
    });
    await refresh();setNotice('Parcela excluída. O parcelamento foi atualizado com as parcelas restantes.');
  };
  const deleteExpense=async(e:Row)=>{
    if(!window.confirm(e.provisionUse?'Excluir esta utilização e devolver o valor à reserva de manutenção?':'Excluir esta saída?'))return;
    if(e.provisionUse){
      await db.transaction('rw',db.operatingProvisions,db.expenses,db.ledger,async()=>{
        const used=await db.operatingProvisions.where('provisionUseId').equals(e.id).toArray();
        for(const entry of used){if(entry.sourceProvisionId){const source=await db.operatingProvisions.get(entry.sourceProvisionId);if(source)await db.operatingProvisions.update(source.id,{amount:Math.round((Number(source.amount||0)+Number(entry.amount||0))*100)/100,status:'reserved'});}await db.operatingProvisions.delete(entry.id);}
        await db.expenses.delete(e.id);await db.ledger.where('expenseId').equals(e.id).delete();
      });
      await refresh();setNotice('Utilização excluída e valor devolvido à reserva.');return;
    }
    if(e.installmentPlanId){await deleteSingleInstallment(e);return}
    await db.transaction('rw',db.expenses,db.ledger,async()=>{await db.expenses.delete(e.id);await db.ledger.where('expenseId').equals(e.id).delete()});
    await refresh();setNotice('Saída excluída.');
  };
  const saveInstallmentPlan=async()=>{
    const total=num(installmentForm.totalAmount),count=num(installmentForm.count);
    if(!installmentForm.description.trim()){setNotice('Informe a descrição do parcelamento.');return}
    let schedule;try{schedule=buildInstallmentSchedule(total,count,installmentForm.firstDate)}catch(err){setNotice(err instanceof Error?err.message:'Não foi possível gerar as parcelas.');return}
    const oldPlan=editingInstallmentPlanId?installmentPlans.find(p=>p.id===editingInstallmentPlanId):undefined;
    const planId=oldPlan?.id||uid(),oldRows=oldPlan?expenses.filter(e=>e.installmentPlanId===planId):[];
    if(oldPlan&&oldRows.some(e=>e.status==='paid')){setNotice('Este parcelamento possui parcelas pagas. Edite as parcelas individualmente no histórico de saídas para preservar o histórico.');return}
    const byNumber=new Map(oldRows.map(e=>[e.installmentNumber,e]));
    const nextRows=schedule.map(part=>{const old=byNumber.get(part.installmentNumber);return {id:old?.id||uid(),description:installmentForm.description.trim(),amount:part.amount,date:part.date,category:installmentForm.category,paymentMode:installmentForm.paymentMode,status:old?.status||'pending',notes:'',installmentPlanId:planId,installmentNumber:part.installmentNumber,installmentCount:part.installmentCount,installmentTotalAmount:total}});
    const plan={id:planId,description:installmentForm.description.trim(),totalAmount:total,installmentCount:count,firstDate:installmentForm.firstDate,category:installmentForm.category,paymentMode:installmentForm.paymentMode,createdAt:oldPlan?.createdAt||new Date().toISOString()};
    await db.transaction('rw',db.installmentPlans,db.expenses,db.ledger,async()=>{
      await db.installmentPlans.put(plan);
      const keep=new Set(nextRows.map(r=>r.id));
      for(const old of oldRows){if(!keep.has(old.id)){await db.expenses.delete(old.id);await db.ledger.where('expenseId').equals(old.id).delete();}}
      for(const row of nextRows){await db.expenses.put(row);const oldMovement=await db.ledger.where('expenseId').equals(row.id).first();await db.ledger.put({id:oldMovement?.id||uid(),type:'expense',description:row.description,date:row.date,amount:row.amount,status:row.status,paymentMode:row.paymentMode,expenseId:row.id,installmentPlanId:planId});}
    });
    setEditingInstallmentPlanId(null);setInstallmentForm({description:'',totalAmount:'',count:'2',firstDate:today(),category:'Insumo',paymentMode:'Cartão'});await refresh();setNotice(oldPlan?'Parcelamento atualizado.':'Parcelamento criado e parcelas adicionadas às saídas.');
  };
  const startEditInstallmentPlan=(p:Row)=>{setEditingInstallmentPlanId(p.id);setEditingExpenseId(null);setEditingSaleId(null);setEditingLedgerId(null);setMovementForm({type:'expense',description:p.description,amount:moneyInput(p.totalAmount),unitPrice:'',date:p.purchaseDate||p.firstDate,category:p.category||'Insumo',paymentMode:'Cartão de crédito',status:'pending',notes:p.notes||'',productId:'',quantity:'1',customer:'',cardName:p.cardName||'',installmentCount:String(p.installmentCount),firstDate:p.firstDate,expenseClass:p.expenseClass||'Essencial'});setTab('movements');setMovementModalOpen(true)};
  const deleteInstallmentPlan=async(p:Row)=>{if(!window.confirm('Excluir o parcelamento e todas as suas parcelas, inclusive as já marcadas como pagas?'))return;await db.transaction('rw',db.installmentPlans,db.expenses,db.ledger,async()=>{const rows=(await db.expenses.toArray()).filter(e=>e.installmentPlanId===p.id);for(const row of rows){await db.expenses.delete(row.id);await db.ledger.where('expenseId').equals(row.id).delete();}await db.installmentPlans.delete(p.id)});if(editingInstallmentPlanId===p.id)closeMovementModal();await refresh();setNotice('Parcelamento e todas as parcelas excluídos.')};
  const useProvision=async()=>{
    const amount=num(provisionForm.amount),available=provisions.filter(p=>p.kind===provisionForm.kind&&p.status==='reserved').reduce((s,p)=>s+p.amount,0);
    if(amount<=0||amount>available){setNotice('O valor precisa ser positivo e não pode superar o saldo reservado.');return}
    const id=uid(),remaining=amount;let toUse=remaining;
    const targets=provisions.filter(p=>p.kind===provisionForm.kind&&p.status==='reserved').sort((a,b)=>a.date.localeCompare(b.date));
    await db.transaction('rw',db.operatingProvisions,db.expenses,db.ledger,async()=>{
      for(const p of targets){if(toUse<=0)break;const used=Math.min(p.amount,toUse);await db.operatingProvisions.update(p.id,{amount:p.amount-used,status:p.amount-used<0.005?'consumed':'reserved'});await db.operatingProvisions.add({id:uid(),saleId:p.saleId,kind:p.kind,amount:used,status:'used',date:provisionForm.date,description:provisionForm.description||'Utilização de provisão: '+p.kind,sourceProvisionId:p.id,provisionUseId:id});toUse-=used;}
      const expense={id,description:provisionForm.description||'Utilização de provisão: '+provisionForm.kind,amount,date:provisionForm.date,category:'Outras despesas',paymentMode:'Pix',status:'paid',provisionUse:true};
      await db.expenses.add(expense);await db.ledger.add({id:uid(),type:'expense',description:expense.description,date:expense.date,amount,status:'paid',paymentMode:'Pix',expenseId:id});
    });
    await refresh();setNotice('Uso da provisão registrado e saldo atualizado.');
  };
  const editProvision=async(p:Row)=>{
    const value=window.prompt('Novo valor da provisão (R$):',moneyInput(p.amount));if(value===null)return;
    const amount=num(value);if(amount<=0){setNotice('Informe um valor maior que zero.');return}
    const description=window.prompt('Descrição:',p.description||'');if(description===null)return;
    const date=window.prompt('Data (AAAA-MM-DD):',p.date||today());if(date===null)return;
    await db.transaction('rw',db.operatingProvisions,db.expenses,db.ledger,async()=>{
      await db.operatingProvisions.update(p.id,{amount,description,date});
      if(p.status==='used'&&p.sourceProvisionId){
        const source=await db.operatingProvisions.get(p.sourceProvisionId);
        if(source){const adjusted=source.amount-(amount-p.amount);if(adjusted< -0.005)throw new Error('Não há saldo reservado suficiente para aumentar esta utilização.');await db.operatingProvisions.update(source.id,{amount:Math.max(0,adjusted),status:adjusted<0.005?'consumed':'reserved'});}
      }
      if(p.status==='used'&&p.provisionUseId){
        const group=provisions.filter(x=>x.provisionUseId===p.provisionUseId);
        const total=group.reduce((sum,x)=>sum+(x.id===p.id?amount:x.amount),0);
        const expense=await db.expenses.get(p.provisionUseId);
        if(expense){await db.expenses.update(expense.id,{amount:total,description,date});const movement=await db.ledger.where('expenseId').equals(expense.id).first();if(movement)await db.ledger.update(movement.id,{amount:total,description,date});}
      }
    });
    await refresh();setNotice('Provisão atualizada.');
  };
  const deleteProvision=async(p:Row)=>{
    if(!window.confirm('Excluir este registro de provisão?'))return;
    await db.transaction('rw',db.operatingProvisions,db.expenses,db.ledger,async()=>{
      if(p.status==='used'&&p.sourceProvisionId){const source=await db.operatingProvisions.get(p.sourceProvisionId);if(source)await db.operatingProvisions.update(source.id,{amount:source.amount+p.amount,status:'reserved'});}
      await db.operatingProvisions.delete(p.id);
      if(p.status==='used'&&p.provisionUseId){
        const remaining=provisions.filter(x=>x.provisionUseId===p.provisionUseId&&x.id!==p.id).reduce((sum,x)=>sum+x.amount,0);
        const expense=await db.expenses.get(p.provisionUseId);
        if(expense){if(remaining>0){await db.expenses.update(expense.id,{amount:remaining});const movement=await db.ledger.where('expenseId').equals(expense.id).first();if(movement)await db.ledger.update(movement.id,{amount:remaining});}else{await db.expenses.delete(expense.id);await db.ledger.where('expenseId').equals(expense.id).delete();}}
      }
    });
    await refresh();setNotice('Provisão excluída.');
  };
  const editMovement=(movement:Row)=>{if(movement.linkedSaleId){const sale=sales.find(x=>x.id===movement.linkedSaleId);if(sale)startEditSale(sale)}else if(movement.expenseId){const expense=expenses.find(x=>x.id===movement.expenseId);if(expense)startEditExpense(expense)}else if(movement.type==='income'){setEditingLedgerId(movement.id);setEditingSaleId(null);setEditingExpenseId(null);setEditingInstallmentPlanId(null);setMovementForm({type:'income',description:movement.description,amount:moneyInput(movement.amount),unitPrice:'',date:movement.date||today(),category:'Insumo',paymentMode:movement.paymentMode||'Pix',status:movement.status||'received',notes:movement.notes||'',productId:'',quantity:'1',customer:movement.customer||'',cardName:'',installmentCount:'1',firstDate:movement.date||today(),expenseClass:'Essencial'});setTab('movements');setMovementModalOpen(true)}};
  const deleteMovement=async(movement:Row)=>{try{if(movement.linkedSaleId){const sale=sales.find(x=>x.id===movement.linkedSaleId);if(sale)await deleteSale(sale);return}if(movement.expenseId){const expense=expenses.find(x=>x.id===movement.expenseId);if(expense)await deleteExpense(expense);return}if(!window.confirm('Excluir esta receita?'))return;await db.ledger.delete(movement.id);await refresh();setNotice('Receita excluída.')}catch(error){setNotice(error instanceof Error?error.message:'Não foi possível excluir esta movimentação.')}};
  const openNewMovement=()=>{setEditingSaleId(null);setEditingExpenseId(null);setEditingInstallmentPlanId(null);setEditingLedgerId(null);setMovementForm({type:'expense',description:'',amount:'',unitPrice:'',date:today(),category:'Insumo',paymentMode:'Pix',status:'paid',notes:'',productId:'',quantity:'1',customer:'',cardName:'',installmentCount:'2',firstDate:today(),expenseClass:'Essencial'});setMovementModalOpen(true)};
  const closeMovementModal=()=>{setMovementModalOpen(false);setEditingSaleId(null);setEditingExpenseId(null);setEditingInstallmentPlanId(null);setEditingLedgerId(null)};
  const saveUnifiedMovement=async()=>{
    try{
      const form=movementForm,quantity=Math.floor(num(form.quantity));
      const description=form.description.trim();
      const isProductSale=form.type==='income'&&Boolean(form.productId);
      const amount=isProductSale?num(form.unitPrice)*quantity:num(form.amount);
      if(!description){setNotice('Informe a descrição da movimentação.');return}
      if(!Number.isFinite(amount)||amount<=0){setNotice('Informe um valor maior que zero.');return}
      if(!form.date){setNotice('Informe uma data válida.');return}
      if(form.type==='income'){
        if(editingExpenseId||editingInstallmentPlanId){setNotice('Não é possível transformar uma despesa em receita durante a edição. Cancele e registre uma nova movimentação.');return}
        if(isProductSale){
          const product=products.find(p=>p.id===form.productId);
          if(!product||quantity<1||num(form.unitPrice)<=0){setNotice('Selecione um produto e informe quantidade e preço por peça válidos.');return}
          if(editingLedgerId){setNotice('Esta receita avulsa não pode ser convertida em venda de produto durante a edição.');return}
          const existing=editingSaleId?sales.find(x=>x.id===editingSaleId):undefined;
          if(editingSaleId&&!existing){setNotice('A venda que está sendo editada não foi encontrada. Atualize a página e tente novamente.');return}
          const id=existing?.id||uid(),unit=product.result,unitPrice=num(form.unitPrice),total=unitPrice*quantity;
          const quotedQuantity=Math.max(1,Number(product.input?.quantity)||1);
          const directCostTotal=Number(unit.directProductionCost??((unit.totalProductionCost??unit.productionCostPerPiece*quotedQuantity)-(unit.indirectOperatingCost||0)));
          const directCostPerPiece=directCostTotal/quotedQuantity;
          const platformFee=Number(product.input?.platformFixedFeePerOrder||0);
          const platformRate=Number(product.input?.platformPercent||0),taxRate=Number(product.input?.taxPercent||0);
          const sale={id,productId:product.id,productName:product.name,date:form.date,quantity,unitPrice,total,customer:form.customer.trim(),paymentMode:form.paymentMode,status:form.status,notes:form.notes,costPerPiece:directCostPerPiece,netProfitPerPiece:unitPrice-directCostPerPiece-platformFee/quantity-unitPrice*(platformRate+taxRate),maintenancePerPiece:Number(unit.maintenanceProvisionPerPiece||0),indirectPerPiece:0,quoteSnapshot:unit};
          const oldIncome=ledger.find(x=>x.linkedSaleId===id);
          const income={id:oldIncome?.id||uid(),type:'income',description:'Venda: '+product.name,date:form.date,amount:total,status:form.status,paymentMode:form.paymentMode,customer:form.customer.trim(),linkedSaleId:id};
          await db.transaction('rw',db.productSales,db.ledger,db.operatingProvisions,async()=>{
            await db.productSales.put(sale);
            await db.ledger.put(income);
            await syncSaleMaintenanceProvision(id,product.name,form.date,Number(unit.maintenanceProvisionPerPiece||0)*quantity);
          });
          await refresh();setNotice(existing?'Venda atualizada.':'Venda registrada e provisão de manutenção gerada.');closeMovementModal();return;
        }
        if(editingSaleId){setNotice('A venda precisa continuar vinculada ao produto precificado.');return}
        const old=editingLedgerId?ledger.find(x=>x.id===editingLedgerId):undefined;
        if(editingLedgerId&&!old){setNotice('A receita que está sendo editada não foi encontrada. Atualize a página e tente novamente.');return}
        const row={...old,id:editingLedgerId||uid(),type:'income',description,date:form.date,amount,status:form.status,paymentMode:form.paymentMode,customer:form.customer.trim(),notes:form.notes};
        await db.ledger.put(row);await refresh();setNotice(old?'Receita atualizada.':'Receita registrada.');closeMovementModal();return;
      }
      if(editingSaleId||editingLedgerId){setNotice('Não é possível transformar uma receita em despesa durante a edição. Cancele e registre uma nova movimentação.');return}
      if(form.paymentMode==='Cartão de crédito'){
        const singleInstallment=editingExpenseId?await db.expenses.get(editingExpenseId):undefined;
        if(singleInstallment?.installmentPlanId){
          const updated:Row={...singleInstallment,description,amount,date:form.date,category:form.category,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),expenseClass:form.expenseClass,status:form.status,notes:form.notes};
          const updatedPlanId=String(updated.installmentPlanId);
          await db.transaction('rw',db.expenses,db.ledger,db.installmentPlans,async()=>{
            await db.expenses.put(updated);
            const oldMovement=await db.ledger.where('expenseId').equals(updated.id).first();
            await db.ledger.put({...oldMovement,id:oldMovement?.id||uid(),type:'expense',description,amount,date:form.date,status:form.status,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),expenseClass:form.expenseClass,expenseId:updated.id,installmentPlanId:updatedPlanId});
            const rows=(await db.expenses.toArray()).filter(row=>row.installmentPlanId===updatedPlanId);
            const total=Math.round(rows.reduce((sum,row)=>sum+Number(row.amount||0),0)*100)/100;
            await db.installmentPlans.update(updatedPlanId,{totalAmount:total,installmentCount:rows.length,description});
          });
          await refresh();setNotice('Parcela atualizada. O total do parcelamento foi recalculado.');closeMovementModal();return;
        }
        const count=num(form.installmentCount);
        let schedule;try{schedule=buildInstallmentSchedule(amount,count,form.firstDate)}catch(err){setNotice(err instanceof Error?err.message:'Dados do parcelamento inválidos.');return}
        const oldPlan=editingInstallmentPlanId?installmentPlans.find(p=>p.id===editingInstallmentPlanId):undefined;
        if(editingInstallmentPlanId&&!oldPlan){setNotice('O parcelamento que está sendo editado não foi encontrado. Atualize a página e tente novamente.');return}
        const planId=oldPlan?.id||uid(),oldRows=oldPlan?expenses.filter(e=>e.installmentPlanId===planId):[];
        const oldSimple=editingExpenseId?await db.expenses.get(editingExpenseId):undefined;
        const oldByNumber=new Map(oldRows.map(row=>[row.installmentNumber,row]));
        const paidByNumber=new Map(oldRows.filter(row=>row.status==='paid').map(row=>[row.installmentNumber,row]));
        const highestPaidNumber=Math.max(0,...Array.from(paidByNumber.keys()).map(Number));
        if(count<highestPaidNumber){setNotice('A quantidade de parcelas não pode ficar abaixo de uma parcela que já foi paga.');return}
        const paidTotal=Math.round(Array.from(paidByNumber.values()).reduce((sum,row)=>sum+Number(row.amount||0),0)*100)/100;
        const remainingCents=Math.round((amount-paidTotal)*100);
        if(remainingCents<0){setNotice('O valor total não pode ser menor que a soma das parcelas já pagas.');return}
        const pendingParts=schedule.filter(part=>!paidByNumber.has(part.installmentNumber));
        if(!pendingParts.length&&remainingCents>0){setNotice('Aumente a quantidade de parcelas para distribuir o valor restante.');return}
        if(pendingParts.length&&remainingCents<pendingParts.length){setNotice('O valor restante é pequeno demais para a quantidade de parcelas pendentes.');return}
        const baseCents=pendingParts.length?Math.floor(remainingCents/pendingParts.length):0;
        let remainderCents=pendingParts.length?remainingCents%pendingParts.length:0;
        const pendingAmounts=new Map<number,number>();
        for(const part of pendingParts){pendingAmounts.set(part.installmentNumber,(baseCents+(remainderCents-->0?1:0))/100);}
        const nextRows=schedule.map(part=>{
          const old=oldByNumber.get(part.installmentNumber),paid=paidByNumber.get(part.installmentNumber);
          if(paid)return {...paid,description,installmentNumber:part.installmentNumber,installmentCount:count,installmentTotalAmount:amount,category:form.category,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),expenseClass:form.expenseClass,notes:form.notes};
          return {id:old?.id||uid(),description,amount:pendingAmounts.get(part.installmentNumber)??part.amount,date:part.date,category:form.category,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),expenseClass:form.expenseClass,status:'pending',notes:form.notes,purchaseDate:form.date,installmentPlanId:planId,installmentNumber:part.installmentNumber,installmentCount:count,installmentTotalAmount:amount};
        });
        const plan={id:planId,description,totalAmount:amount,installmentCount:count,purchaseDate:oldPlan?.purchaseDate||form.date,firstDate:form.firstDate,category:form.category,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),expenseClass:form.expenseClass,notes:form.notes,createdAt:oldPlan?.createdAt||new Date().toISOString()};
        await db.transaction('rw',db.installmentPlans,db.expenses,db.ledger,async()=>{
          await db.installmentPlans.put(plan);
          const keep=new Set(nextRows.map(row=>row.id));
          for(const old of oldRows){if(!keep.has(old.id)){await db.expenses.delete(old.id);await db.ledger.where('expenseId').equals(old.id).delete();}}
          for(const row of nextRows){
            await db.expenses.put(row);
            const oldMovement=await db.ledger.where('expenseId').equals(row.id).first();
            await db.ledger.put({...oldMovement,id:oldMovement?.id||uid(),type:'expense',description:row.description,date:row.date,amount:row.amount,status:row.status,paymentMode:row.paymentMode,expenseId:row.id,installmentPlanId:planId,cardName:row.cardName,expenseClass:row.expenseClass});
          }
          if(oldSimple&&!oldSimple.installmentPlanId){await db.expenses.delete(oldSimple.id);await db.ledger.where('expenseId').equals(oldSimple.id).delete();}
        });
        await refresh();setNotice(oldPlan?'Parcelamento atualizado. As parcelas pagas foram preservadas.':'Compra no crédito registrada e parcelas lançadas nas saídas.');closeMovementModal();return;
      }
      if(editingInstallmentPlanId){setNotice('Este parcelamento deve continuar como cartão de crédito.');return}
      const existing=editingExpenseId?await db.expenses.get(editingExpenseId):undefined;
      if(existing?.installmentPlanId){setNotice('Esta parcela precisa continuar vinculada ao parcelamento.');return}
      const id=existing?.id||uid(),row={...existing,id,description,amount,date:form.date,category:form.category,paymentMode:form.paymentMode,expenseClass:form.expenseClass,status:form.status,notes:form.notes};
      const oldMovement=ledger.find(x=>x.expenseId===id);
      await db.transaction('rw',db.expenses,db.ledger,async()=>{
        await db.expenses.put(row);
        await db.ledger.put({...oldMovement,id:oldMovement?.id||uid(),type:'expense',description,date:form.date,amount,status:form.status,paymentMode:form.paymentMode,expenseClass:form.expenseClass,expenseId:id});
      });
      await refresh();setNotice(existing?'Saída atualizada.':'Saída registrada.');closeMovementModal();
    }catch(error){setNotice(error instanceof Error?error.message:'Não foi possível salvar a movimentação.');}
  };
    const setMovementType=(type:'income'|'expense')=>setMovementForm(form=>({...form,type,status:type==='income'?'received':'paid',paymentMode:type==='income'?'Pix':'Pix',productId:type==='income'?form.productId:''}));
  const setMovementPayment=(paymentMode:string)=>setMovementForm(form=>({...form,paymentMode,status:paymentMode==='Cartão de crédito'?'pending':form.status,installmentCount:form.installmentCount||'2'}));
  const changeInstallmentStatus=async(e:Row)=>{
    if(!e.installmentPlanId){return}
    const next=e.status==='paid'?'pending':'paid';
    await db.transaction('rw',db.expenses,db.ledger,async()=>{await db.expenses.update(e.id,{status:next});const movement=await db.ledger.where('expenseId').equals(e.id).first();if(movement)await db.ledger.update(movement.id,{status:next})});
    await refresh();setNotice(next==='paid'?'Parcela marcada como paga.':'Parcela marcada como pendente.');
  };
  const remove=async(table:string,id:string)=>{try{if(table==='pricedProducts'&&sales.some(sale=>sale.productId===id)){setNotice('Este produto possui vendas vinculadas. Exclua ou desvincule as vendas antes de excluir o orçamento.');return}if(!window.confirm('Excluir este registro?'))return;await db.table(table).delete(id);if(table==='filaments'&&editingFilament?.id===id){setEditingFilament(null);setFilamentForm({color:'',material:'PLA',brand:'',price:'',weight:'1000'})}if(table==='pricedProducts'&&editingProductId===id){setEditingProductId(null);setResult(null)}await refresh();setNotice('Registro excluído.')}catch(error){setNotice(error instanceof Error?error.message:'Não foi possível excluir este registro.')}};
  const totalIncome=ledger.filter(x=>x.type==='income'&&x.status!=='cancelled').reduce((s,x)=>s+x.amount,0);
  const totalExpense=ledger.filter(x=>x.type==='expense'&&x.status!=='cancelled').reduce((s,x)=>s+x.amount,0);
  const provisionBalance=provisions.filter(p=>p.status==='reserved').reduce((s,p)=>s+p.amount,0);
  const netProfit=sales.reduce((s,x)=>s+x.netProfitPerPiece*x.quantity,0);
  const patrimony=totalIncome-totalExpense;
  const tabs:{key:Tab;label:string}[]=[{key:'dashboard',label:'Início'},{key:'movements',label:'Movimentações'},{key:'patrimony',label:'Patrimônio'},{key:'pricing',label:'Precificar'},{key:'products',label:'Produtos precificados'},{key:'provisions',label:'Despesas operacionais'},{key:'filaments',label:'Filamentos'},{key:'settings',label:'Configurações'}];
  if(!ready)return <div className="loading">Carregando MaisUm3D…</div>;
  return <div className="app"><aside className="sidebar"><div className="brand"><b>MaisUm<span>3D</span></b><small>GESTÃO DE IMPRESSÃO 3D</small></div><nav>{tabs.map(t=><button key={t.key} className={tab===t.key?'active':''} onClick={()=>setTab(t.key)}>{t.label}</button>)}</nav><footer>Dados salvos neste dispositivo</footer></aside><main><header><div><small>MAISUM3D / GESTÃO</small><h1>{tabs.find(t=>t.key===tab)?.label}</h1></div><button className="secondary" onClick={async()=>{const data={app:'MaisUm3D',schemaVersion:2,exportedAt:new Date().toISOString(),tables:{filaments:await db.filaments.toArray(),pricedProducts:await db.pricedProducts.toArray(),productSales:await db.productSales.toArray(),expenses:await db.expenses.toArray(),installmentPlans:await db.installmentPlans.toArray(),operatingProvisions:await db.operatingProvisions.toArray(),ledger:await db.ledger.toArray(),settings:await db.settings.toArray()}};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='maisum3d-backup.json';a.click();URL.revokeObjectURL(a.href)}}>Exportar JSON</button><label className="secondary upload">Importar JSON<input type="file" accept="application/json" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{
  const data=JSON.parse(await file.text());
  if(data.app!=='MaisUm3D')throw new Error('Arquivo não é um arquivo MaisUm3D válido.');
  if(data.importType==='filaments'){
    if(!Array.isArray(data.filaments)||!data.filaments.length)throw new Error('O arquivo não contém filamentos para importar.');
    const existing=await db.filaments.toArray();
    const rows=data.filaments.map((f:Row)=>({...f,id:existing.find(current=>current.material===f.material&&current.brand===f.brand)?.id||f.id||uid()}));
    await db.filaments.bulkPut(rows);
    await refresh();
    setNotice(rows.length+' filamentos importados/atualizados. Os demais dados foram preservados.');
  }else{
    if(!data.tables)throw new Error('Arquivo não é um backup MaisUm3D válido.');
    const names=['filaments','pricedProducts','productSales','expenses','installmentPlans','operatingProvisions','ledger','settings'];
    await db.transaction('rw',names.map(n=>db.table(n)),async()=>{for(const n of names){await db.table(n).clear();await db.table(n).bulkPut(data.tables[n]||[])}});
    await refresh();
    setNotice('Backup importado com sucesso.');
  }
}catch(err){setNotice(err instanceof Error?err.message:'Falha ao importar backup.')}e.target.value=''}}/></label></header>
  {notice&&<div className="notice" role="status">{notice}<button onClick={()=>setNotice('')}>×</button></div>}
  {tab==='dashboard'&&<><section className="stats"><Stat label="Receitas registradas" value={brl(totalIncome)}/><Stat label="Saídas registradas" value={brl(totalExpense)}/><Stat label="Lucro líquido das vendas" value={brl(netProfit)}/><Stat label="Provisões disponíveis" value={brl(provisionBalance)}/><Stat label="Patrimônio líquido de caixa" value={brl(patrimony)}/></section><section className="panel"><h2>Atalhos</h2><div className="quick">{tabs.slice(1).map(t=><button key={t.key} onClick={()=>setTab(t.key)}>{t.label} →</button>)}</div></section><section className="panel"><h2>Movimentações recentes</h2><Records rows={[...ledger].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8)} columns={['date','description','type','amount']} remove={id=>{const movement=ledger.find(x=>x.id===id);if(movement)deleteMovement(movement)}} edit={editMovement}/></section></>}
  {tab==='patrimony'&&<><section className="stats"><Stat label="Entradas totais" value={brl(totalIncome)}/><Stat label="Gastos totais" value={brl(totalExpense)}/><Stat label="Patrimônio acumulado" value={brl(patrimony)}/></section><section className="panel"><h2>Composição do patrimônio</h2><p className="muted">Cálculo baseado em todas as entradas e saídas registradas no sistema, desde o primeiro lançamento. Vendas a receber e despesas pendentes também entram no saldo; registros cancelados são desconsiderados. O uso de provisões já aparece como saída e não é descontado duas vezes.</p><div className="stats"><Stat label="Total de entradas" value={brl(totalIncome)}/><Stat label="(-) Total de saídas" value={brl(totalExpense)}/><Stat label="Saldo" value={brl(patrimony)}/></div></section><section className="panel"><h2>Gastos por categoria</h2><table><thead><tr><th>Categoria</th><th>Total gasto</th></tr></thead><tbody>{expenseCategories.map(category=>{const total=expenses.filter(e=>e.category===category).reduce((sum,e)=>sum+(e.status==='cancelled'?0:e.amount),0);return <tr key={category}><td>{category}</td><td>{brl(total)}</td></tr>})}<tr><td><b>Total de saídas</b></td><td><b>{brl(totalExpense)}</b></td></tr></tbody></table></section><section className="panel"><h2>Evolução do patrimônio</h2><table><thead><tr><th>Mês</th><th>Entradas</th><th>Saídas</th><th>Saldo do mês</th></tr></thead><tbody>{Object.entries(ledger.filter(x=>x.status!=='cancelled').reduce((acc:Record<string,{income:number;expense:number}>,item)=>{const month=String(item.date||'').slice(0,7)||'Sem data';acc[month]??={income:0,expense:0};if(item.type==='income')acc[month].income+=item.amount;else if(item.type==='expense')acc[month].expense+=item.amount;return acc},{})).sort(([a],[b])=>a.localeCompare(b)).map(([month,totals])=><tr key={month}><td>{month}</td><td>{brl((totals as any).income)}</td><td>{brl((totals as any).expense)}</td><td>{brl((totals as any).income-(totals as any).expense)}</td></tr>)}</tbody></table></section><section className="panel"><h2>Histórico de movimentações</h2><Records rows={[...ledger].filter(x=>x.status!=='cancelled').sort((a,b)=>b.date.localeCompare(a.date))} columns={['date','description','type','amount']} remove={id=>{const movement=ledger.find(x=>x.id===id);if(movement)deleteMovement(movement)}} edit={editMovement}/></section></>}
  {tab==='pricing'&&<><section className="panel"><h2>Dados do produto e do lote</h2><div className="grid"><Field label="Quantidade"><input type="number" min="1" value={pricing.quantity} onChange={e=>updatePricing('quantity',num(e.target.value))}/></Field><Field label="Tempo total de impressão"><input value={pricing.printTime} onChange={e=>updatePricing('printTime',e.target.value)} onBlur={e=>{try{const hours=parsePrintTimeToHours(e.target.value);updatePricing('printTime',Number(hours.toFixed(6)).toString().replace('.',','));}catch(err){setNotice(err instanceof Error?err.message:'Tempo de impressão inválido.')}}} placeholder="3h45 min ou 3,75"/></Field>{([['packagingCostPerPiece','Embalagem por peça (R$)'],['laborCostPerHour','Mão de obra (R$/h)'],['jobPreparationMinutes','Preparação (min/pedido)'],['finishingMinutesPerPiece','Acabamento (min/peça)'],['manualAssemblyMinutesPerExtraColor','Montagem por cor extra (min)'],['indirectCostPercent','Custos indiretos (%)'],['platformFixedFeePerOrder','Taxa fixa da plataforma (R$/pedido)'],['platformPercent','Taxa da plataforma (%)'],['taxPercent','Impostos (%)'],['desiredProfitMargin','Margem de lucro desejada (%)']] as [keyof PricingInput,string][]).map(([key,label])=><Field key={key} label={label}><DecimalInput value={Number(pricing[key])} multiplier={['indirectCostPercent','platformPercent','taxPercent','desiredProfitMargin'].includes(key)?100:1} onChange={v=>updatePricing(key,v)}/></Field>)}</div></section><section className="panel"><div className="panel-head"><h2>Filamentos por cor</h2><button onClick={addPricingLine}>+ Adicionar cor</button></div>{pricing.filaments.map((f,i)=><div className="grid line" key={f.id||i}><Field label="Cor / filamento cadastrado"><select value={filaments.some(x=>x.id===f.id)?f.id:''} onChange={e=>{const selected=filaments.find(x=>x.id===e.target.value);if(selected){changeLine(i,'id',selected.id);changeLine(i,'color',selected.color||selected.material);changeLine(i,'material',selected.material);changeLine(i,'costPerKg',selected.costPerKg)}}}><option value="">Selecione um filamento cadastrado</option>{filaments.map(x=><option key={x.id} value={x.id}>{[x.color,x.material,x.brand].filter(Boolean).join(' — ')}</option>)}</select></Field><Field label="Gramatura líquida (g/peça)"><DecimalInput value={f.gramsPerPiece} onChange={v=>changeLine(i,'gramsPerPiece',v)}/></Field><Field label="Custo (R$/kg)"><DecimalInput value={f.costPerKg} onChange={v=>changeLine(i,'costPerKg',v)}/></Field><button className="danger" onClick={()=>setPricing(p=>({...p,filaments:p.filaments.filter((_,j)=>j!==i)}))}>Remover</button></div>)}<button className="secondary" onClick={calculate}>Calcular preço</button></section>{result&&<section className="panel"><h2>Resultado — lucro líquido</h2><div className="stats"><Stat label="Preço sugerido por peça" value={brl(result.suggestedSalePricePerPiece)}/><Stat label="Preço sugerido do lote" value={brl(result.suggestedSalePriceForOrder)}/><Stat label="Custo direto por peça" value={brl(result.productionCostPerPiece)}/><Stat label="Lucro líquido por peça" value={brl(result.netProfitPerPiece)}/><Stat label="Lucro líquido do lote" value={brl(result.netProfitForOrder)}/><Stat label="Margem efetiva" value={(result.effectiveProfitMargin*100).toFixed(2)+'%'}/><Stat label="Manutenção reservada por peça" value={brl(result.maintenanceProvisionPerPiece)}/></div><p className="muted">Cada peça destina {brl(result.maintenanceProvisionPerPiece)} à manutenção. Custos indiretos continuam considerados na formação do preço sugerido, mas não são reservados nem descontados novamente do lucro líquido por peça. A manutenção segue o parâmetro atual de {brl(pricing.maintenanceReservePerPrintHour)} por hora de impressão.</p><table><tbody>{[['Material',result.materialCost],['Energia',result.electricityCost],['Depreciação',result.machineDepreciation],['Manutenção',result.maintenanceProvision],['Mão de obra',result.baseLaborCost],['Montagem extra',result.extraColorAssemblyCost],['Embalagem',result.packagingCost],['Custos indiretos',result.indirectOperatingCost],['Taxa percentual',result.platformPercentCost],['Impostos',result.taxCost]].map(([k,v])=><tr key={String(k)}><td>{k}</td><td>{brl(Number(v))}</td></tr>)}</tbody></table>{result.warnings.map(w=><p className="muted" key={w}>{w}</p>)}<button onClick={saveQuote}>{editingProductId?'Atualizar produto precificado':'Salvar em Produtos precificados'}</button></section>}</>}
  {tab==='filaments'&&<><section className="panel"><h2>{editingFilament?'Editar filamento':'Cadastrar filamento'}</h2><div className="grid"><Field label="Cor"><input value={filamentForm.color} onChange={e=>setFilamentForm({...filamentForm,color:e.target.value})} placeholder="Ex.: Azul bebê"/></Field><Field label="Material"><input value={filamentForm.material} onChange={e=>setFilamentForm({...filamentForm,material:e.target.value})}/></Field><Field label="Marca / linha"><input value={filamentForm.brand} onChange={e=>setFilamentForm({...filamentForm,brand:e.target.value})}/></Field><Field label="Preço do carretel (R$)"><input value={filamentForm.price} onChange={e=>setFilamentForm({...filamentForm,price:e.target.value})}/></Field><Field label="Peso líquido (g)"><input value={filamentForm.weight} onChange={e=>setFilamentForm({...filamentForm,weight:e.target.value})}/></Field></div><button onClick={saveFilament}>{editingFilament?'Salvar edição':'Adicionar filamento'}</button>{editingFilament&&<button className="secondary" onClick={()=>setEditingFilament(null)}>Cancelar</button>}</section><section className="panel"><h2>Filamentos cadastrados</h2><table><thead><tr><th>Cor</th><th>Material</th><th>Marca / linha</th><th>Preço</th><th>Peso</th><th>R$/kg</th><th></th></tr></thead><tbody>{filaments.map(f=><tr key={f.id}><td>{f.color||'—'}</td><td>{f.material}</td><td>{f.brand}</td><td>{brl(f.price)}</td><td>{f.weight} g</td><td>{brl(f.costPerKg)}</td><td><button className="secondary" onClick={()=>startEditFilament(f)}>Editar</button><button className="danger" onClick={()=>remove('filaments',f.id)}>Excluir</button></td></tr>)}</tbody></table></section></>}
  {tab==='products'&&<section className="panel"><div className="panel-head"><h2>Orçamentos salvos</h2><input className="search" placeholder="Buscar produto" value={query} onChange={e=>setQuery(e.target.value)}/></div><table><thead><tr><th>Data</th><th>Produto</th><th>Preço / peça</th><th>Lucro líquido / peça</th><th>Manutenção reservada / peça</th><th>Tempo (h)</th><th></th></tr></thead><tbody>{products.filter(p=>p.name.toLowerCase().includes(query.toLowerCase())).map(p=><tr key={p.id}><td>{new Date(p.createdAt).toLocaleDateString('pt-BR')}</td><td>{p.name}</td><td>{brl(p.result.suggestedSalePricePerPiece)}</td><td>{brl(p.result.netProfitPerPiece)}</td><td>{brl(p.result.maintenanceProvisionPerPiece)}</td><td>{p.result.printTimeHours.toFixed(2)}</td><td><button className="secondary" onClick={()=>{setEditingProductId(p.id);setPricing({...p.input});setResult(null);setTab('pricing')}}>Editar registro</button><button className="secondary" onClick={()=>{setEditingProductId(null);setPricing({...p.input});setResult(p.result);setTab('pricing')}}>Usar como base</button><button className="danger" onClick={()=>remove('pricedProducts',p.id)}>Excluir</button></td></tr>)}</tbody></table></section>}
  {tab==='movements'&&<><section className="panel"><div className="panel-head"><div><h2>Entradas e saídas em um só lugar</h2><p className="muted">Registre receitas e despesas pelo mesmo formulário. Não é necessário selecionar uma conta bancária.</p></div><button onClick={openNewMovement}>+ Nova movimentação</button></div><div className="stats"><Stat label="Receitas" value={brl(totalIncome)}/><Stat label="Despesas" value={brl(totalExpense)}/><Stat label="Saldo de caixa" value={brl(patrimony)}/></div><div className="table-scroll"><table><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Cliente</th><th>Categoria</th><th>Classificação</th><th>Forma de pagamento</th><th>Parcela</th><th>Status</th><th>Valor</th><th>Ações</th></tr></thead><tbody>{[...ledger].filter(m=>m.status!=='cancelled').sort((a,b)=>a.type===b.type?a.date.localeCompare(b.date):(a.type==='expense'?-1:1)).map(m=>{const expense=expenses.find(e=>e.id===m.expenseId);const sale=sales.find(x=>x.id===m.linkedSaleId);return <tr key={m.id}><td>{m.date}</td><td>{m.type==='income'?'Receita':'Despesa'}</td><td>{m.description}</td><td>{m.customer||sale?.customer||'—'}</td><td>{expense?.category||(sale?'Venda de produto':'—')}</td><td>{expense?.expenseClass||'—'}</td><td>{m.paymentMode||'—'}{m.cardName?' · '+m.cardName:''}</td><td>{expense?.installmentNumber?expense.installmentNumber+'/'+expense.installmentCount:'—'}</td><td>{m.type==='income'?(m.status==='received'?'Recebido':'A receber'):(m.status==='paid'?'Pago':'Pendente')}</td><td className={m.type==='income'?'positive':'negative'}>{brl(m.amount)}</td><td><button className="secondary" onClick={()=>editMovement(m)}>Editar</button><button className="danger" onClick={()=>deleteMovement(m)}>Excluir</button>{expense?.installmentPlanId&&<button className="secondary" onClick={()=>changeInstallmentStatus(expense)}>{expense.status==='paid'?'Marcar pendente':'Marcar pago'}</button>}</td></tr>})}</tbody></table>{!ledger.length&&<p className="muted">Nenhuma movimentação registrada.</p>}</div></section><section className="panel"><h2>Parcelamentos cadastrados</h2><p className="muted">Cada parcela aparece como uma saída na data de vencimento correspondente.</p><table><thead><tr><th>Compra</th><th>Cartão</th><th>Valor total</th><th>Quantidade</th><th>Primeiro vencimento</th><th></th></tr></thead><tbody>{installmentPlans.map(p=><tr key={p.id}><td>{p.description}</td><td>{p.cardName||'—'}</td><td>{brl(p.totalAmount)}</td><td>{p.installmentCount} parcelas</td><td>{p.firstDate}</td><td><button className="secondary" onClick={()=>startEditInstallmentPlan(p)}>Editar plano</button><button className="danger" onClick={()=>deleteInstallmentPlan(p)}>Excluir plano</button></td></tr>)}</tbody></table>{!installmentPlans.length&&<p className="muted">Nenhum parcelamento registrado.</p>}</section>{movementModalOpen&&<div className="movement-modal-backdrop" role="presentation" onClick={closeMovementModal}><section className="movement-modal panel" role="dialog" aria-modal="true" aria-label="Nova movimentação" onClick={e=>e.stopPropagation()}><div className="panel-head"><h2>{editingSaleId||editingExpenseId||editingInstallmentPlanId||editingLedgerId?'Editar movimentação':'Nova movimentação'}</h2><button className="secondary" onClick={closeMovementModal}>Fechar ×</button></div><div className="grid"><Field label="Tipo"><select value={movementForm.type} disabled={Boolean(editingSaleId||editingExpenseId||editingInstallmentPlanId||editingLedgerId)} onChange={e=>setMovementType(e.target.value as 'income'|'expense')}><option value="expense">Despesa</option><option value="income">Receita</option></select></Field><Field label="Descrição"><input value={movementForm.description} onChange={e=>setMovementForm({...movementForm,description:e.target.value})} placeholder="Ex.: Compra de material"/></Field>{movementForm.type==='income'&&movementForm.productId?<Field label="Preço cobrado por peça (R$)"><input inputMode="decimal" value={movementForm.unitPrice} onChange={e=>setMovementForm({...movementForm,unitPrice:e.target.value})} placeholder="0,00"/></Field>:<Field label={movementForm.type==='income'?'Valor recebido (R$)':'Valor da despesa (R$)'}><input inputMode="decimal" value={movementForm.amount} onChange={e=>setMovementForm({...movementForm,amount:e.target.value})} placeholder="0,00"/></Field>}<Field label={movementForm.paymentMode==='Cartão de crédito'?(editingExpenseId&&expenses.some(e=>e.id===editingExpenseId&&e.installmentPlanId)?'Data de vencimento':'Data da compra'):'Data'}><input type="date" value={movementForm.date} onChange={e=>setMovementForm({...movementForm,date:e.target.value})}/></Field>{movementForm.type==='expense'&&<><Field label="Categoria"><select value={movementForm.category} onChange={e=>setMovementForm({...movementForm,category:e.target.value})}>{expenseCategories.map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Classificação da despesa"><select value={movementForm.expenseClass} onChange={e=>setMovementForm({...movementForm,expenseClass:e.target.value})}><option>Investimento</option><option>Essencial</option><option>Supérfluo</option></select></Field></>}{movementForm.type==='income'&&<Field label="Vincular a produto precificado (opcional)"><select value={movementForm.productId} disabled={Boolean(editingSaleId)} onChange={e=>{const product=products.find(p=>p.id===e.target.value);setMovementForm({...movementForm,productId:e.target.value,unitPrice:product?moneyInput(product.result.suggestedSalePricePerPiece):'',description:product&&!movementForm.description.trim()?'Venda: '+product.name:movementForm.description})}}><option value="">Receita avulsa</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}{movementForm.type==='income'&&<>{movementForm.productId&&<Field label="Quantidade"><input type="number" min="1" step="1" value={movementForm.quantity} onChange={e=>setMovementForm({...movementForm,quantity:e.target.value})}/></Field>}<Field label="Cliente (opcional)"><input value={movementForm.customer} onChange={e=>setMovementForm({...movementForm,customer:e.target.value})} placeholder="Nome do cliente"/></Field>{movementForm.productId&&<div className="field"><span>Total da venda</span><strong>{brl(num(movementForm.unitPrice)*Math.max(1,Math.floor(num(movementForm.quantity))))}</strong></div>}</>}<Field label="Forma de pagamento"><select value={movementForm.paymentMode} disabled={Boolean(editingInstallmentPlanId||(editingExpenseId&&expenses.some(e=>e.id===editingExpenseId&&e.installmentPlanId)))} onChange={e=>setMovementPayment(e.target.value)}>{(movementForm.type==='income'?['Pix','Dinheiro','Cartão','Transferência','Outro']:['Pix','Dinheiro','Cartão','Cartão de débito','Cartão de crédito','Transferência','Outro']).map(x=><option key={x}>{x}</option>)}</select></Field><Field label="Status"><select value={movementForm.status} onChange={e=>setMovementForm({...movementForm,status:e.target.value})}>{movementForm.type==='income'?<><option value="received">Recebido</option><option value="pending">A receber</option></>:<><option value="paid">Pago</option><option value="pending">Pendente</option></>}</select></Field>{movementForm.type==='expense'&&movementForm.paymentMode==='Cartão de crédito'&&!(editingExpenseId&&expenses.some(e=>e.id===editingExpenseId&&e.installmentPlanId))&&<><Field label="Identificação do cartão (opcional)"><input value={movementForm.cardName} onChange={e=>setMovementForm({...movementForm,cardName:e.target.value})} placeholder="Ex.: Cartão Inter"/></Field><Field label="Quantidade de parcelas"><input type="number" min="1" max="120" step="1" value={movementForm.installmentCount} onChange={e=>setMovementForm({...movementForm,installmentCount:e.target.value})}/></Field><Field label="Data da primeira fatura"><input type="date" value={movementForm.firstDate} onChange={e=>setMovementForm({...movementForm,firstDate:e.target.value})}/></Field><div className="field"><span>Parcelamento</span><p className="muted">A compra fica registrada na data informada. Cada parcela será lançada nas saídas no respectivo vencimento.</p></div></>}<Field label="Observações"><input value={movementForm.notes} onChange={e=>setMovementForm({...movementForm,notes:e.target.value})}/></Field></div><div className="form-actions"><button className="secondary" onClick={closeMovementModal}>Cancelar</button><button onClick={saveUnifiedMovement}>Salvar movimentação</button></div></section></div>}</>}
  {tab==='sales'&&<><section className="panel"><h2>{editingSaleId?'Editar venda / entrada':'Registrar venda / entrada'}</h2><div className="grid"><Field label="Produto precificado"><select value={saleForm.productId} onChange={e=>{const p=products.find(x=>x.id===e.target.value);setSaleForm({...saleForm,productId:e.target.value,unitPrice:p?String(p.result.suggestedSalePricePerPiece):''})}}><option value="">Selecione</option>{products.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></Field><Field label="Data"><input type="date" value={saleForm.date} onChange={e=>setSaleForm({...saleForm,date:e.target.value})}/></Field><Field label="Quantidade"><input type="number" min="1" value={saleForm.quantity} onChange={e=>setSaleForm({...saleForm,quantity:e.target.value})}/></Field><Field label="Preço cobrado por peça (R$)"><input value={saleForm.unitPrice} onChange={e=>setSaleForm({...saleForm,unitPrice:e.target.value})}/></Field><Field label="Cliente"><input value={saleForm.customer} onChange={e=>setSaleForm({...saleForm,customer:e.target.value})}/></Field><Field label="Recebimento"><select value={saleForm.paymentMode} onChange={e=>setSaleForm({...saleForm,paymentMode:e.target.value})}><option>Pix</option><option>Dinheiro</option><option>Cartão</option><option>Transferência</option><option>Outro</option></select></Field><Field label="Status"><select value={saleForm.status} onChange={e=>setSaleForm({...saleForm,status:e.target.value})}><option value="received">Recebido</option><option value="pending">A receber</option></select></Field><Field label="Observações"><input value={saleForm.notes} onChange={e=>setSaleForm({...saleForm,notes:e.target.value})}/></Field></div><button onClick={addSale}>{editingSaleId?'Salvar edição':'Registrar venda'}</button>{editingSaleId&&<button className="secondary" onClick={()=>{setEditingSaleId(null);setSaleForm({productId:'',date:today(),quantity:'1',unitPrice:'',paymentMode:'Pix',customer:'',status:'received',notes:''})}}>Cancelar edição</button>}</section><section className="panel"><h2>Vendas registradas</h2><table><thead><tr><th>Data</th><th>Produto</th><th>Qtd.</th><th>Total</th><th>Lucro líquido</th><th>Status</th><th></th></tr></thead><tbody>{sales.map(s=><tr key={s.id}><td>{s.date}</td><td>{s.productName}</td><td>{s.quantity}</td><td>{brl(s.total)}</td><td>{brl(s.netProfitPerPiece*s.quantity)}</td><td>{s.status==='received'?'Recebido':'A receber'}</td><td><button className="secondary" onClick={()=>startEditSale(s)}>Editar</button><button className="danger" onClick={()=>deleteSale(s)}>Excluir</button></td></tr>)}</tbody></table></section></>}
  {tab==='expenses'&&<><section className="panel"><h2>{editingExpenseId?'Editar saída':'Registrar saída'}</h2><div className="grid"><Field label="Descrição"><input value={expenseForm.description} onChange={e=>setExpenseForm({...expenseForm,description:e.target.value})}/></Field><Field label="Valor (R$)"><input value={expenseForm.amount} onChange={e=>setExpenseForm({...expenseForm,amount:e.target.value})}/></Field><Field label="Data"><input type="date" value={expenseForm.date} onChange={e=>setExpenseForm({...expenseForm,date:e.target.value})}/></Field><Field label="Categoria"><select value={expenseForm.category} onChange={e=>setExpenseForm({...expenseForm,category:e.target.value})}>{expenseCategories.map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Forma de pagamento"><select value={expenseForm.paymentMode} onChange={e=>setExpenseForm({...expenseForm,paymentMode:e.target.value})}><option>Pix</option><option>Dinheiro</option><option>Cartão</option><option>Transferência</option><option>Outro</option></select></Field><Field label="Status"><select value={expenseForm.status} onChange={e=>setExpenseForm({...expenseForm,status:e.target.value})}><option value="paid">Pago</option><option value="pending">Pendente</option></select></Field><Field label="Observações"><input value={expenseForm.notes} onChange={e=>setExpenseForm({...expenseForm,notes:e.target.value})}/></Field></div><button onClick={addExpense}>{editingExpenseId?'Salvar edição':'Salvar saída'}</button>{editingExpenseId&&<button className="secondary" onClick={()=>{setEditingExpenseId(null);setExpenseForm({description:'',amount:'',date:today(),category:'Insumo',paymentMode:'Pix',status:'paid',notes:''})}}>Cancelar edição</button>}</section><section className="panel"><h2>{editingInstallmentPlanId?'Editar parcelamento':'Registrar saída parcelada'}</h2><p className="muted">Informe o valor total da compra. O sistema divide em parcelas mensais e lança cada uma automaticamente no histórico de saídas.</p><div className="grid"><Field label="Descrição"><input value={installmentForm.description} onChange={e=>setInstallmentForm({...installmentForm,description:e.target.value})}/></Field><Field label="Valor total (R$)"><input inputMode="decimal" value={installmentForm.totalAmount} onChange={e=>setInstallmentForm({...installmentForm,totalAmount:e.target.value})}/></Field><Field label="Quantidade de parcelas"><input type="number" min="1" max="120" step="1" value={installmentForm.count} onChange={e=>setInstallmentForm({...installmentForm,count:e.target.value})}/></Field><Field label="Data da primeira parcela"><input type="date" value={installmentForm.firstDate} onChange={e=>setInstallmentForm({...installmentForm,firstDate:e.target.value})}/></Field><Field label="Categoria"><select value={installmentForm.category} onChange={e=>setInstallmentForm({...installmentForm,category:e.target.value})}>{expenseCategories.map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Forma de pagamento"><select value={installmentForm.paymentMode} onChange={e=>setInstallmentForm({...installmentForm,paymentMode:e.target.value})}><option>Cartão</option><option>Pix</option><option>Dinheiro</option><option>Transferência</option><option>Outro</option></select></Field></div><button onClick={saveInstallmentPlan}>{editingInstallmentPlanId?'Salvar parcelamento':'Gerar parcelas'}</button>{editingInstallmentPlanId&&<button className="secondary" onClick={()=>{setEditingInstallmentPlanId(null);setInstallmentForm({description:'',totalAmount:'',count:'2',firstDate:today(),category:'Insumo',paymentMode:'Cartão'})}}>Cancelar edição</button>}</section><section className="panel"><h2>Parcelamentos registrados</h2><table><thead><tr><th>Descrição</th><th>Valor total</th><th>Parcelas</th><th>Primeira parcela</th><th></th></tr></thead><tbody>{installmentPlans.map(p=><tr key={p.id}><td>{p.description}</td><td>{brl(p.totalAmount)}</td><td>{p.installmentCount} parcelas · total {brl(p.totalAmount)}</td><td>{p.firstDate}</td><td><button className="secondary" onClick={()=>startEditInstallmentPlan(p)}>Editar</button><button className="danger" onClick={()=>deleteInstallmentPlan(p)}>Excluir</button></td></tr>)}</tbody></table></section><section className="panel"><h2>Histórico de saídas</h2><table><thead><tr><th>Data</th><th>Descrição</th><th>Parcela</th><th>Categoria</th><th>Valor</th><th>Status</th><th></th></tr></thead><tbody>{expenses.map(e=><tr key={e.id}><td>{e.date}</td><td>{e.description}</td><td>{e.installmentNumber?e.installmentNumber+'/'+e.installmentCount:'—'}</td><td>{e.category}</td><td>{brl(e.amount)}</td><td>{e.status==='paid'?'Pago':'Pendente'}</td><td><button className="secondary" onClick={()=>startEditExpense(e)}>Editar</button><button className="danger" onClick={()=>deleteExpense(e)}>Excluir</button></td></tr>)}</tbody></table></section></>}
  {tab==='provisions'&&<><section className="stats"><Stat label="Manutenção reservada" value={brl(provisions.filter(p=>p.kind==='Manutenção'&&p.status==='reserved').reduce((s,p)=>s+p.amount,0))}/><Stat label="Outras despesas operacionais" value={brl(provisions.filter(p=>p.kind!=='Manutenção'&&p.status==='reserved').reduce((s,p)=>s+p.amount,0))}/><Stat label="Total utilizado" value={brl(provisions.filter(p=>p.status==='used').reduce((s,p)=>s+p.amount,0))}/></section><section className="panel"><h2>Registrar utilização de provisão</h2><div className="grid"><Field label="Grupo"><select value={provisionForm.kind} onChange={e=>setProvisionForm({...provisionForm,kind:e.target.value})}><option>Manutenção</option><option>Outras despesas operacionais</option></select></Field><Field label="Valor (R$)"><input value={provisionForm.amount} onChange={e=>setProvisionForm({...provisionForm,amount:e.target.value})}/></Field><Field label="Data"><input type="date" value={provisionForm.date} onChange={e=>setProvisionForm({...provisionForm,date:e.target.value})}/></Field><Field label="Descrição"><input value={provisionForm.description} onChange={e=>setProvisionForm({...provisionForm,description:e.target.value})}/></Field></div><p className="muted">Saldo disponível: {brl(provisions.filter(p=>p.kind===provisionForm.kind&&p.status==='reserved').reduce((s,p)=>s+p.amount,0))}. O uso gera uma saída, mas não reduz novamente o lucro líquido calculado na venda.</p><button onClick={useProvision}>Registrar utilização</button></section><section className="panel"><h2>Histórico de provisões</h2><table><thead><tr><th>Data</th><th>Grupo</th><th>Descrição</th><th>Saldo/valor</th><th>Status</th><th></th></tr></thead><tbody>{provisions.map(p=><tr key={p.id}><td>{p.date}</td><td>{p.kind}</td><td>{p.description}</td><td>{brl(p.amount)}</td><td>{p.status==='reserved'?'Reservado':'Utilizado'}</td><td><button className="secondary" onClick={()=>editProvision(p)}>Editar</button><button className="danger" onClick={()=>deleteProvision(p)}>Excluir</button></td></tr>)}</tbody></table></section></>}
  {tab==='settings'&&<section className="panel"><h2>Parâmetros padrão de precificação</h2><p className="muted">Os valores abaixo serão usados como base para novos orçamentos. Orçamentos salvos preservam os valores originais.</p><div className="grid">{Object.entries(settings).map(([key,value])=>{const isPercentage=percentageSettingKeys.has(key);return <Field key={key} label={pricingSettingLabels[key as keyof typeof pricingSettingLabels]||'Outro parâmetro de precificação'}><DecimalInput value={Number(value)} multiplier={isPercentage?100:1} onChange={v=>setSettings((s:any)=>({...s,[key]:v}))}/></Field>})}</div><button onClick={()=>saveSettings(settings)}>Salvar parâmetros</button><button className="secondary" onClick={()=>saveSettings({...defaultSettings})}>Restaurar padrões</button><button className="secondary" onClick={()=>setPricing(p=>({...p,...settings}))}>Aplicar ao formulário de precificação</button></section>}
  </main></div>;
}
function DecimalInput({value,onChange,multiplier=1}:{value:number;onChange:(value:number)=>void;multiplier?:number}){const [raw,setRaw]=useState(String(value*multiplier).replace('.',','));useEffect(()=>{setRaw(String(value*multiplier).replace('.',','))},[value,multiplier]);const commit=()=>{const parsed=num(raw);onChange(parsed/multiplier);setRaw(String(parsed).replace('.',','))};return <input type="text" inputMode="decimal" value={raw} onChange={e=>{setRaw(e.target.value);if(e.target.value.trim()!==''&&!/[,.]$/.test(e.target.value))onChange(num(e.target.value)/multiplier)}} onBlur={commit}/>;}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
function Stat({label,value}:{label:string;value:string}){return <article className="stat"><span>{label}</span><strong>{value}</strong></article>}
function Records({rows,columns,remove,edit}:{rows:Row[];columns:string[];remove:(id:string)=>void;edit?:(row:Row)=>void}){return <table><thead><tr>{columns.map(c=><th key={c}>{c}</th>)}<th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}>{columns.map(c=><td key={c}>{c==='amount'?brl(r[c]):r[c]}</td>)}<td>{edit&&<button className="secondary" onClick={()=>edit(r)}>Editar</button>}<button className="danger" onClick={()=>remove(r.id)}>Excluir</button></td></tr>)}</tbody></table>}
