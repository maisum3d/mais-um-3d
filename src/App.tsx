import { useEffect, useMemo, useState } from 'react';
import Dexie, { type Table } from 'dexie';
import { calculatePricing, parsePrintTimeToHours, MAISUM3D_DEFAULT_PRICING_SETTINGS, type PricingInput, type PricingResult } from './maisum3d/pricing-core';
import { buildInstallmentSchedule } from './maisum3d/installments';
import { calculateProfitSharing } from './maisum3d/profit-sharing';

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
const currentMonth = () => { const date=new Date(); return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`; };
const shiftMonth = (month:string,delta:number) => { const [year,monthNumber]=month.split('-').map(Number); const date=new Date(year,monthNumber-1+delta,1); return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`; };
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
  const [expenseForm,setExpenseForm]=useState({description:'',amount:'',date:today(),category:'Insumo',paymentMode:'Pix',status:'',notes:''});
  const [provisionForm,setProvisionForm]=useState({amount:'',date:today(),description:'',expenseId:''});
  const [query,setQuery]=useState('');
  const [incomeMonth,setIncomeMonth]=useState(currentMonth);
  const [expenseMonth,setExpenseMonth]=useState(currentMonth);
  const [movementModalOpen,setMovementModalOpen]=useState(false);
  const [editingLedgerId,setEditingLedgerId]=useState<string|null>(null);
  const [movementForm,setMovementForm]=useState({type:'expense',description:'',amount:'',unitPrice:'',date:today(),category:'Insumo',paymentMode:'Pix',status:'',notes:'',productId:'',quantity:'1',customer:'',cardName:'',installmentCount:'2',firstDate:today()});
  const refresh=async()=>{
    const [f,p,s,e,o,l,st,ip]=await Promise.all([db.filaments.toArray(),db.pricedProducts.orderBy('createdAt').reverse().toArray(),db.productSales.toArray(),db.expenses.orderBy('date').reverse().toArray(),db.operatingProvisions.toArray(),db.ledger.toArray(),db.settings.get('pricing'),db.installmentPlans.toArray()]);
    const cleanExpenses=e.map((row:Row)=>{const {expenseClass:_oldClass,...withoutClass}=row;if(withoutClass.status==='paid'||withoutClass.status==='pending'){const {status:_legacyStatus,...clean}=withoutClass;return clean;}return withoutClass;});
    const cleanLedger=l.map((row:Row)=>{const {expenseClass:_oldClass,...withoutClass}=row;if(withoutClass.type==='expense'&&(withoutClass.status==='paid'||withoutClass.status==='pending')){const {status:_legacyStatus,...clean}=withoutClass;return clean;}return withoutClass;});
    const cleanPlans=ip.map((row:Row)=>{const {expenseClass:_oldClass,...clean}=row;return clean;});
    if(cleanExpenses.some((row:Row,i:number)=>JSON.stringify(row)!==JSON.stringify(e[i])))await db.expenses.bulkPut(cleanExpenses);
    if(cleanLedger.some((row:Row,i:number)=>JSON.stringify(row)!==JSON.stringify(l[i])))await db.ledger.bulkPut(cleanLedger);
    if(cleanPlans.some((row:Row,i:number)=>JSON.stringify(row)!==JSON.stringify(ip[i])))await db.installmentPlans.bulkPut(cleanPlans);
    const openingProvisionId='maintenance-opening-balance';
    const openingProvision:Row={id:openingProvisionId,kind:'Manutenção',amount:30*0.94,status:'reserved',date:today(),description:'Saldo inicial — 30 horas já impressas',openingBalance:true};
    if(!o.some((row:Row)=>row.id===openingProvisionId||row.openingBalance===true))await db.operatingProvisions.add(openingProvision);
    const allProvisions=o.some((row:Row)=>row.id===openingProvisionId||row.openingBalance===true)?o:[...o,openingProvision];
    const maintenanceProvisions=allProvisions.filter((row:Row)=>row.kind==='Manutenção');
    const nextSettings={...defaultSettings,...(st?.value||{}),maintenanceReservePerPrintHour:0.94};
    if(!st||Number(st.value?.maintenanceReservePerPrintHour)!==0.94)await db.settings.put({id:'pricing',key:'pricing',value:nextSettings});
    const normalizedProducts=p.map((product:Row)=>{const quotedQuantity=Math.max(1,Number(product.input?.quantity)||1);const maintenancePerPiece=Number(product.input?.printTime?parsePrintTimeToHours(product.input.printTime)*0.94/quotedQuantity:product.result?.maintenanceProvisionPerPiece??0);const maintenanceProvision=maintenancePerPiece*quotedQuantity;const suggestedTotal=Number(product.result?.suggestedSalePriceForOrder??(Number(product.result?.suggestedSalePricePerPiece||0)*quotedQuantity));const totalProductionCost=Number(product.result?.totalProductionCost??product.result?.directProductionCost??0);const electricityCost=Number(product.result?.electricityCost||0);const indirectRate=Number(product.input?.indirectCostPercent||0);const actualProductionCost=Math.max(0,totalProductionCost-electricityCost*(1+indirectRate));const platformFixedFee=Number(product.input?.platformFixedFeePerOrder??product.result?.platformFixedFee??0);const platformPercentCost=suggestedTotal*Number(product.input?.platformPercent||0);const taxCost=suggestedTotal*Number(product.input?.taxPercent||0);const netProfitForOrder=suggestedTotal-actualProductionCost-platformFixedFee-platformPercentCost-taxCost;return {...product,result:{...product.result,maintenanceProvision,maintenanceProvisionPerPiece:maintenancePerPiece,totalOperatingProvisionPerPiece:maintenancePerPiece,platformFixedFee,platformPercentCost,taxCost,netProfitForOrder,netProfitPerPiece:netProfitForOrder/quotedQuantity,effectiveProfitMargin:suggestedTotal?netProfitForOrder/suggestedTotal:0}};});
    if(normalizedProducts.some((row:Row,i:number)=>JSON.stringify(row)!==JSON.stringify(p[i])))await db.pricedProducts.bulkPut(normalizedProducts);
    const normalizedSales=s.map((sale:Row)=>{const quote=p.find((item:Row)=>item.id===sale.productId);if(!quote)return sale;const quotedQuantity=Math.max(1,Number(quote.input?.quantity)||1);const maintenancePerPiece=Number(quote.input?.printTime?parsePrintTimeToHours(quote.input.printTime)*0.94/quotedQuantity:quote.result?.maintenanceProvisionPerPiece??sale.maintenancePerPiece??0);const electricity=Number(quote.result?.electricityCost||0),direct=Number(quote.result?.directProductionCost??quote.result?.totalProductionCost??0),indirectRate=Number(quote.input?.indirectCostPercent||0);const productionCostPerPiece=Math.max(0,(direct-electricity)*(1+indirectRate))/quotedQuantity;const platformRate=Number(quote.input?.platformPercent||0),taxRate=Number(quote.input?.taxPercent||0),fixedFee=Number(quote.input?.platformFixedFeePerOrder??quote.result?.platformFixedFee??0);const total=Number(sale.unitPrice||0)*Number(sale.quantity||0),quantity=Math.max(1,Number(sale.quantity||0));const operationalCostTotal=productionCostPerPiece*quantity+total*(platformRate+taxRate)+fixedFee;const netProfitPerPiece=(total-operationalCostTotal)/quantity;return {...sale,costPerPiece:productionCostPerPiece,operationalCostTotal,netProfitPerPiece,maintenancePerPiece,indirectPerPiece:0};});
    setFilaments(f);setProducts(normalizedProducts);setSales(normalizedSales);setExpenses(cleanExpenses);setProvisions(maintenanceProvisions);setLedger(cleanLedger);setInstallmentPlans(cleanPlans);setSettings(nextSettings);
  };
  useEffect(()=>{(async()=>{await refresh();setReady(true)})().catch(e=>setNotice(String(e)))},[]);
  const saveSettings=async(next:any)=>{const fixed={...next,maintenanceReservePerPrintHour:0.94};await db.settings.put({id:'pricing',key:'pricing',value:fixed});setSettings(fixed);};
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
    setMovementForm({type:'income',description:'Venda: '+sale.productName,amount:moneyInput(sale.total),unitPrice:moneyInput(sale.unitPrice),date:sale.date,category:'Insumo',paymentMode:sale.paymentMode||'Pix',status:sale.status||'received',notes:sale.notes||'',productId:sale.productId,quantity:String(sale.quantity),customer:sale.customer||'',cardName:'',installmentCount:'1',firstDate:sale.date});
    setTab('sales');setMovementModalOpen(true);
  };
  const addSale=async()=>{
    const product=products.find(p=>p.id===saleForm.productId),quantity=Math.floor(num(saleForm.quantity)),unitPrice=num(saleForm.unitPrice);
    if(!product||quantity<1||unitPrice<=0){setNotice('Selecione o produto e informe quantidade e preço válidos.');return}
    const existing=editingSaleId?sales.find(x=>x.id===editingSaleId):undefined,id=existing?.id||uid(),total=unitPrice*quantity,unit=product.result;
    const quoteQty=Math.max(1,Number(product.input?.quantity)||1),electricity=Number(unit.electricityCost||0),direct=Number(unit.directProductionCost??unit.totalProductionCost??0),indirectRate=Number(product.input?.indirectCostPercent||0),productionCostPerPiece=Math.max(0,(direct-electricity)*(1+indirectRate))/quoteQty;
    const maintenancePerPiece=parsePrintTimeToHours(product.input?.printTime??0)*0.94/Math.max(1,Number(product.input?.quantity)||1);
    const variableFees=Number(product.input?.platformPercent||0)+Number(product.input?.taxPercent||0),fixedFee=Number(product.input?.platformFixedFeePerOrder??unit.platformFixedFee??0),operationalCostTotal=productionCostPerPiece*quantity+total*variableFees+fixedFee;
    const saleProfit=(total-operationalCostTotal)/quantity;
    const sale={id,productId:product.id,productName:product.name,date:saleForm.date,quantity,unitPrice,total,customer:saleForm.customer,paymentMode:saleForm.paymentMode,status:saleForm.status,notes:saleForm.notes,costPerPiece:productionCostPerPiece,operationalCostTotal,netProfitPerPiece:saleProfit,maintenancePerPiece,indirectPerPiece:0,quoteSnapshot:unit};
    const oldIncome=ledger.find(x=>x.linkedSaleId===id),income={id:oldIncome?.id||uid(),type:'income',description:'Venda: '+product.name,date:saleForm.date,amount:total,status:saleForm.status,paymentMode:saleForm.paymentMode,customer:saleForm.customer,linkedSaleId:id};
    await db.transaction('rw',db.productSales,db.ledger,db.operatingProvisions,async()=>{await db.productSales.put(sale);await db.ledger.put(income);await syncSaleMaintenanceProvision(id,product.name,saleForm.date,parsePrintTimeToHours(product.input?.printTime??0)*0.94/Math.max(1,Number(product.input?.quantity)||1)*quantity)});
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
    const {status:_legacyStatus,...expenseData}=expenseForm;
    const id=existing?.id||uid(),row={...existing,id,...expenseData,amount};
    const oldLedger=ledger.find(x=>x.expenseId===id);
    const {status:_oldLedgerStatus,...oldLedgerData}=(oldLedger||{}) as Row;
    await db.transaction('rw',db.expenses,db.ledger,async()=>{
      await db.expenses.put(row);
      await db.ledger.put({...oldLedgerData,id:oldLedger?.id||uid(),type:'expense',description:expenseForm.description,date:expenseForm.date,amount,paymentMode:expenseForm.paymentMode,expenseId:id,installmentPlanId:existing?.installmentPlanId});
    });
    setEditingExpenseId(null);await refresh();setExpenseForm({description:'',amount:'',date:today(),category:'Insumo',paymentMode:'Pix',status:'',notes:''});setNotice(existing?'Saída atualizada.':'Saída registrada.');
  };
  const startEditExpense=(e:Row)=>{if(e.provisionUse){setNotice('Utilizações de provisão são editadas pelo histórico de provisões para manter o saldo reservado correto.');setTab('provisions');return}setEditingExpenseId(e.id);setEditingSaleId(null);setEditingInstallmentPlanId(null);setEditingLedgerId(null);setMovementForm({type:'expense',description:e.description,amount:moneyInput(e.amount),unitPrice:'',date:e.date,category:e.category||'Insumo',paymentMode:e.paymentMode||'Pix',status:'',notes:e.notes||'',productId:'',quantity:'1',customer:'',cardName:e.cardName||'',installmentCount:'1',firstDate:e.date});setTab('expenses');setMovementModalOpen(true)};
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
    const byNumber=new Map(oldRows.map(e=>[e.installmentNumber,e]));
    const nextRows=schedule.map(part=>{const old=byNumber.get(part.installmentNumber);return {id:old?.id||uid(),description:installmentForm.description.trim(),amount:part.amount,date:part.date,category:installmentForm.category,paymentMode:installmentForm.paymentMode,notes:'',installmentPlanId:planId,installmentNumber:part.installmentNumber,installmentCount:part.installmentCount,installmentTotalAmount:total}});
    const plan={id:planId,description:installmentForm.description.trim(),totalAmount:total,installmentCount:count,firstDate:installmentForm.firstDate,category:installmentForm.category,paymentMode:installmentForm.paymentMode,createdAt:oldPlan?.createdAt||new Date().toISOString()};
    await db.transaction('rw',db.installmentPlans,db.expenses,db.ledger,async()=>{
      await db.installmentPlans.put(plan);
      const keep=new Set(nextRows.map(r=>r.id));
      for(const old of oldRows){if(!keep.has(old.id)){await db.expenses.delete(old.id);await db.ledger.where('expenseId').equals(old.id).delete();}}
      for(const row of nextRows){await db.expenses.put(row);const oldMovement=await db.ledger.where('expenseId').equals(row.id).first();const {status:_legacyStatus,...oldMovementData}=(oldMovement||{}) as Row;await db.ledger.put({...oldMovementData,id:oldMovement?.id||uid(),type:'expense',description:row.description,date:row.date,amount:row.amount,paymentMode:row.paymentMode,expenseId:row.id,installmentPlanId:planId});}
    });
    setEditingInstallmentPlanId(null);setInstallmentForm({description:'',totalAmount:'',count:'2',firstDate:today(),category:'Insumo',paymentMode:'Cartão'});await refresh();setNotice(oldPlan?'Parcelamento atualizado.':'Parcelamento criado e parcelas adicionadas às saídas.');
  };
  const startEditInstallmentPlan=(p:Row)=>{setEditingInstallmentPlanId(p.id);setEditingExpenseId(null);setEditingSaleId(null);setEditingLedgerId(null);setMovementForm({type:'expense',description:p.description,amount:moneyInput(p.totalAmount),unitPrice:'',date:p.purchaseDate||p.firstDate,category:p.category||'Insumo',paymentMode:'Cartão de crédito',status:'',notes:p.notes||'',productId:'',quantity:'1',customer:'',cardName:p.cardName||'',installmentCount:String(p.installmentCount),firstDate:p.firstDate});setTab('expenses');setMovementModalOpen(true)};
  const deleteInstallmentPlan=async(p:Row)=>{if(!window.confirm('Excluir o parcelamento e todas as suas parcelas?'))return;await db.transaction('rw',db.installmentPlans,db.expenses,db.ledger,async()=>{const rows=(await db.expenses.toArray()).filter(e=>e.installmentPlanId===p.id);for(const row of rows){await db.expenses.delete(row.id);await db.ledger.where('expenseId').equals(row.id).delete();}await db.installmentPlans.delete(p.id)});if(editingInstallmentPlanId===p.id)closeMovementModal();await refresh();setNotice('Parcelamento e todas as parcelas excluídos.')};
  const useProvision=async()=>{
    const amount=num(provisionForm.amount),available=provisions.filter(p=>p.kind==='Manutenção'&&p.status==='reserved').reduce((s,p)=>s+p.amount,0);
    if(amount<=0||amount>available){setNotice('O valor precisa ser positivo e não pode superar a reserva de manutenção disponível.');return}
    const id=uid();let toUse=amount;
    const targets=provisions.filter(p=>p.kind==='Manutenção'&&p.status==='reserved').sort((a,b)=>a.date.localeCompare(b.date));
    await db.transaction('rw',db.operatingProvisions,db.expenses,db.ledger,async()=>{
      for(const p of targets){if(toUse<=0)break;const used=Math.min(p.amount,toUse);await db.operatingProvisions.update(p.id,{amount:p.amount-used,status:p.amount-used<0.005?'consumed':'reserved'});await db.operatingProvisions.add({id:uid(),saleId:p.saleId,kind:'Manutenção',amount:used,status:'used',date:provisionForm.date,description:provisionForm.description||'Utilização da reserva de manutenção',sourceProvisionId:p.id,provisionUseId:id});toUse-=used;}
      const expense={id,description:provisionForm.description||'Manutenção da impressora',amount,date:provisionForm.date,category:'Máquina',paymentMode:'Saldo em caixa',provisionUse:true};
      await db.expenses.add(expense);await db.ledger.add({id:uid(),type:'expense',description:expense.description,date:expense.date,amount,paymentMode:'Saldo em caixa',expenseId:id});
    });
    await refresh();setNotice('Utilização da reserva de manutenção registrada e saldo atualizado.');
  };
  const editProvision=async(p:Row)=>{
    if(p.openingBalance){setNotice('O saldo inicial representa as 30 horas já impressas e não pode ser editado.');return}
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
    if(p.openingBalance){setNotice('O saldo inicial representa as 30 horas já impressas e não pode ser excluído.');return}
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
  const editMovement=(movement:Row)=>{if(movement.linkedSaleId){const sale=sales.find(x=>x.id===movement.linkedSaleId);if(sale)startEditSale(sale)}else if(movement.expenseId){const expense=expenses.find(x=>x.id===movement.expenseId);if(expense)startEditExpense(expense)}else if(movement.type==='income'){setEditingLedgerId(movement.id);setEditingSaleId(null);setEditingExpenseId(null);setEditingInstallmentPlanId(null);setMovementForm({type:'income',description:movement.description,amount:moneyInput(movement.amount),unitPrice:'',date:movement.date||today(),category:'Insumo',paymentMode:movement.paymentMode||'Pix',status:movement.status||'received',notes:movement.notes||'',productId:'',quantity:'1',customer:movement.customer||'',cardName:'',installmentCount:'1',firstDate:movement.date||today()});setTab('sales');setMovementModalOpen(true)}};
  const deleteMovement=async(movement:Row)=>{try{if(movement.linkedSaleId){const sale=sales.find(x=>x.id===movement.linkedSaleId);if(sale)await deleteSale(sale);return}if(movement.expenseId){const expense=expenses.find(x=>x.id===movement.expenseId);if(expense)await deleteExpense(expense);return}if(!window.confirm('Excluir esta receita?'))return;await db.ledger.delete(movement.id);await refresh();setNotice('Receita excluída.')}catch(error){setNotice(error instanceof Error?error.message:'Não foi possível excluir esta movimentação.')}};
  const openNewMovement=(type:'income'|'expense'='expense')=>{setEditingSaleId(null);setEditingExpenseId(null);setEditingInstallmentPlanId(null);setEditingLedgerId(null);setMovementForm({type,description:'',amount:'',unitPrice:'',date:today(),category:'Insumo',paymentMode:'Pix',status:type==='income'?'received':'',notes:'',productId:'',quantity:'1',customer:'',cardName:'',installmentCount:'2',firstDate:today()});setTab(type==='income'?'sales':'expenses');setMovementModalOpen(true)};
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
          const maintenancePerPiece=parsePrintTimeToHours(product.input?.printTime??0)*0.94/quotedQuantity;
          const electricity=Number(unit.electricityCost||0),direct=Number(unit.directProductionCost??unit.totalProductionCost??0),indirectRate=Number(product.input?.indirectCostPercent||0);
          const productionCostPerPiece=Math.max(0,(direct-electricity)*(1+indirectRate))/quotedQuantity;
          const platformFee=Number(product.input?.platformFixedFeePerOrder??unit.platformFixedFee??0);
          const platformRate=Number(product.input?.platformPercent||0),taxRate=Number(product.input?.taxPercent||0);
          const operationalCostTotal=productionCostPerPiece*quantity+total*(platformRate+taxRate)+platformFee;
          const saleProfit=(total-operationalCostTotal)/quantity;
          const sale={id,productId:product.id,productName:product.name,date:form.date,quantity,unitPrice,total,customer:form.customer.trim(),paymentMode:form.paymentMode,status:form.status,notes:form.notes,costPerPiece:productionCostPerPiece,operationalCostTotal,netProfitPerPiece:saleProfit,maintenancePerPiece,indirectPerPiece:0,quoteSnapshot:unit};
          const oldIncome=ledger.find(x=>x.linkedSaleId===id);
          const income={id:oldIncome?.id||uid(),type:'income',description:'Venda: '+product.name,date:form.date,amount:total,status:form.status,paymentMode:form.paymentMode,customer:form.customer.trim(),linkedSaleId:id};
          await db.transaction('rw',db.productSales,db.ledger,db.operatingProvisions,async()=>{
            await db.productSales.put(sale);
            await db.ledger.put(income);
            await syncSaleMaintenanceProvision(id,product.name,form.date,maintenancePerPiece*quantity);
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
          const {status:_legacyStatus,...installmentData}=singleInstallment;
          const updated:Row={...installmentData,description,amount,date:form.date,category:form.category,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),notes:form.notes};
          const updatedPlanId=String(updated.installmentPlanId);
          await db.transaction('rw',db.expenses,db.ledger,db.installmentPlans,async()=>{
            await db.expenses.put(updated);
            const oldMovement=await db.ledger.where('expenseId').equals(updated.id).first();
            const {status:_legacyMovementStatus,...oldMovementData}=(oldMovement||{}) as Row;
            await db.ledger.put({...oldMovementData,id:oldMovement?.id||uid(),type:'expense',description,amount,date:form.date,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),expenseId:updated.id,installmentPlanId:updatedPlanId});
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
        const nextRows=schedule.map(part=>{
          const old=oldByNumber.get(part.installmentNumber);
          return {id:old?.id||uid(),description,amount:part.amount,date:part.date,category:form.category,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),notes:form.notes,purchaseDate:old?.purchaseDate||form.date,installmentPlanId:planId,installmentNumber:part.installmentNumber,installmentCount:count,installmentTotalAmount:amount};
        });
        const plan={id:planId,description,totalAmount:amount,installmentCount:count,purchaseDate:oldPlan?.purchaseDate||form.date,firstDate:form.firstDate,category:form.category,paymentMode:'Cartão de crédito',cardName:form.cardName.trim(),notes:form.notes,createdAt:oldPlan?.createdAt||new Date().toISOString()};
        await db.transaction('rw',db.installmentPlans,db.expenses,db.ledger,async()=>{
          await db.installmentPlans.put(plan);
          const keep=new Set(nextRows.map(row=>row.id));
          for(const old of oldRows){if(!keep.has(old.id)){await db.expenses.delete(old.id);await db.ledger.where('expenseId').equals(old.id).delete();}}
          for(const row of nextRows){
            await db.expenses.put(row);
            const oldMovement=await db.ledger.where('expenseId').equals(row.id).first();
            const {status:_legacyMovementStatus,...oldMovementData}=(oldMovement||{}) as Row;
            await db.ledger.put({...oldMovementData,id:oldMovement?.id||uid(),type:'expense',description:row.description,date:row.date,amount:row.amount,paymentMode:row.paymentMode,expenseId:row.id,installmentPlanId:planId,cardName:row.cardName});
          }
          if(oldSimple&&!oldSimple.installmentPlanId){await db.expenses.delete(oldSimple.id);await db.ledger.where('expenseId').equals(oldSimple.id).delete();}
        });
        await refresh();setNotice(oldPlan?'Parcelamento atualizado. As parcelas pagas foram preservadas.':'Compra no crédito registrada e parcelas lançadas nas saídas.');closeMovementModal();return;
      }
      if(editingInstallmentPlanId){setNotice('Este parcelamento deve continuar como cartão de crédito.');return}
      const existing=editingExpenseId?await db.expenses.get(editingExpenseId):undefined;
      if(existing?.installmentPlanId){setNotice('Esta parcela precisa continuar vinculada ao parcelamento.');return}
      const {status:_legacyExpenseStatus,...existingExpenseData}=(existing||{}) as Row;
      const id=existing?.id||uid(),row={...existingExpenseData,id,description,amount,date:form.date,category:form.category,paymentMode:form.paymentMode,notes:form.notes};
      const oldMovement=ledger.find(x=>x.expenseId===id);
      const {status:_legacyMovementStatus,...oldMovementData}=(oldMovement||{}) as Row;
      await db.transaction('rw',db.expenses,db.ledger,async()=>{
        await db.expenses.put(row);
        await db.ledger.put({...oldMovementData,id:oldMovement?.id||uid(),type:'expense',description,date:form.date,amount,paymentMode:form.paymentMode,expenseId:id});
      });
      await refresh();setNotice(existing?'Saída atualizada.':'Saída registrada.');closeMovementModal();
    }catch(error){setNotice(error instanceof Error?error.message:'Não foi possível salvar a movimentação.');}
  };
    const setMovementType=(type:'income'|'expense')=>setMovementForm(form=>({...form,type,status:type==='income'?'received':'',paymentMode:'Pix',productId:type==='income'?form.productId:''}));
  const setMovementPayment=(paymentMode:string)=>setMovementForm(form=>({...form,paymentMode,installmentCount:form.installmentCount||'2'}));
  const remove=async(table:string,id:string)=>{try{if(table==='pricedProducts'&&sales.some(sale=>sale.productId===id)){setNotice('Este produto possui vendas vinculadas. Exclua ou desvincule as vendas antes de excluir o orçamento.');return}if(!window.confirm('Excluir este registro?'))return;await db.table(table).delete(id);if(table==='filaments'&&editingFilament?.id===id){setEditingFilament(null);setFilamentForm({color:'',material:'PLA',brand:'',price:'',weight:'1000'})}if(table==='pricedProducts'&&editingProductId===id){setEditingProductId(null);setResult(null)}await refresh();setNotice('Registro excluído.')}catch(error){setNotice(error instanceof Error?error.message:'Não foi possível excluir este registro.')}};
  const totalIncome=ledger.filter(x=>x.type==='income'&&x.status!=='cancelled').reduce((s,x)=>s+Number(x.amount||0),0);
  const totalExpense=ledger.filter(x=>x.type==='expense'&&x.status!=='cancelled').reduce((s,x)=>s+Number(x.amount||0),0);
  const provisionBalance=provisions.filter(p=>p.kind==='Manutenção'&&p.status==='reserved').reduce((s,p)=>s+Number(p.amount||0),0);
  const netProfit=sales.filter(x=>x.status!=='cancelled').reduce((s,x)=>s+x.netProfitPerPiece*x.quantity,0);
  const profitSharing=useMemo(()=>calculateProfitSharing([
    ...sales.filter(sale=>sale.status!=='cancelled').map(sale=>({type:'income' as const,date:String(sale.date||''),amount:Number(sale.unitPrice||0)*Number(sale.quantity||0),operationalCost:Number(sale.operationalCostTotal??(Number(sale.costPerPiece||0)*Number(sale.quantity||0))),status:sale.status})),
    ...ledger.filter(row=>row.type==='income'&&!row.linkedSaleId).map(row=>({type:'income' as const,date:String(row.date||''),amount:Number(row.amount||0),status:row.status})),
    ...expenses.map(row=>({type:'expense' as const,date:String(row.date||''),amount:Number(row.amount||0),paymentMode:row.paymentMode,status:row.status,provisionUse:Boolean(row.provisionUse)})),
  ]),[sales,ledger,expenses]);
const patrimony=profitSharing.companyAccumulated;
  const cashBalance=profitSharing.cashBalance;
  const monthlyAllocation=profitSharing.months;
  const monthlyReport=useMemo(()=>{
    const grouped:Record<string,{income:number;expense:number}>={};
    for(const item of ledger){if(item.status==='cancelled')continue;const month=String(item.date||'').slice(0,7);if(!/^\d{4}-\d{2}$/.test(month))continue;grouped[month]??={income:0,expense:0};if(item.type==='income')grouped[month].income+=Number(item.amount||0);else if(item.type==='expense')grouped[month].expense+=Number(item.amount||0);}
    return Object.entries(grouped).sort(([a],[b])=>a.localeCompare(b)).map(([month,values])=>({month,income:values.income,expense:values.expense,balance:values.income-values.expense}));
  },[ledger]);
  const monthLabel=(month:string)=>new Date(month+'-01T12:00:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'}).replace(/^./,letter=>letter.toUpperCase());
  const monthlyIncomeGroups=useMemo(()=>{
    const grouped:Record<string,{items:Row[];total:number;netProfit:number}>={};
    const add=(date:string,item:Row,total:number,profit:number)=>{const month=String(date||'').slice(0,7);if(!/^\d{4}-\d{2}$/.test(month))return;grouped[month]??={items:[],total:0,netProfit:0};grouped[month].items.push(item);grouped[month].total+=total;grouped[month].netProfit+=profit;};
    sales.filter(row=>row.status!=='cancelled').forEach(row=>add(row.date,{...row,entryKind:'sale',amount:Number(row.total||0)},Number(row.total||0),Number(row.netProfitPerPiece||0)*Number(row.quantity||0)));
    ledger.filter(row=>row.type==='income'&&!row.linkedSaleId&&row.status!=='cancelled').forEach(row=>add(row.date,{...row,entryKind:'movement'},Number(row.amount||0),Number(row.amount||0)));
    return Object.entries(grouped).sort(([a],[b])=>b.localeCompare(a)).map(([month,values])=>({month,...values,items:values.items.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')))}));
  },[sales,ledger]);
  const monthlyExpenseGroups=useMemo(()=>{
    const grouped:Record<string,{items:Row[];total:number}>={};
    for(const row of expenses){if(row.status==='cancelled')continue;const month=String(row.date||'').slice(0,7);if(!/^\d{4}-\d{2}$/.test(month))continue;grouped[month]??={items:[],total:0};grouped[month].items.push(row);grouped[month].total+=Number(row.amount||0);}
    return Object.entries(grouped).sort(([a],[b])=>b.localeCompare(a)).map(([month,values])=>({month,...values,items:values.items.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')))}));
  },[expenses]);
  const monthlyMovementGroups=useMemo(()=>{
    const grouped:Record<string,{items:Row[];income:number;expense:number}>={};
    for(const row of ledger){if(row.status==='cancelled')continue;const month=String(row.date||'').slice(0,7);if(!/^\d{4}-\d{2}$/.test(month))continue;grouped[month]??={items:[],income:0,expense:0};grouped[month].items.push(row);if(row.type==='income')grouped[month].income+=Number(row.amount||0);else if(row.type==='expense')grouped[month].expense+=Number(row.amount||0);}
    return Object.entries(grouped).sort(([a],[b])=>b.localeCompare(a)).map(([month,values])=>({month,...values,items:values.items.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')))}));
  },[ledger]);
  const monthlyPatrimonyReport=useMemo(()=>{
     const months=Array.from(new Set([...monthlyReport.map(row=>row.month),...monthlyAllocation.map(row=>row.month)])).sort();
     return months.map(month=>{const movement=monthlyReport.find(row=>row.month===month)||{income:0,expense:0,balance:0};const allocation=monthlyAllocation.find(row=>row.month===month)||{operatingResult:0,myShare:0,partnerShare:0,companyShare:0,companyAccumulated:0,companyExpenses:0,operationalCosts:0,cashExpenses:0,cashBalance:0};return {month,...movement,...allocation};});
   },[monthlyReport,monthlyAllocation]);
   const currentMonthKey=currentMonth();
   const selectedIncomeGroup=monthlyIncomeGroups.find(group=>group.month===incomeMonth);
   const selectedExpenseGroup=monthlyExpenseGroups.find(group=>group.month===expenseMonth);
   const latestIncomeMonth=monthlyIncomeGroups.reduce((latest,group)=>group.month>latest?group.month:latest,currentMonthKey);
   const latestExpenseMonth=monthlyExpenseGroups.reduce((latest,group)=>group.month>latest?group.month:latest,currentMonthKey);
   const monthlyChartMaximum=Math.max(1,...monthlyReport.flatMap(row=>[row.income,row.expense]));
const tabs:{key:Tab;label:string}[]=[{key:'dashboard',label:'Início'},{key:'sales',label:'Receitas'},{key:'expenses',label:'Despesas'},{key:'patrimony',label:'Patrimônio'},{key:'pricing',label:'Precificar'},{key:'products',label:'Produtos precificados'},{key:'provisions',label:'Manutenção'},{key:'filaments',label:'Filamentos'},{key:'settings',label:'Configurações'}];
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
   {tab==='dashboard'&&<>
      <section className="stats"><Stat label="Receitas registradas" value={brl(totalIncome)}/><Stat label="Despesas registradas" value={brl(totalExpense)}/><Stat label="Lucro líquido das vendas" value={brl(netProfit)}/><Stat label="Reserva de manutenção" value={brl(provisionBalance)}/><Stat label="Patrimônio da empresa" value={brl(patrimony)}/><Stat label="Saldo em caixa" value={brl(cashBalance)}/></section>
      <section className="panel">
        <h2>Relatório mensal</h2>
        {monthlyReport.length?<>
          <div className="monthly-chart">
            {monthlyReport.map(row=><div className="month-column" key={row.month}>
              <div className="month-bars">
                <div className="month-bar income-bar" style={{height:`${Math.max(2,Math.max(0,row.income)/monthlyChartMaximum*100)}%`}} title={`Receitas: ${brl(row.income)}`}/>
                <div className="month-bar expense-bar" style={{height:`${Math.max(2,Math.max(0,row.expense)/monthlyChartMaximum*100)}%`}} title={`Despesas: ${brl(row.expense)}`}/>
              </div>
              <small>{new Date(row.month+'-01T12:00:00').toLocaleDateString('pt-BR',{month:'short'})}</small>
            </div>)}
          </div>
          <div className="chart-legend"><span><i className="legend-income"/>Receitas</span><span><i className="legend-expense"/>Despesas</span></div>
          <div className="table-scroll"><table><thead><tr><th>Mês</th><th>Receitas</th><th>Despesas</th><th>Saldo do mês</th></tr></thead><tbody>
            {monthlyReport.map(row=><tr key={row.month}><td>{monthLabel(row.month)}</td><td>{brl(row.income)}</td><td>{brl(row.expense)}</td><td>{brl(row.balance)}</td></tr>)}
          </tbody></table></div>
        </>:<p className="muted">Nenhuma movimentação registrada.</p>}
      </section>
      <section className="panel"><h2>Atalhos</h2><div className="quick">{tabs.slice(1).map(t=><button key={t.key} onClick={()=>setTab(t.key)}>{t.label} →</button>)}</div></section>
    </>}
   {tab==='patrimony'&&<>
     <section className="stats"><Stat label="Patrimônio acumulado da empresa" value={brl(patrimony)}/><Stat label="Saldo em caixa" value={brl(cashBalance)}/></section>
     <section className="panel">
        <h2>Divisão dos resultados</h2>
        <p className="muted">Os dois sócios recebem 1/3 da receita bruta cada. A empresa recebe 1/3 da receita. Os custos previstos das vendas ficam acumulados em “Custos operacionais”; quando uma despesa é paga, ela reduz esse saldo e o patrimônio da empresa.</p>
        <div className="stats"><Stat label="1/3" value={brl(profitSharing.myAccumulated)}/><Stat label="1/3" value={brl(profitSharing.partnerAccumulated)}/><Stat label="1/3 da empresa" value={brl(profitSharing.companyShareAccumulated)}/><Stat label="Custos operacionais" value={brl(profitSharing.operationalCostsAccumulated)}/></div>
      </section>
      <section className="panel">
       <h2>Saldo em caixa</h2>
       <div className="stats"><Stat label="Saldo disponível" value={brl(cashBalance)}/></div>
       <p className="muted">O saldo começa em R$ 0,00, aumenta com o 1/3 bruto da empresa e diminui com as saídas pagas por “Saldo em caixa”. A reserva de manutenção é apresentada separadamente.</p>
     </section>
     <section className="panel">
       <h2>Resumo mensal</h2>
       <div className="table-scroll"><table><thead><tr><th>Mês</th><th>Receitas</th><th>Despesas</th><th>Lucro líquido dividido</th><th>1/3</th><th>1/3</th><th>1/3 empresa</th><th>Patrimônio acumulado</th><th>Saldo em caixa</th></tr></thead>
        <tbody>{monthlyPatrimonyReport.map(row=><tr key={row.month}><td>{monthLabel(row.month)}</td><td>{brl(row.income)}</td><td>{brl(row.expense)}</td><td>{brl(row.operatingResult)}</td><td>{brl(row.myShare)}</td><td>{brl(row.partnerShare)}</td><td><strong>{brl(row.companyShare)}</strong><div className="muted">Custos operacionais: {brl(row.operationalCosts)}</div></td><td>{brl(row.companyAccumulated)}</td><td>{brl(row.cashBalance)}</td></tr>)}{!monthlyPatrimonyReport.length&&<tr><td colSpan={9}>Nenhuma movimentação registrada.</td></tr>}</tbody></table></div>
     </section>
     <section className="panel">
       <h2>Movimentações por mês</h2>
       {monthlyMovementGroups.map(group=><div key={group.month} className="month-group">
         <div className="panel-head"><h3>{monthLabel(group.month)}</h3><span className="muted">Receitas: {brl(group.income)} · Despesas: {brl(group.expense)}</span></div>
         <div className="table-scroll"><table><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Valor</th><th></th></tr></thead><tbody>
         {group.items.map(item=><tr key={item.id}><td>{item.date}</td><td>{item.type==='income'?'Receita':'Despesa'}</td><td>{item.description}</td><td>{brl(item.amount)}</td><td><button className="secondary" onClick={()=>editMovement(item)}>Editar</button><button className="danger" onClick={()=>deleteMovement(item)}>Excluir</button></td></tr>)}
         </tbody></table></div>
       </div>)}
       {!monthlyMovementGroups.length&&<p className="muted">Nenhuma movimentação registrada.</p>}
     </section>
   </>}
  {tab==='pricing'&&<><section className="panel"><h2>Dados do produto e do lote</h2><div className="grid"><Field label="Quantidade"><input type="number" min="1" value={pricing.quantity} onChange={e=>updatePricing('quantity',num(e.target.value))}/></Field><Field label="Tempo total de impressão"><input value={pricing.printTime} onChange={e=>updatePricing('printTime',e.target.value)} onBlur={e=>{try{const hours=parsePrintTimeToHours(e.target.value);updatePricing('printTime',Number(hours.toFixed(6)).toString().replace('.',','));}catch(err){setNotice(err instanceof Error?err.message:'Tempo de impressão inválido.')}}} placeholder="3h45 min ou 3,75"/></Field>{([['packagingCostPerPiece','Embalagem por peça (R$)'],['laborCostPerHour','Mão de obra (R$/h)'],['jobPreparationMinutes','Preparação (min/pedido)'],['finishingMinutesPerPiece','Acabamento (min/peça)'],['manualAssemblyMinutesPerExtraColor','Montagem por cor extra (min)'],['indirectCostPercent','Custos indiretos (%)'],['platformFixedFeePerOrder','Taxa fixa da plataforma (R$/pedido)'],['platformPercent','Taxa da plataforma (%)'],['taxPercent','Impostos (%)'],['desiredProfitMargin','Margem de lucro desejada (%)']] as [keyof PricingInput,string][]).map(([key,label])=><Field key={key} label={label}><DecimalInput value={Number(pricing[key])} multiplier={['indirectCostPercent','platformPercent','taxPercent','desiredProfitMargin'].includes(key)?100:1} onChange={v=>updatePricing(key,v)}/></Field>)}</div></section><section className="panel"><div className="panel-head"><h2>Filamentos por cor</h2><button onClick={addPricingLine}>+ Adicionar cor</button></div>{pricing.filaments.map((f,i)=><div className="grid line" key={f.id||i}><Field label="Cor / filamento cadastrado"><select value={filaments.some(x=>x.id===f.id)?f.id:''} onChange={e=>{const selected=filaments.find(x=>x.id===e.target.value);if(selected){changeLine(i,'id',selected.id);changeLine(i,'color',selected.color||selected.material);changeLine(i,'material',selected.material);changeLine(i,'costPerKg',selected.costPerKg)}}}><option value="">Selecione um filamento cadastrado</option>{filaments.map(x=><option key={x.id} value={x.id}>{[x.color,x.material,x.brand].filter(Boolean).join(' — ')}</option>)}</select></Field><Field label="Gramatura líquida (g/peça)"><DecimalInput value={f.gramsPerPiece} onChange={v=>changeLine(i,'gramsPerPiece',v)}/></Field><Field label="Custo (R$/kg)"><DecimalInput value={f.costPerKg} onChange={v=>changeLine(i,'costPerKg',v)}/></Field><button className="danger" onClick={()=>setPricing(p=>({...p,filaments:p.filaments.filter((_,j)=>j!==i)}))}>Remover</button></div>)}<button className="secondary" onClick={calculate}>Calcular preço</button></section>{result&&<section className="panel"><h2>Resultado — lucro líquido</h2><div className="stats"><Stat label="Preço sugerido por peça" value={brl(result.suggestedSalePricePerPiece)}/><Stat label="Preço sugerido do lote" value={brl(result.suggestedSalePriceForOrder)}/><Stat label="Custo direto por peça" value={brl(result.productionCostPerPiece)}/><Stat label="Lucro líquido por peça" value={brl(result.netProfitPerPiece)}/><Stat label="Lucro líquido do lote" value={brl(result.netProfitForOrder)}/><Stat label="Margem efetiva" value={(result.effectiveProfitMargin*100).toFixed(2)+'%'}/><Stat label="Manutenção reservada por peça" value={brl(result.maintenanceProvisionPerPiece)}/></div><p className="muted">Cada peça destina {brl(result.maintenanceProvisionPerPiece)} à manutenção. Os demais custos e taxas permanecem na formação do orçamento e do preço sugerido. Para calcular o lucro líquido, o sistema desconta somente a reserva de manutenção de {brl(pricing.maintenanceReservePerPrintHour)} por hora de impressão.</p><table><tbody>{[['Material',result.materialCost],['Energia',result.electricityCost],['Depreciação',result.machineDepreciation],['Manutenção',result.maintenanceProvision],['Mão de obra',result.baseLaborCost],['Montagem extra',result.extraColorAssemblyCost],['Embalagem',result.packagingCost],['Custos indiretos',result.indirectOperatingCost],['Taxa percentual',result.platformPercentCost],['Impostos',result.taxCost]].map(([k,v])=><tr key={String(k)}><td>{k}</td><td>{brl(Number(v))}</td></tr>)}</tbody></table>{result.warnings.map(w=><p className="muted" key={w}>{w}</p>)}<button onClick={saveQuote}>{editingProductId?'Atualizar produto precificado':'Salvar em Produtos precificados'}</button></section>}</>}
  {tab==='filaments'&&<><section className="panel"><h2>{editingFilament?'Editar filamento':'Cadastrar filamento'}</h2><div className="grid"><Field label="Cor"><input value={filamentForm.color} onChange={e=>setFilamentForm({...filamentForm,color:e.target.value})} placeholder="Ex.: Azul bebê"/></Field><Field label="Material"><input value={filamentForm.material} onChange={e=>setFilamentForm({...filamentForm,material:e.target.value})}/></Field><Field label="Marca / linha"><input value={filamentForm.brand} onChange={e=>setFilamentForm({...filamentForm,brand:e.target.value})}/></Field><Field label="Preço do carretel (R$)"><input value={filamentForm.price} onChange={e=>setFilamentForm({...filamentForm,price:e.target.value})}/></Field><Field label="Peso líquido (g)"><input value={filamentForm.weight} onChange={e=>setFilamentForm({...filamentForm,weight:e.target.value})}/></Field></div><button onClick={saveFilament}>{editingFilament?'Salvar edição':'Adicionar filamento'}</button>{editingFilament&&<button className="secondary" onClick={()=>setEditingFilament(null)}>Cancelar</button>}</section><section className="panel"><h2>Filamentos cadastrados</h2><table><thead><tr><th>Cor</th><th>Material</th><th>Marca / linha</th><th>Preço</th><th>Peso</th><th>R$/kg</th><th></th></tr></thead><tbody>{filaments.map(f=><tr key={f.id}><td>{f.color||'—'}</td><td>{f.material}</td><td>{f.brand}</td><td>{brl(f.price)}</td><td>{f.weight} g</td><td>{brl(f.costPerKg)}</td><td><button className="secondary" onClick={()=>startEditFilament(f)}>Editar</button><button className="danger" onClick={()=>remove('filaments',f.id)}>Excluir</button></td></tr>)}</tbody></table></section></>}
  {tab==='products'&&<section className="panel"><div className="panel-head"><h2>Orçamentos salvos</h2><input className="search" placeholder="Buscar produto" value={query} onChange={e=>setQuery(e.target.value)}/></div><table><thead><tr><th>Data</th><th>Produto</th><th>Preço / peça</th><th>Lucro líquido / peça</th><th>Manutenção reservada / peça</th><th>Tempo (h)</th><th></th></tr></thead><tbody>{products.filter(p=>p.name.toLowerCase().includes(query.toLowerCase())).map(p=><tr key={p.id}><td>{new Date(p.createdAt).toLocaleDateString('pt-BR')}</td><td>{p.name}</td><td>{brl(p.result.suggestedSalePricePerPiece)}</td><td>{brl(p.result.netProfitPerPiece)}</td><td>{brl(p.result.maintenanceProvisionPerPiece)}</td><td>{p.result.printTimeHours.toFixed(2)}</td><td><button className="secondary" onClick={()=>{setEditingProductId(p.id);setPricing({...p.input});setResult(null);setTab('pricing')}}>Editar registro</button><button className="secondary" onClick={()=>{setEditingProductId(null);setPricing({...p.input});setResult(p.result);setTab('pricing')}}>Usar como base</button><button className="danger" onClick={()=>remove('pricedProducts',p.id)}>Excluir</button></td></tr>)}</tbody></table></section>}
   {tab==='sales'&&<>
      <section className="panel">
        <div className="panel-head"><div><h2>Receitas</h2><p className="muted">Navegue entre os meses para consultar as vendas e outras receitas.</p></div><button onClick={()=>openNewMovement('income')}>+ Nova receita</button></div>
        <div className="month-navigation">
          <button className="secondary" onClick={()=>setIncomeMonth(month=>shiftMonth(month,-1))}>‹</button>
          <h2>{monthLabel(incomeMonth)}</h2>
          <button className="secondary" disabled={incomeMonth>=latestIncomeMonth} onClick={()=>setIncomeMonth(month=>shiftMonth(month,1))}>›</button>
        </div>
        <div className="stats"><Stat label="Receitas do mês" value={brl(selectedIncomeGroup?.total||0)}/><Stat label="Vendas de produtos" value={brl(selectedIncomeGroup?.items.filter(item=>item.entryKind==='sale').reduce((sum,item)=>sum+Number(item.amount||0),0)||0)}/><Stat label="Lucro líquido do mês" value={brl(selectedIncomeGroup?.netProfit||0)}/></div>
        <div className="table-scroll"><table><thead><tr><th>Data</th><th>Descrição</th><th>Cliente</th><th>Qtd.</th><th>Valor</th><th>Lucro líquido</th><th></th></tr></thead><tbody>
          {selectedIncomeGroup?.items.map(item=>{const isSale=item.entryKind==='sale';return <tr key={item.id}><td>{item.date}</td><td>{isSale?item.productName:item.description}</td><td>{item.customer||'—'}</td><td>{isSale?item.quantity:'—'}</td><td>{brl(Number(item.amount||0))}</td><td>{brl(isSale?Number(item.netProfitPerPiece||0)*Number(item.quantity||0):Number(item.amount||0))}</td><td><button className="secondary" onClick={()=>isSale?startEditSale(item):editMovement(item)}>Editar</button><button className="danger" onClick={()=>isSale?deleteSale(item):deleteMovement(item)}>Excluir</button></td></tr>})}
          {!selectedIncomeGroup?.items.length&&<tr><td colSpan={7}>Nenhuma receita neste mês.</td></tr>}
        </tbody></table></div>
      </section>
    </>}
   {tab==='expenses'&&<>
      <section className="panel">
        <div className="panel-head"><div><h2>Despesas</h2><p className="muted">Navegue entre os meses. Cada parcela aparece no mês do vencimento.</p></div><button onClick={()=>openNewMovement('expense')}>+ Nova despesa</button></div>
        <div className="month-navigation">
          <button className="secondary" onClick={()=>setExpenseMonth(month=>shiftMonth(month,-1))}>‹</button>
          <h2>{monthLabel(expenseMonth)}</h2>
          <button className="secondary" disabled={expenseMonth>=latestExpenseMonth} onClick={()=>setExpenseMonth(month=>shiftMonth(month,1))}>›</button>
        </div>
        <div className="stats"><Stat label="Despesas do mês" value={brl(selectedExpenseGroup?.total||0)}/></div>
        <div className="table-scroll"><table><thead><tr><th>Data</th><th>Descrição</th><th>Parcela</th><th>Categoria</th><th>Forma de pagamento</th><th>Valor</th><th></th></tr></thead><tbody>
          {selectedExpenseGroup?.items.map(item=><tr key={item.id}><td>{item.date}</td><td>{item.description}</td><td>{item.installmentNumber?item.installmentNumber+'/'+item.installmentCount:'—'}</td><td>{item.category||'—'}</td><td>{item.paymentMode||'—'}{item.cardName?' · '+item.cardName:''}</td><td>{brl(item.amount)}</td><td><button className="secondary" onClick={()=>startEditExpense(item)}>Editar</button><button className="danger" onClick={()=>deleteExpense(item)}>Excluir</button></td></tr>)}
          {!selectedExpenseGroup?.items.length&&<tr><td colSpan={7}>Nenhuma despesa neste mês.</td></tr>}
        </tbody></table></div>
      </section>
      <section className="panel"><h2>Parcelamentos</h2><p className="muted">O valor total é dividido em parcelas mensais, lançadas automaticamente nas despesas.</p><div className="table-scroll"><table><thead><tr><th>Compra</th><th>Cartão</th><th>Valor total</th><th>Parcelas</th><th>Primeiro vencimento</th><th></th></tr></thead><tbody>{installmentPlans.map(plan=><tr key={plan.id}><td>{plan.description}</td><td>{plan.cardName||'—'}</td><td>{brl(plan.totalAmount)}</td><td>{plan.installmentCount}</td><td>{plan.firstDate}</td><td><button className="secondary" onClick={()=>startEditInstallmentPlan(plan)}>Editar plano</button><button className="danger" onClick={()=>deleteInstallmentPlan(plan)}>Excluir plano</button></td></tr>)}</tbody></table>{!installmentPlans.length&&<p className="muted">Nenhum parcelamento registrado.</p>}</div></section>
    </>}
  {tab==='provisions'&&<><section className="stats"><Stat label="Reserva de manutenção disponível" value={brl(provisionBalance)}/><Stat label="Total utilizado em manutenção" value={brl(provisions.filter(p=>p.kind==='Manutenção'&&p.status==='used').reduce((s,p)=>s+p.amount,0))}/></section><section className="panel"><h2>Registrar utilização da reserva de manutenção</h2><div className="grid"><Field label="Valor (R$)"><input value={provisionForm.amount} onChange={e=>setProvisionForm({...provisionForm,amount:e.target.value})}/></Field><Field label="Data"><input type="date" value={provisionForm.date} onChange={e=>setProvisionForm({...provisionForm,date:e.target.value})}/></Field><Field label="Descrição"><input value={provisionForm.description} onChange={e=>setProvisionForm({...provisionForm,description:e.target.value})}/></Field></div><p className="muted">A reserva é formada à razão fixa de R$ 0,94 por hora de impressão. Saldo disponível: {brl(provisionBalance)}. O uso gera uma saída, mas não reduz novamente o lucro líquido calculado na venda.</p><button onClick={useProvision}>Registrar utilização</button></section><section className="panel"><h2>Histórico da reserva de manutenção</h2><table><thead><tr><th>Data</th><th>Descrição</th><th>Saldo/valor</th><th>Status</th><th></th></tr></thead><tbody>{provisions.map(p=><tr key={p.id}><td>{p.date}</td><td>{p.description}</td><td>{brl(p.amount)}</td><td>{p.status==='reserved'?'Reservado':'Utilizado'}</td><td>{!p.openingBalance&&<><button className="secondary" onClick={()=>editProvision(p)}>Editar</button><button className="danger" onClick={()=>deleteProvision(p)}>Excluir</button></>}</td></tr>)}</tbody></table>{!provisions.length&&<p className="muted">Nenhum registro de reserva de manutenção.</p>}</section></>}
  {tab==='settings'&&<section className="panel"><h2>Parâmetros padrão de precificação</h2><p className="muted">Os valores abaixo serão usados como base para novos orçamentos. Orçamentos salvos preservam os valores originais.</p><div className="grid">{Object.entries(settings).map(([key,value])=>{const isPercentage=percentageSettingKeys.has(key);return <Field key={key} label={pricingSettingLabels[key as keyof typeof pricingSettingLabels]||'Outro parâmetro de precificação'}><DecimalInput value={Number(value)} multiplier={isPercentage?100:1} onChange={v=>setSettings((s:any)=>({...s,[key]:v}))}/></Field>})}</div><button onClick={()=>saveSettings(settings)}>Salvar parâmetros</button><button className="secondary" onClick={()=>saveSettings({...defaultSettings})}>Restaurar padrões</button><button className="secondary" onClick={()=>setPricing(p=>({...p,...settings}))}>Aplicar ao formulário de precificação</button></section>}
    {movementModalOpen&&<div className="movement-modal-backdrop" role="presentation" onClick={closeMovementModal}><section className="movement-modal panel" role="dialog" aria-modal="true" aria-label="Nova movimentação" onClick={e=>e.stopPropagation()}><div className="panel-head"><h2>{editingSaleId||editingExpenseId||editingInstallmentPlanId||editingLedgerId?'Editar movimentação':'Nova movimentação'}</h2><button className="secondary" onClick={closeMovementModal}>Fechar ×</button></div><div className="grid"><Field label="Tipo"><select value={movementForm.type} disabled={Boolean(editingSaleId||editingExpenseId||editingInstallmentPlanId||editingLedgerId)} onChange={e=>setMovementType(e.target.value as 'income'|'expense')}><option value="expense">Despesa</option><option value="income">Receita</option></select></Field><Field label="Descrição"><input value={movementForm.description} onChange={e=>setMovementForm({...movementForm,description:e.target.value})} placeholder="Ex.: Compra de material"/></Field>{movementForm.type==='income'&&movementForm.productId?<Field label="Preço cobrado por peça (R$)"><input inputMode="decimal" value={movementForm.unitPrice} onChange={e=>setMovementForm({...movementForm,unitPrice:e.target.value})} placeholder="0,00"/></Field>:<Field label={movementForm.type==='income'?'Valor recebido (R$)':'Valor da despesa (R$)'}><input inputMode="decimal" value={movementForm.amount} onChange={e=>setMovementForm({...movementForm,amount:e.target.value})} placeholder="0,00"/></Field>}<Field label={movementForm.paymentMode==='Cartão de crédito'?(editingExpenseId&&expenses.some(e=>e.id===editingExpenseId&&e.installmentPlanId)?'Data de vencimento':'Data da compra'):'Data'}><input type="date" value={movementForm.date} onChange={e=>setMovementForm({...movementForm,date:e.target.value})}/></Field>{movementForm.type==='expense'&&<><Field label="Categoria"><select value={movementForm.category} onChange={e=>setMovementForm({...movementForm,category:e.target.value})}>{expenseCategories.map(c=><option key={c}>{c}</option>)}</select></Field></>}{movementForm.type==='income'&&<Field label="Vincular a produto precificado (opcional)"><select value={movementForm.productId} disabled={Boolean(editingSaleId)} onChange={e=>{const product=products.find(p=>p.id===e.target.value);setMovementForm({...movementForm,productId:e.target.value,unitPrice:product?moneyInput(product.result.suggestedSalePricePerPiece):'',description:product&&!movementForm.description.trim()?'Venda: '+product.name:movementForm.description})}}><option value="">Receita avulsa</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}{movementForm.type==='income'&&<>{movementForm.productId&&<Field label="Quantidade"><input type="number" min="1" step="1" value={movementForm.quantity} onChange={e=>setMovementForm({...movementForm,quantity:e.target.value})}/></Field>}<Field label="Cliente (opcional)"><input value={movementForm.customer} onChange={e=>setMovementForm({...movementForm,customer:e.target.value})} placeholder="Nome do cliente"/></Field>{movementForm.productId&&<div className="field"><span>Total da venda</span><strong>{brl(num(movementForm.unitPrice)*Math.max(1,Math.floor(num(movementForm.quantity))))}</strong></div>}</>}<Field label="Forma de pagamento"><select value={movementForm.paymentMode} disabled={Boolean(editingInstallmentPlanId||(editingExpenseId&&expenses.some(e=>e.id===editingExpenseId&&e.installmentPlanId)))} onChange={e=>setMovementPayment(e.target.value)}>{(movementForm.type==='income'?['Pix','Dinheiro','Cartão','Transferência','Outro']:['Pix','Dinheiro','Cartão','Saldo em caixa','Cartão de crédito','Transferência','Outro']).map(x=><option key={x}>{x}</option>)}</select></Field>{movementForm.type==='income'&&<Field label="Status"><select value={movementForm.status} onChange={e=>setMovementForm({...movementForm,status:e.target.value})}><option value="received">Recebido</option><option value="pending">A receber</option></select></Field>}{movementForm.type==='expense'&&movementForm.paymentMode==='Cartão de crédito'&&!(editingExpenseId&&expenses.some(e=>e.id===editingExpenseId&&e.installmentPlanId))&&<><Field label="Identificação do cartão (opcional)"><input value={movementForm.cardName} onChange={e=>setMovementForm({...movementForm,cardName:e.target.value})} placeholder="Ex.: Cartão Inter"/></Field><Field label="Quantidade de parcelas"><input type="number" min="1" max="120" step="1" value={movementForm.installmentCount} onChange={e=>setMovementForm({...movementForm,installmentCount:e.target.value})}/></Field><Field label="Data da primeira fatura"><input type="date" value={movementForm.firstDate} onChange={e=>setMovementForm({...movementForm,firstDate:e.target.value})}/></Field><div className="field"><span>Parcelamento</span><p className="muted">A compra fica registrada na data informada. Cada parcela será lançada nas saídas no respectivo vencimento.</p></div></>}<Field label="Observações"><input value={movementForm.notes} onChange={e=>setMovementForm({...movementForm,notes:e.target.value})}/></Field></div><div className="form-actions"><button className="secondary" onClick={closeMovementModal}>Cancelar</button><button onClick={saveUnifiedMovement}>Salvar movimentação</button></div></section></div>}
  </main></div>;
}
function DecimalInput({value,onChange,multiplier=1}:{value:number;onChange:(value:number)=>void;multiplier?:number}){const [raw,setRaw]=useState(String(value*multiplier).replace('.',','));useEffect(()=>{setRaw(String(value*multiplier).replace('.',','))},[value,multiplier]);const commit=()=>{const parsed=num(raw);onChange(parsed/multiplier);setRaw(String(parsed).replace('.',','))};return <input type="text" inputMode="decimal" value={raw} onChange={e=>{setRaw(e.target.value);if(e.target.value.trim()!==''&&!/[,.]$/.test(e.target.value))onChange(num(e.target.value)/multiplier)}} onBlur={commit}/>;}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
function Stat({label,value}:{label:string;value:string}){return <article className="stat"><span>{label}</span><strong>{value}</strong></article>}
function Records({rows,columns,remove,edit}:{rows:Row[];columns:string[];remove:(id:string)=>void;edit?:(row:Row)=>void}){return <table><thead><tr>{columns.map(c=><th key={c}>{c}</th>)}<th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}>{columns.map(c=><td key={c}>{c==='amount'?brl(r[c]):r[c]}</td>)}<td>{edit&&<button className="secondary" onClick={()=>edit(r)}>Editar</button>}<button className="danger" onClick={()=>remove(r.id)}>Excluir</button></td></tr>)}</tbody></table>}
